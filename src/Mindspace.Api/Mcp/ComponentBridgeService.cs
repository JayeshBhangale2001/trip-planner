using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Mcp;

public sealed record ComponentBridgeCapabilityRequest(string? PageId = null, string? TableId = null, string? RowId = null);

public sealed record ComponentBridgeReadRequest(
    string? Type,
    int Version,
    string? SessionId,
    string? Id,
    string? Kind,
    ComponentBridgeCapabilityRequest? Capability,
    string? Vault = null,
    string? ActionId = null,
    string? IdempotencyKey = null,
    string? Query = null,
    IReadOnlyList<string>? AssetRefs = null,
    JsonElement? Payload = null);

public sealed record ComponentBridgeReadResult(string Id, string SessionId, string Kind, string Path, string? ContentType, long Revision, string Text);

public sealed class ComponentBridgeService(VaultService vaults)
{
    public const string BridgeType = "mindspace-component-bridge";
    public const int BridgeVersion = 1;

    private static readonly Regex SessionPattern = new("^[A-Za-z0-9][A-Za-z0-9_.-]{7,99}$", RegexOptions.CultureInvariant);
    private static readonly Regex IdPattern = new("^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$", RegexOptions.CultureInvariant);
    private static readonly Regex SchemePattern = new("^[A-Za-z][A-Za-z0-9+.-]*:", RegexOptions.CultureInvariant);
    private static readonly HashSet<string> PrototypeKeys = new(StringComparer.Ordinal) { "__proto__", "constructor", "prototype" };
    private static readonly HashSet<string> Kinds = new(StringComparer.Ordinal) { "read", "query", "subscribe", "action" };

    public async Task<ComponentBridgeReadResult> ReadAsync(ComponentBridgeReadRequest request, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        var kind = request.Kind;
        var sessionId = request.SessionId;
        var id = request.Id;
        if (!string.Equals(request.Type, BridgeType, StringComparison.Ordinal)
            || request.Version != BridgeVersion
            || !IsSafeId(sessionId, SessionPattern)
            || !IsSafeId(id, IdPattern)
            || kind is null
            || !Kinds.Contains(kind))
        {
            throw new VaultException("Invalid component bridge request.");
        }
        if (!string.Equals(kind, "read", StringComparison.Ordinal))
        {
            throw new VaultException($"Component bridge kind '{kind}' is not wired yet.");
        }
        if (request.ActionId is not null || request.IdempotencyKey is not null || request.Query is not null || request.AssetRefs is not null || request.Payload is not null)
        {
            throw new VaultException("Invalid component bridge request.");
        }
        var capability = request.Capability ?? throw new VaultException("Invalid component bridge capability.");
        var pageRef = capability.PageId is null ? null : SafeRef(capability.PageId, "pageId");
        var tableRef = capability.TableId is null ? null : SafeRef(capability.TableId, "tableId");
        if (pageRef is null && tableRef is null)
        {
            throw new VaultException("Invalid component bridge capability.");
        }
        if (capability.RowId is not null)
        {
            if (!IsSafeId(capability.RowId, IdPattern))
            {
                throw new VaultException("Invalid component bridge capability rowId.");
            }
            throw new VaultException("Row-scoped component bridge reads are not wired yet.");
        }
        var selected = pageRef ?? tableRef!;
        string path;
        if (ReferenceAdapter.IsPublicId(selected))
        {
            var sources = await vaults.IdentitySourcesAsync(request.Vault, ct);
            var match = sources.FirstOrDefault(item => !item.Folder && item.PublicId == selected);
            if (match is null)
            {
                throw new VaultException("No file in this vault has that bridge capability reference.");
            }
            path = match.Path;
        }
        else
        {
            path = pageRef is not null ? VaultService.NotePath(pageRef) : VaultService.Normalize(tableRef!);
        }
        var file = await vaults.ReadAsync(request.Vault, path, ct);
        if (file.Text is null)
        {
            throw new VaultException("Component bridge reads return text documents only.");
        }
        if (Encoding.UTF8.GetByteCount(file.Text) > VaultService.MaxTextBytes)
        {
            throw new VaultException("That document exceeds the 1.5 MB bridge read limit.");
        }
        return new ComponentBridgeReadResult(id!, sessionId!, "read", file.Path, file.ContentType, file.Revision, file.Text);
    }

    private static bool IsSafeId(string? value, Regex pattern)
        => value is not null && pattern.IsMatch(value) && !PrototypeKeys.Contains(value);

    private static string SafeRef(string value, string label)
    {
        if (string.IsNullOrWhiteSpace(value)
            || value.Length > 200
            || value.Any(char.IsControl)
            || value.StartsWith('/')
            || value.Contains('\\')
            || SchemePattern.IsMatch(value))
        {
            throw new VaultException($"Invalid component bridge capability {label}.");
        }
        foreach (var part in value.Split('/'))
        {
            if (part.Length == 0 || part == "." || part == "..")
            {
                throw new VaultException($"Invalid component bridge capability {label}.");
            }
        }
        return value;
    }
}
