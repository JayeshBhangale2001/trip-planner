using System.Collections.Concurrent;
using Microsoft.Data.Sqlite;

namespace Mindspace.Infrastructure.Vault;

public sealed record IndexedFile(string PublicId, string Path, long Revision, string Hash, string Kind, bool Folder);
public sealed record IndexSnapshot(string State, long IndexRevision, int Files, int Errors, string? Detail);
public sealed record IndexQueryFilter(string Field, string Op, string Value);
public sealed record IndexQuerySort(string Field, bool Descending);
public sealed record IndexQueryRequest(int Offset, int Limit, IReadOnlyList<string>? Select, IReadOnlyList<IndexQueryFilter> Filters, IReadOnlyList<IndexQuerySort> Sorts, string? Search, bool Related);
public sealed record IndexQueryRow(string PublicId, string Path, long Revision, string Kind, IReadOnlyList<string> Related);
public sealed record IndexQueryPage(IReadOnlyList<IndexQueryRow> Rows, int Returned, bool Limited);

/// <summary>Rebuildable SQLite projection. Source vault files are never written here.</summary>
public sealed class VaultIndexStore(string directory)
{
    private readonly ConcurrentDictionary<string, SemaphoreSlim> gates = new();
    public string Directory { get; } = directory;

    public IndexSnapshot Status(string vaultId)
    {
        using var gate = Lock(vaultId);
        var path = Published(vaultId);
        if (!File.Exists(path)) return new IndexSnapshot(File.Exists(Staging(vaultId)) ? "building" : "missing", 0, 0, 0, "The index has not been published.");
        try
        {
            using var db = Open(path);
            var meta = ReadMeta(db, vaultId);
            if (meta is null) return new IndexSnapshot("corrupt", 0, 0, 0, "The index has no published revision.");
            return meta;
        }
        catch (SqliteException e)
        {
            return new IndexSnapshot("corrupt", 0, 0, 0, e.Message);
        }
    }

    public void Stage(string vaultId, IReadOnlyList<(IndexedFile File, IndexProjection Projection)> files)
    {
        using var gate = Lock(vaultId);
        StageCore(vaultId, files);
    }

    public void Publish(string vaultId)
    {
        using var gate = Lock(vaultId);
        PublishCore(vaultId);
    }

    public void Rebuild(string vaultId, IReadOnlyList<(IndexedFile File, IndexProjection Projection)> files)
    {
        using var gate = Lock(vaultId);
        StageCore(vaultId, files);
        PublishCore(vaultId);
    }

    private void StageCore(string vaultId, IReadOnlyList<(IndexedFile File, IndexProjection Projection)> files)
    {
        System.IO.Directory.CreateDirectory(Directory);
        var staging = Staging(vaultId);
        if (File.Exists(staging)) File.Delete(staging);
        using var db = Open(staging);
        using var tx = db.BeginTransaction();
        CreateSchema(db);
        var revision = NextRevision(vaultId);
        Write(db, vaultId, revision, files);
        tx.Commit();
    }

    private void PublishCore(string vaultId)
    {
        var staging = Staging(vaultId);
        if (!File.Exists(staging)) throw new InvalidOperationException("There is no staged index to publish.");
        File.Move(staging, Published(vaultId), overwrite: true);
    }

    public void Quarantine(string vaultId)
    {
        using var gate = Lock(vaultId);
        var published = Published(vaultId);
        if (!File.Exists(published)) return;
        var corrupt = published + ".corrupt";
        if (File.Exists(corrupt)) File.Delete(corrupt);
        File.Move(published, corrupt);
    }

    public (string? PublicId, string? Path, long Revision) Find(string vaultId, string file)
    {
        using var gate = Lock(vaultId);
        using var db = Open(Published(vaultId));
        using var cmd = db.CreateCommand();
        cmd.CommandText = ReferenceAdapter.IsPublicId(file)
            ? "SELECT public_id, path, revision FROM files WHERE vault_id = $vault AND public_id = $file"
            : "SELECT public_id, path, revision FROM files WHERE vault_id = $vault AND path = $file";
        cmd.Parameters.AddWithValue("$vault", vaultId);
        cmd.Parameters.AddWithValue("$file", file);
        using var reader = cmd.ExecuteReader();
        return reader.Read()
            ? (reader.GetString(0), reader.GetString(1), reader.GetInt64(2))
            : (null, null, 0);
    }

