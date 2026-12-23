using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Infrastructure.Sms;

public sealed record WalletSmsSyncOutcome(
    string TransactionId,
    string Status,
    string Action,
    string ErrorCode,
    string Detail,
    string? WalletRecordId,
    string? Marker);

public sealed record WalletSmsAutoSyncOutcome(
    string Vault,
    int Attempted,
    int Synced,
    int Uncertain,
    int Review,
    IReadOnlyList<WalletSmsSyncOutcome> Results,
    bool AutoSyncEnabled = true,
    bool ReviewFirst = true);

/// <summary>
/// Posts one reviewed Wallet SMS transaction to Wallet by BudgetBakers through the
/// generic connector framework. Safety contract: the reconciliation marker is
/// persisted on the row before any Wallet call, every sync reconciles by marker
/// before posting, unresolved account routes stay in Review with a reason, and
/// the raw SMS body is deleted only once Wallet confirms the record. The service
/// only ever talks to <see cref="ConnectorService"/> invoke actions
/// (find-by-marker / create-record / create-transfer), so the per-user Wallet
/// grants for those actions are still enforced on every call.
/// </summary>
public sealed class WalletSmsSyncService(VaultService vaults, ConnectorService connectors, VaultAccessContext access)
{
    public const int AutoSyncCap = 50;
    private const int MaxAttempts = 4;

    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    public async Task<WalletSmsSyncOutcome> SyncTransactionAsync(string transactionId, string? vaultName, CancellationToken ct)
    {
        _ = Subject;
        access.RequireScope("vault:write");
        var vault = string.IsNullOrWhiteSpace(vaultName) ? SmsIngestService.DefaultVault : vaultName.Trim();
        var id = (transactionId ?? "").Trim();
        if (id.Length == 0) throw new VaultException("transactionId is required.");

        var snapshot = await ReadRowAsync(vault, id, ct)
            ?? throw new VaultException($"No Wallet SMS transaction '{id}'.");
        var status = Text(snapshot, "status") ?? "Review";
        if (status == "Synced")
            return new WalletSmsSyncOutcome(id, "Synced", "", "", "Already synced to Wallet.",
                Text(snapshot, "walletrecordid"), Text(snapshot, "syncmarker"));
        if (status is "Ignored" or "Linked")
            return new WalletSmsSyncOutcome(id, status, "", "not_syncable",
                $"A transaction in status {status} is not synced.", Text(snapshot, "walletrecordid"), Text(snapshot, "syncmarker"));

        var kind = (Text(snapshot, "kind") ?? "").Trim().ToLowerInvariant();
        var amount = Long(snapshot, "amountminor");
        if (amount is null or <= 0 || kind.Length == 0 || kind == "unknown")
        {
            await MutateAsync(vault, id, v =>
            {
                v["status"] = "Review";
                AppendReason(v, "sync_blocked:amount_or_kind");
            }, ct);
            return new WalletSmsSyncOutcome(id, "Review", "", "sync_blocked",
                "Give the transaction a positive amount and a concrete type (expense, income, transfer or repayment), then sync again.",
                Text(snapshot, "walletrecordid"), Text(snapshot, "syncmarker"));
        }

        var marker = Text(snapshot, "syncmarker");
        if (string.IsNullOrWhiteSpace(marker))
        {
            marker = $"wallet-sms-sync:{Guid.NewGuid():D}";
            var toPersist = marker;
            await MutateAsync(vault, id, v =>
            {
                v["syncmarker"] = toPersist;
                v["status"] = "Sending";
                AppendReason(v, "sync_started");
            }, ct);
        }

        // Reconcile first: if Wallet already holds this marker, never post again.
        ConnectorInvokeResult? found;
        try
        {
            found = await connectors.InvokeAsync(ConnectorService.WalletBudgetbakers, "find-by-marker",
                new JsonObject { ["marker"] = marker }, ct);
        }
        catch (VaultException ex)
        {
            await MarkBlockedAsync(vault, id, "sync_blocked:wallet_not_connected", ct);
            return new WalletSmsSyncOutcome(id, "Review", "", "wallet_not_connected", ex.Message, null, marker);
        }
        if (!found.Ok)
        {
            await MutateAsync(vault, id, v =>
            {
                v["status"] = "Uncertain";
                AppendReason(v, $"reconcile_failed:{found.ErrorCode}");
            }, ct);
            return new WalletSmsSyncOutcome(id, "Uncertain", "", found.ErrorCode,
                $"Could not check Wallet for this marker before posting: {found.Detail}", null, marker);
        }
        if (Bool(found.Data?["found"]))
        {
            var existingId = FirstRecordId(found.Data);
            await MutateAsync(vault, id, v =>
            {
                v["status"] = "Synced";
                if (!string.IsNullOrWhiteSpace(existingId)) v["walletrecordid"] = existingId;
                v["rawbody"] = null;
                AppendReason(v, "reconciled:sync-sms-transaction");
            }, ct);
            return new WalletSmsSyncOutcome(id, "Synced", "", "", "Wallet already holds this record; marked Synced without posting again.", existingId, marker);
        }

        // Resolve the Wallet route from the saved transaction + mappings. Nothing
        // unresolved is guessed: the row stays in Review with a sync_blocked reason.
        var mappings = await LoadMappingsAsync(vault, ct);
        var categories = await LoadCategoriesAsync(vault, ct);
        var route = ResolveRoute(snapshot, kind, amount.Value, mappings, categories, marker);
        if (route.BlockedReason is not null)
        {
            await MarkBlockedAsync(vault, id, $"sync_blocked:{route.BlockedReason}", ct);
            return new WalletSmsSyncOutcome(id, "Review", route.Action, "sync_blocked", route.BlockedDetail ?? "This transaction cannot be synced yet.", null, marker);
        }

        ConnectorInvokeResult result;
        try
        {
            result = await connectors.InvokeAsync(ConnectorService.WalletBudgetbakers, route.Action, route.Payload, ct);
        }
        catch (VaultException ex)
        {
            await MarkBlockedAsync(vault, id, "sync_blocked:wallet_not_connected", ct);
            return new WalletSmsSyncOutcome(id, "Review", route.Action, "wallet_not_connected", ex.Message, null, marker);
        }

        if (result.Ok)
        {
            var walletRecordId = Text(result.Data, "walletRecordId");
            await MutateAsync(vault, id, v =>
            {
                v["status"] = "Synced";
                if (!string.IsNullOrWhiteSpace(walletRecordId)) v["walletrecordid"] = walletRecordId;
                v["rawbody"] = null;
                AppendReason(v, $"synced:{route.Action}");
            }, ct);
            return new WalletSmsSyncOutcome(id, "Synced", route.Action, "", "Synced to Wallet.", walletRecordId, marker);
        }

        // Definitive rejections (no grant, bad token, invalid fields) stay in Review.
        // Throttling, conflicts and unconfirmed answers could mean Wallet did write,
        // so they become Uncertain and the next sync reconciles by marker first.
        var newStatus = result.ErrorCode switch
        {
            "authorization_required" or "auth_error" or "invalid_request" or "wallet_rejected" => "Review",
            _ => "Uncertain",
        };
        var errorCode = result.ErrorCode;
        await MutateAsync(vault, id, v =>
        {
            v["status"] = newStatus;
            AppendReason(v, $"sync_failed:{errorCode}");
        }, ct);
        return new WalletSmsSyncOutcome(id, newStatus, route.Action, result.ErrorCode, result.Detail, null, marker);
    }

