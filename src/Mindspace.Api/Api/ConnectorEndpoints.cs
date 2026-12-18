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
    }

    public sealed record SaveConnector(string Secret);
    public sealed record InvokeConnector(string? Action);
    public sealed record GrantConnector(string Action);
}
