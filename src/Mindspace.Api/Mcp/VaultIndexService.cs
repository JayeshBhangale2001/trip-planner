using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Mcp;

public sealed class VaultIndexService(VaultService vaults, VaultIndexStore index)
{
    public async Task<object> Inspect(string? vault, CancellationToken ct)
    {
        var sources = await vaults.IdentitySourcesAsync(vault, ct);
        var vaultId = sources.FirstOrDefault()?.VaultId ?? (await vaults.OpenAsync(vault, ct)).Id.ToString("N");
        var status = index.Status(vaultId);
        var stale = status.State == "ready" && sources.Any(source => !source.Folder && IndexedRevision(vaultId, source) != source.Revision);
        var issues = status.State == "ready" ? index.Issues(vaultId, 20) : Array.Empty<string>();
        return new { state = status.State, indexRevision = status.IndexRevision, files = status.Files, errors = status.Errors, stale, detail = status.Detail, issues };
    }

    public async Task<object> Rebuild(string? vault, CancellationToken ct)
    {
        var opened = await vaults.OpenAsync(vault, ct);
        var sources = await vaults.IdentitySourcesAsync(opened.Name, ct);
        var before = sources.Select(source => (source.Path, source.Revision, source.Text)).ToList();
        index.Rebuild(opened.Id.ToString("N"), sources.Select(Project).ToList());
        var after = await vaults.IdentitySourcesAsync(opened.Name, ct);
        if (before.Count != after.Count || before.Where((item, i) => item.Path != after[i].Path || item.Revision != after[i].Revision || item.Text != after[i].Text).Any())
            throw new InvalidOperationException("Rebuilding the index changed a source file.");
        return await Inspect(opened.Name, ct);
    }

    public async Task<object> Recover(string? vault, CancellationToken ct)
    {
        var opened = await vaults.OpenAsync(vault, ct);
        index.Quarantine(opened.Id.ToString("N"));
        return await Rebuild(opened.Name, ct);
    }

    public async Task<object> RefreshFile(string? vault, string reference, long? expectedIndexedRevision, CancellationToken ct)
    {
        var opened = await vaults.OpenAsync(vault, ct);
        var vaultId = opened.Id.ToString("N");
        var status = index.Status(vaultId);
        if (status.State != "ready") return new { status = status.State, detail = status.Detail ?? "Rebuild the index before refreshing a file.", refreshed = false };
        var sources = await vaults.IdentitySourcesAsync(opened.Name, ct);
        var (fileRef, _) = ReferenceAdapter.Split(reference);
        var match = ReferenceAdapter.IsPublicId(fileRef)
            ? sources.FirstOrDefault(source => source.PublicId == fileRef)
            : sources.FirstOrDefault(source => source.Path == fileRef);
        if (match is null || match.PublicId.Length == 0)
            throw new VaultException("No file in this vault has that identity. Nothing was indexed; stored content was not changed.");
        var expected = expectedIndexedRevision ?? index.Find(vaultId, match.PublicId).Revision;
        var (file, projection) = Project(match);
        long newIndexRevision;
        try { newIndexRevision = index.UpdateFile(vaultId, file, projection, expected); }
        catch (InvalidOperationException e) { throw new VaultException(e.Message); }
        var after = await vaults.IdentitySourcesAsync(opened.Name, ct);
        var current = after.FirstOrDefault(source => source.PublicId == match.PublicId);
        if (current is null || current.Path != match.Path || current.Revision != match.Revision || current.Text != match.Text)
            throw new InvalidOperationException("The source file changed while its index entry was refreshed; refresh it again.");
        return new { status = "ready", refreshed = true, publicId = match.PublicId, path = match.Path, revision = match.Revision, indexRevision = newIndexRevision };
    }

    public async Task<object> RemoveFile(string? vault, string reference, long? expectedIndexedRevision, CancellationToken ct)
    {
        var opened = await vaults.OpenAsync(vault, ct);
        var vaultId = opened.Id.ToString("N");
        var status = index.Status(vaultId);
        if (status.State != "ready") return new { status = status.State, detail = status.Detail ?? "Rebuild the index before removing a file entry.", removed = false };
        var sources = await vaults.IdentitySourcesAsync(opened.Name, ct);
        var (fileRef, _) = ReferenceAdapter.Split(reference);
        var source = ReferenceAdapter.IsPublicId(fileRef)
            ? sources.FirstOrDefault(item => item.PublicId == fileRef)
            : sources.FirstOrDefault(item => item.Path == fileRef);
        var publicId = source?.PublicId;
        if (string.IsNullOrEmpty(publicId) && ReferenceAdapter.IsPublicId(fileRef)) publicId = fileRef;
        if (string.IsNullOrEmpty(publicId)) publicId = index.Find(vaultId, fileRef).PublicId;
        if (string.IsNullOrEmpty(publicId))
            throw new VaultException("No file in this vault or its index has that identity. Nothing was removed; stored content was not changed.");
        var found = index.Find(vaultId, publicId);
        var expected = expectedIndexedRevision ?? found.Revision;
        long newIndexRevision;
        try { newIndexRevision = index.RemoveFile(vaultId, publicId, expected); }
        catch (InvalidOperationException e) { throw new VaultException(e.Message); }
        return new { status = "ready", removed = found.PublicId is not null, publicId, indexRevision = newIndexRevision };
    }

