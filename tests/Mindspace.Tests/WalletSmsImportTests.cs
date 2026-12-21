using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Sms;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

/// <summary>Synthetic old-app snapshot fixtures only — no real SMS content anywhere.</summary>
public sealed class WalletSmsImportTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 21, 12, 0, 0, TimeSpan.Zero);

    private static VaultAccessContext Access(string subject)
    {
        var access = new VaultAccessContext();
        access.SetActor(new Actor(Guid.NewGuid(), subject, false, subject, subject + "@example.test", null, null));
        return access;
    }

    private static async Task<WalletSmsImportService> Service(TestVault t, VaultAccessContext access)
    {
        if (!await t.Db.Vaults.AnyAsync(v => v.Name == SmsIngestService.DefaultVault))
        {
            t.Db.Vaults.Add(new Vault { Id = Guid.NewGuid(), Name = SmsIngestService.DefaultVault, CreatedAt = DateTimeOffset.UtcNow });
            await t.Db.SaveChangesAsync();
        }
        var vaults = new VaultService(t.Db);
        return new WalletSmsImportService(vaults, access, new WalletSmsLearningService(vaults, access));
    }

    private static long EpochMs(int year, int month, int day) =>
        new DateTimeOffset(year, month, day, 10, 0, 0, TimeSpan.Zero).ToUnixTimeMilliseconds();

    private static JsonObject Entry(string id, string status, string parsedJson, string? categoryId = null, string? remoteId = null, long createdMs = 0) => new()
    {
        ["id"] = id,
        ["fingerprint"] = "old-fp-" + id,
        ["parsed"] = parsedJson,
        ["status"] = status,
        ["sourceId"] = "ACME-BANK",
        ["sourceAccount"] = "wallet-acc-1",
        ["categoryId"] = categoryId,
        ["remoteId"] = remoteId,
        ["createdAt"] = createdMs == 0 ? EpochMs(2026, 12, 20) : createdMs,
    };

    private static JsonObject Snapshot() => new()
    {
        ["entries"] = new JsonArray
        {
            Entry("e1", "SYNCED", """{"kind":"EXPENSE","amount":"250.50","currency":"INR","accountKey":"ACME:ACCOUNT:9012","merchant":"DEMO CAFE","occurredAt":"2026-12-20T10:00:00Z","reference":"REF1"}""", "cat-food", "w-1"),
            Entry("e2", "REVIEW", """{"kind":"EXPENSE","amount":"100.00","currency":"INR","accountKey":"ACME:ACCOUNT:9012","merchant":"OLD SHOP","occurredAt":"2026-10-01T10:00:00Z"}""", null, null, EpochMs(2026, 10, 1)),
            Entry("e3", "REVIEW", """{"kind":"EXPENSE","amount":"10.005","currency":"INR","accountKey":"ACME:ACCOUNT:9012","merchant":"ODD","occurredAt":"2026-12-20T10:00:00Z"}"""),
            Entry("e4", "REVIEW", """{"kind":"EXPENSE","amount":null,"currency":"INR","accountKey":"ACME:ACCOUNT:9012","merchant":"NOAMT","occurredAt":"2026-12-20T10:00:00Z"}"""),
        },
        ["mappings"] = new JsonArray
        {
            new JsonObject { ["key"] = "ACME:ACCOUNT:9012", ["accountId"] = "wallet-acc-1" },
        },
        ["rules"] = new JsonArray
        {
            new JsonObject { ["merchant"] = "Demo Cafe", ["categoryId"] = "cat-food" },
        },
        ["catalog"] = new JsonArray
        {
            new JsonObject { ["id"] = "cat-food", ["type"] = "categories", ["name"] = "Food & Drink" },
            new JsonObject { ["id"] = "wallet-acc-1", ["type"] = "accounts", ["name"] = "Main account" },
        },
        ["templates"] = new JsonArray { new JsonObject { ["id"] = "old-tpl" } },
    };

    private static async Task<JsonArray> Rows(TestVault t, string path)
    {
        var file = await t.Vault.ReadAsync(SmsIngestService.DefaultVault, path, CancellationToken.None);
        return JsonNode.Parse(file.Text!)!.AsObject()["rows"]!.AsArray();
    }

    [Fact]
    public async Task Import_PreviewAppliesWindowAndWritesNothing()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));

        var preview = await service.PreviewAsync(Snapshot(), null, Now, CancellationToken.None);
        Assert.Equal(SmsIngestService.DefaultVault, preview.Vault);
        Assert.Equal(4, preview.Total);
        Assert.Equal(1, preview.Importable);
        Assert.Equal(1, preview.SkippedOutsideWindow);
        Assert.Equal(2, preview.SkippedInvalid);
        Assert.Equal(1, preview.TemplatesSkipped);
        Assert.Empty(await t.Db.VaultFiles.Where(f => f.Path == SmsIngestService.TransactionsPath).ToListAsync());

        var e1 = preview.Entries.Single(e => e.EntryId == "e1");
        Assert.Equal("importable", e1.Outcome);
        Assert.Equal(25050, e1.AmountMinor);
        Assert.Equal("Synced", e1.Status);
        Assert.Equal("outside_window", preview.Entries.Single(e => e.EntryId == "e2").Reason);
        Assert.Equal("amount_not_exact", preview.Entries.Single(e => e.EntryId == "e3").Reason);
        Assert.Equal("missing_amount", preview.Entries.Single(e => e.EntryId == "e4").Reason);
    }

    [Fact]
    public async Task Import_ApplyCreatesMappedRowsAndUpsertsThenDeduplicates()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));

        var outcome = await service.ApplyAsync(Snapshot(), null, Now, CancellationToken.None);
        Assert.Equal(1, outcome.Created);
        Assert.Equal(0, outcome.AlreadyPresent);
        Assert.Equal(3, outcome.Skipped);
        Assert.Equal(1, outcome.MappingsUpserted);
        Assert.Equal(1, outcome.CategoriesUpserted);

        var rows = await Rows(t, SmsIngestService.TransactionsPath);
        var row = Assert.Single(rows);
        var values = row!["values"]!.AsObject();
        Assert.Equal("Synced", values["status"]!.GetValue<string>());
        Assert.Equal(25050, values["amountminor"]!.GetValue<long>());
        Assert.Equal("DEMO CAFE", values["merchant"]!.GetValue<string>());
        Assert.Equal("cat-food", values["category"]!.GetValue<string>());
        Assert.Equal("w-1", values["walletrecordid"]!.GetValue<string>());
        Assert.Null(values["rawbody"]);
        Assert.Contains("imported:old-app", values["reasons"]!.GetValue<string>());

        var mappings = await Rows(t, WalletSmsLearningService.MappingsPath);
        Assert.Equal("wallet-acc-1", Assert.Single(mappings)!["values"]!.AsObject()["walletaccountid"]!.GetValue<string>());

        var categories = await Rows(t, WalletSmsLearningService.CategoriesPath);
        var categoryValues = Assert.Single(categories)!["values"]!.AsObject();
        Assert.Equal("demo cafe", categoryValues["merchantkey"]!.GetValue<string>());
        Assert.Equal("cat-food", categoryValues["categoryid"]!.GetValue<string>());
        Assert.Equal("Food & Drink", categoryValues["categoryname"]!.GetValue<string>());

        var again = await service.ApplyAsync(Snapshot(), null, Now, CancellationToken.None);
        Assert.Equal(0, again.Created);
        Assert.Equal(1, again.AlreadyPresent);
        Assert.Single(await Rows(t, SmsIngestService.TransactionsPath));
        Assert.Single(await Rows(t, WalletSmsLearningService.CategoriesPath));
    }
}
