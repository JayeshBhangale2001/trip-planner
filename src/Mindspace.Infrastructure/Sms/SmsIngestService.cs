using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Infrastructure.Sms;

public sealed record SmsDeviceIdentity(Guid DeviceId, string Subject, string VaultName, string Label);
public sealed record CreatedSmsDevice(SmsDevice Device, string RawToken);
public sealed record SmsDeviceListItem(Guid Id, string Label, string VaultName, string TokenPrefix, DateTimeOffset CreatedAt, DateTimeOffset? LastUsedAt, DateTimeOffset? RevokedAt);
public sealed record SmsIngestRequest(string Sender, string Body, DateTimeOffset? ReceivedAt, string? Vault, string? ClientFingerprint);
public sealed record SmsIngestOutcome(string Outcome, string Fingerprint, string Status, string? Kind, long? AmountMinor, string? Merchant, string? AccountKey, string? Reference, string? TransactionDate, string? TransactionId, IReadOnlyList<string> Reasons);
public sealed record WalletSmsSettings(bool AutoSync, bool ReviewFirst);

/// <summary>
/// Device-token-scoped SMS ingest. Tokens are minted server-side, stored only as
/// hashes, scoped to one owner + vault, and revocable per device. Ingested SMS
/// become native Transactions database rows in the Wallet SMS vault (the same
/// schema the MCP install recipe creates in S3), deduplicated by fingerprint.
/// Ignored SMS (OTP/balance-only/…) never reach the vault.
/// </summary>
public sealed class SmsIngestService(AppDbContext db, VaultService vaults, VaultAccessContext access, SmsParser parser)
{
    public const string DefaultVault = "Wallet SMS";
    public const string TransactionsPath = "Wallet SMS/Transactions.database.json";
    public const string TemplatesPath = "Wallet SMS/Templates.database.json";
    public const string SettingsPath = "Wallet SMS/Settings.database.json";
    public const string TokenPrefixKind = "msd_";

    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    public async Task<CreatedSmsDevice> RegisterDeviceAsync(string label, string? vaultName, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        var vault = string.IsNullOrWhiteSpace(vaultName) ? DefaultVault : vaultName.Trim();
        await vaults.OpenAsync(vault, ct);
        var cleaned = (label ?? "").Trim();
        if (cleaned.Length is < 1 or > 80) throw new VaultException("Give the device a label of 1 to 80 characters.");
        var raw = TokenPrefixKind + Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var device = new SmsDevice
        {
            Subject = subject,
            VaultName = vault,
            Label = cleaned,
            TokenHash = TokenService.Hash(raw),
            TokenPrefix = raw[..12],
            CreatedAt = DateTimeOffset.UtcNow,
        };
        db.SmsDevices.Add(device);
        await db.SaveChangesAsync(ct);
        return new CreatedSmsDevice(device, raw);
    }

    public async Task<IReadOnlyList<SmsDeviceListItem>> ListDevicesAsync(CancellationToken ct)
    {
        var subject = Subject;
        return await db.SmsDevices.AsNoTracking()
            .Where(d => d.Subject == subject)
            .OrderByDescending(d => d.CreatedAt)
            .Select(d => new SmsDeviceListItem(d.Id, d.Label, d.VaultName, d.TokenPrefix, d.CreatedAt, d.LastUsedAt, d.RevokedAt))
            .ToListAsync(ct);
    }

    public async Task<bool> RevokeDeviceAsync(Guid id, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        var device = await db.SmsDevices.FirstOrDefaultAsync(d => d.Id == id && d.Subject == subject, ct);
        if (device is null) return false;
        device.RevokedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<SmsDeviceIdentity?> ResolveDeviceAsync(string rawToken, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(rawToken) || !rawToken.StartsWith(TokenPrefixKind, StringComparison.Ordinal)) return null;
        var hash = TokenService.Hash(rawToken);
        var device = await db.SmsDevices.FirstOrDefaultAsync(d => d.TokenHash == hash, ct);
        if (device is null || device.RevokedAt is not null) return null;
        device.LastUsedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return new SmsDeviceIdentity(device.Id, device.Subject, device.VaultName, device.Label);
    }

