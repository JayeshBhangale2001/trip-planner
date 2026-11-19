using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Api;

public static class VaultSharingEndpoints
{
    public static void MapVaultSharingEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/vault/sharing");
        group.MapGet("", (string vault, VaultSharingService shares, CancellationToken ct) => shares.ListAsync(vault, ct));
        group.MapPost("/invites", (InviteBody body, VaultSharingService shares, CancellationToken ct) =>
            shares.InviteAsync(body.Vault, body.Email, body.Role, ct));
        group.MapPost("/accept", async (AcceptBody body, VaultSharingService shares, CancellationToken ct) =>
        {
            var vault = await shares.AcceptAsync(body.Code, ct);
            return Results.Ok(new { name = vault.Name, displayName = vault.DisplayName });
        });
        group.MapDelete("/invites/{id:guid}", async (string vault, Guid id, VaultSharingService shares, CancellationToken ct) =>
        {
            await shares.RevokeInviteAsync(vault, id, ct);
            return Results.NoContent();
        });
        group.MapDelete("/members/{subject}", async (string vault, string subject, VaultSharingService shares, CancellationToken ct) =>
        {
            await shares.RevokeMemberAsync(vault, subject, ct);
            return Results.NoContent();
        });
    }

    public sealed record InviteBody(string Vault, string? Email, string? Role);
    public sealed record AcceptBody(string? Code);
}
