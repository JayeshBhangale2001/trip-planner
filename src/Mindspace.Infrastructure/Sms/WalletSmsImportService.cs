using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Infrastructure.Sms;

public sealed record WalletSmsImportEntryPreview(
    string EntryId,
    string Status,
    string? Kind,
    long? AmountMinor,
    string? Merchant,
    string? TransactionDate,
    string? CategoryId,
    string Outcome,
    string Reason);

public sealed record WalletSmsImportPreview(
    string Vault,
    int Total,
    int Importable,
    int AlreadyPresent,
    int SkippedOutsideWindow,
    int SkippedInvalid,
    int TemplatesSkipped,
    IReadOnlyList<WalletSmsImportEntryPreview> Entries);

public sealed record WalletSmsImportApplyOutcome(
    string Vault,
    int Created,
    int AlreadyPresent,
    int Skipped,
    int MappingsUpserted,
    int CategoriesUpserted);

/// <summary>
/// S7 one-time import from the old wallet-sms-sync app. Accepts the decrypted
/// LocalBackup snapshot JSON (entries / mappings / rules / catalog; the backup
/// file itself is passphrase-encrypted on the phone and is never decrypted
/// here). Preview applies the approved 30-day window and writes nothing;
/// apply appends Transactions rows, upserts account mappings and merchant
/// categories (categoryname resolved from the old catalog), and deduplicates
/// by deterministic row id plus (reference, amount, account) against rows
/// already present. Amounts are converted exactly - anything that would need
/// rounding or guessing is skipped with a reason. Old learned templates are
/// not converted (their spec format differs); they are counted and skipped,
/// and S5 re-learns them from corrections.
/// </summary>
public sealed class WalletSmsImportService(VaultService vaults, VaultAccessContext access, WalletSmsLearningService learning)
{
    public const int PreviewDays = 30;
    public const int MaxEntries = 5000;
    private const int MaxAttempts = 4;

    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    private sealed record PreparedEntry(
        string EntryId,
        string RowId,
        JsonObject Values,
        string Status,
        string? Reason);

    public async Task<WalletSmsImportPreview> PreviewAsync(JsonObject snapshot, string? vaultName, DateTimeOffset now, CancellationToken ct)
    {
        var vault = ResolveVault(vaultName);
        var prepared = Prepare(snapshot, now, out var total, out var templatesSkipped);
        var existing = await ExistingKeysAsync(vault, ct);
        var entries = new List<WalletSmsImportEntryPreview>();
        var importable = 0;
        var already = 0;
        var outside = 0;
        var invalid = 0;
        foreach (var item in prepared)
        {
            var (outcome, reason) = Classify(item, existing);
            if (item.Reason == "outside_window") outside++;
            else if (item.Reason.Length > 0) invalid++;
            else if (outcome == "already_present") already++;
            else importable++;
            entries.Add(new WalletSmsImportEntryPreview(
                item.EntryId,
                item.Status,
                Text(item.Values, "kind"),
                NumberValue(item.Values, "amountminor"),
                Text(item.Values, "merchant"),
                Text(item.Values, "transactiondate"),
                Text(item.Values, "category"),
                outcome,
                reason));
        }
        return new WalletSmsImportPreview(vault, total, importable, already, outside, invalid, templatesSkipped, entries);
    }

