using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;
public sealed record StyleDocument(bool Stored, long? Revision, string Source, JsonElement Contract);
public sealed class StyleService(VaultService vaults)
{
    public const string Path = "Mindspace.styles.json";
    private static JsonElement Run(string op, object value)
    {
        try { return DataEngine.Run(op, value); }
        catch (ModelContextProtocol.McpException e) { throw new VaultException(e.Message); }
    }
    public JsonElement Contract() => Run("styleContract", new { });
    public async Task<StyleDocument> Read(string? vault = null, CancellationToken ct = default)
    {
        var contract = Contract();
        VaultFile? file = null;
        try { file = await vaults.ReadAsync(vault, Path, ct); }
        catch (VaultException e) when (e.Message.Contains("No file at", StringComparison.Ordinal)) { file = null; }
        if (file is null) return new(false, null, contract.GetProperty("builtin").GetRawText(), contract);
        Run("styleNormalize", new { source = file.Text ?? "" });
        return new(true, file.Revision, file.Text ?? "", contract);
    }
    public async Task<CommandOperation> Prepare(string source, long? expectedRevision, string? vault = null, CancellationToken ct = default)
    {
        var text = Run("styleNormalize", new { source }).GetProperty("text").GetString()!;
        VaultFile? file = null;
        try { file = await vaults.ReadAsync(vault, Path, ct); }
        catch (VaultException e) when (e.Message.Contains("No file at", StringComparison.Ordinal)) { file = null; }
        if (file is null)
        {
            if (expectedRevision is > 0) throw new VaultConflictException(Path, 0, null);
            return new("create", Path, text, null);
        }
        if (file.Revision != expectedRevision) throw new VaultConflictException(file.Path, file.Revision, file.Text);
        return new("update", file.Path, text, file.Revision);
    }
}
[McpServerToolType]
public sealed class StyleTools(StyleService styles)
{
    [McpServerTool(Name = "inspect_style_contract", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Discover Mindspace design tokens for vaults, pages, components and published apps. Returns token names, light/dark schemes, font scales, radius/space limits, WCAG contrast floors (4.5:1 text, 3:1 focus), hex-only colors, the built-in palettes, and Mindspace.styles.json. No vault is read or written. Apps keep their current appearance until theme.colorScheme, theme.useVault or a theme palette is set. Page overrides live under pages and apply only to Markdown or native page paths.")]
    public JsonElement Contract() => styles.Contract();
    [McpServerTool(Name = "read_vault_styles", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read the approved vault's Mindspace.styles.json. stored is false and source is the built-in document when the file is absent; nothing is created. A stored document is validated, including page overrides and contrast. Another account's vault is rejected. This does not change pages, apps or components.")]
    public Task<StyleDocument> Read(string? vault = null, CancellationToken cancellationToken = default) => styles.Read(vault, cancellationToken);
    [McpServerTool(Name = "prepare_vault_styles", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Validate a version-1 mindspace-styles document and prepare one revision-checked create or update for Mindspace.styles.json without writing. expected_revision is omitted or 0 to create a missing file, and must match the current revision to update. Colors are hex. Text pairs need 4.5:1 and focus rings 3:1 in both schemes. At most 40 Markdown or native page overrides. Submit the exact operation through submit_vault_command with a stable key, retry that payload/key, and undo through undo_vault_command. Readers can prepare but cannot submit. Rendering never writes styles.")]
    public Task<CommandOperation> Prepare(string source, long? expected_revision = null, string? vault = null, CancellationToken cancellationToken = default) => styles.Prepare(source, expected_revision, vault, cancellationToken);
}
