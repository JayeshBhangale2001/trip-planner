using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Infrastructure.Sms;

public sealed record WalletSmsLearnOutcome(
    string TransactionId,
    string? TemplateId,
    string TemplateSkipReason,
    bool MappingLearned,
    bool CategoryLearned);

/// <summary>
/// S5 learning loop: turns one corrected Review transaction into reusable,
/// generic knowledge - a compiled SMS format template (Templates), an account
/// mapping (AccountMappings) and a merchant category (MerchantCategories).
/// Learning only ever uses values the owner saved on the row plus text located
/// verbatim in the raw SMS; anything ambiguous is skipped with a reason, never
/// guessed. Templates are data (escaped literals plus fixed slots), never code.
/// </summary>
public sealed class WalletSmsLearningService(VaultService vaults, VaultAccessContext access)
{
    public const string MappingsPath = "Wallet SMS/AccountMappings.database.json";
    public const string CategoriesPath = "Wallet SMS/MerchantCategories.database.json";
    private const int MaxAttempts = 4;

    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    public async Task<WalletSmsLearnOutcome> LearnFromTransactionAsync(string transactionId, string? vaultName, CancellationToken ct)
    {
        _ = Subject;
        access.RequireScope("vault:write");
        var vault = string.IsNullOrWhiteSpace(vaultName) ? SmsIngestService.DefaultVault : vaultName.Trim();
        var id = (transactionId ?? "").Trim();
        if (id.Length == 0) throw new VaultException("transactionId is required.");

        var snapshot = await ReadRowAsync(vault, id, ct)
            ?? throw new VaultException($"No Wallet SMS transaction '{id}'.");

        var mappingLearned = false;
        var accountKey = Text(snapshot, "accountkey")?.Trim();
        var walletAccount = Text(snapshot, "walletaccount")?.Trim();
        if (!string.IsNullOrWhiteSpace(accountKey) && !string.IsNullOrWhiteSpace(walletAccount))
        {
            await UpsertMappingAsync(vault, accountKey!, walletAccount!, ct);
            mappingLearned = true;
        }

        var categoryLearned = false;
        var merchant = Text(snapshot, "merchant")?.Trim();
        var category = Text(snapshot, "category")?.Trim();
        if (!string.IsNullOrWhiteSpace(merchant) && !string.IsNullOrWhiteSpace(category))
        {
            await UpsertCategoryAsync(vault, merchant!, category!, null, ct);
            categoryLearned = true;
        }

        var (templateId, skipReason) = await LearnTemplateAsync(vault, snapshot, ct);
        return new WalletSmsLearnOutcome(id, templateId, skipReason, mappingLearned, categoryLearned);
    }

    /// <summary>Best-effort template hit counter used by ingest; callers swallow failures.</summary>
    public async Task RecordTemplateHitAsync(string vaultName, string templateId, CancellationToken ct)
    {
        var vault = string.IsNullOrWhiteSpace(vaultName) ? SmsIngestService.DefaultVault : vaultName.Trim();
        await MutateDatabaseAsync(vault, SmsIngestService.TemplatesPath, WalletSmsSchema.TemplatesDatabaseJson(), db =>
        {
            foreach (var row in Rows(db))
            {
                if (row["id"]?.GetValue<string>() != templateId) continue;
                var values = row["values"]!.AsObject();
                values["hits"] = (Long(values, "hits") ?? 0) + 1;
            }
        }, ct);
    }

    public async Task UpsertMappingAsync(string vault, string sourceKey, string walletAccountId, CancellationToken ct)
    {
        var key = sourceKey.Trim();
        var today = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        await MutateDatabaseAsync(vault, MappingsPath, WalletSmsSchema.MappingsDatabaseJson(), db =>
        {
            var rows = Rows(db);
            foreach (var row in rows)
            {
                var values = row["values"]!.AsObject();
                if (!string.Equals(Text(values, "sourcekey")?.Trim(), key, StringComparison.OrdinalIgnoreCase)) continue;
                values["walletaccountid"] = walletAccountId.Trim();
                values["name"] = key;
                row["updated"] = today;
                return;
            }
            rows.Add(new JsonObject
            {
                ["id"] = "map-" + ShortHash(key),
                ["created"] = today,
                ["updated"] = today,
                ["values"] = new JsonObject
                {
                    ["name"] = key,
                    ["sourcekey"] = key,
                    ["walletaccountid"] = walletAccountId.Trim(),
                    ["walletaccountname"] = null,
                    ["currency"] = "INR",
                },
            });
        }, ct);
    }

