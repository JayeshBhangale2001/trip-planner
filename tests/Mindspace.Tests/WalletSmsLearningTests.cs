using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Sms;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

/// <summary>Synthetic fixtures only — no real SMS content anywhere in this file.</summary>
public sealed class WalletSmsLearningTests
{
    private static readonly DateTimeOffset Received = new(2026, 12, 20, 10, 0, 0, TimeSpan.FromHours(5.5));
    private const string ExampleBody = "ACME: You paid Rs.999.00 to ZERODHA on 20/12/2026 ref ZP9988";

    private static VaultAccessContext Access(string subject)
    {
        var access = new VaultAccessContext();
        access.SetActor(new Actor(Guid.NewGuid(), subject, false, subject, subject + "@example.test", null, null));
        return access;
    }

    private static async Task EnsureVault(TestVault t)
    {
        if (!await t.Db.Vaults.AnyAsync(v => v.Name == SmsIngestService.DefaultVault))
        {
            t.Db.Vaults.Add(new Vault { Id = Guid.NewGuid(), Name = SmsIngestService.DefaultVault, CreatedAt = DateTimeOffset.UtcNow });
            await t.Db.SaveChangesAsync();
        }
    }

    private static WalletSmsLearningService Learning(TestVault t, VaultAccessContext access) =>
        new(new VaultService(t.Db), access);

    private static SmsIngestService Ingest(TestVault t, VaultAccessContext access, WalletSmsLearningService learning) =>
        new(t.Db, new VaultService(t.Db), access, new SmsParser(), learning);

    private static async Task<JsonArray> Rows(TestVault t, string path)
    {
        var file = await t.Vault.ReadAsync(SmsIngestService.DefaultVault, path, CancellationToken.None);
        return JsonNode.Parse(file.Text!)!.AsObject()["rows"]!.AsArray();
    }

    private static async Task SeedTransaction(TestVault t, string id, JsonObject values)
    {
        var database = JsonNode.Parse(WalletSmsSchema.TransactionsDatabaseJson())!.AsObject();
        database["rows"]!.AsArray().Add(new JsonObject
        {
            ["id"] = id,
            ["created"] = "2026-12-20",
            ["updated"] = "2026-12-20",
            ["values"] = values,
        });
        await t.Vault.WriteTextAsync(SmsIngestService.DefaultVault, SmsIngestService.TransactionsPath,
            database.ToJsonString(), null, null, true, CancellationToken.None);
    }

    private static JsonObject BaseValues(long amountMinor, string? rawBody) => new()
    {
        ["name"] = "ACME",
        ["fingerprint"] = "seed-fingerprint",
        ["sender"] = "ACME-BANK",
        ["rawbody"] = rawBody,
        ["receivedat"] = Received.ToString("O"),
        ["transactiondate"] = "2026-12-20",
        ["amountminor"] = amountMinor,
        ["currency"] = "INR",
        ["kind"] = "expense",
        ["merchant"] = "ZERODHA",
        ["accountkey"] = "ACME:ACCOUNT:9012",
        ["walletaccount"] = "wallet-acc-1",
        ["category"] = "cat-invest",
        ["status"] = "Review",
        ["reasons"] = "grounded_amount",
        ["templateid"] = null,
        ["walletrecordid"] = null,
        ["syncmarker"] = null,
        ["reference"] = "ZP9988",
    };

