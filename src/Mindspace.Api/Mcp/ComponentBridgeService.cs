using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol;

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

public sealed record ComponentBridgeActionResult(string Id, string SessionId, string Kind, string Path, long Revision, bool Replayed, string ActionId, string IdempotencyKey);

public sealed record ComponentBridgeQueryResult(string Id, string SessionId, string Kind, string Path, long Revision, string Query, string? ViewId, int Total, IReadOnlyList<JsonElement> Rows);

public sealed record ComponentBridgeSubscribeResult(string Id, string SessionId, string Kind, string Path, long Revision, string SubscriptionId, string? RowId);

public sealed class ComponentBridgeService(VaultService vaults)
{
    public const string BridgeType = "mindspace-component-bridge";
    public const int BridgeVersion = 1;

    private static readonly Regex SessionPattern = new("^[A-Za-z0-9][A-Za-z0-9_.-]{7,99}$", RegexOptions.CultureInvariant);
    private static readonly Regex IdPattern = new("^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$", RegexOptions.CultureInvariant);
    private static readonly Regex SchemePattern = new("^[A-Za-z][A-Za-z0-9+.-]*:", RegexOptions.CultureInvariant);
    private static readonly HashSet<string> PrototypeKeys = new(StringComparer.Ordinal) { "__proto__", "constructor", "prototype" };
    private static readonly HashSet<string> Kinds = new(StringComparer.Ordinal) { "read", "query", "subscribe", "action" };
    private const int MaxQueryScanRows = 1000;
    private const int MaxQueryResultRows = 100;
    private static readonly Regex QuerySchemePattern = new("[A-Za-z][A-Za-z0-9+.-]*://", RegexOptions.CultureInvariant);
    private static readonly HashSet<string> ForbiddenPayloadKeys = new(StringComparer.Ordinal) { "token", "password", "passwd", "secret", "credential", "credentials", "apikey", "api_key", "authorization", "cookie", "storage", "localstorage", "sessionstorage", "fetch", "xmlhttprequest", "websocket", "eval", "function", "dom", "window", "document", "parent", "origin", "href", "srcdoc", "innerhtml" };