    /// <summary>Auto-sync only grounded expenses with a confirmed account mapping.
    /// Transfers, repayments, income and anything uncertain always wait in Review
    /// for a human. Capped so one sweep cannot monopolise Wallet's write spacing.</summary>
    public async Task<WalletSmsAutoSyncOutcome> AutoSyncAsync(string? vaultName, int maxItems = AutoSyncCap, CancellationToken ct = default)
    {
        _ = Subject;
        access.RequireScope("vault:write");
        var vault = string.IsNullOrWhiteSpace(vaultName) ? SmsIngestService.DefaultVault : vaultName.Trim();
        var cap = Math.Clamp(maxItems <= 0 ? AutoSyncCap : maxItems, 1, 500);

        var settings = await WalletSmsSchema.LoadSettingsAsync(vaults, vault, ct);
        if (!settings.AutoSync)
            return new WalletSmsAutoSyncOutcome(vault, 0, 0, 0, 0, [],
                AutoSyncEnabled: false, ReviewFirst: settings.ReviewFirst);

        var mappings = await LoadMappingsAsync(vault, ct);
        var file = await vaults.ReadAsync(vault, SmsIngestService.TransactionsPath, ct);
        var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
        var eligible = new List<string>();
        foreach (var row in database["rows"]?.AsArray() ?? [])
        {
            var values = row?["values"]?.AsObject();
            var rowId = row?["id"]?.GetValue<string>();
            if (values is null || string.IsNullOrWhiteSpace(rowId)) continue;
            if (Text(values, "status") is not ("Review" or "Queued")) continue;
            if (!string.Equals(Text(values, "kind"), "expense", StringComparison.OrdinalIgnoreCase)) continue;
            if (Long(values, "amountminor") is not > 0) continue;
            var accountKey = Text(values, "accountkey");
            var mapped = !string.IsNullOrWhiteSpace(accountKey) && ResolveAccount(mappings, accountKey) is not null;
            if (!mapped && string.IsNullOrWhiteSpace(Text(values, "walletaccount"))) continue;
            eligible.Add(rowId);
            if (eligible.Count >= cap) break;
        }

        var results = new List<WalletSmsSyncOutcome>();
        foreach (var rowId in eligible)
            results.Add(await SyncTransactionAsync(rowId, vault, ct));
        return new WalletSmsAutoSyncOutcome(
            vault,
            results.Count,
            results.Count(r => r.Status == "Synced"),
            results.Count(r => r.Status == "Uncertain"),
            results.Count(r => r.Status == "Review"),
            results,
            AutoSyncEnabled: settings.AutoSync,
            ReviewFirst: settings.ReviewFirst);
    }

