using System.IO.Compression;
using System.Text;
using Microsoft.EntityFrameworkCore;
using TripPlanner.Infrastructure.Data;

namespace TripPlanner.Infrastructure.Vault;

public sealed record VaultFileInfo(string Path, string Kind, long Revision, DateTimeOffset UpdatedAt, long Size, string? ContentType, string? Text, string? Base64, bool Deleted = false);

public sealed record VaultSnapshot(Guid Id, string Name, long Revision, IReadOnlyList<VaultFileInfo> Files);

public sealed record VaultDelta(long Revision, bool Reset, IReadOnlyList<VaultFileInfo> Files);

public sealed record SearchHit(string Path, int Line, string Snippet);

public sealed record TagHit(string Tag, IReadOnlyList<string> Paths);

public sealed record BacklinkHit(string Path, int Line, string Snippet);

public sealed class VaultService(AppDbContext db)
{
    public const string DefaultName = "Mosaic";
    public const int MaxTextBytes = 1_500_000;
    public const int MaxBinaryBytes = 4_000_000;

    public async Task<Data.Vault> OpenAsync(string? name, CancellationToken ct)
    {
        var vaultName = string.IsNullOrWhiteSpace(name) ? DefaultName : name.Trim();
        if (vaultName.Length > 120) throw new VaultException("Vault name must be 120 characters or fewer.");
        var vault = await db.Vaults.FirstOrDefaultAsync(item => item.Name == vaultName, ct);
        if (vault is not null) return vault;
        vault = new Data.Vault
        {
            Id = Guid.CreateVersion7(),
            Name = vaultName,
            Revision = 0,
            CreatedAt = DateTimeOffset.UtcNow
        };
        db.Vaults.Add(vault);
        await db.SaveChangesAsync(ct);
        return vault;
    }

    public async Task<IReadOnlyList<Data.Vault>> ListVaultsAsync(CancellationToken ct) =>
        await db.Vaults.OrderBy(vault => vault.Name).ToListAsync(ct);

    public async Task<VaultSnapshot> SnapshotAsync(string? name, CancellationToken ct)
    {
        var vault = await OpenAsync(name, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id).OrderBy(file => file.Path).ToListAsync(ct);
        return new VaultSnapshot(vault.Id, vault.Name, vault.Revision, files.Select(ToInfo).ToList());
    }

    public async Task<VaultDelta> ChangesAsync(string? name, long since, CancellationToken ct)
    {
        var vault = await OpenAsync(name, ct);
        if (since > 0)
        {
            var oldest = await db.VaultChanges.Where(change => change.VaultId == vault.Id).OrderBy(change => change.Id).Select(change => (long?)change.Id).FirstOrDefaultAsync(ct);
            if (oldest is null || since < oldest.Value - 1)
            {
                var snapshot = await SnapshotAsync(name, ct);
                return new VaultDelta(snapshot.Revision, true, snapshot.Files);
            }
        }

        var changes = await db.VaultChanges.AsNoTracking()
            .Where(change => change.VaultId == vault.Id && change.Id > since)
            .OrderBy(change => change.Id)
            .ToListAsync(ct);
        var latest = new Dictionary<string, VaultChange>(StringComparer.Ordinal);
        foreach (var change in changes) latest[change.Path] = change;
        var infos = new List<VaultFileInfo>();
        foreach (var change in latest.Values)
        {
            if (change.Deleted)
            {
                infos.Add(new VaultFileInfo(change.Path, "file", change.FileRevision, change.At, 0, null, null, null, true));
                continue;
            }

            var file = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(item => item.VaultId == vault.Id && item.Path == change.Path, ct);
            if (file is not null) infos.Add(ToInfo(file));
        }

        return new VaultDelta(vault.Revision, false, infos);
    }

    public async Task<VaultFile> ReadAsync(string? vaultName, string path, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var normal = Normalize(path);
        var file = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(item => item.VaultId == vault.Id && item.Path == normal, ct);
        if (file is null || file.IsFolder) throw new VaultException($"No file at \"{normal}\".");
        return file;
    }