    public Task<SmsIngestOutcome> IngestDeviceAsync(SmsDeviceIdentity identity, SmsIngestRequest request, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(request.Vault) && !string.Equals(request.Vault.Trim(), identity.VaultName, StringComparison.Ordinal))
            throw new VaultAccessDeniedException();
        return IngestCoreAsync(identity.VaultName, request, ct);
    }

    public Task<SmsIngestOutcome> IngestForSubjectAsync(SmsIngestRequest request, CancellationToken ct)
    {
        _ = Subject;
        access.RequireScope("vault:write");
        var vault = string.IsNullOrWhiteSpace(request.Vault) ? DefaultVault : request.Vault.Trim();
        return IngestCoreAsync(vault, request, ct);
    }

    private async Task<SmsIngestOutcome> IngestCoreAsync(string vaultName, SmsIngestRequest request, CancellationToken ct)
    {
        var sender = (request.Sender ?? "").Trim();
        var body = request.Body ?? "";
        if (sender.Length is < 1 or > 64) throw new VaultException("An SMS sender is required (up to 64 characters).");
        if (string.IsNullOrWhiteSpace(body) || body.Length > 10_000) throw new VaultException("SMS text is required (up to 10,000 characters).");
        var receivedAt = request.ReceivedAt ?? DateTimeOffset.UtcNow;
        var templates = await LoadTemplatesAsync(vaultName, ct);
        var parsed = parser.Parse(sender, body, receivedAt, templates);
        if (parsed.Status == "ignored")
            return new SmsIngestOutcome("ignored", parsed.Fingerprint, parsed.Status, null, null, null, parsed.AccountKey, parsed.Reference, null, null, parsed.Reasons);

        var settings = await WalletSmsSchema.LoadSettingsAsync(vaults, vaultName, ct);
        var landingStatus = !settings.ReviewFirst
            && parsed.Status == "parsed"
            && parsed.AmountMinor is > 0
            && string.Equals(parsed.Kind, "expense", StringComparison.OrdinalIgnoreCase)
                ? "Queued"
                : "Review";

        var rowId = "sms-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(parsed.Fingerprint)))[..24].ToLowerInvariant();
        for (var attempt = 0; attempt < 4; attempt++)
        {
            VaultFile file;
            try { file = await vaults.ReadAsync(vaultName, TransactionsPath, ct); }
            catch (VaultException)
            {
                await vaults.OpenAsync(vaultName, ct);
                await vaults.WriteTextAsync(vaultName, TransactionsPath, WalletSmsSchema.TransactionsDatabaseJson(), null, null, true, ct);
                continue;
            }
            var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
            var rows = database["rows"]?.AsArray() ?? throw new VaultException("The Wallet SMS Transactions database is not readable. Re-run the Wallet SMS install.");
            foreach (var row in rows)
            {
                var values = row?["values"]?.AsObject();
                if (values is not null && values["fingerprint"]?.GetValue<string>() == parsed.Fingerprint)
                {
                    var existingStatus = values["status"] is JsonValue statusValue && statusValue.TryGetValue<string>(out var existingStatusText) ? existingStatusText : landingStatus;
                    return new SmsIngestOutcome("duplicate", parsed.Fingerprint, existingStatus, parsed.Kind, parsed.AmountMinor, parsed.Merchant, parsed.AccountKey, parsed.Reference, parsed.TransactionDate, row?["id"]?.GetValue<string>(), parsed.Reasons);
                }
            }
            var title = !string.IsNullOrWhiteSpace(parsed.Merchant) ? parsed.Merchant! : sender;
            var created = receivedAt.ToString("yyyy-MM-dd");
            var valuesJson = new JsonObject
            {
                ["name"] = title,
                ["fingerprint"] = parsed.Fingerprint,
                ["sender"] = sender,
                ["rawbody"] = body,
                ["receivedat"] = receivedAt.ToString("O"),
                ["transactiondate"] = parsed.TransactionDate,
                ["amountminor"] = parsed.AmountMinor is { } amount ? JsonValue.Create(amount) : null,
                ["currency"] = parsed.Currency,
                ["kind"] = parsed.Kind ?? "unknown",
                ["merchant"] = parsed.Merchant,
                ["accountkey"] = parsed.AccountKey,
                ["walletaccount"] = null,
                ["category"] = null,
                ["status"] = landingStatus,
                ["reasons"] = string.Join(";", parsed.Reasons),
                ["templateid"] = parsed.TemplateId,
                ["walletrecordid"] = null,
                ["syncmarker"] = null,
                ["reference"] = parsed.Reference,
            };
            rows.Add(new JsonObject
            {
                ["id"] = rowId,
                ["created"] = created,
                ["updated"] = created,
                ["values"] = valuesJson,
            });
            try
            {
                await vaults.WriteTextAsync(vaultName, TransactionsPath, database.ToJsonString(), null, file.Revision, false, ct);
                return new SmsIngestOutcome("created", parsed.Fingerprint, landingStatus, parsed.Kind, parsed.AmountMinor, parsed.Merchant, parsed.AccountKey, parsed.Reference, parsed.TransactionDate, rowId, parsed.Reasons);
            }
            catch (VaultConflictException) when (attempt < 3) { /* re-read and retry */ }
        }
        throw new VaultException("The Wallet SMS Transactions database kept changing; retry the ingest.");
    }

    private async Task<IReadOnlyList<LearnedTemplateSpec>> LoadTemplatesAsync(string vaultName, CancellationToken ct)
    {
        try
        {
            var file = await vaults.ReadAsync(vaultName, TemplatesPath, ct);
            var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
            var specs = new List<LearnedTemplateSpec>();
            if (database["rows"]?.AsArray() is { } rows)
            {
                foreach (var row in rows)
                {
                    var values = row?["values"]?.AsObject();
                    if (values is null) continue;
                    var enabled = values["enabled"]?.GetValue<bool>() ?? false;
                    var spec = values["spec"]?.GetValue<string>();
                    if (!enabled || string.IsNullOrWhiteSpace(spec)) continue;
                    var id = row?["id"]?.GetValue<string>() ?? "";
                    var pattern = values["senderpattern"]?.GetValue<string>() ?? "";
                    specs.Add(new LearnedTemplateSpec(id, pattern, spec, enabled));
                }
            }
            return specs;
        }
        catch (VaultException) { return []; }
    }
}

