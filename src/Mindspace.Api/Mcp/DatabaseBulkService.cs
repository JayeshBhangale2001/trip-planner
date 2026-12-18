using Mindspace.Infrastructure.Vault;
using ModelContextProtocol;
using System.Text.Json;

namespace Mindspace.Api.Mcp;

public sealed record DatabaseBulkPreview(long Revision, int Selected, int Changed, string Property, JsonElement Value, JsonElement Samples, IReadOnlyList<CommandOperation> Operations);
public sealed record DatabaseBulkEditInput(string PropertyId, string Text);
public sealed record DatabaseBulkPreviewMany(long Revision, int Selected, int Changed, JsonElement Edits, JsonElement Samples, IReadOnlyList<CommandOperation> Operations);

public sealed class DatabaseBulkService(VaultService vaults)
{
    public async Task<DatabaseBulkPreview> Preview(string path, string[] ids, string property, string text, string? vault = null, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(path) || !path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase)) throw new VaultException("Choose a .database.json file.");
        var file = await vaults.ReadAsync(vault, path, ct);
        JsonElement result;
        try { result = DataEngine.Run("databaseBulkPreview", new { source = file.Text ?? "", ids, property, text, now = DateTimeOffset.UtcNow.ToString("O") }); }
        catch (McpException error) { throw new VaultException(error.Message); }
        var changed = result.GetProperty("changed").GetInt32();
        return new(file.Revision, result.GetProperty("selected").GetInt32(), changed, result.GetProperty("property").GetString()!,
            result.GetProperty("value"), result.GetProperty("samples"),
            changed == 0 ? [] : [new CommandOperation("update", file.Path, result.GetProperty("source").GetString(), file.Revision)]);
    }

    public async Task<DatabaseBulkPreviewMany> PreviewMany(string path, string[] ids, DatabaseBulkEditInput[] edits, string? vault = null, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(path) || !path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase)) throw new VaultException("Choose a .database.json file.");
        var file = await vaults.ReadAsync(vault, path, ct);
        JsonElement result;
        try { result = DataEngine.Run("databaseBulkEditsPreview", new { source = file.Text ?? "", ids, edits = (edits ?? Array.Empty<DatabaseBulkEditInput>()).Select(e => new { propertyId = e.PropertyId, text = e.Text }).ToArray(), now = DateTimeOffset.UtcNow.ToString("O") }); }
        catch (McpException error) { throw new VaultException(error.Message); }
        var changed = result.GetProperty("changed").GetInt32();
        return new(file.Revision, result.GetProperty("selected").GetInt32(), changed,
            result.GetProperty("edits"), result.GetProperty("samples"),
            changed == 0 ? [] : [new CommandOperation("update", file.Path, result.GetProperty("source").GetString(), file.Revision)]);
    }
}