    public async Task UpsertCategoryAsync(string vault, string merchant, string categoryId, string? categoryName, CancellationToken ct)
    {
        var merchantKey = NormalizeMerchant(merchant);
        if (merchantKey.Length == 0) return;
        var today = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        await MutateDatabaseAsync(vault, CategoriesPath, WalletSmsSchema.CategoriesDatabaseJson(), db =>
        {
            var rows = Rows(db);
            foreach (var row in rows)
            {
                var values = row["values"]!.AsObject();
                if (!string.Equals(NormalizeMerchant(Text(values, "merchantkey") ?? ""), merchantKey, StringComparison.Ordinal)) continue;
                values["categoryid"] = categoryId.Trim();
                if (!string.IsNullOrWhiteSpace(categoryName)) values["categoryname"] = categoryName!.Trim();
                values["name"] = merchant.Trim();
                row["updated"] = today;
                return;
            }
            rows.Add(new JsonObject
            {
                ["id"] = "cat-" + ShortHash(merchantKey),
                ["created"] = today,
                ["updated"] = today,
                ["values"] = new JsonObject
                {
                    ["name"] = merchant.Trim(),
                    ["merchantkey"] = merchantKey,
                    ["categoryid"] = categoryId.Trim(),
                    ["categoryname"] = string.IsNullOrWhiteSpace(categoryName) ? null : categoryName!.Trim(),
                },
            });
        }, ct);
    }

    private async Task<(string? TemplateId, string SkipReason)> LearnTemplateAsync(string vault, JsonObject snapshot, CancellationToken ct)
    {
        var body = Text(snapshot, "rawbody");
        if (string.IsNullOrWhiteSpace(body)) return (null, "no_raw_body");
        var sender = Text(snapshot, "sender") ?? "";
        var amountMinor = Long(snapshot, "amountminor");
        if (amountMinor is null or <= 0) return (null, "no_amount");

        var mention = SmsAmountFinder.Find(body).FirstOrDefault(m => m.MinorUnits == amountMinor.Value);
        if (mention is null) return (null, "amount_not_in_body");
        var amountText = body[mention.Start..(mention.Start + mention.Length)];

        var fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["amount"] = amountText,
        };
        if (UniqueSubstring(body, Text(snapshot, "merchant")) is { } merchantText) fields["merchant"] = merchantText;
        if (UniqueSubstring(body, Text(snapshot, "reference")) is { } referenceText) fields["reference"] = referenceText;
        if (FindDateText(body, snapshot) is { } dateText) fields["date"] = dateText;
        var kind = (Text(snapshot, "kind") ?? "").Trim().ToLowerInvariant();
        if (FindKindVerb(body, kind) is { } verb) fields["kind"] = verb;

        string? spec = null;
        Dictionary<string, string> Without(params string[] drop) =>
            fields.Where(kv => !drop.Contains(kv.Key, StringComparer.OrdinalIgnoreCase))
                .ToDictionary(kv => kv.Key, kv => kv.Value, StringComparer.OrdinalIgnoreCase);
        var attempts = new List<Dictionary<string, string>>
        {
            new(fields),
            Without("merchant"),
            Without("merchant", "kind"),
            new(StringComparer.OrdinalIgnoreCase) { ["amount"] = amountText },
        };
        foreach (var attempt in attempts)
        {
            try { spec = LearnedTemplateCompiler.Compile(attempt, body); break; }
            catch (InvalidOperationException) { /* try the next, less specific shape */ }
        }
        if (spec is null) return (null, "template_ambiguous");

        if (!LearnedTemplateCompiler.TryMatch(spec, body, out var matched)
            || !matched.TryGetValue("amount", out var matchedAmount)
            || !SmsAmountFinder.TryParseMinor(Regex.Match(matchedAmount, @"[0-9][0-9,]*(?:\.[0-9]{1,2})?").Value, out var matchedMinor)
            || matchedMinor != amountMinor.Value)
            return (null, "template_roundtrip_failed");

