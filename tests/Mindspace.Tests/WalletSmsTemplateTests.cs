using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Sms;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

/// <summary>The C# MCP install recipe (prepare_wallet_sms_install) mirrored against
/// the shared TS starter: fresh plan creates the six Wallet SMS databases, the Wallet component
/// presets, the app
/// and the registry entry; a re-plan refuses and leaves existing rows untouched.</summary>
public sealed class WalletSmsTemplateTests
{
    private static readonly string[] ExpectedTxProperties =
    [
        "name", "fingerprint", "sender", "rawbody", "receivedat", "transactiondate",
        "amountminor", "currency", "kind", "merchant", "accountkey", "walletaccount",
        "category", "status", "reasons", "templateid", "walletrecordid", "syncmarker", "reference",
    ];

    [Fact]
    public async Task WalletSms_install_creates_databases_app_and_registry_then_preserves_rows()
    {
        await using var t = await TestVault.Open();
        var apps = new AppCompositionService(t.Vault);
        var plan = await apps.PlanWalletSms();
        var ops = plan.EnumerateArray().Select(op => new CommandOperation(op.GetProperty("kind").GetString()!, op.GetProperty("path").GetString()!, op.GetProperty("text").GetString(), op.TryGetProperty("expectedRevision", out var revision) ? revision.GetInt64() : null)).ToList();

        Assert.Equal(
            [
                "Wallet SMS/Transactions.database.json",
                "Wallet SMS/AccountMappings.database.json",
                "Wallet SMS/MerchantCategories.database.json",
                "Wallet SMS/Templates.database.json",
                "Wallet SMS/Devices.database.json",
                "Wallet SMS/Settings.database.json",
                "Components/Wallet/Merchant title.app-component.json",
                "Components/Wallet/Amount value.app-component.json",
                "Components/Wallet/Category value.app-component.json",
                "Components/Wallet/Date value.app-component.json",
                "Components/Wallet/Status value.app-component.json",
                "Components/Wallet/Review button.app-component.json",
                "Components/Wallet/Needs review metric.app-component.json",
                "Components/Wallet/Synced metric.app-component.json",
                "Apps/WalletSms.app.json",
                "Mindspace.apps.json",
            ],
            ops.Select(op => op.Path).ToList());

        var commands = new CommandService(t.Db);
        await commands.Submit(null, "install-wallet-sms", ops, default);

        Assert.Equal("Apps/WalletSms.app.json", (await apps.Read(null, "Apps/WalletSms.app.json")).Path);

        var tx = JsonNode.Parse((await t.Vault.ReadAsync(null, "Wallet SMS/Transactions.database.json", default)).Text!)!.AsObject();
        Assert.Equal(ExpectedTxProperties, tx["properties"]!.AsArray().Select(p => p!["id"]!.GetValue<string>()).ToList());
        // The TS and C# schemas share property ids; the merchant column is the parsed one.
        Assert.Equal("Parsed merchant", tx["properties"]!.AsArray().Single(p => p!["id"]!.GetValue<string>() == "merchant")!["name"]!.GetValue<string>());

        var mappings = JsonNode.Parse((await t.Vault.ReadAsync(null, "Wallet SMS/AccountMappings.database.json", default)).Text!)!.AsObject();
        var accountColumn = mappings["properties"]!.AsArray().Single(p => p!["id"]!.GetValue<string>() == "walletaccountname");
        Assert.Equal("To Wallet account", accountColumn!["name"]!.GetValue<string>());

        // A reviewed row survives verbatim: re-planning refuses because the app file
        // already exists (same rule as gym), and nothing is rewritten.
        tx["rows"] = JsonSerializer.SerializeToNode(new[]
        {
            new { id = "tx-keep", created = "2026-12-20", updated = "2026-12-20", values = new { name = "DMART", status = "Review" } },
        });
        var txFile = await t.Vault.ReadAsync(null, "Wallet SMS/Transactions.database.json", default);
        await t.Vault.WriteTextAsync(null, txFile.Path, tx.ToJsonString(), null, txFile.Revision, false, default);
        var kept = (await t.Vault.ReadAsync(null, "Wallet SMS/Transactions.database.json", default)).Text;
        await Assert.ThrowsAsync<VaultException>(() => apps.PlanWalletSms());
        Assert.Equal(kept, (await t.Vault.ReadAsync(null, "Wallet SMS/Transactions.database.json", default)).Text);

        var query = await apps.Query("review", "{}", null, null, "Apps/WalletSms.app.json");
        Assert.Equal(1, query.Result.GetProperty("count").GetInt32());
        Assert.Equal(SmsIngestService.TransactionsPath, query.Path);
    }
}