    public async Task<ComponentBridgeReadResult> ReadAsync(ComponentBridgeReadRequest request, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        var (kind, sessionId, id) = ValidateEnvelope(request);
        if (!string.Equals(kind, "read", StringComparison.Ordinal))
        {
            throw new VaultException("Invalid component bridge request.");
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
        var path = await ResolveCapabilityPathAsync(selected, pageRef is not null, request.Vault, ct);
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


    public async Task<ComponentBridgeActionResult> ActionAsync(ComponentBridgeReadRequest request, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        var (kind, sessionId, id) = ValidateEnvelope(request);
        if (!string.Equals(kind, "action", StringComparison.Ordinal))
        {
            throw new VaultException("Invalid component bridge request.");
        }
        if (!IsSafeId(request.ActionId, IdPattern) || !IsSafeId(request.IdempotencyKey, IdPattern))
        {
            throw new VaultException("Invalid component bridge actionId or idempotencyKey.");
        }
        if (request.Query is not null || request.AssetRefs is not null)
        {
            throw new VaultException("Invalid component bridge request.");
        }
        var inputsJson = "{}";
        if (request.Payload is { } payload)
        {
            ValidatePayload(payload, 0);
            if (payload.ValueKind != JsonValueKind.Object)
            {
                throw new VaultException("Invalid component bridge payload.");
            }
            inputsJson = JsonSerializer.Serialize(payload);
        }
        var capability = request.Capability ?? throw new VaultException("Invalid component bridge capability.");
        if (capability.TableId is not null || capability.RowId is not null || capability.PageId is null)
        {
            throw new VaultException("Component bridge actions are bound to a page capability only.");
        }
        var pageRef = SafeRef(capability.PageId, "pageId");
        var path = await ResolveCapabilityPathAsync(pageRef, true, request.Vault, ct);
        if (!path.EndsWith(".mindpage.json", StringComparison.OrdinalIgnoreCase))
        {
            throw new VaultException("Component bridge actions run stored actions on native pages only.");
        }
        var file = await vaults.ReadAsync(request.Vault, path, ct);
        if (file.Text is null)
        {
            throw new VaultException("Component bridge actions run on text native pages only.");
        }
        JsonElement document;
        try
        {
            document = DataEngine.Run("documentValidate", new { source = file.Text });
        }
        catch (McpException e)
        {
            throw new VaultException(e.Message);
        }
        var action = document.GetProperty("actions").EnumerateArray().FirstOrDefault(a =>
            a.TryGetProperty("id", out var actionId) && actionId.ValueKind == JsonValueKind.String && actionId.GetString() == request.ActionId);
        if (action.ValueKind == JsonValueKind.Undefined)
        {
            throw new VaultException("No stored action with that id exists on this page.");
        }
        if (action.TryGetProperty("operations", out var operations) && operations.ValueKind == JsonValueKind.Array
            && operations.EnumerateArray().Any(o => o.TryGetProperty("kind", out var opKind) && opKind.ValueKind == JsonValueKind.String && opKind.GetString()!.StartsWith("trash-", StringComparison.Ordinal)))
        {
            throw new VaultException("Component bridge actions cannot move items to trash. Open the page to confirm.");
        }
        var targetPath = action.TryGetProperty("target", out var target) && target.ValueKind == JsonValueKind.String ? target.GetString()! : path;
        long? targetRevision = null;
        if (!string.Equals(targetPath, path, StringComparison.Ordinal))
        {
            var bound = document.TryGetProperty("bindings", out var bindings) && bindings.ValueKind == JsonValueKind.Object
                && bindings.EnumerateObject().Any(p => p.Value.ValueKind == JsonValueKind.String && p.Value.GetString() == targetPath);
            if (!bound)
            {
                throw new VaultException("Component bridge action target is not bound to this page.");
            }
            var targetFile = await vaults.ReadAsync(request.Vault, targetPath, ct);
            targetRevision = targetFile.Revision;
        }
        object result;
        try
        {
            result = await new DocumentTools(vaults).Run(file.Path, request.ActionId!, file.Revision, request.IdempotencyKey!, inputsJson, targetRevision, false, null, request.Vault, ct);
        }
        catch (McpException e)
        {
            throw new VaultException(e.Message);
        }
        var outcome = JsonSerializer.SerializeToElement(result);
        return new ComponentBridgeActionResult(id, sessionId, "action", outcome.GetProperty("Path").GetString()!, outcome.GetProperty("Revision").GetInt64(), outcome.GetProperty("replayed").GetBoolean(), request.ActionId!, request.IdempotencyKey!);
    }


    public async Task<ComponentBridgeQueryResult> QueryAsync(ComponentBridgeReadRequest request, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        var (kind, sessionId, id) = ValidateEnvelope(request);
        if (!string.Equals(kind, "query", StringComparison.Ordinal))
        {
            throw new VaultException("Invalid component bridge request.");
        }
        if (request.ActionId is not null || request.IdempotencyKey is not null || request.AssetRefs is not null || request.Payload is not null)
        {
            throw new VaultException("Invalid component bridge request.");
        }
        var query = request.Query ?? throw new VaultException("Invalid component bridge query.");
        if (query.Length > 500 || query.StartsWith("//", StringComparison.Ordinal) || QuerySchemePattern.IsMatch(query))
        {
            throw new VaultException("Invalid component bridge query.");
        }
        var capability = request.Capability ?? throw new VaultException("Invalid component bridge capability.");
        if (capability.PageId is not null || capability.RowId is not null || capability.TableId is null)
        {
            throw new VaultException("Component bridge queries are bound to a table capability only.");
        }
        var tableRef = SafeRef(capability.TableId, "tableId");
        var path = await ResolveCapabilityPathAsync(tableRef, false, request.Vault, ct);
        if (!path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase))
        {
            throw new VaultException("Component bridge queries run against database tables only.");
        }
        var file = await vaults.ReadAsync(request.Vault, path, ct);
        if (file.Text is null)
        {
            throw new VaultException("Component bridge queries return text database tables only.");
        }
        JsonElement result;
        try
        {
            result = DataEngine.Run("query", new
            {
                databases = new Dictionary<string, string> { [path] = file.Text },
                path,
                offset = 0,
                limit = MaxQueryScanRows,
            });
        }
        catch (McpException e)
        {
            throw new VaultException(e.Message);
        }
        var needle = query.Trim();
        var matched = result.GetProperty("rows").EnumerateArray()
            .Where(row => needle.Length == 0 || RowMatches(row, needle))
            .ToList();
        var viewId = result.TryGetProperty("view", out var view) && view.TryGetProperty("id", out var viewIdElement) && viewIdElement.ValueKind == JsonValueKind.String
            ? viewIdElement.GetString()
            : null;
        return new ComponentBridgeQueryResult(id, sessionId, "query", file.Path, file.Revision, query, viewId, matched.Count,
            matched.Take(MaxQueryResultRows).Select(row => row.Clone()).ToList());
    }


    public async Task<ComponentBridgeSubscribeResult> SubscribeAsync(ComponentBridgeReadRequest request, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        var (kind, sessionId, id) = ValidateEnvelope(request);
        if (!string.Equals(kind, "subscribe", StringComparison.Ordinal))
        {
            throw new VaultException("Invalid component bridge request.");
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
        if (capability.RowId is not null && !IsSafeId(capability.RowId, IdPattern))
        {
            throw new VaultException("Invalid component bridge capability rowId.");
        }
        var selected = pageRef ?? tableRef!;
        var path = await ResolveCapabilityPathAsync(selected, pageRef is not null, request.Vault, ct);
        var file = await vaults.ReadAsync(request.Vault, path, ct);
        if (file.Text is null)
        {
            throw new VaultException("Component bridge subscriptions return text documents only.");
        }
        if (capability.RowId is not null)
        {
            if (pageRef is not null || !path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase))
            {
                throw new VaultException("Component bridge row subscriptions require a table capability.");
            }
            bool exists;
            try
            {
                using var document = JsonDocument.Parse(file.Text);
                exists = document.RootElement.TryGetProperty("rows", out var rows)
                    && rows.ValueKind == JsonValueKind.Array
                    && rows.EnumerateArray().Any(row => row.TryGetProperty("id", out var rowId) && rowId.ValueKind == JsonValueKind.String && rowId.GetString() == capability.RowId);
            }
            catch (JsonException)
            {
                throw new VaultException("Component bridge subscriptions require a valid database table.");
            }
            if (!exists)
            {
                throw new VaultException("No row with that id exists in this table.");
            }
        }
        var subscriptionId = $"sub:{sessionId}:{path}:{capability.RowId ?? "*"}";
        return new ComponentBridgeSubscribeResult(id, sessionId, "subscribe", file.Path, file.Revision, subscriptionId, capability.RowId);
    }

    private static bool RowMatches(JsonElement row, string needle)
    {
        foreach (var section in new[] { "cells", "values" })
        {
            if (row.TryGetProperty(section, out var values) && values.ValueKind == JsonValueKind.Object
                && values.EnumerateObject().Any(property => CellSearchText(property.Value).Contains(needle, StringComparison.OrdinalIgnoreCase)))
            {
                return true;
            }
        }
        return false;
    }

    private static string CellSearchText(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Object && value.TryGetProperty("value", out var inner))
        {
            return CellSearchText(inner);
        }
        return value.ValueKind == JsonValueKind.String ? value.GetString()! : value.GetRawText();
    }

