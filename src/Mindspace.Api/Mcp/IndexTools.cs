using System.ComponentModel;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class IndexTools(VaultIndexService index)
{
    [McpServerTool(Name = "inspect_vault_index", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read the rebuildable vault index status, stale flag and missing-reference diagnostics. Source files stay authoritative. Access to the vault is checked before any identity is resolved.")]
    public Task<object> Inspect(string? vault = null, CancellationToken cancellationToken = default) => index.Inspect(vault, cancellationToken);

    [McpServerTool(Name = "resolve_vault_reference", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Resolve a public file id (mf_…) or a legacy path, with an optional #column id or name. Missing targets are reported and stored files are not changed.")]
    public Task<object> Resolve(string reference, string? vault = null, CancellationToken cancellationToken = default) => index.Resolve(vault, reference, cancellationToken);

    [McpServerTool(Name = "query_vault_index", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Query the published index with bounded pagination, selected columns, compound field|op|value filters, sorts and optional related links. limit is at most 200. A missing or stale index is reported instead of scanning another vault.")]
    public Task<object> Query(int offset = 0, int limit = 50, string? select = null, string? filters = null, string? sorts = null, string? search = null, bool related = false, string? vault = null, CancellationToken cancellationToken = default) => index.Query(vault, offset, limit, select, filters, sorts, search, related, cancellationToken);

    [McpServerTool(Name = "rebuild_vault_index", Destructive = false, UseStructuredContent = true)]
    [Description("Explicitly rebuild this vault's SQLite projection from source files. The published index is replaced only after the new projection is staged. Source file text and revisions are not rewritten.")]
    public Task<object> Rebuild(string? vault = null, CancellationToken cancellationToken = default) => index.Rebuild(vault, cancellationToken);

    [McpServerTool(Name = "refresh_vault_index_file", Destructive = false, UseStructuredContent = true)]
    [Description("Incrementally update one file's entry in the published vault index (a public id or legacy path) instead of a full rebuild. Pass expectedIndexedRevision, the revision currently indexed for that file (0 when not indexed yet), to refuse stale updates; leave it unset to use the indexed revision found now. Source files are never rewritten, and a missing or corrupt index is reported instead of being created.")]
    public Task<object> RefreshFile(string reference, long? expectedIndexedRevision = null, string? vault = null, CancellationToken cancellationToken = default) => index.RefreshFile(vault, reference, expectedIndexedRevision, cancellationToken);

    [McpServerTool(Name = "remove_vault_index_file", Destructive = false, UseStructuredContent = true)]
    [Description("Remove one deleted file's entry from the published vault index, with the same expectedIndexedRevision check as refresh_vault_index_file. Removing an entry that is not indexed is a no-op. Source files are never rewritten.")]
    public Task<object> RemoveFile(string reference, long? expectedIndexedRevision = null, string? vault = null, CancellationToken cancellationToken = default) => index.RemoveFile(vault, reference, expectedIndexedRevision, cancellationToken);

    [McpServerTool(Name = "recover_vault_index", Destructive = false, UseStructuredContent = true)]
    [Description("Quarantine a corrupt index and rebuild it from source files. This does not restore or rewrite vault content.")]
    public Task<object> Recover(string? vault = null, CancellationToken cancellationToken = default) => index.Recover(vault, cancellationToken);
}
