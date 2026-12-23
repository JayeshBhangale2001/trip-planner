using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Connectors;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Sms;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

/// <summary>WalletSmsSyncService against a fake Wallet handler — synthetic rows and
/// Wizard tokens only, no live Wallet writes. Covers marker-first reconcile, route
/// resolution from mappings, raw-body clearing on success, and status mapping.</summary>
public sealed class WalletSmsSyncTests
{
    private const string Token = "wallet-token-synthetic-1234567890";

    private sealed class FakeHandler : HttpMessageHandler
    {
        public Queue<Func<HttpRequestMessage, HttpResponseMessage>> Responses { get; } = new();
        public List<(string Method, string Url, string Body)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            Requests.Add((request.Method.Method, request.RequestUri!.ToString(), body));
            var respond = Responses.Count > 0 ? Responses.Dequeue() : _ => Json("""{"records":[]}""");
            return respond(request);
        }
    }

    private static HttpResponseMessage Json(string body, HttpStatusCode status = HttpStatusCode.OK, Action<HttpResponseMessage>? configure = null)
    {
        var response = new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        configure?.Invoke(response);
        return response;
    }

    private static VaultAccessContext Access(string subject)
    {
        var access = new VaultAccessContext();
        access.SetActor(new Actor(Guid.NewGuid(), subject, false, subject, subject + "@example.test"));
        return access;
    }

    private static IDataProtectionProvider Protector() =>
        new ServiceCollection().AddDataProtection().Services.BuildServiceProvider().GetRequiredService<IDataProtectionProvider>();

    private static string Subject() => "user-" + Guid.NewGuid().ToString("N")[..12];

    private sealed record Rig(WalletSmsSyncService Sync, ConnectorService Connectors, FakeHandler Handler, VaultService Vault);

    private static async Task<Rig> RigAsync(TestVault t, string subject)
    {
        if (!await t.Db.Vaults.AnyAsync(v => v.Name == SmsIngestService.DefaultVault))
        {
            t.Db.Vaults.Add(new Vault { Id = Guid.NewGuid(), Name = SmsIngestService.DefaultVault, CreatedAt = DateTimeOffset.UtcNow });
            await t.Db.SaveChangesAsync();
        }
        var handler = new FakeHandler();
        var client = new WalletBudgetbakersClient(
            new HttpClient(handler) { BaseAddress = new Uri(WalletBudgetbakersClient.DefaultBaseAddress) },
            (_, _) => Task.CompletedTask);
        var access = Access(subject);
        var services = new ServiceCollection();
        services.AddScoped<ConnectorService>(sp => new ConnectorService(t.Db, access, Protector(), client, sp));
        services.AddScoped<WalletSmsSyncService>(sp => new WalletSmsSyncService(new VaultService(t.Db), sp.GetRequiredService<ConnectorService>(), access));
        var provider = services.BuildServiceProvider();
        return new Rig(
            provider.GetRequiredService<WalletSmsSyncService>(),
            provider.GetRequiredService<ConnectorService>(),
            handler,
            new VaultService(t.Db));
    }

    private static JsonObject TxValues(
        string kind = "expense",
        string merchant = "DMART",
        string accountKey = "IDFC:CARD:1234",
        long amountMinor = 125000,
        string status = "Review",
        string? walletAccount = null,
        string? category = null,
        string? marker = null,
        string reasons = "rule:idfc-purchase")
    {
        return new JsonObject
        {
            ["name"] = merchant,
            ["fingerprint"] = "fp-" + Guid.NewGuid().ToString("N")[..12],
            ["sender"] = "VM-IDFCBK",
            ["rawbody"] = "INR 1,250.00 spent on DMART Card ending xx1234 (synthetic)",
            ["receivedat"] = "2026-12-20T10:00:00+05:30",
            ["transactiondate"] = "2026-12-20",
            ["amountminor"] = amountMinor,
            ["currency"] = "INR",
            ["kind"] = kind,
            ["merchant"] = merchant,
            ["accountkey"] = accountKey,
            ["walletaccount"] = walletAccount,
            ["category"] = category,
            ["status"] = status,
            ["reasons"] = reasons,
            ["templateid"] = null,
            ["walletrecordid"] = null,
            ["syncmarker"] = marker,
            ["reference"] = null,
        };
    }

    private static JsonObject Row(string id, JsonObject values) => new()
    {
        ["id"] = id,
        ["created"] = "2026-12-20",
        ["updated"] = "2026-12-20",
        ["values"] = values,
    };

    private static async Task WriteDatabaseAsync(VaultService vault, string path, string name, JsonArray rows)
    {
        var database = new JsonObject
        {
            ["version"] = 1,
            ["name"] = name,
            ["properties"] = new JsonArray(),
            ["rows"] = rows,
            ["views"] = new JsonArray(),
            ["templates"] = new JsonArray(),
        };
        await vault.WriteTextAsync(SmsIngestService.DefaultVault, path, database.ToJsonString(), null, null, true, CancellationToken.None);
    }

    private static async Task SeedExpenseAsync(Rig rig, string txId = "tx-1", bool withMapping = true, TxValuesOverride? values = null)
    {
        var tx = values?.Values ?? TxValues();
        var transactions = JsonNode.Parse(WalletSmsSchema.TransactionsDatabaseJson())!.AsObject();
        transactions["rows"] = new JsonArray { Row(txId, tx) };
        await rig.Vault.WriteTextAsync(SmsIngestService.DefaultVault, SmsIngestService.TransactionsPath, transactions.ToJsonString(), null, null, true, CancellationToken.None);
        if (withMapping)
        {
            await WriteDatabaseAsync(rig.Vault, "Wallet SMS/AccountMappings.database.json", "Account mappings",
                new JsonArray { Row("map-1", new JsonObject { ["name"] = "IDFC:CARD:1234", ["sourcekey"] = "IDFC:CARD:1234", ["walletaccountid"] = "acc-card-1", ["walletaccountname"] = "IDFC Card", ["currency"] = "INR" }) });
            await WriteDatabaseAsync(rig.Vault, "Wallet SMS/MerchantCategories.database.json", "Merchant categories",
                new JsonArray { Row("cat-1", new JsonObject { ["name"] = "DMART", ["merchantkey"] = "dmart", ["categoryid"] = "cat-groceries" }) });
        }
    }

    private sealed record TxValuesOverride(JsonObject Values);

    private static async Task<JsonObject> ReadValuesAsync(Rig rig, string txId)
    {
        var file = await rig.Vault.ReadAsync(SmsIngestService.DefaultVault, SmsIngestService.TransactionsPath, CancellationToken.None);
        var database = JsonNode.Parse(file.Text!)!.AsObject();
        foreach (var row in database["rows"]!.AsArray())
            if (row?["id"]?.GetValue<string>() == txId) return row["values"]!.AsObject();
        throw new InvalidOperationException("row not found");
    }

    private static async Task ConnectAndGrantAsync(Rig rig, params string[] actions)
    {
        await rig.Connectors.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        foreach (var action in actions)
            await rig.Connectors.GrantAsync(ConnectorService.WalletBudgetbakers, action, CancellationToken.None);
    }

    [Fact]
    public async Task SyncExpense_posts_signed_record_with_marker_then_clears_rawbody()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        await SeedExpenseAsync(rig);
        await ConnectAndGrantAsync(rig, "create-record");
        rig.Handler.Responses.Enqueue(_ => Json("""{"records":[]}"""));
        rig.Handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"id":"rec-9"}]}"""));

        var outcome = await rig.Sync.SyncTransactionAsync("tx-1", null, CancellationToken.None);

        Assert.Equal("Synced", outcome.Status);
        Assert.Equal("create-record", outcome.Action);
        Assert.Equal("rec-9", outcome.WalletRecordId);
        Assert.StartsWith("wallet-sms-sync:", outcome.Marker);

        var values = await ReadValuesAsync(rig, "tx-1");
        Assert.Equal("Synced", values["status"]!.GetValue<string>());
        Assert.Equal("rec-9", values["walletrecordid"]!.GetValue<string>());
        Assert.Equal(outcome.Marker, values["syncmarker"]!.GetValue<string>());
        Assert.Null(values["rawbody"]);
        Assert.Contains("synced:create-record", values["reasons"]!.GetValue<string>());

        Assert.Equal(2, rig.Handler.Requests.Count);
        Assert.Equal("GET", rig.Handler.Requests[0].Method);
        Assert.Contains("contains.", rig.Handler.Requests[0].Url);
        var posted = JsonNode.Parse(rig.Handler.Requests[1].Body)!.AsArray();
        var record = Assert.Single(posted)!.AsObject();
        Assert.Equal("acc-card-1", record["accountId"]!.GetValue<string>());
        Assert.Equal(-1250.00m, record["amount"]!["value"]!.GetValue<decimal>());
        Assert.Equal("cat-groceries", record["categoryId"]!.GetValue<string>());
        Assert.Contains(outcome.Marker!, record["note"]!.GetValue<string>());
    }

    [Fact]
    public async Task Sync_reconciles_by_marker_and_skips_the_post_when_wallet_already_has_it()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        const string marker = "wallet-sms-sync:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
        await SeedExpenseAsync(rig, values: new TxValuesOverride(TxValues(marker: marker)));
        await rig.Connectors.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        rig.Handler.Responses.Enqueue(_ => Json("""{"records":[{"id":"rec-existing"}]}"""));

        var outcome = await rig.Sync.SyncTransactionAsync("tx-1", null, CancellationToken.None);

        Assert.Equal("Synced", outcome.Status);
        Assert.Equal("rec-existing", outcome.WalletRecordId);
        Assert.Single(rig.Handler.Requests); // reconcile GET only — no POST
        var values = await ReadValuesAsync(rig, "tx-1");
        Assert.Null(values["rawbody"]);
        Assert.Contains("reconciled:sync-sms-transaction", values["reasons"]!.GetValue<string>());
    }

    [Fact]
    public async Task Sync_without_account_mapping_stays_in_review_with_marker_persisted()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        await SeedExpenseAsync(rig, withMapping: false);
        await rig.Connectors.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        rig.Handler.Responses.Enqueue(_ => Json("""{"records":[]}"""));

        var outcome = await rig.Sync.SyncTransactionAsync("tx-1", null, CancellationToken.None);

        Assert.Equal("Review", outcome.Status);
        Assert.Equal("sync_blocked", outcome.ErrorCode);
        Assert.Single(rig.Handler.Requests); // reconcile only, nothing posted
        var values = await ReadValuesAsync(rig, "tx-1");
        Assert.Equal("Review", values["status"]!.GetValue<string>());
        Assert.StartsWith("wallet-sms-sync:", values["syncmarker"]!.GetValue<string>());
        Assert.Contains("sync_blocked:missing_account_mapping", values["reasons"]!.GetValue<string>());
        Assert.NotNull(values["rawbody"]);
    }

    [Fact]
    public async Task Sync_rate_limited_by_wallet_becomes_uncertain()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        await SeedExpenseAsync(rig);
        await ConnectAndGrantAsync(rig, "create-record");
        rig.Handler.Responses.Enqueue(_ => Json("""{"records":[]}"""));
        rig.Handler.Responses.Enqueue(_ => Json("""{"error":"slow down"}""", HttpStatusCode.TooManyRequests,
            r => r.Headers.RetryAfter = new System.Net.Http.Headers.RetryConditionHeaderValue(TimeSpan.FromSeconds(60))));

        var outcome = await rig.Sync.SyncTransactionAsync("tx-1", null, CancellationToken.None);

        Assert.Equal("Uncertain", outcome.Status);
        Assert.Equal("rate_limited", outcome.ErrorCode);
        var values = await ReadValuesAsync(rig, "tx-1");
        Assert.Equal("Uncertain", values["status"]!.GetValue<string>());
        Assert.Contains("sync_failed:rate_limited", values["reasons"]!.GetValue<string>());
        Assert.NotNull(values["rawbody"]);
    }

    [Fact]
    public async Task Sync_without_create_record_grant_stays_in_review()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        await SeedExpenseAsync(rig);
        await rig.Connectors.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        rig.Handler.Responses.Enqueue(_ => Json("""{"records":[]}"""));

        var outcome = await rig.Sync.SyncTransactionAsync("tx-1", null, CancellationToken.None);

        Assert.Equal("Review", outcome.Status);
        Assert.Equal("authorization_required", outcome.ErrorCode);
        Assert.Single(rig.Handler.Requests); // the create never reached HTTP
    }

    [Fact]
    public async Task Composite_capability_syncs_through_the_generic_connector_invoke()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        await SeedExpenseAsync(rig);
        await ConnectAndGrantAsync(rig, "create-record");
        rig.Handler.Responses.Enqueue(_ => Json("""{"records":[]}"""));
        rig.Handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"id":"rec-composite"}]}"""));

        var payload = JsonNode.Parse("""{"transactionId":"tx-1"}""")!.AsObject();
        var result = await rig.Connectors.InvokeAsync(ConnectorService.WalletBudgetbakers, "sync-sms-transaction", payload, CancellationToken.None);

        Assert.True(result.Ok);
        Assert.Equal("Synced", result.Data!["status"]!.GetValue<string>());
        Assert.Equal("rec-composite", result.Data!["walletRecordId"]!.GetValue<string>());
    }

    [Fact]
    public async Task AutoSync_only_takes_mapped_expenses()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        var transactions = JsonNode.Parse(WalletSmsSchema.TransactionsDatabaseJson())!.AsObject();
        transactions["rows"] = new JsonArray
        {
            Row("tx-exp",
                TxValues(kind: "expense", accountKey: "IDFC:CARD:1234")),
            Row("tx-xfer",
                TxValues(kind: "transfer", merchant: "Own account", accountKey: "HDFC:ACCOUNT:9012", walletAccount: "acc-dest", reasons: "rule:hdfc-debit-card")),
        };
        await rig.Vault.WriteTextAsync(SmsIngestService.DefaultVault, SmsIngestService.TransactionsPath, transactions.ToJsonString(), null, null, true, CancellationToken.None);
        await WriteDatabaseAsync(rig.Vault, "Wallet SMS/AccountMappings.database.json", "Account mappings",
            new JsonArray { Row("map-1", new JsonObject { ["name"] = "IDFC:CARD:1234", ["sourcekey"] = "IDFC:CARD:1234", ["walletaccountid"] = "acc-card-1", ["walletaccountname"] = "IDFC Card", ["currency"] = "INR" }) });
        await ConnectAndGrantAsync(rig, "create-record", "create-transfer");
        rig.Handler.Responses.Enqueue(_ => Json("""{"records":[]}"""));
        rig.Handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"id":"rec-auto"}]}"""));

        var outcome = await rig.Sync.AutoSyncAsync(null, 50, CancellationToken.None);

        Assert.Equal(1, outcome.Attempted);
        Assert.Equal(1, outcome.Synced);
        Assert.Equal("tx-exp", Assert.Single(outcome.Results).TransactionId);
        var transfer = await ReadValuesAsync(rig, "tx-xfer");
        Assert.Equal("Review", transfer["status"]!.GetValue<string>());
        Assert.Null(transfer["syncmarker"]);
    }

    private static async Task WriteSettingsAsync(Rig rig, bool autoSync, bool reviewFirst)
    {
        var database = JsonNode.Parse(WalletSmsSchema.SettingsDatabaseJson())!.AsObject();
        var values = database["rows"]!.AsArray()[0]!["values"]!.AsObject();
        values["autosync"] = autoSync;
        values["reviewfirst"] = reviewFirst;
        await rig.Vault.WriteTextAsync(SmsIngestService.DefaultVault, SmsIngestService.SettingsPath, database.ToJsonString(), null, null, true, CancellationToken.None);
    }

    [Fact]
    public async Task AutoSync_disabled_setting_is_no_op()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        await SeedExpenseAsync(rig);
        await WriteSettingsAsync(rig, autoSync: false, reviewFirst: true);
        await ConnectAndGrantAsync(rig, "create-record");

        var outcome = await rig.Sync.AutoSyncAsync(null, 50, CancellationToken.None);

        Assert.False(outcome.AutoSyncEnabled);
        Assert.True(outcome.ReviewFirst);
        Assert.Equal(0, outcome.Attempted);
        Assert.Empty(outcome.Results);
        var values = await ReadValuesAsync(rig, "tx-1");
        Assert.Equal("Review", values["status"]!.GetValue<string>());
        Assert.Null(values["syncmarker"]);
    }

    [Fact]
    public async Task AutoSync_sweeps_queued_expenses_when_review_first_off()
    {
        await using var t = await TestVault.Open();
        var rig = await RigAsync(t, Subject());
        await SeedExpenseAsync(rig, "tx-1", true, new TxValuesOverride(TxValues(status: "Queued")));
        await WriteSettingsAsync(rig, autoSync: true, reviewFirst: false);
        await ConnectAndGrantAsync(rig, "create-record");
        rig.Handler.Responses.Enqueue(_ => Json("""{"records":[]}"""));
        rig.Handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"id":"rec-auto"}]}"""));

        var outcome = await rig.Sync.AutoSyncAsync(null, 50, CancellationToken.None);

        Assert.True(outcome.AutoSyncEnabled);
        Assert.False(outcome.ReviewFirst);
        Assert.Equal(1, outcome.Attempted);
        Assert.Equal(1, outcome.Synced);
        var values = await ReadValuesAsync(rig, "tx-1");
        Assert.Equal("Synced", values["status"]!.GetValue<string>());
    }
}
