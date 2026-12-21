using System.ComponentModel;
using System.Text.Json.Nodes;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class ConnectorTools(ConnectorService connectors)
{
    [McpServerTool(Name = "list_connectors", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List versioned connector contracts for this account: declared reads/actions/triggers, effects, whether each action needs explicit authorization, this account's granted actions, and the per-minute rate limit. It says whether the mock connector is configured. It never returns a secret.")]
    public Task<IReadOnlyList<ConnectorStatus>> List(CancellationToken cancellationToken = default) => connectors.ListAsync(cancellationToken);

    [McpServerTool(Name = "save_connector_credential", Destructive = false, UseStructuredContent = true)]
    [Description("Store this account's connector secret (default mock; wallet-budgetbakers for Wallet by BudgetBakers). It is encrypted at rest per user and is not returned. Nothing is sent.")]
    public async Task<object> Save(string secret, string connector = ConnectorService.Mock, CancellationToken cancellationToken = default)
    {
        await connectors.SaveAsync(connector, secret, cancellationToken);
        return new { connector, configured = true };
    }

    [McpServerTool(Name = "disconnect_connector", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Delete this account's connector secret (default mock; wallet-budgetbakers for Wallet) and revoke all its action authorizations. The page and vault are unchanged.")]
    public async Task<object> Disconnect(string connector = ConnectorService.Mock, CancellationToken cancellationToken = default)
    {
        await connectors.DisconnectAsync(connector, cancellationToken);
        return new { connector, configured = false };
    }

    [McpServerTool(Name = "invoke_mock_connector", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Run one declared mock-connector capability and report only the secret's length. Actions: health (read), count-secret (default), send-test (external effect; returns authorization_required until the owner grants it in Connectors). The mock sends nothing outside this server and never returns the secret. Rate limited to 30 calls per minute per account and action.")]
    public Task<ConnectorResult> Invoke(string? action = null, CancellationToken cancellationToken = default) =>
        connectors.InvokeAsync(ConnectorService.Mock, cancellationToken, action);

    [McpServerTool(Name = "invoke_connector", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Run one declared capability of any granted connector (mock or wallet-budgetbakers). External-effect actions return authorization_required until the owner grants them in Connectors. Wallet actions: list-accounts, list-categories, find-by-marker (payload {marker}), create-record (payload {accountId, amountMinor signed, currencyCode, categoryId?, counterParty?, title?, marker, recordDate?}), create-transfer (payload {accountId source, destinationAccountId, amountMinor, currencyCode, marker}). Writes are spaced at least 20 seconds apart. The stored secret is never returned. Rate limited to 30 calls per minute per account, connector and action.")]
    public Task<ConnectorInvokeResult> InvokeConnector(string connector, string? action = null, string? payloadJson = null, CancellationToken cancellationToken = default)
    {
        JsonObject? payload = null;
        if (!string.IsNullOrWhiteSpace(payloadJson))
        {
            payload = JsonNode.Parse(payloadJson) as JsonObject
                ?? throw new VaultException("payloadJson must be a JSON object.");
        }
        return connectors.InvokeAsync(connector, action, payload, cancellationToken);
    }
}