    [Fact]
    public async Task Learn_FromCorrectedRow_TeachesTemplateMappingAndCategory()
    {
        await using var t = await TestVault.Open();
        await EnsureVault(t);
        var access = Access("alice");
        var learning = Learning(t, access);
        await SeedTransaction(t, "tx-1", BaseValues(99900, ExampleBody));

        var outcome = await learning.LearnFromTransactionAsync("tx-1", null, CancellationToken.None);
        Assert.True(outcome.MappingLearned);
        Assert.True(outcome.CategoryLearned);
        Assert.False(string.IsNullOrWhiteSpace(outcome.TemplateId));
        Assert.Equal("", outcome.TemplateSkipReason);

        var templates = await Rows(t, SmsIngestService.TemplatesPath);
        var template = Assert.Single(templates);
        var templateValues = template!["values"]!.AsObject();
        Assert.True(templateValues["enabled"]!.GetValue<bool>());
        Assert.Equal("manual", templateValues["origin"]!.GetValue<string>());

        var mappings = await Rows(t, WalletSmsLearningService.MappingsPath);
        var mapping = Assert.Single(mappings);
        Assert.Equal("wallet-acc-1", mapping!["values"]!.AsObject()["walletaccountid"]!.GetValue<string>());

        var categories = await Rows(t, WalletSmsLearningService.CategoriesPath);
        var category = Assert.Single(categories);
        Assert.Equal("cat-invest", category!["values"]!.AsObject()["categoryid"]!.GetValue<string>());
        Assert.Equal("zerodha", category!["values"]!.AsObject()["merchantkey"]!.GetValue<string>());

        // The learned format now parses the next SMS in the same format, and ingest counts the hit.
        var ingest = Ingest(t, access, learning);
        var parsed = await ingest.IngestForSubjectAsync(
            new SmsIngestRequest("ACME-BANK", "ACME: You paid Rs.450.00 to GROWW on 21/12/2026 ref ZP7711", Received, null, null),
            CancellationToken.None);
        Assert.Equal("created", parsed.Outcome);
        Assert.Equal(45000, parsed.AmountMinor);
        Assert.Equal("GROWW", parsed.Merchant);
        var after = await Rows(t, SmsIngestService.TemplatesPath);
        Assert.Equal(1, after[0]!["values"]!.AsObject()["hits"]!.GetValue<long>());
    }

    [Fact]
    public async Task Learn_IsIdempotent()
    {
        await using var t = await TestVault.Open();
        await EnsureVault(t);
        var learning = Learning(t, Access("alice"));
        await SeedTransaction(t, "tx-1", BaseValues(99900, ExampleBody));

        var first = await learning.LearnFromTransactionAsync("tx-1", null, CancellationToken.None);
        var second = await learning.LearnFromTransactionAsync("tx-1", null, CancellationToken.None);
        Assert.Equal(first.TemplateId, second.TemplateId);
        Assert.Single(await Rows(t, SmsIngestService.TemplatesPath));
        Assert.Single(await Rows(t, WalletSmsLearningService.MappingsPath));
        Assert.Single(await Rows(t, WalletSmsLearningService.CategoriesPath));
    }

    [Fact]
    public async Task Learn_SkipsTemplateWhenCorrectedAmountIsNotInBody()
    {
        await using var t = await TestVault.Open();
        await EnsureVault(t);
        var learning = Learning(t, Access("alice"));
        await SeedTransaction(t, "tx-1", BaseValues(11100, ExampleBody));

        var outcome = await learning.LearnFromTransactionAsync("tx-1", null, CancellationToken.None);
        Assert.Null(outcome.TemplateId);
        Assert.Equal("amount_not_in_body", outcome.TemplateSkipReason);
        Assert.True(outcome.MappingLearned);
        Assert.Empty(await t.Db.VaultFiles.Where(f => f.Path == SmsIngestService.TemplatesPath).ToListAsync());
    }

    [Fact]
    public async Task Learn_SkipsTemplateWhenRawBodyAlreadyDeleted()
    {
        await using var t = await TestVault.Open();
        await EnsureVault(t);
        var learning = Learning(t, Access("alice"));
        await SeedTransaction(t, "tx-1", BaseValues(99900, null));

        var outcome = await learning.LearnFromTransactionAsync("tx-1", null, CancellationToken.None);
        Assert.Null(outcome.TemplateId);
        Assert.Equal("no_raw_body", outcome.TemplateSkipReason);
        Assert.True(outcome.MappingLearned);
    }

    [Fact]
    public async Task CloudSuggest_IsOffByDefaultAndSendsNothing()
    {
        var service = new WalletSmsCloudSuggestService(Access("alice"));
        Assert.False(WalletSmsCloudSuggestService.CloudAiEnabled);
        var suggestion = await service.SuggestAsync("ACME-BANK", ExampleBody, CancellationToken.None);
        Assert.False(suggestion.Enabled);
        Assert.Equal("cloud_ai_off", suggestion.Reason);
        Assert.Null(suggestion.Merchant);
    }
}