/// <summary>The native Transactions schema. The S3 MCP template (app-templates.ts) must keep
/// the same property ids and types; both sides are covered by tests.</summary>
public static class WalletSmsSchema
{
    public static string TransactionsDatabaseJson() => new JsonObject
    {
        ["version"] = 1,
        ["name"] = "Transactions",
        ["properties"] = new JsonArray
        {
            Prop("name", "Merchant", "title"),
            Prop("fingerprint", "Fingerprint", "text"),
            Prop("sender", "Sender", "text"),
            Prop("rawbody", "Raw SMS", "text"),
            Prop("receivedat", "Received at", "text"),
            Prop("transactiondate", "Transaction date", "date"),
            Prop("amountminor", "Amount (minor units)", "number"),
            Prop("currency", "Currency", "select", "INR"),
            Prop("kind", "Type", "select", "expense", "income", "transfer", "repayment", "unknown"),
            Prop("merchant", "Parsed merchant", "text"),
            Prop("accountkey", "Bank account key", "text"),
            Prop("walletaccount", "Wallet account", "text"),
            Prop("category", "Category", "text"),
            Prop("status", "Status", "select", "Review", "Queued", "Sending", "Synced", "Ignored", "Linked", "Uncertain"),
            Prop("reasons", "Reasons", "text"),
            Prop("templateid", "Template", "text"),
            Prop("walletrecordid", "Wallet record", "text"),
            Prop("syncmarker", "Sync marker", "text"),
            Prop("reference", "Bank reference", "text"),
        },
        ["rows"] = new JsonArray(),
        ["views"] = new JsonArray
        {
            new JsonObject
            {
                ["id"] = "all",
                ["name"] = "All transactions",
                ["type"] = "table",
                ["filters"] = new JsonArray(),
                ["filterMode"] = "and",
                ["sorts"] = new JsonArray { new JsonObject { ["property"] = "receivedat", ["direction"] = "desc" } },
            },
        },
        ["templates"] = new JsonArray(),
    }.ToJsonString();