    public async Task<IReadOnlyList<VaultFileInfo>> TreeAsync(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id).OrderBy(file => file.Path).ToListAsync(ct);
        return files.Select(file => new VaultFileInfo(file.Path, file.IsFolder ? "folder" : "file", file.Revision, file.UpdatedAt, file.Size, file.ContentType, null, null)).ToList();
    }

    public async Task<VaultFile> WriteTextAsync(string? vaultName, string path, string content, string? frontmatterJson, long? expectedRevision, bool createOnly, CancellationToken ct)
    {
        if (Encoding.UTF8.GetByteCount(content) > MaxTextBytes) throw new VaultException("That note is larger than 1.5 MB.");
        var text = MarkdownEdit.MergeFrontmatter(content, frontmatterJson);
        return await SaveAsync(vaultName, path, text, null, ContentType(path), false, expectedRevision, createOnly, ct);
    }

    public async Task<VaultFile> WriteBytesAsync(string? vaultName, string path, byte[] bytes, string? contentType, long? expectedRevision, CancellationToken ct)
    {
        if (bytes.Length > MaxBinaryBytes) throw new VaultException("That file is larger than 4 MB.");
        var type = string.IsNullOrWhiteSpace(contentType) ? ContentType(path) : contentType;
        if (IsTextType(type) || IsTextPath(path))
        {
            return await WriteTextAsync(vaultName, path, Encoding.UTF8.GetString(bytes), null, expectedRevision, false, ct);
        }

        return await SaveAsync(vaultName, path, null, bytes, type, false, expectedRevision, false, ct);
    }

    public async Task<VaultFile> AppendAsync(string? vaultName, string path, string content, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var normal = NotePath(path);
        var existing = await db.VaultFiles.FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == normal, ct);
        var prior = existing?.Text ?? "";
        if (existing is null) prior = "";
        var separator = prior.Length == 0 || prior.EndsWith('\n') ? "" : "\n";
        return await WriteTextAsync(vaultName, normal, prior + separator + content, null, existing?.Revision, false, ct);
    }

    public async Task<VaultFile> EditAsync(string? vaultName, string path, string? find, string? replace, bool replaceAll, string? heading, string? section, long? expectedRevision, CancellationToken ct)
    {
        var file = await ReadAsync(vaultName, path, ct);
        if (file.Text is null) throw new VaultException($"\"{file.Path}\" is not a text note.");
        string next;
        if (!string.IsNullOrWhiteSpace(heading))
        {
            next = MarkdownEdit.ReplaceSection(file.Text, heading, section ?? "");
        }
        else if (find is not null)
        {
            next = MarkdownEdit.FindReplace(file.Text, find, replace ?? "", replaceAll);
        }
        else
        {
            throw new VaultException("edit_note needs either find and replace, or a heading and the new section.");
        }

        return await WriteTextAsync(vaultName, file.Path, next, null, expectedRevision ?? file.Revision, false, ct);
    }

    public async Task MoveAsync(string? vaultName, string from, string to, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var source = Normalize(from);
        var dest = Normalize(to);
        if (source == dest) return;
        var files = await db.VaultFiles.Where(file => file.VaultId == vault.Id).ToListAsync(ct);
        var moving = files.Where(file => file.Path == source || file.Path.StartsWith(source + "/", StringComparison.Ordinal)).ToList();
        if (moving.Count == 0) throw new VaultException($"No file or folder at \"{source}\".");
        if (dest == source || dest.StartsWith(source + "/", StringComparison.Ordinal))
        {
            throw new VaultException("Cannot move a folder into itself.");
        }

        var occupied = files.Where(file => !moving.Contains(file)).Select(file => file.Path).ToHashSet(StringComparer.Ordinal);
        foreach (var file in moving)
        {
            var next = file.Path == source ? dest : dest + file.Path[source.Length..];
            if (occupied.Contains(next)) throw new VaultException($"\"{dest}\" already exists.");
        }

        var universe = files.Select(file => file.Path).ToList();
        foreach (var file in moving)
        {
            file.Path = file.Path == source ? dest : dest + file.Path[source.Length..];
            file.Revision += 1;
            file.UpdatedAt = DateTimeOffset.UtcNow;
        }

        var changed = new List<string>(moving.Select(file => file.Path));
        foreach (var file in files.Where(file => file.Text is not null && (file.Path.EndsWith(".md", StringComparison.OrdinalIgnoreCase) || file.Path.EndsWith(".canvas", StringComparison.OrdinalIgnoreCase))))
        {
            var rewritten = LinkRewriter.Rewrite(file.Text!, source, dest, universe);
            if (rewritten == file.Text) continue;
            file.Text = rewritten;
            file.Size = Encoding.UTF8.GetByteCount(rewritten);
            file.Revision += 1;
            file.UpdatedAt = DateTimeOffset.UtcNow;
            changed.Add(file.Path);
        }

        await TouchAsync(vault, changed, false, ct);
        await db.SaveChangesAsync(ct);
    }

    public async Task DeleteAsync(string? vaultName, string path, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var normal = Normalize(path);
        var prefix = normal + "/";
        var files = await db.VaultFiles.Where(file => file.VaultId == vault.Id && (file.Path == normal || file.Path.StartsWith(prefix))).ToListAsync(ct);
        if (files.Count == 0) throw new VaultException($"No file or folder at \"{normal}\".");
        db.VaultFiles.RemoveRange(files);
        await TouchAsync(vault, files.Select(file => file.Path), true, ct);
        await db.SaveChangesAsync(ct);
    }

    public async Task<VaultFile> CreateFolderAsync(string? vaultName, string path, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var normal = Normalize(path);
        var existing = await db.VaultFiles.FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == normal, ct);
        if (existing is not null) return existing;
        await EnsureFoldersAsync(vault, Parent(normal), ct);
        var folder = NewFile(vault.Id, normal, null, null, null, true);
        db.VaultFiles.Add(folder);
        await TouchAsync(vault, [normal], false, ct);
        await db.SaveChangesAsync(ct);
        return folder;
    }

    public async Task<IReadOnlyList<SearchHit>> SearchAsync(string? vaultName, string query, int limit, CancellationToken ct)
    {
        var needle = query.Trim();
        if (needle.Length == 0) throw new VaultException("query is required.");
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id && file.Text != null).ToListAsync(ct);
        var hits = new List<SearchHit>();
        var tagQuery = needle.TrimStart('#');
        foreach (var file in files)
        {
            if (hits.Count >= limit) break;
            var lines = (file.Text ?? "").Split('\n');
            var tagged = MarkdownEdit.Tags(file.Text ?? "").Any(tag => tag.Contains(tagQuery, StringComparison.OrdinalIgnoreCase));
            if (file.Path.Contains(needle, StringComparison.OrdinalIgnoreCase) || tagged)
            {
                hits.Add(new SearchHit(file.Path, 1, lines.FirstOrDefault()?.Trim() ?? file.Path));
            }

            for (var i = 0; i < lines.Length && hits.Count < limit; i++)
            {
                if (!lines[i].Contains(needle, StringComparison.OrdinalIgnoreCase)) continue;
                if (hits.Any(hit => hit.Path == file.Path && hit.Line == i + 1)) continue;
                hits.Add(new SearchHit(file.Path, i + 1, Clip(lines[i])));
            }
        }

        return hits.Take(limit).ToList();
    }

    public async Task<IReadOnlyList<TagHit>> ListTagsAsync(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id && file.Path.EndsWith(".md")).ToListAsync(ct);
        var map = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var file in files)
        {
            foreach (var tag in MarkdownEdit.Tags(file.Text ?? ""))
            {
                if (!map.TryGetValue(tag, out var list))
                {
                    list = [];
                    map[tag] = list;
                }

                list.Add(file.Path);
            }
        }

        return map.OrderBy(pair => pair.Key, StringComparer.OrdinalIgnoreCase).Select(pair => new TagHit(pair.Key, pair.Value)).ToList();
    }

    public async Task<IReadOnlyList<BacklinkHit>> BacklinksAsync(string? vaultName, string path, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var normal = Normalize(path);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id && file.Text != null).ToListAsync(ct);
        var universe = files.Select(file => file.Path).ToList();
        var hits = new List<BacklinkHit>();
        foreach (var file in files)
        {
            if (file.Path == normal) continue;
            var lines = (file.Text ?? "").Split('\n');
            for (var i = 0; i < lines.Length; i++)
            {
                if (!lines[i].Contains("[[", StringComparison.Ordinal)) continue;
                foreach (var (target, _) in LinkRewriter.Links(lines[i]))
                {
                    if (LinkRewriter.Resolve(target, universe) == normal)
                    {
                        hits.Add(new BacklinkHit(file.Path, i + 1, Clip(lines[i])));
                    }
                }
            }
        }

        return hits;
    }

    public async Task<VaultFile> WriteCanvasAsync(string? vaultName, string path, string canvasJson, long? expectedRevision, CancellationToken ct)
    {
        var normal = path.EndsWith(".canvas", StringComparison.OrdinalIgnoreCase) ? Normalize(path) : Normalize(path + ".canvas");
        var json = CanvasDocument.Normalize(canvasJson);
        return await WriteTextAsync(vaultName, normal, json, null, expectedRevision, false, ct);
    }

    public async Task<VaultFile> AddCanvasNodesAsync(string? vaultName, string path, string nodesJson, CancellationToken ct)
    {
        var file = await ReadAsync(vaultName, path, ct);
        var json = CanvasDocument.AddNodes(file.Text ?? """{"nodes":[],"edges":[]}""", nodesJson);
        return await WriteTextAsync(vaultName, file.Path, json, null, file.Revision, false, ct);
    }

    public async Task<VaultFile> AddCanvasEdgesAsync(string? vaultName, string path, string edgesJson, CancellationToken ct)
    {
        var file = await ReadAsync(vaultName, path, ct);
        var json = CanvasDocument.AddEdges(file.Text ?? """{"nodes":[],"edges":[]}""", edgesJson);
        return await WriteTextAsync(vaultName, file.Path, json, null, file.Revision, false, ct);
    }

    public async Task<VaultFile> DailyNoteAsync(string? vaultName, string? date, CancellationToken ct)
    {
        var day = string.IsNullOrWhiteSpace(date) ? DateTimeOffset.UtcNow.ToString("yyyy-MM-dd") : date.Trim();
        if (!DateOnly.TryParse(day, out _)) throw new VaultException("date must be yyyy-MM-dd. Omit it to use today's UTC date.");
        var path = $"Daily Notes/{day}.md";
        var vault = await OpenAsync(vaultName, ct);
        var existing = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == path, ct);
        if (existing is not null) return existing;
        var template = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == "Templates/Daily.md", ct);
        var content = template?.Text ?? $"# {day}\n\n";
        content = content.Replace("{{date}}", day, StringComparison.Ordinal).Replace("{{time}}", DateTimeOffset.UtcNow.ToString("HH:mm"), StringComparison.Ordinal).Replace("{{title}}", day, StringComparison.Ordinal);
        return await WriteTextAsync(vaultName, path, content, null, null, true, ct);
    }

    public async Task<int> ImportZipAsync(string? vaultName, byte[] zip, CancellationToken ct)
    {
        var count = 0;
        using var stream = new MemoryStream(zip);
        using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
        foreach (var entry in archive.Entries)
        {
            if (entry.FullName.EndsWith('/') || entry.FullName.StartsWith("__MACOSX/", StringComparison.Ordinal) || entry.FullName.Contains(".DS_Store", StringComparison.Ordinal)) continue;
            var path = Normalize(entry.FullName);
            if (path.Split('/').Contains(".git") || path.Split('/').Contains("node_modules")) continue;
            await using var entryStream = entry.Open();
            using var buffer = new MemoryStream();
            await entryStream.CopyToAsync(buffer, ct);
            var bytes = buffer.ToArray();
            if (bytes.Length > MaxBinaryBytes) continue;
            await WriteBytesAsync(vaultName, path, bytes, ContentType(path), null, ct);
            count++;
        }

        return count;
    }

    public async Task<byte[]> ExportZipAsync(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id && !file.IsFolder).ToListAsync(ct);
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, true))
        {
            foreach (var file in files)
            {
                var entry = archive.CreateEntry(file.Path, CompressionLevel.Fastest);
                await using var entryStream = entry.Open();
                var bytes = file.Text is not null ? Encoding.UTF8.GetBytes(file.Text) : file.Bytes ?? [];
                await entryStream.WriteAsync(bytes, ct);
            }
        }

        return stream.ToArray();
    }

    private async Task<VaultFile> SaveAsync(string? vaultName, string path, string? text, byte[]? bytes, string? contentType, bool folder, long? expectedRevision, bool createOnly, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var normal = folder ? Normalize(path) : Normalize(path);
        if (!folder && IsNotePath(normal) && LinkRewriter.Extension(normal).Length == 0) normal += ".md";
        var existing = await db.VaultFiles.FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == normal, ct);
        if (createOnly && existing is not null) throw new VaultException($"\"{normal}\" already exists. Use write_note to overwrite it.");
        if (expectedRevision is not null && existing is not null && existing.Revision != expectedRevision.Value)
        {
            throw new VaultConflictException(normal, existing.Revision, existing.Text);
        }

        if (expectedRevision is not null && existing is null && expectedRevision.Value != 0)
        {
            throw new VaultConflictException(normal, 0, null);
        }

        await EnsureFoldersAsync(vault, Parent(normal), ct);
        var now = DateTimeOffset.UtcNow;
        if (existing is null)
        {
            existing = NewFile(vault.Id, normal, text, bytes, contentType, folder);
            db.VaultFiles.Add(existing);
        }
        else
        {
            existing.Text = text;
            existing.Bytes = bytes;
            existing.ContentType = contentType;
            existing.IsFolder = folder;
            existing.Size = text is not null ? Encoding.UTF8.GetByteCount(text) : bytes?.LongLength ?? 0;
            existing.Revision += 1;
            existing.UpdatedAt = now;
        }

        await TouchAsync(vault, [normal], false, ct);
        await db.SaveChangesAsync(ct);
        return existing;
    }

    private async Task EnsureFoldersAsync(Data.Vault vault, string folder, CancellationToken ct)
    {
        var current = "";
        foreach (var part in folder.Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            current = current.Length == 0 ? part : current + "/" + part;
            var exists = await db.VaultFiles.AnyAsync(file => file.VaultId == vault.Id && file.Path == current, ct);
            if (exists) continue;
            var row = NewFile(vault.Id, current, null, null, null, true);
            db.VaultFiles.Add(row);
            await TouchAsync(vault, [current], false, ct);
        }
    }

    private async Task TouchAsync(Data.Vault vault, IEnumerable<string> paths, bool deleted, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        vault.Revision += 1;
        foreach (var path in paths.Distinct(StringComparer.Ordinal))
        {
            var file = await db.VaultFiles.FirstOrDefaultAsync(item => item.VaultId == vault.Id && item.Path == path, ct);
            db.VaultChanges.Add(new VaultChange
            {
                VaultId = vault.Id,
                Path = path,
                Deleted = deleted,
                FileRevision = file?.Revision ?? 0,
                At = now
            });
        }

        var overflow = await db.VaultChanges.Where(change => change.VaultId == vault.Id).OrderByDescending(change => change.Id).Skip(200).ToListAsync(ct);
        if (overflow.Count > 0) db.VaultChanges.RemoveRange(overflow);
    }

    private static VaultFile NewFile(Guid vaultId, string path, string? text, byte[]? bytes, string? contentType, bool folder) => new()
    {
        Id = Guid.CreateVersion7(),
        VaultId = vaultId,
        Path = path,
        Text = text,
        Bytes = bytes,
        ContentType = contentType,
        IsFolder = folder,
        Size = text is not null ? Encoding.UTF8.GetByteCount(text) : bytes?.LongLength ?? 0,
        Revision = 1,
        UpdatedAt = DateTimeOffset.UtcNow
    };

    private static VaultFileInfo ToInfo(VaultFile file)
    {
        string? data = null;
        if (file.Bytes is { Length: > 0 and <= 500_000 }) data = Convert.ToBase64String(file.Bytes);
        return new VaultFileInfo(file.Path, file.IsFolder ? "folder" : "file", file.Revision, file.UpdatedAt, file.Size, file.ContentType, file.Text, data);
    }

    public static string Normalize(string path)
    {
        var parts = new List<string>();
        foreach (var part in path.Replace('\\', '/').Split('/'))
        {
            if (part.Length == 0 || part == ".") continue;
            if (part == "..")
            {
                if (parts.Count > 0) parts.RemoveAt(parts.Count - 1);
                continue;
            }

            if (part.Any(ch => char.IsControl(ch))) throw new VaultException("Paths cannot contain control characters.");
            parts.Add(part);
        }

        var normal = string.Join('/', parts);
        if (normal.Length == 0 || normal.Length > 1000) throw new VaultException("Choose a path inside the vault.");
        return normal;
    }

    public static string NotePath(string path)
    {
        var normal = Normalize(path);
        return LinkRewriter.Extension(normal).Length == 0 ? normal + ".md" : normal;
    }

    private static string Parent(string path)
    {
        var slash = path.LastIndexOf('/');
        return slash >= 0 ? path[..slash] : "";
    }

    private static bool IsNotePath(string path) => path.EndsWith(".md", StringComparison.OrdinalIgnoreCase) || LinkRewriter.Extension(path).Length == 0;

    public static bool IsTextPath(string path)
    {
        var ext = LinkRewriter.Extension(path);
        return ext is "" or ".md" or ".canvas" or ".txt" or ".json" or ".css" or ".csv" or ".svg" or ".html";
    }

    private static bool IsTextType(string? type) =>
        type is not null && (type.StartsWith("text/", StringComparison.OrdinalIgnoreCase) || type.Contains("json", StringComparison.OrdinalIgnoreCase));

    public static string ContentType(string path) => LinkRewriter.Extension(path) switch
    {
        ".md" => "text/markdown",
        ".canvas" or ".json" => "application/json",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".gif" => "image/gif",
        ".webp" => "image/webp",
        ".css" => "text/css",
        ".txt" or ".csv" => "text/plain",
        _ => "application/octet-stream"
    };

    private static string Clip(string line)
    {
        var clean = line.Trim();
        return clean.Length <= 180 ? clean : clean[..180];
    }
}
