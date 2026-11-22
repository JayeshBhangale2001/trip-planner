using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Api;

public static class CommandEndpoints
{
    public static void MapCommandEndpoints(this WebApplication app)
    {
        app.MapPost("/api/vault/commands", async (string? vault, CommandRequest body, CommandService commands, CancellationToken ct) =>
            Results.Ok(await commands.Submit(vault, body.Key, body.Operations ?? [], ct)));
        app.MapGet("/api/vault/commands", async (string? vault, CommandService commands, CancellationToken ct) =>
            Results.Ok(await commands.List(vault, ct)));
        app.MapPost("/api/vault/commands/undo", async (string? vault, string key, CommandService commands, CancellationToken ct) =>
            Results.Ok(await commands.Undo(vault, key, ct)));
        app.MapGet("/api/vault/trash", async (string? vault, CommandService commands, CancellationToken ct) =>
            Results.Ok(await commands.Trash(vault, ct)));
    }

    public sealed record CommandRequest(string Key, IReadOnlyList<CommandOperation>? Operations);
}
