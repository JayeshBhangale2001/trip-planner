using System.ComponentModel;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class ConnectorTools(ConnectorService connectors)
{
    [McpServerTool(Name = "list_connectors", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List connectors for this account. The response says whether the mock connector is configured. It does not return the secret.")]
    public Task<IReadOnlyList<ConnectorStatus>> List(CancellationToken cancellationToken = default) => connectors.ListAsync(cancellationToken);

    [McpServerTool(Name = "save_connector_credential", Destructive = false, UseStructuredContent = true)]
    [Description("Store this account's mock-connector secret. It is encrypted at rest and is not returned. No other connector is available, and nothing is sent.")]
    public async Task<object> Save(string secret, CancellationToken cancellationToken = default)
    {
        await connectors.SaveAsync(ConnectorService.Mock, secret, cancellationToken);
        return new { connector = ConnectorService.Mock, configured = true };
    }

    [McpServerTool(Name = "disconnect_connector", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Delete this account's mock-connector secret. The page and vault are unchanged.")]
    public async Task<object> Disconnect(CancellationToken cancellationToken = default)
    {
        await connectors.DisconnectAsync(ConnectorService.Mock, cancellationToken);
        return new { connector = ConnectorService.Mock, configured = false };
    }

    [McpServerTool(Name = "invoke_mock_connector", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Run the local mock connector. It reports the secret length and does not return or send the secret.")]
    public Task<ConnectorResult> Invoke(CancellationToken cancellationToken = default) => connectors.InvokeAsync(ConnectorService.Mock, cancellationToken);
}