    public async Task<WalletSmsImportApplyOutcome> ApplyAsync(JsonObject snapshot, string? vaultName, DateTimeOffset now, CancellationToken ct)
    {
        var vault = ResolveVault(vaultName);
        var prepared = Prepare(snapshot, now, out _, out _);
        var existing = await ExistingKeysAsync(vault, ct);
        var toCreate = prepared.Where(item => item.Reason.Length == 0 && Classify(item, existing).Outcome == "importable").ToList();
        var already = prepared.Count(item => item.Reason.Length == 0 && Classify(item, existing).Outcome == "already_present");
        var skipped = prepared.Count - toCreate.Count - already;

        var created = 0;
        if (toCreate.Count > 0)
        {
            for (var attempt = 0; attempt < MaxAttempts; attempt++)
            {
                VaultFile file;
                try { file = await vaults.ReadAsync(vault, SmsIngestService.TransactionsPath, ct); }
                catch (VaultException)
                {
                    await vaults.OpenAsync(vault, ct);
                    await vaults.WriteTextAsync(vault, SmsIngestService.TransactionsPath, WalletSmsSchema.TransactionsDatabaseJson(), null, null, true, ct);
                    continue;
                }
                var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
                var rows = database["rows"]?.AsArray() ?? throw new VaultException("The Wallet SMS Transactions database is not readable. Re-run the Wallet SMS install.");
                var presentIds = new HashSet<string>(StringComparer.Ordinal);
                foreach (var row in rows)
                    if (row?["id"]?.GetValue<string>() is { } existingId) presentIds.Add(existingId);
                var today = now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                foreach (var item in toCreate)
                {
                    if (!presentIds.Add(item.RowId)) continue;
                    rows.Add(new JsonObject
                    {
                        ["id"] = item.RowId,
                        ["created"] = today,
                        ["updated"] = today,
                        ["values"] = item.Values.DeepClone().AsObject(),
                    });
                    created++;
                }
                try
                {
                    await vaults.WriteTextAsync(vault, SmsIngestService.TransactionsPath, database.ToJsonString(), null, file.Revision, false, ct);
                    break;
                }
                catch (VaultConflictException) when (attempt < MaxAttempts - 1)
                {
                    created = 0;
                    existing = await ExistingKeysAsync(vault, ct);
                    toCreate = prepared.Where(item2 => item2.Reason.Length == 0 && Classify(item2, existing).Outcome == "importable").ToList();
                }
            }
        }

        var mappingsUpserted = 0;
        if (snapshot["mappings"] is JsonArray mappings)
        {
            foreach (var node in mappings)
            {
                var mapping = node?.AsObject();
                var key = Text(mapping, "key")?.Trim();
                var accountId = Text(mapping, "accountId")?.Trim();
                if (string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(accountId)) continue;
                await learning.UpsertMappingAsync(vault, key!, accountId!, ct);
                mappingsUpserted++;
            }
        }

        var catalogNames = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (snapshot["catalog"] is JsonArray catalog)
        {
            foreach (var node in catalog)
            {
                var item = node?.AsObject();
                var type = Text(item, "type");
                var id = Text(item, "id")?.Trim();
                var name = Text(item, "name")?.Trim();
                if (string.Equals(type, "categories", StringComparison.OrdinalIgnoreCase)
                    && !string.IsNullOrWhiteSpace(id) && !string.IsNullOrWhiteSpace(name))
                    catalogNames[id!] = name!;
            }
        }
        var categoriesUpserted = 0;
        if (snapshot["rules"] is JsonArray rules)
        {
            foreach (var node in rules)
            {
                var rule = node?.AsObject();
                var merchant = Text(rule, "merchant")?.Trim();
                var categoryId = Text(rule, "categoryId")?.Trim();
                if (string.IsNullOrWhiteSpace(merchant) || string.IsNullOrWhiteSpace(categoryId)) continue;
                catalogNames.TryGetValue(categoryId!, out var categoryName);
                await learning.UpsertCategoryAsync(vault, merchant!, categoryId!, categoryName, ct);
                categoriesUpserted++;
            }
        }

        return new WalletSmsImportApplyOutcome(vault, created, already, skipped, mappingsUpserted, categoriesUpserted);
    }

    private string ResolveVault(string? vaultName)
    {
        _ = Subject;
        access.RequireScope("vault:write");
        return string.IsNullOrWhiteSpace(vaultName) ? SmsIngestService.DefaultVault : vaultName.Trim();
    }

