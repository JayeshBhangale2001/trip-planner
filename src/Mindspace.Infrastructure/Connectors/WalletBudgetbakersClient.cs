using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Mindspace.Infrastructure.Connectors;

/// <summary>One Wallet write (expense/income record) in API terms. AmountMinor is signed:
/// negative for an expense, positive for income. Marker is the full reconciliation
/// marker (wallet-sms-sync:&lt;uuid&gt;) embedded in the record note.</summary>
public sealed record WalletCreateRequest(
    string AccountId,
    long AmountMinorSigned,
    string CurrencyCode,
    string? CategoryId,
    string? CounterParty,
    string? NoteTitle,
    string Marker,
    DateTimeOffset? RecordDate);

/// <summary>One Wallet transfer: the source record carries a negative amount plus a
/// pairingMode=new transfer to the destination; Wallet creates the mirror itself.</summary>
public sealed record WalletTransferRequest(
    string SourceAccountId,
    string DestinationAccountId,
    long AmountMinorPositive,
    string CurrencyCode,
    string? NoteTitle,
    string Marker,
    DateTimeOffset? RecordDate);

public sealed record WalletCallResult(bool Ok, string ErrorCode, string Detail, JsonObject? Data);

/// <summary>
/// Wallet by BudgetBakers REST client (rest.budgetbakers.com/wallet/v1/api/).
/// The user's API token is attached per request and is never stored by this
/// client, returned, or logged. Reads page with limit=200 following nextOffset.
/// Writes are spaced at least 20 seconds apart in-process (sustained allowance
/// is 300 requests/hour shared with other clients; spacing keeps us well under).
/// Create responses are inspected per inputIndex because HTTP 200/207 can still
/// carry per-item errors. Reconciliation searches records by the note marker.
/// </summary>
public sealed class WalletBudgetbakersClient(HttpClient http, Func<TimeSpan, CancellationToken, Task>? delay = null)
{
    public const string DefaultBaseAddress = "https://rest.budgetbakers.com/wallet/v1/api/";
    public static readonly TimeSpan WriteSpacing = TimeSpan.FromSeconds(20);

    private static readonly SemaphoreSlim WriteGate = new(1, 1);
    private static DateTimeOffset lastWriteAt = DateTimeOffset.MinValue;
    private readonly Func<TimeSpan, CancellationToken, Task> delay = delay ?? ((span, ct) => Task.Delay(span, ct));

    public Task<WalletCallResult> ListAccountsAsync(string token, CancellationToken ct) =>
        ListPagedAsync(token, "accounts", "accounts", ct);

    public Task<WalletCallResult> ListCategoriesAsync(string token, CancellationToken ct) =>
        ListPagedAsync(token, "categories", "categories", ct);

    public async Task<WalletCallResult> FindByMarkerAsync(string token, string marker, CancellationToken ct)
    {
        var query = "records?limit=200&note=" + Uri.EscapeDataString("contains." + marker);
        var (ok, error, detail, root) = await SendAsync(token, HttpMethod.Get, query, null, ct);
        if (!ok) return new WalletCallResult(false, error, detail, null);
        var items = ItemsOf(root, "records");
        var projected = new JsonArray(items.Select(ProjectRecord).ToArray());
        return new WalletCallResult(true, "", $"Found {items.Count} Wallet record(s) for marker {marker}.",
            new JsonObject { ["found"] = items.Count > 0, ["count"] = items.Count, ["records"] = projected });
    }

    public Task<WalletCallResult> CreateRecordAsync(string token, WalletCreateRequest request, CancellationToken ct)
    {
        var body = new JsonObject
        {
            ["accountId"] = request.AccountId,
            ["amount"] = new JsonObject
            {
                ["value"] = JsonValue.Create(request.AmountMinorSigned / 100m),
                ["currencyCode"] = request.CurrencyCode,
            },
            ["recordDate"] = (request.RecordDate ?? DateTimeOffset.UtcNow).ToString("O"),
            ["note"] = BuildNote(request.NoteTitle, request.Marker),
        };
        if (!string.IsNullOrWhiteSpace(request.CategoryId)) body["categoryId"] = request.CategoryId;
        if (!string.IsNullOrWhiteSpace(request.CounterParty)) body["counterParty"] = Truncate(request.CounterParty, 255);
        return CreateAsync(token, body, ct);
    }

