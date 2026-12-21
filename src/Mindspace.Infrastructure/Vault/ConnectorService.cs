using System.Collections.Concurrent;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Connectors;
using Mindspace.Infrastructure.Sms;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed record ConnectorCapability(string Id, string Kind, string Effect, bool RequiresAuthorization);
public sealed record ConnectorStatus(
    string Connector,
    string Label,
    bool Configured,
    string Delivery,
    int Version,
    IReadOnlyList<ConnectorCapability> Capabilities,
    IReadOnlyList<ConnectorCapability> Triggers,
    IReadOnlyList<string> GrantedActions,
    int RateLimitPerMinute);
public sealed record ConnectorResult(
    bool Ok,
    string Connector,
    int SecretLength,
    string Detail,
    string Action,
    string Effect,
    string ErrorCode);

/// <summary>Generic invoke outcome for any granted connector. Data carries only
/// connector payload data (ids, counts, projected records) — never a secret.</summary>
public sealed record ConnectorInvokeResult(
    bool Ok,
    string Connector,
    string Action,
    string Effect,
    string ErrorCode,
    string Detail,
    JsonObject? Data);

/// <summary>
/// Versioned connector contracts with per-user encrypted credentials. Two
/// adapters share one framework: the local mock (sends nothing anywhere) and
/// Wallet by BudgetBakers (a real external connector). Capability handlers for
/// the mock receive only the secret's length; for real connectors the decrypted
/// secret is used in-process only, to authenticate the outbound call, and is
/// never returned, logged, or stored outside the encrypted credential row.
/// External-effect actions require an explicit per-user grant before they run.
/// The generic <see cref="InvokeAsync(string, string?, JsonObject?, CancellationToken)"/>
/// works for any registered connector, so app actions and MCP tools stay generic.
/// </summary>
public sealed class ConnectorService(
    AppDbContext db,
    VaultAccessContext access,
    IDataProtectionProvider protection,
    WalletBudgetbakersClient? wallet = null,
    IServiceProvider? services = null)
{
    public const string Mock = "mock";
    public const string WalletBudgetbakers = "wallet-budgetbakers";
    public const int MockContractVersion = 1;
    public const int WalletContractVersion = 1;
    public const int RateLimitPerMinute = 30;
    private static readonly TimeSpan RateWindow = TimeSpan.FromMinutes(1);
    private static readonly ConcurrentDictionary<string, (int Count, DateTimeOffset WindowStart)> RateCounters = new();

    public static readonly IReadOnlyList<ConnectorCapability> MockCapabilities =
    [
        new("health", "read", "local", false),
        new("count-secret", "action", "local", false),
        new("send-test", "action", "external", true),
    ];

    public static readonly IReadOnlyList<ConnectorCapability> WalletCapabilities =
    [
        new("health", "read", "local", false),
        new("list-accounts", "read", "external", false),
        new("list-categories", "read", "external", false),
        new("find-by-marker", "read", "external", false),
        new("create-record", "action", "external", true),
        new("create-transfer", "action", "external", true),
        // Composite: delegates to create-record/create-transfer, whose per-user
        // grants are still enforced inside those invokes. The Setup screen tells
        // the owner to grant those, so this capability needs no separate grant.
        new("sync-sms-transaction", "action", "external", false),
        // Composite like sync: learns into the vault only; no Wallet call, no grant needed.
        new("learn-sms-transaction", "action", "external", false),
    ];

    private readonly WalletBudgetbakersClient walletClient = wallet
        ?? new WalletBudgetbakersClient(new HttpClient { BaseAddress = new Uri(WalletBudgetbakersClient.DefaultBaseAddress) });

    private IDataProtector Protector => protection.CreateProtector("mindspace-connector-v1");
    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    private static string Normalize(string? connector)
    {
        var id = (connector ?? "").Trim().ToLowerInvariant();
        return id switch
        {
            Mock => Mock,
            WalletBudgetbakers => WalletBudgetbakers,
            _ => throw new VaultException($"Unknown connector '{connector}'. Available connectors: mock, wallet-budgetbakers."),
        };
    }

    private static IReadOnlyList<ConnectorCapability> CapabilitiesFor(string connector) =>
        connector == WalletBudgetbakers ? WalletCapabilities : MockCapabilities;

    private static string DefaultAction(string connector) => connector == WalletBudgetbakers ? "health" : "count-secret";

    private static ConnectorCapability Capability(string connector, string? action)
    {
        var id = string.IsNullOrWhiteSpace(action) ? DefaultAction(connector) : action.Trim();
        return CapabilitiesFor(connector).SingleOrDefault(item => item.Id == id)
            ?? throw new VaultException($"Unknown {connector} connector action '{id}'.");
    }

    public async Task<IReadOnlyList<ConnectorStatus>> ListAsync(CancellationToken ct)
    {
        var subject = Subject;
        var rows = await db.ConnectorCredentials.AsNoTracking()
            .Where(item => item.Subject == subject)
            .Select(item => item.Connector)
            .ToListAsync(ct);
        var grants = await db.ConnectorGrants.AsNoTracking()
            .Where(item => item.Subject == subject)
            .ToListAsync(ct);
        ConnectorStatus Status(string connector, string label, string delivery, int version, IReadOnlyList<ConnectorCapability> capabilities) =>
            new(connector, label, rows.Contains(connector), delivery, version, capabilities, [],
                grants.Where(g => g.Connector == connector).Select(g => g.Action).ToList(), RateLimitPerMinute);
        return
        [
            Status(Mock, "Mock connector", "local", MockContractVersion, MockCapabilities),
            Status(WalletBudgetbakers, "Wallet by BudgetBakers", "external", WalletContractVersion, WalletCapabilities),
        ];
    }

    public async Task SaveAsync(string connector, string secret, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        var id = Normalize(connector);
        var cap = id == WalletBudgetbakers ? 1000 : 200;
        if (string.IsNullOrWhiteSpace(secret) || secret.Length > cap) throw new VaultException($"Use a secret of 1 to {cap} characters.");
        var row = await db.ConnectorCredentials.SingleOrDefaultAsync(item => item.Subject == subject && item.Connector == id, ct);
        if (row is null)
        {
            row = new ConnectorCredential { Subject = subject, Connector = id };
            db.ConnectorCredentials.Add(row);
        }
        row.Ciphertext = Protector.Protect(secret);
        row.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
    }

    public async Task DisconnectAsync(string connector, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        var id = Normalize(connector);
        await db.ConnectorCredentials.Where(item => item.Subject == subject && item.Connector == id).ExecuteDeleteAsync(ct);
        // Disconnecting also revokes every action authorization for this connector.
        await db.ConnectorGrants.Where(item => item.Subject == subject && item.Connector == id).ExecuteDeleteAsync(ct);
        foreach (var key in RateCounters.Keys.Where(key => key.StartsWith(subject + "|" + id + "|", StringComparison.Ordinal)).ToList())
            RateCounters.TryRemove(key, out _);
    }

    public async Task GrantAsync(string connector, string action, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        var id = Normalize(connector);
        var capability = Capability(id, action);
        if (!capability.RequiresAuthorization)
            throw new VaultException($"The '{capability.Id}' action needs no authorization.");
        var existing = await db.ConnectorGrants.SingleOrDefaultAsync(item => item.Subject == subject && item.Connector == id && item.Action == capability.Id, ct);
        if (existing is null)
        {
            db.ConnectorGrants.Add(new ConnectorGrant { Subject = subject, Connector = id, Action = capability.Id });
            await db.SaveChangesAsync(ct);
        }
    }

    public async Task RevokeAsync(string connector, string action, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        var id = Normalize(connector);
        var capability = Capability(id, action);
        await db.ConnectorGrants.Where(item => item.Subject == subject && item.Connector == id && item.Action == capability.Id).ExecuteDeleteAsync(ct);
    }

    private static bool TryTakeRateSlot(string subject, string connector, string action, out int retryAfterSeconds)
    {
        var key = $"{subject}|{connector}|{action}";
        var now = DateTimeOffset.UtcNow;
        var entry = RateCounters.AddOrUpdate(
            key,
            _ => (1, now),
            (_, current) => current.WindowStart + RateWindow <= now ? (1, now) : (current.Count + 1, current.WindowStart));
        if (entry.Count > RateLimitPerMinute)
        {
            retryAfterSeconds = Math.Max(1, (int)Math.Ceiling((entry.WindowStart + RateWindow - now).TotalSeconds));
            return false;
        }
        retryAfterSeconds = 0;
        return true;
    }

    /// <summary>Compatibility entry point (mock-oriented result shape). Delegates to the generic invoke.</summary>
    public async Task<ConnectorResult> InvokeAsync(string connector, CancellationToken ct, string? action = null)
    {
        var (result, secretLength) = await InvokeCoreAsync(connector, action, null, ct);
        return new ConnectorResult(result.Ok, result.Connector, secretLength, result.Detail, result.Action, result.Effect, result.ErrorCode);
    }

    /// <summary>Generic invoke for any registered connector. Payload is a JSON object
    /// whose fields depend on the action; results never contain the stored secret.</summary>
    public async Task<ConnectorInvokeResult> InvokeAsync(string connector, string? action, JsonObject? payload, CancellationToken ct)
    {
        var (result, _) = await InvokeCoreAsync(connector, action, payload, ct);
        return result;
    }

    private async Task<(ConnectorInvokeResult Result, int SecretLength)> InvokeCoreAsync(string connector, string? action, JsonObject? payload, CancellationToken ct)
    {
        var subject = Subject;
        var id = Normalize(connector);
        var capability = Capability(id, action);
        if (!TryTakeRateSlot(subject, id, capability.Id, out var retryAfterSeconds))
            return (new ConnectorInvokeResult(false, id, capability.Id, capability.Effect, "rate_limited",
                $"Too many {id} connector calls. Try again in {retryAfterSeconds} seconds.", null), 0);
        var row = await db.ConnectorCredentials.AsNoTracking().SingleOrDefaultAsync(item => item.Subject == subject && item.Connector == id, ct)
            ?? throw new VaultException(id == Mock ? "Connect the mock connector first." : "Connect the wallet-budgetbakers connector first.");
        if (capability.RequiresAuthorization)
        {
            var granted = await db.ConnectorGrants.AsNoTracking()
                .AnyAsync(item => item.Subject == subject && item.Connector == id && item.Action == capability.Id, ct);
            if (!granted)
                return (new ConnectorInvokeResult(false, id, capability.Id, capability.Effect, "authorization_required",
                    id == Mock
                        ? "This mock action has an external effect, so it needs your explicit authorization first. Grant it in Connectors, then try again."
                        : "This Wallet action needs your explicit authorization first. Grant it in Connectors, then try again.",
                    null), 0);
        }
        string secret;
        try { secret = Protector.Unprotect(row.Ciphertext); }
        catch (Exception ex) when (ex is System.Security.Cryptography.CryptographicException or FormatException)
        { throw new VaultException("The stored credential could not be read. Connect it again."); }

        if (id == Mock)
        {
            // Only the length crosses into capability handling; the secret itself never leaves this method.
            var detail = capability.Id switch
            {
                "health" => "The mock connector is reachable locally. Nothing was sent anywhere.",
                "send-test" => "Mock send-test recorded locally after your authorization. Nothing was sent outside this server.",
                _ => "The mock connector counted the secret and did not send it.",
            };
            return (new ConnectorInvokeResult(true, id, capability.Id, capability.Effect, "", detail, null), secret.Length);
        }

        var walletResult = await InvokeWalletAsync(capability.Id, secret, payload, ct);
        return (new ConnectorInvokeResult(walletResult.Ok, id, capability.Id, capability.Effect, walletResult.ErrorCode, walletResult.Detail, walletResult.Data), secret.Length);
    }

    private async Task<WalletCallResult> InvokeWalletAsync(string action, string secret, JsonObject? payload, CancellationToken ct)
    {
        switch (action)
        {
            case "health":
                return new WalletCallResult(true, "", "Wallet by BudgetBakers credential is stored. No Wallet call was made for this health check.",
                    new JsonObject { ["configured"] = true });
            case "list-accounts":
                return await walletClient.ListAccountsAsync(secret, ct);
            case "list-categories":
                return await walletClient.ListCategoriesAsync(secret, ct);
            case "find-by-marker":
            {
                var marker = PayloadString(payload, "marker");
                return string.IsNullOrWhiteSpace(marker)
                    ? Invalid("find-by-marker needs a marker such as wallet-sms-sync:<uuid>.")
                    : await walletClient.FindByMarkerAsync(secret, marker.Trim(), ct);
            }
            case "create-record":
            {
                var accountId = PayloadString(payload, "accountId");
                var amountMinor = PayloadLong(payload, "amountMinor");
                var currency = PayloadString(payload, "currencyCode") ?? "INR";
                var marker = PayloadString(payload, "marker");
                if (string.IsNullOrWhiteSpace(accountId) || amountMinor is null || string.IsNullOrWhiteSpace(marker))
                    return Invalid("create-record needs accountId, amountMinor (signed minor units) and marker.");
                return await walletClient.CreateRecordAsync(secret, new WalletCreateRequest(
                    accountId.Trim(), amountMinor.Value, currency.Trim(),
                    PayloadString(payload, "categoryId"), PayloadString(payload, "counterParty"),
                    PayloadString(payload, "title") ?? PayloadString(payload, "noteTitle"),
                    marker.Trim(), PayloadDate(payload, "recordDate")), ct);
            }
            case "create-transfer":
            {
                var source = PayloadString(payload, "accountId") ?? PayloadString(payload, "sourceAccountId");
                var destination = PayloadString(payload, "destinationAccountId") ?? PayloadString(payload, "toAccountId");
                var amountMinor = PayloadLong(payload, "amountMinor");
                var currency = PayloadString(payload, "currencyCode") ?? "INR";
                var marker = PayloadString(payload, "marker");
                if (string.IsNullOrWhiteSpace(source) || string.IsNullOrWhiteSpace(destination) || amountMinor is null || string.IsNullOrWhiteSpace(marker))
                    return Invalid("create-transfer needs accountId (source), destinationAccountId, amountMinor and marker.");
                return await walletClient.CreateTransferAsync(secret, new WalletTransferRequest(
                    source.Trim(), destination.Trim(), Math.Abs(amountMinor.Value), currency.Trim(),
                    PayloadString(payload, "title") ?? PayloadString(payload, "noteTitle"),
                    marker.Trim(), PayloadDate(payload, "recordDate")), ct);
            }
            case "sync-sms-transaction":
            {
                var transactionId = PayloadString(payload, "transactionId") ?? PayloadString(payload, "id");
                if (string.IsNullOrWhiteSpace(transactionId))
                    return Invalid("sync-sms-transaction needs transactionId.");
                var sync = services?.GetService<WalletSmsSyncService>();
                if (sync is null)
                    return Invalid("Wallet SMS sync is unavailable on this server (the sync service is not registered).");
                var outcome = await sync.SyncTransactionAsync(transactionId.Trim(), PayloadString(payload, "vault"), ct);
                var data = new JsonObject
                {
                    ["transactionId"] = outcome.TransactionId,
                    ["status"] = outcome.Status,
                    ["walletRecordId"] = outcome.WalletRecordId,
                    ["marker"] = outcome.Marker,
                };
                return new WalletCallResult(outcome.Status == "Synced",
                    outcome.Status == "Synced" ? "" : string.IsNullOrWhiteSpace(outcome.ErrorCode) ? "sync_blocked" : outcome.ErrorCode,
                    outcome.Detail, data);
            }
            case "learn-sms-transaction":
            {
                var transactionId = PayloadString(payload, "transactionId") ?? PayloadString(payload, "id");
                if (string.IsNullOrWhiteSpace(transactionId))
                    return Invalid("learn-sms-transaction needs transactionId.");
                var learn = services?.GetService<WalletSmsLearningService>();
                if (learn is null)
                    return Invalid("Wallet SMS learning is unavailable on this server (the learning service is not registered).");
                var outcome = await learn.LearnFromTransactionAsync(transactionId.Trim(), PayloadString(payload, "vault"), ct);
                var data = new JsonObject
                {
                    ["transactionId"] = outcome.TransactionId,
                    ["templateId"] = outcome.TemplateId,
                    ["templateSkipReason"] = outcome.TemplateSkipReason,
                    ["mappingLearned"] = outcome.MappingLearned,
                    ["categoryLearned"] = outcome.CategoryLearned,
                };
                return new WalletCallResult(true, "", "Learned from this correction.", data);
            }
            default:
                return Invalid($"Unknown wallet-budgetbakers action '{action}'.");
        }
    }

    private static WalletCallResult Invalid(string detail) => new(false, "invalid_request", detail, null);

    private static string? PayloadString(JsonObject? payload, string name) =>
        payload?[name] is { } node && node.GetValueKind() == System.Text.Json.JsonValueKind.String ? node.GetValue<string>() : null;

    private static long? PayloadLong(JsonObject? payload, string name)
    {
        if (payload?[name] is not { } node) return null;
        if (node.GetValueKind() == System.Text.Json.JsonValueKind.Number && node.GetValue<long?>() is { } value) return value;
        if (node.GetValueKind() == System.Text.Json.JsonValueKind.String && long.TryParse(node.GetValue<string>(), out var parsed)) return parsed;
        return null;
    }

    private static DateTimeOffset? PayloadDate(JsonObject? payload, string name) =>
        PayloadString(payload, name) is { } text && DateTimeOffset.TryParse(text, out var value) ? value : null;
}