    private List<PreparedEntry> Prepare(JsonObject snapshot, DateTimeOffset now, out int total, out int templatesSkipped)
    {
        templatesSkipped = snapshot["templates"] is JsonArray templates ? templates.Count : 0;
        var entriesNode = snapshot["entries"]?.AsArray()
            ?? throw new VaultException("The import snapshot has no entries list. Export the old app backup, decrypt it, and pass its JSON here.");
        if (entriesNode.Count > MaxEntries) throw new VaultException($"The import has more than {MaxEntries} entries; split it before importing.");
        total = entriesNode.Count;
        var cutoff = now.AddDays(-PreviewDays);
        var result = new List<PreparedEntry>();
        foreach (var node in entriesNode)
        {
            var entry = node?.AsObject();
            var entryId = Text(entry, "id")?.Trim() ?? "";
            if (entry is null || entryId.Length == 0)
            {
                result.Add(new PreparedEntry(entryId, "", new JsonObject(), "", "missing_entry_id"));
                continue;
            }
            JsonObject? parsed = null;
            if (entry["parsed"] is JsonObject parsedObject) parsed = parsedObject;
            else if (Text(entry, "parsed") is { } parsedText)
            {
                try { parsed = JsonNode.Parse(parsedText)?.AsObject(); } catch (System.Text.Json.JsonException) { parsed = null; }
            }
            if (parsed is null)
            {
                result.Add(new PreparedEntry(entryId, ImportRowId(entryId), new JsonObject(), "", "unreadable_parsed"));
                continue;
            }

            var occurredText = Text(parsed, "occurredAt");
            var occurred = DateTimeOffset.TryParse(occurredText, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var instant)
                ? instant
                : (DateTimeOffset.TryParse(entry["createdAt"]?.ToString(), out var createdInstant) ? createdInstant : now);
            var insideWindow = occurred >= cutoff;

            var currency = Text(parsed, "currency");
            if (string.IsNullOrWhiteSpace(currency)) currency = "INR";
            if (!string.Equals(currency, "INR", StringComparison.OrdinalIgnoreCase))
            {
                result.Add(new PreparedEntry(entryId, ImportRowId(entryId), new JsonObject(), "", "unsupported_currency"));
                continue;
            }

            if (!TryExactMinor(Text(parsed, "amount"), out var amountMinor))
            {
                result.Add(new PreparedEntry(entryId, ImportRowId(entryId), new JsonObject(), "",
                    string.IsNullOrWhiteSpace(Text(parsed, "amount")) ? "missing_amount" : "amount_not_exact"));
                continue;
            }

            var oldStatus = (Text(entry, "status") ?? "REVIEW").Trim().ToUpperInvariant();
            var status = oldStatus switch
            {
                "SYNCED" => "Synced",
                "UNCERTAIN" => "Uncertain",
                _ => "Review",
            };
            var merchant = Text(parsed, "merchant")?.Trim();
            var sender = Text(entry, "sourceId")?.Trim();
            if (string.IsNullOrWhiteSpace(sender)) sender = "old wallet-sms-sync";
            var reasons = new List<string> { "imported:old-app", $"old_status:{oldStatus}" };
            if (Text(entry, "message") is { Length: > 0 } message) reasons.Add("old_message:" + message.Trim()[..Math.Min(120, message.Trim().Length)]);
            if (!insideWindow) reasons.Add("outside_30d_window");

            var values = new JsonObject
            {
                ["name"] = string.IsNullOrWhiteSpace(merchant) ? sender : merchant,
                ["fingerprint"] = Text(entry, "fingerprint") ?? ("import-" + entryId),
                ["sender"] = sender,
                ["rawbody"] = null,
                ["receivedat"] = EpochMillis(entry["createdAt"]) is { } received
                    ? received.ToString("O", CultureInfo.InvariantCulture)
                    : occurred.ToString("O", CultureInfo.InvariantCulture),
                ["transactiondate"] = occurred.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                ["amountminor"] = JsonValue.Create(amountMinor!.Value),
                ["currency"] = "INR",
                ["kind"] = (Text(parsed, "kind") ?? "UNKNOWN").Trim().ToLowerInvariant() switch
                {
                    "expense" => "expense",
                    "income" => "income",
                    "transfer" => "transfer",
                    "repayment" => "repayment",
                    _ => "unknown",
                },
                ["merchant"] = string.IsNullOrWhiteSpace(merchant) ? null : merchant,
                ["accountkey"] = Text(parsed, "accountKey")?.Trim(),
                ["walletaccount"] = Text(entry, "sourceAccount")?.Trim(),
                ["category"] = Text(entry, "categoryId")?.Trim(),
                ["status"] = status,
                ["reasons"] = string.Join(";", reasons),
                ["templateid"] = null,
                ["walletrecordid"] = Text(entry, "remoteId")?.Trim(),
                ["syncmarker"] = null,
                ["reference"] = Text(parsed, "reference")?.Trim(),
            };
            result.Add(new PreparedEntry(entryId, ImportRowId(entryId), values, status, insideWindow ? "" : "outside_window"));
        }
        return result;
    }

