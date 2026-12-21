using System.Text.Json.Nodes;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Api;

public static class ConnectorEndpoints
{
    public static void MapConnectorEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/connectors");
        group.MapGet("", (ConnectorService service, CancellationToken ct) => service.ListAsync(ct));
        group.MapPost("/mock", async (SaveConnector body, ConnectorService service, CancellationToken ct) =>
        {
            await service.SaveAsync(ConnectorService.Mock, body.Secret, ct);
            return Results.Ok(new { connector = ConnectorService.Mock, configured = true });
        });
        group.MapDelete("/mock", async (ConnectorService service, CancellationToken ct) =>
        {
            await service.DisconnectAsync(ConnectorService.Mock, ct);
            return Results.NoContent();
        });
        group.MapPost("/mock/invoke", (InvokeConnector? body, ConnectorService service, CancellationToken ct) =>
            service.InvokeAsync(ConnectorService.Mock, ct, body?.Action));
        group.MapPost("/mock/grants", async (GrantConnector body, ConnectorService service, CancellationToken ct) =>
        {
            await service.GrantAsync(ConnectorService.Mock, body.Action, ct);
            return Results.Ok(new { connector = ConnectorService.Mock, action = body.Action, granted = true });
        });
        group.MapDelete("/mock/grants/{action}", async (string action, ConnectorService service, CancellationToken ct) =>
        {
            await service.RevokeAsync(ConnectorService.Mock, action, ct);
            return Results.NoContent();
        });

        // Generic routes: the same shape works for every registered connector
        // (mock, wallet-budgetbakers, and future connectors).
        group.MapPost("/{connector}", async (string connector, SaveConnector body, ConnectorService service, CancellationToken ct) =>
        {
            await service.SaveAsync(connector, body.Secret, ct);
            return Results.Ok(new { connector, configured = true });
        });
        group.MapDelete("/{connector}", async (string connector, ConnectorService service, CancellationToken ct) =>
        {
            await service.DisconnectAsync(connector, ct);
            return Results.NoContent();
        });
        group.MapPost("/{connector}/invoke", (string connector, InvokeConnector? body, ConnectorService service, CancellationToken ct) =>
            service.InvokeAsync(connector, body?.Action, body?.Payload, ct));
        group.MapPost("/{connector}/grants", async (string connector, GrantConnector body, ConnectorService service, CancellationToken ct) =>
        {
            await service.GrantAsync(connector, body.Action, ct);
            return Results.Ok(new { connector, action = body.Action, granted = true });
        });
        group.MapDelete("/{connector}/grants/{action}", async (string connector, string action, ConnectorService service, CancellationToken ct) =>
        {
            await service.RevokeAsync(connector, action, ct);
            return Results.NoContent();
        });
    }

    public sealed record SaveConnector(string Secret);
    public sealed record InvokeConnector(string? Action, JsonObject? Payload = null);
    public sealed record GrantConnector(string Action);
}