        var senderPattern = SmsAccountKeyFinder.BankFromSender(sender);
        var templateId = "tpl-" + ShortHash(senderPattern + "|" + spec);
        var today = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var displayName = !string.IsNullOrWhiteSpace(Text(snapshot, "merchant"))
            ? Text(snapshot, "merchant")!.Trim()
            : senderPattern + " format";
        await MutateDatabaseAsync(vault, SmsIngestService.TemplatesPath, WalletSmsSchema.TemplatesDatabaseJson(), db =>
        {
            var rows = Rows(db);
            foreach (var row in rows)
            {
                var values = row["values"]!.AsObject();
                if (!string.Equals(Text(values, "spec"), spec, StringComparison.Ordinal)) continue;
                values["enabled"] = true;
                values["senderpattern"] = senderPattern;
                row["updated"] = today;
                return;
            }
            rows.Add(new JsonObject
            {
                ["id"] = templateId,
                ["created"] = today,
                ["updated"] = today,
                ["values"] = new JsonObject
                {
                    ["name"] = displayName,
                    ["senderpattern"] = senderPattern,
                    ["spec"] = spec,
                    ["enabled"] = true,
                    ["hits"] = 0,
                    ["origin"] = "manual",
                },
            });
        }, ct);
        return (templateId, "");
    }


    private static string? FindDateText(string body, JsonObject snapshot)
    {
        var receivedAt = DateTimeOffset.TryParse(Text(snapshot, "receivedat"), CultureInfo.InvariantCulture, out var parsed)
            ? parsed
            : DateTimeOffset.UtcNow;
        var transactionDate = Text(snapshot, "transactiondate")
            ?? receivedAt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var pattern = new Regex(
            @"\d{4}-\d{2}-\d{2}(?:[: ]\d{1,2}:\d{2}(?::\d{2})?)?"
            + @"|\d{1,2}[/-]\d{1,2}[/-]\d{4}(?:[: ]\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?"
            + @"|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:\s+\d{4})?(?:\s+\d{1,2}:\d{2}(?:\s*[AP]M)?)?",
            RegexOptions.IgnoreCase);
        string? found = null;
        foreach (Match match in pattern.Matches(body))
        {
            var mention = SmsDateFinder.Find(match.Value, receivedAt);
            if (mention is null || mention.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) != transactionDate) continue;
            if (found is not null) return null;
            found = match.Value;
        }
        return found;
    }

    private static string? UniqueSubstring(string body, string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var needle = value.Trim();
        var first = body.IndexOf(needle, StringComparison.OrdinalIgnoreCase);
        if (first < 0) return null;
        if (body.IndexOf(needle, first + 1, StringComparison.OrdinalIgnoreCase) >= 0) return null;
        return body[first..(first + needle.Length)];
    }

    private static string? FindKindVerb(string body, string kind)
    {
        var verbs = kind switch
        {
            "expense" => new[] { "spent", "debited", "charged", "paid", "sent", "withdrawn" },
            "income" => new[] { "credited", "received", "refunded" },
            "transfer" => new[] { "sent", "transferred" },
            "repayment" => new[] { "paid", "received" },
            _ => Array.Empty<string>(),
        };
        foreach (var verb in verbs)
        {
            var match = Regex.Match(body, @"\b" + Regex.Escape(verb) + @"\b", RegexOptions.IgnoreCase);
            if (match.Success) return match.Value;
        }
        return null;
    }

    private async Task<JsonObject?> ReadRowAsync(string vault, string id, CancellationToken ct)
    {
        var file = await vaults.ReadAsync(vault, SmsIngestService.TransactionsPath, ct);
        var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
        foreach (var row in Rows(database))
        {
            if (row["id"]?.GetValue<string>() == id) return row["values"]?.AsObject();
        }
        return null;
    }

    private async Task MutateDatabaseAsync(string vault, string path, string createJson, Action<JsonObject> mutate, CancellationToken ct)
    {
        for (var attempt = 0; attempt < MaxAttempts; attempt++)
        {
            VaultFile file;
            try { file = await vaults.ReadAsync(vault, path, ct); }
            catch (VaultException)
            {
                await vaults.OpenAsync(vault, ct);
                await vaults.WriteTextAsync(vault, path, createJson, null, null, true, ct);
                continue;
            }
            var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
            if (database["rows"] is not JsonArray) database["rows"] = new JsonArray();
            mutate(database);
            try
            {
                await vaults.WriteTextAsync(vault, path, database.ToJsonString(), null, file.Revision, false, ct);
                return;
            }
            catch (VaultConflictException) when (attempt < MaxAttempts - 1) { /* re-read and retry */ }
        }
        throw new VaultException("A Wallet SMS database kept changing; retry the learn step.");
    }

    private static JsonArray Rows(JsonObject database) =>
        database["rows"]?.AsArray() ?? throw new VaultException("A Wallet SMS database is not readable. Re-run the Wallet SMS install.");

    private static string NormalizeMerchant(string value) =>
        Regex.Replace(value.Trim(), @"\s+", " ").ToLowerInvariant();

    private static string ShortHash(string material) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(material)))[..16].ToLowerInvariant();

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
}
