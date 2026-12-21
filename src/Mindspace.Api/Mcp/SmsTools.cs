using System.ComponentModel;
using System.Text.Json.Nodes;
using Mindspace.Infrastructure.Sms;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

/// <summary>MCP surface for the Wallet SMS app: sync one reviewed transaction (or the
/// eligible auto-sync sweep) to Wallet by BudgetBakers through the generic connector
/// framework, and register/revoke phone devices for SMS ingest. Device tokens are
/// shown once at registration; hashes are never returned here.</summary>
[McpServerToolType]
public sealed class SmsTools(WalletSmsSyncService sync, SmsIngestService ingest, WalletSmsLearningService learning, WalletSmsImportService import)
{
    [McpServerTool(Name = "sync_wallet_sms_transaction", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Sync one Wallet SMS transaction (by its Transactions row id) from the Wallet SMS vault to Wallet by BudgetBakers. The reconciliation marker is persisted first and Wallet is checked by marker before posting, so a retry never double-posts. Account and category resolve from AccountMappings/MerchantCategories (or values set on the transaction in Review); transfers and repayments need both sides resolved. Unresolved rows stay in Review with a sync_blocked reason; throttled or unconfirmed Wallet answers become Uncertain. On success the row is Synced, its Wallet record id is stored, and the raw SMS body is deleted. Needs the wallet-budgetbakers connector connected and create-record/create-transfer granted in Connectors. Writes are spaced at least 20 seconds apart in Wallet.")]
    public Task<WalletSmsSyncOutcome> SyncTransaction(string transaction_id, string? vault = null, CancellationToken cancellationToken = default) =>
        sync.SyncTransactionAsync(transaction_id, vault, cancellationToken);

    [McpServerTool(Name = "sync_eligible_wallet_sms_transactions", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Auto-sync sweep for the Wallet SMS vault: posts only Review expenses with a positive grounded amount and a confirmed account mapping (at most max_items, default 50). Transfers, repayments, income and uncertain rows always stay in Review for a human. Each transaction follows the same marker-first, reconcile-before-posting rules as sync_wallet_sms_transaction.")]
    public Task<WalletSmsAutoSyncOutcome> SyncEligible(string? vault = null, int max_items = WalletSmsSyncService.AutoSyncCap, CancellationToken cancellationToken = default) =>
        sync.AutoSyncAsync(vault, max_items, cancellationToken);

    [McpServerTool(Name = "register_sms_device", Destructive = false, UseStructuredContent = true)]
    [Description("Register a phone as an SMS ingest device for the Wallet SMS vault (default vault 'Wallet SMS'). Returns the device id and the raw device token exactly once — store it on the phone (SecureStore); only its hash is kept server-side. The token is scoped to this account and vault and can be revoked by device id.")]
    public async Task<object> RegisterDevice(string label, string? vault = null, CancellationToken cancellationToken = default)
    {
        var created = await ingest.RegisterDeviceAsync(label, vault, cancellationToken);
        return new
        {
            id = created.Device.Id,
            label = created.Device.Label,
            vault = created.Device.VaultName,
            token = created.RawToken,
            tokenPrefix = created.Device.TokenPrefix,
            createdAt = created.Device.CreatedAt,
        };
    }

    [McpServerTool(Name = "learn_wallet_sms_transaction", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Learn from one corrected Wallet SMS Review transaction: compiles a reusable SMS format template from the raw SMS plus the corrected values (only when each value is located verbatim and unambiguous), upserts the account mapping when walletaccount is set, and upserts the merchant category when category is set. Anything ambiguous is skipped with a reason in the outcome. Writes only inside the Wallet SMS vault; never calls Wallet.")]
    public Task<WalletSmsLearnOutcome> LearnTransaction(string transaction_id, string? vault = null, CancellationToken cancellationToken = default) =>
        learning.LearnFromTransactionAsync(transaction_id, vault, cancellationToken);

    [McpServerTool(Name = "preview_wallet_sms_import", Destructive = false, UseStructuredContent = true)]
    [Description("Preview a one-time import from the old wallet-sms-sync app: pass the decrypted LocalBackup snapshot JSON (entries/mappings/rules/catalog). Applies the 30-day window, converts amounts exactly, flags already-present rows, and writes nothing.")]
    public async Task<WalletSmsImportPreview> PreviewImport(string snapshot_json, string? vault = null, CancellationToken cancellationToken = default)
    {
        var snapshot = JsonNode.Parse(snapshot_json)?.AsObject()
            ?? throw new InvalidOperationException("snapshot_json must be a JSON object.");
        return await import.PreviewAsync(snapshot, vault, DateTimeOffset.UtcNow, cancellationToken);
    }

    [McpServerTool(Name = "apply_wallet_sms_import", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Apply the previewed old wallet-sms-sync import (same decrypted snapshot JSON): appends Transactions rows in the 30-day window, skips invalid or inexact amounts, deduplicates against existing rows, and upserts account mappings and merchant categories (category names from the old catalog). Old learned templates are counted and skipped, not converted.")]
    public async Task<WalletSmsImportApplyOutcome> ApplyImport(string snapshot_json, string? vault = null, CancellationToken cancellationToken = default)
    {
        var snapshot = JsonNode.Parse(snapshot_json)?.AsObject()
            ?? throw new InvalidOperationException("snapshot_json must be a JSON object.");
        return await import.ApplyAsync(snapshot, vault, DateTimeOffset.UtcNow, cancellationToken);
    }
}
