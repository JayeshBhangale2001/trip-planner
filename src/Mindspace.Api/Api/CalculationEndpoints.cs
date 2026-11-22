using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Api;

public static class CalculationEndpoints
{
    public static void MapCalculationEndpoints(this WebApplication app)
    {
        app.MapPost("/api/vault/calculations/preview", async (string? vault, CalculationPreviewRequest body, VaultService vaults, CancellationToken ct) =>
        {
            await vaults.OpenAsync(vault, ct);
            var names = (body.InputNames ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            return Results.Ok(CalculationRuntime.Preview(body.Source ?? "", body.InputsJson ?? "{}", body.Clock, body.Seed, names));
        });
    }

    public sealed record CalculationPreviewRequest(string? Source, string? InputsJson, string? InputNames, string? Clock, int Seed);
}
