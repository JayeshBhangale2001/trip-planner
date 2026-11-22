using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Api;

public static class JsPrototypeEndpoints
{
    public static void MapJsPrototypeEndpoints(this WebApplication app)
    {
        app.MapGet("/api/vault/js-prototype", async (string? vault, VaultService vaults, CancellationToken ct) =>
        {
            await vaults.OpenAsync(vault, ct);
            return Results.Ok(JsPrototype.RunFixtures());
        });
    }
}