    public Task<WalletCallResult> CreateTransferAsync(string token, WalletTransferRequest request, CancellationToken ct)
    {
        var body = new JsonObject
        {
            ["accountId"] = request.SourceAccountId,
            ["amount"] = new JsonObject
            {
                ["value"] = JsonValue.Create(-Math.Abs(request.AmountMinorPositive) / 100m),
                ["currencyCode"] = request.CurrencyCode,
            },
            ["recordDate"] = (request.RecordDate ?? DateTimeOffset.UtcNow).ToString("O"),
            ["note"] = BuildNote(request.NoteTitle, request.Marker),
            ["transfer"] = new JsonObject
            {
                ["pairingMode"] = "new",
                ["accountId"] = request.DestinationAccountId,
            },
        };
        return CreateAsync(token, body, ct);
    }

    private async Task<WalletCallResult> ListPagedAsync(string token, string path, string arrayName, CancellationToken ct)
    {
        var collected = new List<JsonNode?>();
        string? offset = null;
        for (var page = 0; page < 50; page++)
        {
            var query = "limit=200" + (offset is null ? "" : "&offset=" + Uri.EscapeDataString(offset));
            var (ok, error, detail, root) = await SendAsync(token, HttpMethod.Get, path + "?" + query, null, ct);
            if (!ok) return new WalletCallResult(false, error, detail, null);
            collected.AddRange(ItemsOf(root, arrayName));
            offset = NextOffsetOf(root);
            if (string.IsNullOrWhiteSpace(offset)) break;
        }
        var data = new JsonObject
        {
            ["count"] = collected.Count,
            [arrayName] = new JsonArray(collected.Select(node => node?.DeepClone()).ToArray()),
        };
        return new WalletCallResult(true, "", $"Read {collected.Count} {arrayName} from Wallet.", data);
    }

    private async Task<WalletCallResult> CreateAsync(string token, JsonObject body, CancellationToken ct)
    {
        await SpaceWritesAsync(ct);
        var payload = new JsonArray { body.DeepClone() };
        var (ok, error, detail, root) = await SendAsync(token, HttpMethod.Post, "records", payload, ct);
        if (!ok) return new WalletCallResult(false, error, detail, null);
        var items = ItemsOf(root, "results", "items", "data", "records");
        if (items.Count == 0 && root is JsonObject obj && (obj["id"] is not null || obj["recordId"] is not null)) items = [obj];
        var item = items.FirstOrDefault(node => node is JsonObject o && (o["inputIndex"]?.GetValue<int?>() ?? 0) == 0) as JsonObject
            ?? items.FirstOrDefault() as JsonObject;
        if (item is null)
            return new WalletCallResult(false, "unconfirmed",
                "Wallet answered without a record id, so this posting is unconfirmed. Reconcile by marker before retrying.",
                new JsonObject { ["confirmed"] = false });
        var itemError = item["error"]?.ToString() ?? item["errorMessage"]?.GetValue<string>() ?? item["message"]?.GetValue<string>();
        var recordId = item["id"]?.GetValue<string>() ?? item["recordId"]?.GetValue<string>();
        if (!string.IsNullOrWhiteSpace(itemError))
            return new WalletCallResult(false, item["errorCode"]?.GetValue<string>() ?? "wallet_rejected", itemError, null);
        if (string.IsNullOrWhiteSpace(recordId))
            return new WalletCallResult(false, "unconfirmed",
                "Wallet answered without a record id, so this posting is unconfirmed. Reconcile by marker before retrying.",
                new JsonObject { ["confirmed"] = false });
        var data = new JsonObject { ["walletRecordId"] = recordId, ["confirmed"] = true };
        if (item["createdMirrorRecordId"]?.GetValue<string>() is { } mirror) data["mirrorRecordId"] = mirror;
        return new WalletCallResult(true, "", "Wallet recorded it.", data);
    }