    private sealed record Route(string Action, JsonObject? Payload, string? BlockedReason, string? BlockedDetail);

    private static Route ResolveRoute(
        JsonObject values,
        string kind,
        long amountMinor,
        IReadOnlyList<(string SourceKey, string AccountId)> mappings,
        IReadOnlyList<(string MerchantKey, string CategoryId)> categories,
        string marker)
    {
        var merchant = Text(values, "merchant");
        var title = !string.IsNullOrWhiteSpace(merchant) ? merchant! : Text(values, "name") ?? "Wallet SMS";
        var currency = Text(values, "currency");
        if (string.IsNullOrWhiteSpace(currency)) currency = "INR";
        var recordDate = Text(values, "transactiondate") ?? Text(values, "receivedat");
        var accountKey = Text(values, "accountkey");
        var primary = string.IsNullOrWhiteSpace(accountKey) ? null : ResolveAccount(mappings, accountKey);
        var manual = Text(values, "walletaccount");
        if (string.IsNullOrWhiteSpace(manual)) manual = null;
        var counterparty = string.IsNullOrWhiteSpace(merchant)
            ? null
            : ResolveAccount(mappings, "PAYEE:" + NormalizeMerchant(merchant));

        JsonObject PayloadBase() => new()
        {
            ["currencyCode"] = currency!,
            ["title"] = title,
            ["marker"] = marker,
        };

        if (kind is "expense" or "income")
        {
            var accountId = primary ?? manual;
            if (string.IsNullOrWhiteSpace(accountId))
                return new Route("create-record", null, "missing_account_mapping",
                    "Map this bank account key to a Wallet account in Account mappings (or set the Wallet account on the transaction), then sync again.");
            var categoryId = string.IsNullOrWhiteSpace(merchant) ? null : ResolveCategory(categories, merchant!);
            if (string.IsNullOrWhiteSpace(categoryId))
            {
                var manualCategory = Text(values, "category");
                categoryId = string.IsNullOrWhiteSpace(manualCategory) ? null : manualCategory;
            }
            var payload = PayloadBase();
            payload["accountId"] = accountId;
            payload["amountMinor"] = kind == "income" ? amountMinor : -amountMinor;
            payload["counterParty"] = title;
            if (!string.IsNullOrWhiteSpace(categoryId)) payload["categoryId"] = categoryId!;
            if (!string.IsNullOrWhiteSpace(recordDate)) payload["recordDate"] = recordDate!;
            return new Route("create-record", payload, null, null);
        }

        if (kind is "transfer" or "repayment")
        {
            var reasons = Text(values, "reasons") ?? "";
            string? source;
            string? destination;
            if (kind == "repayment" && reasons.Contains("rule:idfc-repayment", StringComparison.OrdinalIgnoreCase))
            {
                // The card itself is the parsed account key; the paying account is the
                // manually set Wallet account (or a PAYEE: mapping for the repayment).
                destination = primary;
                source = manual ?? counterparty;
            }
            else if (kind == "repayment")
            {
                source = primary ?? manual;
                destination = IssuerCardAccount(merchant, mappings)
                    ?? counterparty
                    ?? (manual is not null && manual != source ? manual : null);
            }
            else
            {
                source = primary ?? manual;
                destination = (manual is not null && manual != source ? manual : null) ?? counterparty;
            }
            if (string.IsNullOrWhiteSpace(source) || string.IsNullOrWhiteSpace(destination)
                || string.Equals(source, destination, StringComparison.Ordinal))
                return new Route("create-transfer", null, "transfer_route_unresolved",
                    "Set the Wallet account on this transaction (and any PAYEE: mapping) so both sides of the transfer are known, then sync again.");
            var payload = PayloadBase();
            payload["accountId"] = source!;
            payload["destinationAccountId"] = destination!;
            payload["amountMinor"] = amountMinor;
            if (!string.IsNullOrWhiteSpace(recordDate)) payload["recordDate"] = recordDate!;
            return new Route("create-transfer", payload, null, null);
        }

        return new Route("", null, "unknown_kind",
            "This transaction type is not syncable yet. Set it to expense, income, transfer or repayment in Review, then sync again.");
    }

