using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Sms;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

/// <summary>Synthetic fixtures only — no real SMS content anywhere in this file.</summary>
public sealed class SmsIngestTests
{
    private static readonly DateTimeOffset Received = new(2026, 12, 20, 10, 0, 0, TimeSpan.FromHours(5.5));
    private const string SpentBody = "INR 1,250.00 spent on DMART Card ending xx1234 on 20 Dec 2026 at 9:41 AM";

    private static VaultAccessContext Access(string subject, string? scope = null)
    {
        var access = new VaultAccessContext();
        access.SetActor(new Actor(Guid.NewGuid(), subject, false, subject, subject + "@example.test", scope is null ? null : Guid.NewGuid(), scope));
        return access;
    }

    private static async Task<SmsIngestService> Service(TestVault t, VaultAccessContext access)
    {
        if (!await t.Db.Vaults.AnyAsync(v => v.Name == SmsIngestService.DefaultVault))
        {
            t.Db.Vaults.Add(new Vault { Id = Guid.NewGuid(), Name = SmsIngestService.DefaultVault, CreatedAt = DateTimeOffset.UtcNow });
            await t.Db.SaveChangesAsync();
        }
        return new SmsIngestService(t.Db, new VaultService(t.Db), access, new SmsParser());
    }

    [Fact]
    public async Task DeviceToken_IsMintedOnceStoredAsHashOnlyAndResolvesUntilRevoked()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));
        var created = await service.RegisterDeviceAsync("Jayesh phone", null, CancellationToken.None);
        Assert.StartsWith("msd_", created.RawToken);
        Assert.Equal(SmsIngestService.DefaultVault, created.Device.VaultName);
        Assert.Equal(TokenService.Hash(created.RawToken), created.Device.TokenHash);
        Assert.DoesNotContain(created.RawToken, created.Device.TokenHash);

        var resolved = await service.ResolveDeviceAsync(created.RawToken, CancellationToken.None);
        Assert.NotNull(resolved);
        Assert.Equal("alice", resolved!.Subject);
        Assert.Equal(created.Device.Id, resolved.DeviceId);

        Assert.True(await service.RevokeDeviceAsync(created.Device.Id, CancellationToken.None));
        Assert.Null(await service.ResolveDeviceAsync(created.RawToken, CancellationToken.None));
        Assert.Null(await service.ResolveDeviceAsync("msd_not-a-token", CancellationToken.None));
        Assert.Null(await service.ResolveDeviceAsync("something-else", CancellationToken.None));
    }

    [Fact]
    public async Task Ingest_CreatesReviewRowOnceAndDeduplicatesByFingerprint()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));
        var device = await service.RegisterDeviceAsync("Phone", null, CancellationToken.None);
        var identity = await service.ResolveDeviceAsync(device.RawToken, CancellationToken.None);
        Assert.NotNull(identity);

        var request = new SmsIngestRequest("VM-IDFCBK", SpentBody, Received, null, null);
        var first = await service.IngestDeviceAsync(identity!, request, CancellationToken.None);
        Assert.Equal("created", first.Outcome);
        Assert.Equal("Review", first.Status);
        Assert.Equal(125000, first.AmountMinor);
        Assert.False(string.IsNullOrWhiteSpace(first.TransactionId));

        var second = await service.IngestDeviceAsync(identity!, request, CancellationToken.None);
        Assert.Equal("duplicate", second.Outcome);
        Assert.Equal(first.TransactionId, second.TransactionId);

        var file = await t.Vault.ReadAsync(SmsIngestService.DefaultVault, SmsIngestService.TransactionsPath, CancellationToken.None);
        var rows = JsonNode.Parse(file.Text!)!.AsObject()["rows"]!.AsArray();
        Assert.Single(rows);
        var values = rows[0]!["values"]!.AsObject();
        Assert.Equal("Review", values["status"]!.GetValue<string>());
        Assert.Equal(SpentBody, values["rawbody"]!.GetValue<string>());
        Assert.Equal(125000, values["amountminor"]!.GetValue<long>());
        Assert.Equal("IDFC:CARD:1234", values["accountkey"]!.GetValue<string>());
    }

    [Fact]
    public async Task Ingest_IgnoresOtpAndBalanceOnlyWithoutWritingRows()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));
        var otp = await service.IngestForSubjectAsync(new SmsIngestRequest("AD-HDFCBK", "Your OTP is 482913 for Rs.500.00 spent", Received, null, null), CancellationToken.None);
        Assert.Equal("ignored", otp.Outcome);
        var balance = await service.IngestForSubjectAsync(new SmsIngestRequest("AD-HDFCBK", "Available balance Rs.10,000.00 in account ending 9012", Received, null, null), CancellationToken.None);
        Assert.Equal("ignored", balance.Outcome);
        Assert.Empty(await t.Db.VaultFiles.Where(f => f.Path == SmsIngestService.TransactionsPath).ToListAsync());
    }

    [Fact]
    public async Task Ingest_DeviceCannotWriteAnotherVault()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));
        var device = await service.RegisterDeviceAsync("Phone", null, CancellationToken.None);
        var identity = await service.ResolveDeviceAsync(device.RawToken, CancellationToken.None);
        Assert.NotNull(identity);
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() =>
            service.IngestDeviceAsync(identity!, new SmsIngestRequest("VM-IDFCBK", SpentBody, Received, "Other Vault", null), CancellationToken.None));
    }

    [Fact]
    public async Task Ingest_PastePathUsesSubjectAndEnabledTemplate()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));
        const string example = "ACME: You paid Rs.999.00 to ZERODHA on 20/12/2026 ref ZP9988";
        var spec = LearnedTemplateCompiler.Compile(new Dictionary<string, string>
        {
            ["amount"] = "Rs.999.00", ["merchant"] = "ZERODHA", ["date"] = "20/12/2026", ["reference"] = "ZP9988",
        }, example);
        await t.Vault.WriteTextAsync(SmsIngestService.DefaultVault, SmsIngestService.TemplatesPath,
            WalletSmsSchema.TemplatesDatabaseJson(spec), null, null, true, CancellationToken.None);

        var outcome = await service.IngestForSubjectAsync(
            new SmsIngestRequest("ACME-BANK", "ACME: You paid Rs.450.00 to GROWW on 21/12/2026 ref ZP7711", Received, null, null), CancellationToken.None);
        Assert.Equal("created", outcome.Outcome);
        Assert.Equal(45000, outcome.AmountMinor);
        Assert.Equal("GROWW", outcome.Merchant);
    }

    [Fact]
    public async Task TransactionsSchema_MatchesTheSharedPropertyIds()
    {
        var schema = JsonNode.Parse(WalletSmsSchema.TransactionsDatabaseJson())!.AsObject();
        var ids = schema["properties"]!.AsArray().Select(p => p!["id"]!.GetValue<string>()).ToList();
        Assert.Equal(
            ["name", "fingerprint", "sender", "rawbody", "receivedat", "transactiondate", "amountminor", "currency", "kind", "merchant", "accountkey", "walletaccount", "category", "status", "reasons", "templateid", "walletrecordid", "syncmarker", "reference"],
            ids);
    }

    private static async Task WriteSettingsAsync(TestVault t, bool autoSync, bool reviewFirst)
    {
        var database = JsonNode.Parse(WalletSmsSchema.SettingsDatabaseJson())!.AsObject();
        var values = database["rows"]!.AsArray()[0]!["values"]!.AsObject();
        values["autosync"] = autoSync;
        values["reviewfirst"] = reviewFirst;
        await t.Vault.WriteTextAsync(SmsIngestService.DefaultVault, SmsIngestService.SettingsPath, database.ToJsonString(), null, null, true, CancellationToken.None);
    }

    [Fact]
    public async Task Ingest_ReviewFirstOn_ConfidentExpenseStaysInReview()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));
        await WriteSettingsAsync(t, autoSync: true, reviewFirst: true);

        var outcome = await service.IngestForSubjectAsync(new SmsIngestRequest("VM-IDFCBK", SpentBody, Received, null, null), CancellationToken.None);

        Assert.Equal("created", outcome.Outcome);
        Assert.Equal("Review", outcome.Status);
    }

    [Fact]
    public async Task Ingest_ReviewFirstOff_LandsConfidentExpenseInQueued()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));
        await WriteSettingsAsync(t, autoSync: true, reviewFirst: false);

        var outcome = await service.IngestForSubjectAsync(new SmsIngestRequest("VM-IDFCBK", SpentBody, Received, null, null), CancellationToken.None);

        Assert.Equal("created", outcome.Outcome);
        Assert.Equal("Queued", outcome.Status);
        var file = await t.Vault.ReadAsync(SmsIngestService.DefaultVault, SmsIngestService.TransactionsPath, CancellationToken.None);
        var rows = JsonNode.Parse(file.Text!)!.AsObject()["rows"]!.AsArray();
        Assert.Equal("Queued", rows[0]!["values"]!.AsObject()["status"]!.GetValue<string>());
    }

    [Fact]
    public async Task Ingest_ReviewFirstOff_AmbiguousStillLandsInReview()
    {
        await using var t = await TestVault.Open();
        var service = await Service(t, Access("alice"));
        await WriteSettingsAsync(t, autoSync: true, reviewFirst: false);

        var outcome = await service.IngestForSubjectAsync(
            new SmsIngestRequest("AD-HDFCBK", "INR 500.00 debited and INR 700.00 debited from your account ending 9012", Received, null, null), CancellationToken.None);

        Assert.Equal("created", outcome.Outcome);
        Assert.Equal("Review", outcome.Status);
    }
}