    private static (string Outcome, string Reason) Classify(PreparedEntry item, (HashSet<string> Ids, HashSet<string> ReferenceKeys) existing)
    {
        if (item.Reason == "outside_window") return ("skipped", "outside_window");
        if (item.Reason.Length > 0) return ("skipped", item.Reason);
        if (existing.Ids.Contains(item.RowId)) return ("already_present", "row_id_present");
        var reference = Text(item.Values, "reference")?.Trim();
        var amount = NumberValue(item.Values, "amountminor");
        var accountKey = Text(item.Values, "accountkey")?.Trim() ?? "";
        if (!string.IsNullOrWhiteSpace(reference) && amount is not null
            && existing.ReferenceKeys.Contains(ReferenceKey(reference!, amount.Value, accountKey)))
            return ("already_present", "reference_present");
        return ("importable", "");
    }

    private async Task<(HashSet<string> Ids, HashSet<string> ReferenceKeys)> ExistingKeysAsync(string vault, CancellationToken ct)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var references = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            var file = await vaults.ReadAsync(vault, SmsIngestService.TransactionsPath, ct);
            var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
            foreach (var row in database["rows"]?.AsArray() ?? [])
            {
                if (row?["id"]?.GetValue<string>() is { } id) ids.Add(id);
                var values = row?["values"]?.AsObject();
                var reference = Text(values, "reference")?.Trim();
                var amount = NumberValue(values, "amountminor");
                var accountKey = Text(values, "accountkey")?.Trim() ?? "";
                if (!string.IsNullOrWhiteSpace(reference) && amount is not null)
                    references.Add(ReferenceKey(reference!, amount.Value, accountKey));
            }
        }
        catch (VaultException) { /* no transactions file yet */ }
        return (ids, references);
    }

    private static string ReferenceKey(string reference, long amountMinor, string accountKey) =>
        $"{accountKey.Trim().ToUpperInvariant()}|{reference.Trim().ToUpperInvariant()}|{amountMinor}";

    private static string ImportRowId(string entryId) =>
        "smsimport-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(entryId)))[..24].ToLowerInvariant();

    private static bool TryExactMinor(string? amountText, out long? minor)
    {
        minor = null;
        if (string.IsNullOrWhiteSpace(amountText)) return false;
        if (!decimal.TryParse(amountText.Trim(), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount)) return false;
        if (amount <= 0 || amount > 100_000_000m) return false;
        var scaled = amount * 100m;
        if (decimal.Truncate(scaled) != scaled) return false;
        minor = (long)scaled;
        return minor.Value > 0;
    }

    private static DateTimeOffset? EpochMillis(JsonNode? node)
    {
        long? millis = null;
        if (node is JsonValue value)
        {
            if (value.TryGetValue<long>(out var parsed)) millis = parsed;
            else if (value.TryGetValue<double>(out var dbl)) millis = (long)dbl;
        }
        return millis is > 0 ? DateTimeOffset.FromUnixTimeMilliseconds(millis.Value) : null;
    }

    private static string? Text(JsonObject? values, string key)
    {
        var node = values?[key];
        if (node is null) return null;
        if (node is JsonValue value)
        {
            if (value.TryGetValue<string>(out var text)) return text;
            if (value.TryGetValue<long>(out var number)) return number.ToString(CultureInfo.InvariantCulture);
        }
        return node.GetValueKind() == System.Text.Json.JsonValueKind.String ? node.GetValue<string>() : null;
    }

    private static long? NumberValue(JsonObject? values, string key)
    {
        var node = values?[key];
        if (node is JsonValue value)
        {
            if (value.TryGetValue<long>(out var number)) return number;
            if (value.TryGetValue<double>(out var dbl)) return (long)dbl;
        }
        return null;
    }
}