    private async Task SpaceWritesAsync(CancellationToken ct)
    {
        await WriteGate.WaitAsync(ct);
        try
        {
            var now = DateTimeOffset.UtcNow;
            var wait = lastWriteAt + WriteSpacing - now;
            // Stamp the write time at spacing decision so concurrent callers queue behind it.
            lastWriteAt = wait > TimeSpan.Zero ? now + wait : now;
            if (wait > TimeSpan.Zero) await delay(wait, ct);
        }
        finally { WriteGate.Release(); }
    }

    private async Task<(bool Ok, string ErrorCode, string Detail, JsonNode? Root)> SendAsync(
        string token, HttpMethod method, string relativeUrl, JsonNode? body, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, relativeUrl);
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        HttpResponseMessage response;
        try { response = await http.SendAsync(request, ct); }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return (false, "unavailable", $"Wallet could not be reached: {ex.Message}", null);
        }
        using (response)
        {
            var text = await response.Content.ReadAsStringAsync(ct);
            if (!response.IsSuccessStatusCode) return MapError(response, text);
            JsonNode? root = null;
            if (!string.IsNullOrWhiteSpace(text))
            {
                try { root = JsonNode.Parse(text); } catch (JsonException) { root = null; }
            }
            return (true, "", "", root);
        }
    }

    private static (bool Ok, string ErrorCode, string Detail, JsonNode? Root) MapError(HttpResponseMessage response, string body)
    {
        var snippet = body.Length > 300 ? body[..300] : body;
        return response.StatusCode switch
        {
            System.Net.HttpStatusCode.Unauthorized => (false, "auth_error", "Wallet rejected the stored token (401). Reconnect the connector with a fresh token.", null),
            System.Net.HttpStatusCode.Forbidden => (false, "auth_error", "Wallet refused the stored token (403); the account may lack API entitlement. Reconnect with an entitled token.", null),
            System.Net.HttpStatusCode.TooManyRequests => (false, "rate_limited", $"Wallet throttled the request (429). Retry after {RetryAfterSeconds(response)} seconds.", null),
            System.Net.HttpStatusCode.Conflict => (false, "conflict", "Wallet reported an initial-sync conflict (409). Wait for Wallet to finish syncing, then retry.", null),
            _ => (false, "http_error", $"Wallet returned HTTP {(int)response.StatusCode}: {snippet}", null),
        };
    }

    private static long RetryAfterSeconds(HttpResponseMessage response)
    {
        var delta = response.Headers.RetryAfter?.Delta;
        if (delta is { } value) return Math.Max(1, (long)Math.Ceiling(value.TotalSeconds));
        var date = response.Headers.RetryAfter?.Date;
        if (date is { } when_) return Math.Max(1, (long)Math.Ceiling((when_ - DateTimeOffset.UtcNow).TotalSeconds));
        return 60;
    }

    private static List<JsonNode?> ItemsOf(JsonNode? root, params string[] names)
    {
        if (root is JsonArray array) return array.ToList();
        if (root is JsonObject obj)
        {
            foreach (var name in names)
                if (obj[name] is JsonArray found) return found.ToList();
        }
        return [];
    }

    private static string? NextOffsetOf(JsonNode? root)
    {
        if (root is not JsonObject obj) return null;
        return obj["nextOffset"] switch
        {
            JsonValue value when value.TryGetValue<string>(out var text) => text,
            JsonValue value when value.TryGetValue<long>(out var number) => number.ToString(System.Globalization.CultureInfo.InvariantCulture),
            _ => null,
        };
    }

    private static JsonObject ProjectRecord(JsonNode? node)
    {
        var result = new JsonObject();
        if (node is not JsonObject obj) return result;
        foreach (var key in new[] { "id", "accountId", "amount", "note", "recordDate", "categoryId" })
            if (obj[key] is { } value) result[key] = value.DeepClone();
        return result;
    }

    private static string BuildNote(string? title, string marker)
    {
        var cleaned = string.IsNullOrWhiteSpace(title) ? "" : RegexTrim(title.Trim());
        var note = string.IsNullOrEmpty(cleaned) ? marker : $"{cleaned} {marker}";
        if (note.Length <= 255) return note;
        if (marker.Length >= 255) return marker[..255];
        return note[..(255 - marker.Length)].TrimEnd() + " " + marker;
    }

    private static string RegexTrim(string value) => value;
    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max];
}
