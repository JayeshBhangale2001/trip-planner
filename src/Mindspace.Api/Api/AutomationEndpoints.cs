using Mindspace.Infrastructure.Vault;
namespace Mindspace.Api.Api;
public static class AutomationEndpoints
{
    public static void MapAutomationEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/automations");
        group.MapGet("", (string vault, AutomationService service, CancellationToken ct) => service.ListAsync(vault, ct));
        group.MapPost("", (string vault, SaveAutomation body, AutomationService service, CancellationToken ct) => service.SaveAsync(vault, body.Input, body.Id, body.Revision, ct));
        group.MapPost("/{id:guid}/enabled", (string vault, Guid id, SetAutomationEnabled body, AutomationService service, CancellationToken ct) => service.SetEnabledAsync(vault, id, body.Enabled, body.Revision, ct));
        group.MapPost("/run-due", (string vault, AutomationService service, CancellationToken ct) => service.RunDueAsync(vault, ct));
        group.MapGet("/runs", (string vault, AutomationService service, CancellationToken ct) => service.RunsAsync(vault, ct));
        group.MapPost("/runs/{runId:guid}/retry", (string vault, Guid runId, AutomationService service, CancellationToken ct) => service.RetryRunAsync(vault, runId, ct));
        group.MapPost("/runs/{runId:guid}/cancel", (string vault, Guid runId, AutomationService service, CancellationToken ct) => service.CancelRunAsync(vault, runId, ct));
        group.MapDelete("/{id:guid}", async (string vault, Guid id, AutomationService service, CancellationToken ct) => { await service.DeleteAsync(vault, id, ct); return Results.NoContent(); });
    }
    public sealed record SaveAutomation(AutomationInput Input, Guid? Id = null, long? Revision = null);
    public sealed record SetAutomationEnabled(bool Enabled, long Revision);
}