    private static string? ResolveAccount(IReadOnlyList<(string SourceKey, string AccountId)> mappings, string key)
    {
        foreach (var (sourceKey, accountId) in mappings)
            if (!string.IsNullOrWhiteSpace(accountId)
                && string.Equals(sourceKey?.Trim(), key.Trim(), StringComparison.OrdinalIgnoreCase))
                return accountId.Trim();
        return null;
    }

    private static string? ResolveCategory(IReadOnlyList<(string MerchantKey, string CategoryId)> categories, string merchant)
    {
        var wanted = NormalizeMerchant(merchant);
        foreach (var (merchantKey, categoryId) in categories)
            if (!string.IsNullOrWhiteSpace(categoryId)
                && string.Equals(NormalizeMerchant(merchantKey ?? ""), wanted, StringComparison.Ordinal))
                return categoryId.Trim();
        return null;
    }

    private static string? IssuerCardAccount(string? merchant, IReadOnlyList<(string SourceKey, string AccountId)> mappings)
    {
        if (string.IsNullOrWhiteSpace(merchant)) return null;
        var match = Regex.Match(merchant.ToUpperInvariant(), "^([A-Z0-9]+)(?: FIRST)?(?: BANK)? CREDIT CA");
        if (!match.Success) return null;
        var prefix = match.Groups[1].Value + ":CARD:";
        var found = mappings
            .Where(m => (m.SourceKey ?? "").StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
                && !string.IsNullOrWhiteSpace(m.AccountId))
            .Select(m => m.AccountId.Trim())
            .Distinct(StringComparer.Ordinal)
            .ToList();
        return found.Count == 1 ? found[0] : null;
    }

    private static string NormalizeMerchant(string value) =>
        Regex.Replace(value.Trim(), @"\s+", " ").ToLowerInvariant();

    private async Task<IReadOnlyList<(string SourceKey, string AccountId)>> LoadMappingsAsync(string vault, CancellationToken ct)
    {
        var rows = await LoadRowsAsync(vault, "Wallet SMS/AccountMappings.database.json", ct);
        var result = new List<(string, string)>();
        foreach (var values in rows)
        {
            var key = Text(values, "sourcekey");
            var accountId = Text(values, "walletaccountid");
            if (!string.IsNullOrWhiteSpace(key) && !string.IsNullOrWhiteSpace(accountId))
                result.Add((key!, accountId!));
        }
        return result;
    }

