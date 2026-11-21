using Mindspace.Infrastructure.Data;
using System.Text.Json;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol;
namespace Mindspace.Api.Mcp;

/// <summary>Create-only snapshot promotion; never updates the source or an existing destination.</summary>
public sealed class DocumentPromotionService(VaultService vaults)
{
    public async Task<object> Preview(string path, string? vault = null, CancellationToken ct = default)
    {
        var file = await Read(path, vault, ct);
        var result = await Convert(file, Guid.NewGuid().ToString(), vault, ct);
        return new { sourcePath = file.Path, sourceRevision = file.Revision, destination = file.Path[..^3] + ".mindpage.json", document = result.GetProperty("document"), report = result.GetProperty("report") };
    }
    public async Task<object> Promote(string path, string destination, long expectedSourceRevision, string identity, string? vault = null, CancellationToken ct = default)
    {
        if (!destination.EndsWith(".mindpage.json", StringComparison.OrdinalIgnoreCase)) throw new VaultException("Destination must end in .mindpage.json.");
        var source = await Read(path, vault, ct);
        if (source.Revision != expectedSourceRevision) throw new VaultConflictException(source.Path, source.Revision, source.Text);
        var converted = await Convert(source, identity, vault, ct);
        var file = await vaults.WriteTextAsync(vault, destination, converted.GetProperty("document").GetRawText(), null, null, true, ct);
        return new { file.Path, file.Revision, sourcePath = source.Path, sourceRevision = source.Revision, report = converted.GetProperty("report") };
    }
    private async Task<VaultFile> Read(string path, string? vault, CancellationToken ct)
    {
        if (!path.EndsWith(".md", StringComparison.OrdinalIgnoreCase)) throw new VaultException("Promotion requires a Markdown source.");
        return await vaults.ReadAsync(vault, path, ct);
    }
    private async Task<JsonElement> Convert(VaultFile file, string identity, string? vault, CancellationToken ct)
    {
        var files = (await vaults.TreeAsync(vault, ct)).Where(f => f.Kind == "file").Select(f => f.Path).ToArray();
        try { return DataEngine.Run("documentPromote", new { source = file.Text ?? "", path = file.Path, id = identity, files, revision = file.Revision }); } catch (McpException e) { throw new VaultException(e.Message); }
    }
}
