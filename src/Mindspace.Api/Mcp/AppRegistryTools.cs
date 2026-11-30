using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;
public sealed class AppRegistryService(VaultService vaults)
{
    public const string Path = "Mindspace.apps.json";
    private static JsonElement Run(string op, object value)
    {
        try { return DataEngine.Run(op, value); }
        catch (ModelContextProtocol.McpException e) { throw new VaultException(e.Message); }
    }
    private async Task<string> Source(string? vault, CancellationToken ct)
    {
        try { return (await vaults.ReadAsync(vault, Path, ct)).Text ?? ""; }
        catch (VaultException e) when (e.Message.Contains("No file at", StringComparison.Ordinal)) { return ""; }
    }
    public async Task<JsonElement> List(string? vault = null, CancellationToken ct = default) => Run("appRegistryList", new { source = await Source(vault, ct) });
    public async Task<CommandOperation> Switch(string id, bool writable, string? vault = null, CancellationToken ct = default)
    {
        var file = await vaults.ReadAsync(vault, Path, ct);
        var text = Run("appRegistrySwitch", new { source = file.Text ?? "", id, writable }).GetProperty("text").GetString()!;
        return new("update", Path, text, file.Revision);
    }
    public async Task<JsonElement> Add(string id, string title, string? vault = null, CancellationToken ct = default)
    {
        var source = await Source(vault, ct);
        var ops = Run("appRegistryAdd", new { source, id, title });
        if (source.Length > 0)
        {
            var revision = (await vaults.ReadAsync(vault, Path, ct)).Revision;
            using var doc = JsonDocument.Parse(ops.GetRawText());
            var list = new List<object>();
            foreach (var op in doc.RootElement.EnumerateArray())
            {
                if (op.GetProperty("kind").GetString() == "update")
                    list.Add(new { kind = "update", path = op.GetProperty("path").GetString(), text = op.GetProperty("text").GetString(), expectedRevision = revision });
                else list.Add(new { kind = op.GetProperty("kind").GetString(), path = op.GetProperty("path").GetString(), text = op.GetProperty("text").GetString() });
            }
            return JsonSerializer.SerializeToElement(list);
        }
        return ops;
    }
}
[McpServerToolType]
public sealed class AppRegistryTools(AppRegistryService apps)
{
    [McpServerTool(Name = "list_vault_apps", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List the apps in the approved vault. A missing Mindspace.apps.json means the vault still has one default app at Mindspace.app.json. Nothing is written and no app file is copied. Another account's vault is rejected.")]
    public Task<JsonElement> List(string? vault = null, CancellationToken cancellationToken = default) => apps.List(vault, cancellationToken);
    [McpServerTool(Name = "prepare_app_switch", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Prepare a switch to another app in this vault without copying pages, records, or styles. writable must reflect whether the caller can edit the vault; a write-limited app is rejected for a reader. Submit the returned registry update with submit_vault_command. The app documents themselves are not modified.")]
    public Task<CommandOperation> Switch(string id, bool writable, string? vault = null, CancellationToken cancellationToken = default) => apps.Switch(id, writable, vault, cancellationToken);
    [McpServerTool(Name = "prepare_additional_app", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Prepare a new empty app plus its registry entry. id is a short lowercase name. title is the visible name. Existing Mindspace.app.json is not rewritten. Submit every returned operation together with submit_vault_command. Readers cannot submit.")]
    public Task<JsonElement> Add(string id, string title, string? vault = null, CancellationToken cancellationToken = default) => apps.Add(id, title, vault, cancellationToken);
}
