using System.ComponentModel;
using ModelContextProtocol;
using ModelContextProtocol.Server;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class FileTools(VaultService vaults)
{
    [McpServerTool(Name = "read_file", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read any vault file: Markdown, database JSON, canvas, attachment or image. Returns text or base64 and revision.")]
    public async Task<object> Read(string path, string? vault = null, CancellationToken cancellationToken = default) { var f = await vaults.ReadAsync(vault, path, cancellationToken); return new { f.Path, f.Text, base64 = f.Bytes is null ? null : Convert.ToBase64String(f.Bytes), f.ContentType, f.Revision }; }
    [McpServerTool(Name = "write_file", Destructive = true, UseStructuredContent = true)]
    [Description("Create/update any text or binary file including images and database JSON. Supply exactly one of text or base64; expected_revision prevents overwriting concurrent changes. Use dedicated canvas/database tools for validated structured edits.")]
    public async Task<object> Write(string path, string? text = null, string? base64 = null, string? content_type = null, long? expected_revision = null, string? vault = null, CancellationToken cancellationToken = default) { if ((text is null) == (base64 is null)) throw new McpException("Supply exactly one of text or base64."); if (base64 is not null && base64.Length > VaultService.MaxBinaryBytes * 4L / 3 + 8) throw new McpException("File exceeds upload limit."); byte[] bytes; try { bytes = base64 is null ? System.Text.Encoding.UTF8.GetBytes(text!) : Convert.FromBase64String(base64); } catch (FormatException) { throw new McpException("Invalid base64."); } if (bytes.Length > VaultService.MaxBinaryBytes) throw new McpException("File exceeds upload limit."); var f = await vaults.WriteBytesAsync(vault, path, bytes, content_type, expected_revision, cancellationToken); return new { f.Path, f.Revision }; }
    [McpServerTool(Name = "move_file", Destructive = true, UseStructuredContent = true)]
    [Description("Move or rename any file or folder. Uses the same link-rewriting behavior as the website.")]
    public async Task<object> Move(string from, string to, string? vault = null, CancellationToken cancellationToken = default) { await vaults.MoveAsync(vault, from, to, cancellationToken); return new { from, to }; }
    [McpServerTool(Name = "delete_file", Destructive = true, UseStructuredContent = true)]
    [Description("Delete any file or folder and its contents. Requires confirm=true.")]
    public async Task<object> Delete(string path, bool confirm, string? vault = null, CancellationToken cancellationToken = default) { if (!confirm) throw new McpException("Set confirm=true."); await vaults.DeleteAsync(vault, path, cancellationToken); return new { deleted = path }; }
    [McpServerTool(Name = "export_vault", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Export the approved vault as a ZIP archive, returned as base64. Includes notes, databases, canvases and attachments.")]
    public async Task<object> Export(string? vault = null, CancellationToken cancellationToken = default) => new { contentType = "application/zip", base64 = Convert.ToBase64String(await vaults.ExportZipAsync(vault, cancellationToken)) };
    [McpServerTool(Name = "import_vault_zip", Destructive = true, UseStructuredContent = true)]
    [Description("Import a base64 ZIP archive using the same validation and limits as the website. Requires confirm=true.")]
    public async Task<object> Import(string base64, bool confirm, bool include_hidden = false, string? identity_repair = null, string? vault = null, CancellationToken cancellationToken = default) { if (!confirm || base64.Length > VaultService.MaxZipBytes * 4L / 3 + 8) throw new McpException("Confirm the import and stay within the ZIP size limit."); byte[] zip; try { zip = Convert.FromBase64String(base64); } catch (FormatException) { throw new McpException("Invalid base64 ZIP."); } var result = await vaults.ImportZipAsync(vault, zip, cancellationToken, include_hidden, identity_repair); return new { imported = result.Imported, repairs = result.Repairs }; }
    [McpServerTool(Name = "get_vault_snapshot", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read a complete approved vault snapshot including file content and revision.")]
    public Task<VaultSnapshot> Snapshot(string? vault = null, CancellationToken cancellationToken = default) => vaults.SnapshotAsync(vault, cancellationToken);
    [McpServerTool(Name = "get_vault_changes", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Get changes since a vault revision; reset=true means reload the snapshot.")]
    public Task<VaultDelta> Changes(long since, string? vault = null, CancellationToken cancellationToken = default) => vaults.ChangesAsync(vault, since, cancellationToken);
}
