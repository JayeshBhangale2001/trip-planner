using Mindspace.Infrastructure.Vault;
namespace Mindspace.Api.Api;
public static class ReminderEndpoints
{
    public static void MapReminderEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/reminders");
        group.MapGet("", (string vault, ReminderService service, CancellationToken ct) => service.ListAsync(vault, ct));
        group.MapPost("", (string vault, SaveReminder body, ReminderService service, CancellationToken ct) => service.SaveAsync(vault, body.Input, body.Id, body.Revision, ct));
        group.MapPost("/{id:guid}/dismiss", async (string vault, Guid id, DismissReminder body, ReminderService service, CancellationToken ct) => { await service.DismissAsync(vault, id, body.Through, ct); return Results.NoContent(); });
        group.MapPost("/{id:guid}/enabled", (string vault, Guid id, SetReminderEnabled body, ReminderService service, CancellationToken ct) => service.SetEnabledAsync(vault, id, body.Enabled, body.Revision, ct));
        group.MapGet("/runs", (string vault, ReminderService service, CancellationToken ct) => service.RunsAsync(vault, ct));
        group.MapDelete("/{id:guid}", async (string vault, Guid id, ReminderService service, CancellationToken ct) => { await service.DeleteAsync(vault, id, ct); return Results.NoContent(); });
    }
    public sealed record SaveReminder(ReminderInput Input, Guid? Id = null, long? Revision = null);
    public sealed record DismissReminder(DateTimeOffset Through);
    public sealed record SetReminderEnabled(bool Enabled, long Revision);
}