    public async Task<object> Resolve(string? vault, string reference, CancellationToken ct)
    {
        var sources = await vaults.IdentitySourcesAsync(vault, ct);
        var (fileRef, column) = ReferenceAdapter.Split(reference);
        var match = ReferenceAdapter.IsPublicId(fileRef)
            ? sources.FirstOrDefault(source => source.PublicId == fileRef)
            : sources.FirstOrDefault(source => source.Path == fileRef);
        if (match is null || match.PublicId.Length == 0)
            return new { status = "missing", reference, detail = "No file in this vault has that identity. Stored content was not changed." };
        string? columnName = null;
        var columnStatus = "absent";
        if (column is not null)
        {
            columnName = ColumnName(match.Text, column);
            columnStatus = columnName is null ? "missing" : "resolved";
        }
        var indexed = index.Status(match.VaultId);
        var stale = indexed.State == "ready" && IndexedRevision(match.VaultId, match) != match.Revision;
        return new { status = columnStatus == "missing" ? "missing" : "resolved", publicId = match.PublicId, path = match.Path, revision = match.Revision, column, columnName, columnStatus, stale, detail = columnStatus == "missing" ? "The column id or name is not on this database. The file identity is unchanged." : null };
    }

    public async Task<object> Query(string? vault, int offset, int limit, string? select, string? filters, string? sorts, string? search, bool related, CancellationToken ct)
    {
        var opened = await vaults.OpenAsync(vault, ct);
        var sources = await vaults.IdentitySourcesAsync(opened.Name, ct);
        var vaultId = opened.Id.ToString("N");
        var status = index.Status(vaultId);
        if (status.State != "ready") return new { status = status.State, detail = status.Detail ?? "Rebuild the index before querying it.", rows = Array.Empty<object>(), limited = false };
        IndexQueryPage page;
        try
        {
            page = index.Query(vaultId, new IndexQueryRequest(offset, limit, Split(select), ParseFilters(filters), ParseSorts(sorts), search, related));
        }
        catch (ArgumentException e)
        {
            throw new VaultException(e.Message);
        }
        var revisions = sources.ToDictionary(source => source.PublicId, source => source.Revision);
        var stale = page.Rows.Any(row => !revisions.TryGetValue(row.PublicId, out var revision) || revision != row.Revision);
        return new
        {
            status = "ready",
            stale,
            limited = page.Limited,
            returned = page.Returned,
            rows = page.Rows.Select(row => Selected(row, select))
        };
    }

    private long IndexedRevision(string vaultId, IdentitySource source)
    {
        var found = index.Find(vaultId, source.PublicId);
        return found.Revision;
    }

    private static (IndexedFile File, IndexProjection Projection) Project(IdentitySource source)
    {
        var kind = source.Folder ? "folder" : source.Path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase) ? "database" : source.Path.EndsWith(".mindpage.json", StringComparison.OrdinalIgnoreCase) ? "page" : "file";
        var file = new IndexedFile(source.PublicId, source.Path, source.Revision, ReferenceAdapter.Hash(source.Text, source.Bytes), kind, source.Folder);
        return (file, IndexProjector.Project(source.PublicId, source.Path, source.Text));
    }

    private static string? ColumnName(string? text, string column)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(text);
            if (!doc.RootElement.TryGetProperty("properties", out var properties)) return null;
            foreach (var property in properties.EnumerateArray())
            {
                var id = property.TryGetProperty("id", out var idValue) ? idValue.GetString() : null;
                var name = property.TryGetProperty("name", out var nameValue) ? nameValue.GetString() : null;
                if (id == column || name == column) return name;
            }
        }
        catch (System.Text.Json.JsonException)
        {
            return null;
        }
        return null;
    }

    private static IReadOnlyList<string>? Split(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    private static IReadOnlyList<IndexQueryFilter> ParseFilters(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return [];
        return value.Split(';', StringSplitOptions.RemoveEmptyEntries).Take(8).Select(part =>
        {
            var pieces = part.Split('|', 3);
            if (pieces.Length != 3) throw new VaultException("Filters use field|op|value separated by semicolons.");
            return new IndexQueryFilter(pieces[0], pieces[1], pieces[2]);
        }).ToList();
    }

    private static IReadOnlyList<IndexQuerySort> ParseSorts(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return [];
        return value.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(3).Select(part =>
        {
            var pieces = part.Split(':', 2);
            return new IndexQuerySort(pieces[0], pieces.Length == 2 && pieces[1].Equals("desc", StringComparison.OrdinalIgnoreCase));
        }).ToList();
    }

    private static object Selected(IndexQueryRow row, string? select)
    {
        var fields = Split(select);
        if (fields is null) return new { row.PublicId, row.Path, row.Revision, row.Kind, row.Related };
        var result = new Dictionary<string, object?>();
        foreach (var field in fields)
        {
            result[field] = field switch
            {
                "publicId" or "public_id" => row.PublicId,
                "path" => row.Path,
                "revision" => row.Revision,
                "kind" => row.Kind,
                "related" => row.Related,
                _ => throw new VaultException("Unknown selected column: " + field)
            };
        }
        return result;
    }
}
