using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;
public sealed class PreviewService(VaultService vaults)
{
    private static JsonElement Run(string op, object value)
    {
        try { return DataEngine.Run(op, value); }
        catch (ModelContextProtocol.McpException e) { throw new VaultException(e.Message); }
    }
    private async Task<(string Source, string? Styles, Dictionary<string, string> Files)> Load(string target, string? path, string? vault, CancellationToken ct)
    {
        var filePath = target == "page" ? path ?? "" : "Mindspace.app.json";
        var file = await vaults.ReadAsync(vault, filePath, ct);
        string? styles = null;
        try { styles = (await vaults.ReadAsync(vault, "Mindspace.styles.json", ct)).Text; }
        catch (VaultException e) when (e.Message.Contains("No file at", StringComparison.Ordinal)) { styles = null; }
        var files = new Dictionary<string, string>();
        if (target == "app")
        {
            var tree = await vaults.TreeAsync(vault, ct);
            long bytes = 0;
            foreach (var item in tree.Where(f => f.Kind == "file" && (f.Path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase) || f.Path.EndsWith(".app-component.json", StringComparison.OrdinalIgnoreCase))))
            {
                var text = (await vaults.ReadAsync(vault, item.Path, ct)).Text ?? "";
                bytes += System.Text.Encoding.UTF8.GetByteCount(text);
                if (bytes > 4_000_000) throw new VaultException("Preview sources exceed 4 MB.");
                files[item.Path] = text;
            }
        }
        return (file.Text ?? "", styles, files);
    }
    public async Task<JsonElement> Preview(string target, string? path = null, string? vault = null, CancellationToken ct = default)
    {
        var loaded = await Load(target, path, vault, ct);
        return Run("previewPublication", new { target, path, source = loaded.Source, styles = loaded.Styles, files = loaded.Files, hostScheme = "light" });
    }
    public async Task<CommandOperation> Share(string id, string now, string target, string? path = null, bool share = false, string? vault = null, CancellationToken ct = default)
    {
        if (!share) throw new VaultException("Sharing a preview requires explicit intent.");
        var loaded = await Load(target, path, vault, ct);
        var snapshot = Run("previewSnapshot", new { id, now, share = true, target, path, source = loaded.Source, styles = loaded.Styles, files = loaded.Files, hostScheme = "light" });
        var previewPath = snapshot.GetProperty("path").GetString()!;
        var text = snapshot.GetProperty("text").GetString()!;
        try { _ = await vaults.ReadAsync(vault, previewPath, ct); throw new VaultException("A preview with that id already exists."); }
        catch (VaultException e) when (e.Message.Contains("No file at", StringComparison.Ordinal)) { }
        return new("create", previewPath, text, null);
    }
}
[McpServerToolType]
public sealed class PreviewTools(PreviewService previews)
{
    [McpServerTool(Name = "preview_publication", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Preview how an app or page will look when published. target is app or page. A page needs its vault path. Returns the title, light/dark scheme, desktop and 360×800 frames, the files the preview reads, and any contrast error. shared is always false. This does not write, execute actions, or include account credentials. Another account's vault is rejected.")]
    public Task<JsonElement> Preview(string target, string? path = null, string? vault = null, CancellationToken cancellationToken = default) => previews.Preview(target, path, vault, cancellationToken);
    [McpServerTool(Name = "prepare_preview_snapshot", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Prepare a frozen publication preview without writing. share must be true; otherwise nothing is prepared. id is 8–41 letters, numbers, or hyphens. now is an explicit UTC timestamp. The result is one create operation for Previews/{id}.preview.json containing only the preview's own sources. Submit it with submit_vault_command, retry that payload and key, and delete or undo the file to revoke the share. Readers can prepare and cannot submit. A preview cannot include credentials.")]
    public Task<CommandOperation> Share(string id, string now, string target, string? path = null, bool share = false, string? vault = null, CancellationToken cancellationToken = default) => previews.Share(id, now, target, path, share, vault, cancellationToken);
}