    /// <summary>Templates schema with one enabled row carrying <paramref name="spec"/> — used by
    /// tests and available to the S3 install recipe; production rows come from Review corrections.</summary>
    public static string TemplatesDatabaseJson(string? spec = null)
    {
        var rows = new JsonArray();
        if (!string.IsNullOrWhiteSpace(spec))
        {
            rows.Add(new JsonObject
            {
                ["id"] = "tpl-test",
                ["created"] = "2026-12-20",
                ["updated"] = "2026-12-20",
                ["values"] = new JsonObject
                {
                    ["name"] = "ACME learned",
                    ["senderpattern"] = "ACME",
                    ["spec"] = spec,
                    ["enabled"] = true,
                    ["hits"] = 0,
                    ["origin"] = "manual",
                },
            });
        }
        return new JsonObject
        {
            ["version"] = 1,
            ["name"] = "Templates",
            ["properties"] = new JsonArray
            {
                Prop("name", "Template", "title"),
                Prop("senderpattern", "Sender pattern", "text"),
                Prop("spec", "Compiled spec", "text"),
                Prop("enabled", "Enabled", "checkbox"),
                Prop("hits", "Hits", "number"),
                Prop("origin", "Origin", "select", "manual", "ai"),
            },
            ["rows"] = rows,
            ["views"] = new JsonArray
            {
                new JsonObject
                {
                    ["id"] = "all",
                    ["name"] = "All templates",
                    ["type"] = "table",
                    ["filters"] = new JsonArray(),
                    ["filterMode"] = "and",
                    ["sorts"] = new JsonArray(),
                },
            },
            ["templates"] = new JsonArray(),
        }.ToJsonString();
    }

    /// <summary>Settings schema with the singleton row the Setup switches bind to.</summary>
    public static string SettingsDatabaseJson() => new JsonObject
    {
        ["version"] = 1,
        ["name"] = "Settings",
        ["properties"] = new JsonArray
        {
            Prop("name", "Settings", "title"),
            Prop("autosync", "Auto-sync", "checkbox"),
            Prop("reviewfirst", "Review first", "checkbox"),
        },
        ["rows"] = new JsonArray
        {
            new JsonObject
            {
                ["id"] = "settings",
                ["created"] = "2026-12-23",
                ["updated"] = "2026-12-23",
                ["values"] = new JsonObject
                {
                    ["name"] = "Settings",
                    ["autosync"] = true,
                    ["reviewfirst"] = true,
                },
            },
        },
        ["views"] = new JsonArray
        {
            new JsonObject
            {
                ["id"] = "all",
                ["name"] = "All settings",
                ["type"] = "table",
                ["filters"] = new JsonArray(),
                ["filterMode"] = "and",
                ["sorts"] = new JsonArray(),
            },
        },
        ["templates"] = new JsonArray(),
    }.ToJsonString();

    /// <summary>Persisted Wallet SMS settings behind the Setup switches. An absent
    /// Settings database or row keeps the historical defaults (auto-sync on,
    /// review-first on), so vaults created before Settings existed keep working.</summary>
    public static async Task<WalletSmsSettings> LoadSettingsAsync(VaultService vaults, string vault, CancellationToken ct)
    {
        try
        {
            var file = await vaults.ReadAsync(vault, SmsIngestService.SettingsPath, ct);
            var database = JsonNode.Parse(file.Text ?? "{}")!.AsObject();
            if (database["rows"]?.AsArray() is { } rows)
            {
                foreach (var row in rows)
                {
                    if (row?["values"]?.AsObject() is not { } values) continue;
                    if (row["id"]?.GetValue<string>() == "settings")
                        return new WalletSmsSettings(SettingBool(values, "autosync", true), SettingBool(values, "reviewfirst", true));
                }
                if (rows.Count > 0 && rows[0]?["values"]?.AsObject() is { } first)
                    return new WalletSmsSettings(SettingBool(first, "autosync", true), SettingBool(first, "reviewfirst", true));
            }
        }
        catch (VaultException) { /* no Settings database yet: defaults apply */ }
        return new WalletSmsSettings(true, true);
    }

    private static bool SettingBool(JsonObject values, string key, bool fallback)
    {
        var node = values[key];
        if (node is JsonValue value)
        {
            if (value.TryGetValue<bool>(out var flag)) return flag;
            if (value.TryGetValue<string>(out var text))
                return text switch { "true" => true, "false" => false, _ => fallback };
        }
        return fallback;
    }

    private static JsonObject Prop(string id, string name, string type, params string[] options)
    {
        var prop = new JsonObject { ["id"] = id, ["name"] = name, ["type"] = type };
        if (options.Length > 0) prop["options"] = new JsonArray(options.Select(option => (JsonNode)JsonValue.Create(option)).ToArray());
        return prop;
    }
}