    private static (string Kind, string SessionId, string Id) ValidateEnvelope(ComponentBridgeReadRequest request)
    {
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
        return (kind!, sessionId!, id!);
    }

    private async Task<string> ResolveCapabilityPathAsync(string selected, bool isPage, string? vault, CancellationToken ct)
    {
        if (ReferenceAdapter.IsPublicId(selected))
        {
            var sources = await vaults.IdentitySourcesAsync(vault, ct);
            var match = sources.FirstOrDefault(item => !item.Folder && item.PublicId == selected);
            if (match is null)
            {
                throw new VaultException("No file in this vault has that bridge capability reference.");
            }
            return match.Path;
        }
        return isPage ? VaultService.NotePath(selected) : VaultService.Normalize(selected);
    }

    private static void ValidatePayload(JsonElement value, int depth)
    {
        if (depth > 5) throw new VaultException("Invalid component bridge payload.");
        switch (value.ValueKind)
        {
            case JsonValueKind.Null:
            case JsonValueKind.True:
            case JsonValueKind.False:
                return;
            case JsonValueKind.Number:
                if (!value.TryGetDouble(out var number) || !double.IsFinite(number)) throw new VaultException("Invalid component bridge payload.");
                return;
            case JsonValueKind.String:
                if (value.GetString()!.Length > 10000) throw new VaultException("Invalid component bridge payload.");
                return;
            case JsonValueKind.Array:
                if (value.GetArrayLength() > 100) throw new VaultException("Invalid component bridge payload.");
                foreach (var item in value.EnumerateArray()) ValidatePayload(item, depth + 1);
                return;
            case JsonValueKind.Object:
                var properties = value.EnumerateObject().ToList();
                if (properties.Count > 50) throw new VaultException("Invalid component bridge payload.");
                foreach (var property in properties)
                {
                    if (property.Name.Length == 0 || property.Name.Length > 100 || PrototypeKeys.Contains(property.Name) || ForbiddenPayloadKeys.Contains(property.Name.ToLowerInvariant()))
                        throw new VaultException("Invalid component bridge payload.");
                    ValidatePayload(property.Value, depth + 1);
                }
                return;
            default:
                throw new VaultException("Invalid component bridge payload.");
        }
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