    public IReadOnlyList<string> Issues(string vaultId, int limit)
    {
        using var gate = Lock(vaultId);
        if (!File.Exists(Published(vaultId))) return [];
        using var db = Open(Published(vaultId));
        var issues = new List<string>();
        using (var errors = db.CreateCommand())
        {
            errors.CommandText = "SELECT path, message FROM errors WHERE vault_id = $vault LIMIT $limit";
            errors.Parameters.AddWithValue("$vault", vaultId);
            errors.Parameters.AddWithValue("$limit", limit);
            using var reader = errors.ExecuteReader();
            while (reader.Read()) issues.Add(reader.GetString(0) + ": " + reader.GetString(1));
        }
        using (var missing = db.CreateCommand())
        {
            missing.CommandText = """
                SELECT l.source_path, l.to_ref FROM links l
                WHERE l.vault_id = $vault
                  AND NOT EXISTS (SELECT 1 FROM files f WHERE f.vault_id = l.vault_id AND (f.public_id = l.to_ref OR f.path = l.to_ref))
                LIMIT $limit
                """;
            missing.Parameters.AddWithValue("$vault", vaultId);
            missing.Parameters.AddWithValue("$limit", Math.Max(0, limit - issues.Count));
            using var reader = missing.ExecuteReader();
            while (reader.Read()) issues.Add("Missing reference " + reader.GetString(1) + " from " + reader.GetString(0));
        }
        return issues;
    }

    public IndexQueryPage Query(string vaultId, IndexQueryRequest request)
    {
        using var gate = Lock(vaultId);
        using var db = Open(Published(vaultId));
        var limit = Math.Clamp(request.Limit, 1, 200);
        var offset = Math.Clamp(request.Offset, 0, 100_000);
        var where = new List<string> { "vault_id = $vault" };
        using var cmd = db.CreateCommand();
        cmd.Parameters.AddWithValue("$vault", vaultId);
        cmd.Parameters.AddWithValue("$limit", limit);
        cmd.Parameters.AddWithValue("$offset", offset);
        var filters = request.Filters.Take(8).ToList();
        for (var i = 0; i < filters.Count; i++)
        {
            var filter = filters[i];
            var column = Column(filter.Field);
            var name = "$f" + i;
            if (filter.Op == "prefix")
            {
                where.Add(column + " LIKE " + name + " ESCAPE '\\'");
                cmd.Parameters.AddWithValue(name, EscapeLike(filter.Value) + "%");
            }
            else if (filter.Op == "contains")
            {
                where.Add(column + " LIKE " + name + " ESCAPE '\\'");
                cmd.Parameters.AddWithValue(name, "%" + EscapeLike(filter.Value) + "%");
            }
            else
            {
                where.Add(column + " = " + name);
                cmd.Parameters.AddWithValue(name, filter.Value);
            }
        }
        if (!string.IsNullOrWhiteSpace(request.Search))
        {
            where.Add("(path LIKE $search ESCAPE '\\' OR public_id LIKE $search ESCAPE '\\')");
            cmd.Parameters.AddWithValue("$search", "%" + EscapeLike(request.Search.Trim()) + "%");
        }
        var sort = request.Sorts.Count == 0
            ? "path"
            : string.Join(", ", request.Sorts.Take(3).Select(item => Column(item.Field) + (item.Descending ? " DESC" : "")));
        var selected = request.Select is { Count: > 0 }
            ? string.Join(", ", request.Select.Select(Column).Distinct())
            : "public_id, path, revision, kind";
        if (!selected.Contains("public_id", StringComparison.Ordinal)) selected = "public_id, " + selected;
        cmd.CommandText = $"SELECT {selected} FROM files WHERE {string.Join(" AND ", where)} ORDER BY {sort} LIMIT $limit OFFSET $offset";
        var rows = new List<IndexQueryRow>();
        using (var reader = cmd.ExecuteReader())
        {
            while (reader.Read())
            {
                var id = reader.GetString(reader.GetOrdinal("public_id"));
                var path = Has(reader, "path") ? reader.GetString(reader.GetOrdinal("path")) : "";
                var revision = Has(reader, "revision") ? reader.GetInt64(reader.GetOrdinal("revision")) : 0;
                var kind = Has(reader, "kind") ? reader.GetString(reader.GetOrdinal("kind")) : "";
                rows.Add(new IndexQueryRow(id, path, revision, kind, []));
            }
        }
        if (request.Related && rows.Count > 0)
        {
            var related = Related(db, vaultId, rows.Select(row => row.PublicId).ToList());
            rows = rows.Select(row => row with { Related = related.GetValueOrDefault(row.PublicId) ?? [] }).ToList();
        }
        return new IndexQueryPage(rows, rows.Count, rows.Count == limit);
    }

