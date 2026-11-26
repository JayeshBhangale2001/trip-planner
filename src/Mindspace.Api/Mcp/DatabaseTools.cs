using System.ComponentModel;
using System.Text.Json;
using System.Text.Json.Nodes;
using ModelContextProtocol;
using ModelContextProtocol.Server;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class DatabaseTools(VaultService vaults)
{
    [McpServerTool(Name = "preview_database_bulk_edit", ReadOnly = true, Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Preview setting one writable database property for 1–500 distinct row IDs. Validates types/options and returns changed count, samples and frozen revision-checked operations without writing. Submit returned operations through submit_vault_command with one stable key; retry that exact payload/key after an interrupted response, and undo_vault_command to reverse. Relations/files/rich/computed properties are excluded. Limit 2 MB. Do not regenerate a preview payload for a retry.")]
    public Task<DatabaseBulkPreview> PreviewBulk(string path, string[] row_ids, string property_id, string value, string? vault = null, CancellationToken cancellationToken = default) =>
        new DatabaseBulkService(vaults).Preview(path, row_ids, property_id, value, vault, cancellationToken);

    [McpServerTool(Name = "read_database", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read a database definition including all properties, rows, eight saved-view types, formulas, rollups, relations and templates. Returns the file revision for safe updates.")]
    public async Task<object> Read(string path, string? vault = null, CancellationToken cancellationToken = default) { var f = await vaults.ReadAsync(vault, Path(path), cancellationToken); return new { f.Path, f.Revision, database = DataEngine.Run("validate", new { source = f.Text ?? "" }) }; }
    [McpServerTool(Name = "write_database", Destructive = true, UseStructuredContent = true)]
    [Description("Create/replace a complete version-1 database JSON definition, using the same validation as the web editor. Supports every property, saved view, formula, relation, rollup and template. Read first; pass expected_revision for updates.")]
    public async Task<object> Write(string path, string database_json, long? expected_revision = null, string? vault = null, CancellationToken cancellationToken = default) { var data = DataEngine.Run("validate", new { source = database_json }); var f = await vaults.WriteTextAsync(vault, Path(path), data.GetRawText(), null, expected_revision, expected_revision is null, cancellationToken); return new { f.Path, f.Revision }; }
    [McpServerTool(Name = "create_database", Destructive = false, UseStructuredContent = true)]
    [Description("Create an empty database with a title property and table view. Add properties, views and templates using update_database_item.")]
    public Task<object> Create(string path, string name, string? vault = null, CancellationToken cancellationToken = default)
    {
        var data = new { version = 1, name, properties = new[] { new { id = Guid.NewGuid().ToString(), name = "Name", type = "title" } }, rows = Array.Empty<object>(), views = new[] { new { id = Guid.NewGuid().ToString(), name = "Table", type = "table", filters = Array.Empty<object>(), sorts = Array.Empty<object>(), filterMode = "and" } }, templates = Array.Empty<object>() };
        return Write(path, JsonSerializer.Serialize(data), null, vault, cancellationToken);
    }
    [McpServerTool(Name = "update_database_item", Destructive = true, UseStructuredContent = true)]
    [Description("Upsert or remove one row, property, view or template by ID. collection is rows/properties/views/templates. item_json is a complete object with matching id; delete=true removes it. Expected revision is mandatory. Row timestamps are maintained. Formula definitions use property type=formula; relations/rollups use the normal database schema.")]
    public async Task<object> Update(string path, string collection, string id, long expected_revision, string? item_json = null, bool delete = false, string? vault = null, CancellationToken cancellationToken = default)
    {
        if (collection is not ("rows" or "properties" or "views" or "templates")) throw new McpException("Unknown database collection.");
        var file = await vaults.ReadAsync(vault, Path(path), cancellationToken); if (file.Revision != expected_revision) throw new McpException("Database changed; read it again before updating.");
        var db = JsonNode.Parse(file.Text!)!.AsObject(); var items = db[collection]!.AsArray(); var old = items.FirstOrDefault(x => x?["id"]?.GetValue<string>() == id);
        if (delete) { if (old is not null) items.Remove(old); }
        else
        {
            var item = JsonNode.Parse(item_json ?? "{}")?.AsObject() ?? throw new McpException("Expected an object."); if (item["id"]?.GetValue<string>() != id) throw new McpException("Item id must match.");
            if (collection == "rows") { item["created"] = old?["created"]?.DeepClone() ?? JsonValue.Create(DateTimeOffset.UtcNow.ToString("O")); item["updated"] = DateTimeOffset.UtcNow.ToString("O"); }
            if (old is null) items.Add(item); else items[items.IndexOf(old)] = item;
        }
        return await Write(path, db.ToJsonString(), expected_revision, vault, cancellationToken);
    }
    [McpServerTool(Name = "query_database", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Evaluate a saved view including its search, filters, sorts, formulas and rollups. Returns calculated cells/errors and paginated rows. Relations are loaded only from databases in the same approved vault.")]
    public async Task<JsonElement> Query(string path, string? view_id = null, int offset = 0, int limit = 100, string? vault = null, CancellationToken cancellationToken = default) => await Evaluate("query", path, view_id, offset, limit, vault, cancellationToken);
    [McpServerTool(Name = "export_database_csv", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Export the selected database view to CSV, including calculated values and spreadsheet-injection escaping, using the web editor's CSV exporter.")]
    public async Task<JsonElement> Csv(string path, string? view_id = null, string? vault = null, CancellationToken cancellationToken = default) => await Evaluate("csv", path, view_id, 0, 500, vault, cancellationToken);
    [McpServerTool(Name = "import_database_csv", Destructive = false, UseStructuredContent = true)]
    [Description("Create a new database from CSV. The first row supplies property names; the first property is a title and other cells are text. Existing files are never overwritten.")]
    public async Task<object> ImportCsv(string path, string name, string csv, string? vault = null, CancellationToken cancellationToken = default)
    {
        var rows = DataEngine.Run("csvParse", new { source = csv }).EnumerateArray().Select(r => r.EnumerateArray().Select(c => c.GetString() ?? "").ToArray()).ToArray(); if (rows.Length == 0 || rows[0].Length == 0) throw new McpException("CSV needs headers.");
        var properties = rows[0].Select((n, i) => new { id = Guid.NewGuid().ToString(), name = string.IsNullOrWhiteSpace(n) ? $"Column {i + 1}" : n, type = i == 0 ? "title" : "text" }).ToArray(); var now = DateTimeOffset.UtcNow.ToString("O");
        return await Write(path, JsonSerializer.Serialize(new { version = 1, name, properties, rows = rows.Skip(1).Select(r => new { id = Guid.NewGuid().ToString(), values = properties.Select((p, i) => (p.id, value: r.ElementAtOrDefault(i) ?? "")).ToDictionary(x => x.id, x => x.value), created = now, updated = now }), views = new[] { new { id = Guid.NewGuid().ToString(), name = "Table", type = "table", filters = Array.Empty<object>(), sorts = Array.Empty<object>(), filterMode = "and" } }, templates = Array.Empty<object>() }), null, vault, cancellationToken);
    }
    [McpServerTool(Name = "evaluate_formula", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Evaluate the same bounded formula language used by Mindspace. values_json maps property names to values. This never executes JavaScript expressions.")]
    public JsonElement Formula(string expression, string values_json = "{}") => DataEngine.Run("formula", new { expression, values = JsonSerializer.Deserialize<JsonElement>(values_json) });
    [McpServerTool(Name = "read_inline_fields", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read and calculate a note's frontmatter/inline fields using the editor's exact formula engine. Edit field definitions with edit_note; content, code fences and comments remain unchanged.")]
    public async Task<JsonElement> Inline(string path, string? vault = null, CancellationToken cancellationToken = default) { var f = await vaults.ReadAsync(vault, VaultService.NotePath(path), cancellationToken); return DataEngine.Run("inline", new { source = f.Text ?? "" }); }
    [McpServerTool(Name="inspect_database_dependencies",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Inspect database formula/rollup dependencies across approved-vault databases. Reports missing fields, cycles, complete branch references and first-row typed previews without writing. Bounded to 50 databases and 4 MB.")]
    public Task<JsonElement> InspectDependencies(string path,string? vault=null,CancellationToken cancellationToken=default) => Evaluate("databaseInspect",path,null,0,100,vault,cancellationToken);
    private async Task<JsonElement> Evaluate(string op, string path, string? view, int offset, int limit, string? vault, CancellationToken ct)
    {
        path = Path(path); var files = (await vaults.TreeAsync(vault, ct)).Where(f => f.Kind == "file" && f.Path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase)).ToArray();
        if (files.Length > 50 || files.Sum(f => f.Size) > 4_000_000) throw new McpException("Database evaluation exceeds the per-vault calculation limit.");
        var databases = new Dictionary<string, string>();
        foreach (var file in files) { var content = await vaults.ReadAsync(vault, file.Path, ct); databases[file.Path] = content.Text ?? ""; }
        if (!databases.ContainsKey(path)) throw new McpException("Database not found.");
        return DataEngine.Run(op, new { databases, path, view, offset = Math.Max(0, offset), limit = Math.Clamp(limit, 1, 500) });
    }
    private static string Path(string path) { if (!path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase)) throw new McpException("Database paths end with .database.json."); return path; }
}