    private async Task<IReadOnlyList<(string MerchantKey, string CategoryId)>> LoadCategoriesAsync(string vault, CancellationToken ct)
    {
        var rows = await LoadRowsAsync(vault, "Wallet SMS/MerchantCategories.database.json", ct);
        var result = new List<(string, string)>();
        foreach (var values in rows)
        {
            var key = Text(values, "merchantkey");
            var categoryId = Text(values, "categoryid");
            if (!string.IsNullOrWhiteSpace(key) && !string.IsNullOrWhiteSpace(categoryId))
                result.Add((key!, categoryId!));
        }
        return result;
    }

    private async Task<IReadOnlyList<JsonObject>> LoadRowsAsync(string vault, string path, CancellationToken ct)
    {
        try
        {
            var file = await vaults.ReadAsync(vault, path, ct);
            var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
            var rows = new List<JsonObject>();
            foreach (var row in database["rows"]?.AsArray() ?? [])
                if (row?["values"]?.AsObject() is { } values) rows.Add(values);
            return rows;
        }
        catch (VaultException)
        {
            return [];
        }
    }

    private async Task<JsonObject?> ReadRowAsync(string vault, string id, CancellationToken ct)
    {
        var file = await vaults.ReadAsync(vault, SmsIngestService.TransactionsPath, ct);
        var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
        foreach (var row in database["rows"]?.AsArray() ?? [])
        {
            if (row?["id"]?.GetValue<string>() == id)
                return row?["values"]?.AsObject();
        }
        return null;
    }

    private async Task MarkBlockedAsync(string vault, string id, string reason, CancellationToken ct) =>
        await MutateAsync(vault, id, v =>
        {
            v["status"] = "Review";
            AppendReason(v, reason);
        }, ct);

    private async Task MutateAsync(string vault, string id, Action<JsonObject> mutate, CancellationToken ct)
    {
        for (var attempt = 0; attempt < MaxAttempts; attempt++)
        {
            var file = await vaults.ReadAsync(vault, SmsIngestService.TransactionsPath, ct);
            var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
            JsonObject? values = null;
            foreach (var row in database["rows"]?.AsArray() ?? [])
            {
                if (row?["id"]?.GetValue<string>() == id)
                {
                    values = row?["values"]?.AsObject();
                    break;
                }
            }
            if (values is null) throw new VaultException($"No Wallet SMS transaction '{id}'.");
            mutate(values);
            try
            {
                await vaults.WriteTextAsync(vault, SmsIngestService.TransactionsPath, database.ToJsonString(), null, file.Revision, false, ct);
                return;
            }
            catch (VaultConflictException) when (attempt < MaxAttempts - 1) { /* re-read and retry */ }
        }
        throw new VaultException("The Wallet SMS Transactions database kept changing; retry the sync.");
    }

    private static void AppendReason(JsonObject values, string token)
    {
        var current = Text(values, "reasons") ?? "";
        var parts = current.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
        if (!parts.Contains(token, StringComparer.Ordinal)) parts.Add(token);
        values["reasons"] = string.Join(";", parts);
    }

    private static string? Text(JsonObject? values, string key)
    {
        var node = values?[key];
        if (node is null) return null;
        if (node is JsonValue value)
        {
            if (value.TryGetValue<string>(out var text)) return text;
            if (value.TryGetValue<long>(out var number)) return number.ToString(System.Globalization.CultureInfo.InvariantCulture);
        }
        return node.GetValueKind() == System.Text.Json.JsonValueKind.String ? node.GetValue<string>() : null;
    }

    private static long? Long(JsonObject? values, string key)
    {
        var node = values?[key];
        if (node is JsonValue value)
        {
            if (value.TryGetValue<long>(out var number)) return number;
            if (value.TryGetValue<double>(out var dbl)) return (long)dbl;
            if (value.TryGetValue<string>(out var text) && long.TryParse(text, out var parsed)) return parsed;
        }
        return null;
    }

    private static bool Bool(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<bool>(out var flag) && flag;

    private static string? FirstRecordId(JsonObject? data)
    {
        if (data?["records"] is JsonArray records)
        {
            foreach (var record in records)
                if (record is JsonObject obj && obj["id"]?.GetValue<string>() is { Length: > 0 } recordId)
                    return recordId;
        }
        return null;
    }
}