    private static Dictionary<string, IReadOnlyList<string>> Related(SqliteConnection db, string vaultId, IReadOnlyList<string> ids)
    {
        var map = ids.ToDictionary(id => id, _ => new List<string>());
        using var cmd = db.CreateCommand();
        var names = new List<string>();
        for (var i = 0; i < ids.Count; i++)
        {
            var name = "$id" + i;
            names.Add(name);
            cmd.Parameters.AddWithValue(name, ids[i]);
        }
        cmd.Parameters.AddWithValue("$vault", vaultId);
        cmd.CommandText = $"SELECT from_public_id, to_ref FROM links WHERE vault_id = $vault AND from_public_id IN ({string.Join(",", names)}) LIMIT {ids.Count * 20}";
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            var list = map[reader.GetString(0)];
            if (list.Count < 20) list.Add(reader.GetString(1));
        }
        return map.ToDictionary(pair => pair.Key, pair => (IReadOnlyList<string>)pair.Value);
    }

    private long NextRevision(string vaultId)
    {
        var path = Published(vaultId);
        if (!File.Exists(path)) return 1;
        try
        {
            using var db = Open(path);
            using var cmd = db.CreateCommand();
            cmd.CommandText = "SELECT index_revision FROM meta WHERE vault_id = $vault";
            cmd.Parameters.AddWithValue("$vault", vaultId);
            var value = cmd.ExecuteScalar();
            return value is long revision ? revision + 1 : 1;
        }
        catch (SqliteException)
        {
            return 1;
        }
    }

    private static void Write(SqliteConnection db, string vaultId, long revision, IReadOnlyList<(IndexedFile File, IndexProjection Projection)> files)
    {
        using var meta = db.CreateCommand();
        meta.CommandText = "INSERT INTO meta (vault_id, index_revision, built_at, status) VALUES ($vault, $revision, $at, 'ready')";
        meta.Parameters.AddWithValue("$vault", vaultId);
        meta.Parameters.AddWithValue("$revision", revision);
        meta.Parameters.AddWithValue("$at", DateTimeOffset.UtcNow.ToString("O"));
        meta.ExecuteNonQuery();
        foreach (var (file, projection) in files)
        {
            using var insert = db.CreateCommand();
            insert.CommandText = "INSERT INTO files (vault_id, public_id, path, revision, source_hash, kind, is_folder) VALUES ($vault, $id, $path, $revision, $hash, $kind, $folder)";
            insert.Parameters.AddWithValue("$vault", vaultId);
            insert.Parameters.AddWithValue("$id", file.PublicId);
            insert.Parameters.AddWithValue("$path", file.Path);
            insert.Parameters.AddWithValue("$revision", file.Revision);
            insert.Parameters.AddWithValue("$hash", file.Hash);
            insert.Parameters.AddWithValue("$kind", file.Kind);
            insert.Parameters.AddWithValue("$folder", file.Folder ? 1 : 0);
            insert.ExecuteNonQuery();
            InsertChildren(db, vaultId, file, projection);
        }
    }

    private static void InsertChildren(SqliteConnection db, string vaultId, IndexedFile file, IndexProjection projection)
    {
        foreach (var block in projection.Blocks)
        {
            using var cmd = db.CreateCommand();
            cmd.CommandText = "INSERT INTO blocks (vault_id, public_id, block_id, parent_id, type, name) VALUES ($vault, $id, $block, $parent, $type, $name)";
            cmd.Parameters.AddWithValue("$vault", vaultId);
            cmd.Parameters.AddWithValue("$id", file.PublicId);
            cmd.Parameters.AddWithValue("$block", block.Id);
            cmd.Parameters.AddWithValue("$parent", (object?)block.ParentId ?? DBNull.Value);
            cmd.Parameters.AddWithValue("$type", block.Type);
            cmd.Parameters.AddWithValue("$name", (object?)block.Name ?? DBNull.Value);
            cmd.ExecuteNonQuery();
        }
        foreach (var field in projection.Fields)
        {
            using var cmd = db.CreateCommand();
            cmd.CommandText = "INSERT INTO fields (vault_id, public_id, field_id, name, kind, expression) VALUES ($vault, $id, $field, $name, $kind, $expression)";
            cmd.Parameters.AddWithValue("$vault", vaultId);
            cmd.Parameters.AddWithValue("$id", file.PublicId);
            cmd.Parameters.AddWithValue("$field", field.Id);
            cmd.Parameters.AddWithValue("$name", field.Name);
            cmd.Parameters.AddWithValue("$kind", field.Kind);
            cmd.Parameters.AddWithValue("$expression", (object?)field.Expression ?? DBNull.Value);
            cmd.ExecuteNonQuery();
        }
        foreach (var row in projection.Rows)
        {
            using var cmd = db.CreateCommand();
            cmd.CommandText = "INSERT INTO rows (vault_id, public_id, row_id) VALUES ($vault, $id, $row)";
            cmd.Parameters.AddWithValue("$vault", vaultId);
            cmd.Parameters.AddWithValue("$id", file.PublicId);
            cmd.Parameters.AddWithValue("$row", row.Id);
            cmd.ExecuteNonQuery();
        }
        foreach (var link in projection.Links.Take(5000))
        {
            using var cmd = db.CreateCommand();
            cmd.CommandText = "INSERT INTO links (vault_id, from_public_id, to_ref, kind, source_path) VALUES ($vault, $id, $to, $kind, $path)";
            cmd.Parameters.AddWithValue("$vault", vaultId);
            cmd.Parameters.AddWithValue("$id", file.PublicId);
            cmd.Parameters.AddWithValue("$to", link.ToRef);
            cmd.Parameters.AddWithValue("$kind", link.Kind);
            cmd.Parameters.AddWithValue("$path", file.Path);
            cmd.ExecuteNonQuery();
        }
        foreach (var dependency in projection.Dependencies.Take(5000))
        {
            using var cmd = db.CreateCommand();
            cmd.CommandText = "INSERT INTO dependencies (vault_id, consumer, dependency, source_path, source_revision) VALUES ($vault, $consumer, $dependency, $path, $revision)";
            cmd.Parameters.AddWithValue("$vault", vaultId);
            cmd.Parameters.AddWithValue("$consumer", dependency.Consumer);
            cmd.Parameters.AddWithValue("$dependency", dependency.Dependency);
            cmd.Parameters.AddWithValue("$path", file.Path);
            cmd.Parameters.AddWithValue("$revision", file.Revision);
            cmd.ExecuteNonQuery();
        }
        foreach (var error in projection.Errors)
        {
            using var cmd = db.CreateCommand();
            cmd.CommandText = "INSERT INTO errors (vault_id, path, message) VALUES ($vault, $path, $message)";
            cmd.Parameters.AddWithValue("$vault", vaultId);
            cmd.Parameters.AddWithValue("$path", file.Path);
            cmd.Parameters.AddWithValue("$message", error);
            cmd.ExecuteNonQuery();
        }
    }

    private static IndexSnapshot? ReadMeta(SqliteConnection db, string vaultId)
    {
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            SELECT m.index_revision, m.status,
                   (SELECT COUNT(*) FROM files WHERE vault_id = $vault),
                   (SELECT COUNT(*) FROM errors WHERE vault_id = $vault)
            FROM meta m WHERE m.vault_id = $vault
            """;
        cmd.Parameters.AddWithValue("$vault", vaultId);
        using var reader = cmd.ExecuteReader();
        if (!reader.Read()) return null;
        return new IndexSnapshot(reader.GetString(1), reader.GetInt64(0), reader.GetInt32(2), reader.GetInt32(3), null);
    }

    private static void CreateSchema(SqliteConnection db)
    {
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            CREATE TABLE meta (vault_id TEXT PRIMARY KEY, index_revision INTEGER NOT NULL, built_at TEXT NOT NULL, status TEXT NOT NULL);
            CREATE TABLE files (vault_id TEXT NOT NULL, public_id TEXT NOT NULL, path TEXT NOT NULL, revision INTEGER NOT NULL, source_hash TEXT NOT NULL, kind TEXT NOT NULL, is_folder INTEGER NOT NULL, PRIMARY KEY (vault_id, public_id));
            CREATE TABLE blocks (vault_id TEXT NOT NULL, public_id TEXT NOT NULL, block_id TEXT NOT NULL, parent_id TEXT NULL, type TEXT NOT NULL, name TEXT NULL, PRIMARY KEY (vault_id, public_id, block_id));
            CREATE TABLE fields (vault_id TEXT NOT NULL, public_id TEXT NOT NULL, field_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, expression TEXT NULL, PRIMARY KEY (vault_id, public_id, field_id));
            CREATE TABLE rows (vault_id TEXT NOT NULL, public_id TEXT NOT NULL, row_id TEXT NOT NULL, PRIMARY KEY (vault_id, public_id, row_id));
            CREATE TABLE links (vault_id TEXT NOT NULL, from_public_id TEXT NOT NULL, to_ref TEXT NOT NULL, kind TEXT NOT NULL, source_path TEXT NOT NULL);
            CREATE TABLE dependencies (vault_id TEXT NOT NULL, consumer TEXT NOT NULL, dependency TEXT NOT NULL, source_path TEXT NOT NULL, source_revision INTEGER NOT NULL);
            CREATE TABLE errors (vault_id TEXT NOT NULL, path TEXT NOT NULL, message TEXT NOT NULL);
            """;
        cmd.ExecuteNonQuery();
    }

    private static string Column(string field) => field switch
    {
        "path" => "path",
        "kind" => "kind",
        "publicId" or "public_id" => "public_id",
        "revision" => "revision",
        _ => throw new ArgumentException("Unknown index field: " + field)
    };

    private static bool Has(SqliteDataReader reader, string name)
    {
        for (var i = 0; i < reader.FieldCount; i++)
            if (reader.GetName(i).Equals(name, StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    private static string EscapeLike(string value) => value.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal);

    private string Published(string vaultId) => Path.Combine(Directory, vaultId + ".index.sqlite");
    private string Staging(string vaultId) => Path.Combine(Directory, vaultId + ".index.building.sqlite");

    private static SqliteConnection Open(string path)
    {
        var connection = new SqliteConnection("Data Source=" + path + ";Pooling=False");
        connection.Open();
        return connection;
    }

    private Releaser Lock(string vaultId)
    {
        var gate = gates.GetOrAdd(vaultId, _ => new SemaphoreSlim(1, 1));
        gate.Wait();
        return new Releaser(gate);
    }

    private readonly struct Releaser(SemaphoreSlim gate) : IDisposable
    {
        public void Dispose() => gate.Release();
    }
}
