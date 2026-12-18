using System.ComponentModel;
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
    [Description("Store this account's mock-connector secret. It is encrypted at rest per user and is not returned. No other connector is available, and nothing is sent.")]
    public async Task<object> Save(string secret, CancellationToken cancellationToken = default)
    {
        await connectors.SaveAsync(ConnectorService.Mock, secret, cancellationToken);
        return new { connector = ConnectorService.Mock, configured = true };
    }

    [McpServerTool(Name = "disconnect_connector", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Delete this account's mock-connector secret and revoke all its action authorizations. The page and vault are unchanged.")]
    public async Task<object> Disconnect(CancellationToken cancellationToken = default)
    {
        await connectors.DisconnectAsync(ConnectorService.Mock, cancellationToken);
        return new { connector = ConnectorService.Mock, configured = false };
    }

    [McpServerTool(Name = "invoke_mock_connector", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Run one declared mock-connector capability and report only the secret's length. Actions: health (read), count-secret (default), send-test (external effect; returns authorization_required until the owner grants it in Connectors). The mock sends nothing outside this server and never returns the secret. Rate limited to 30 calls per minute per account and action.")]
    public Task<ConnectorResult> Invoke(string? action = null, CancellationToken cancellationToken = default) =>
        connectors.InvokeAsync(ConnectorService.Mock, cancellationToken, action);
}
