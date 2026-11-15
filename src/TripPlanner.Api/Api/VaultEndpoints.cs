using System.Text;
using TripPlanner.Api.Auth;
using TripPlanner.Infrastructure.Auth;
using TripPlanner.Infrastructure.Vault;

namespace TripPlanner.Api.Api;

public static class VaultEndpoints
{
    public static void MapVaultEndpoints(this WebApplication app)
    {
        app.MapGet("/api/session", (HttpContext context) =>
        {
            var actor = BearerAuthMiddleware.GetActor(context);
            return Results.Ok(new { name = actor.Name, isAdmin = actor.IsAdmin });
        });

        app.MapGet("/api/vaults", async (VaultService vaults, CancellationToken ct) =>
        {
            var rows = await vaults.ListVaultsAsync(ct);
            return Results.Ok(rows.Select(vault => new { id = vault.Id, name = vault.Name, revision = vault.Revision }));
        });

        app.MapPost("/api/vaults", async (CreateVaultBody body, VaultService vaults, CancellationToken ct) =>
        {
            var vault = await vaults.OpenAsync(body.Name, ct);
            return Results.Ok(new { id = vault.Id, name = vault.Name, revision = vault.Revision });
        });

        app.MapGet("/api/vault/snapshot", async (string? vault, VaultService vaults, CancellationToken ct) =>
            Results.Ok(await vaults.SnapshotAsync(vault, ct)));

        app.MapGet("/api/vault/changes", async (string? vault, long since, VaultService vaults, CancellationToken ct) =>
            Results.Ok(await vaults.ChangesAsync(vault, since, ct)));

        app.MapGet("/api/vault/files", async (string? vault, VaultService vaults, CancellationToken ct) =>
            Results.Ok(await vaults.TreeAsync(vault, ct)));

        app.MapGet("/api/vault/file", async (HttpContext context, string path, string? vault, VaultService vaults, CancellationToken ct) =>
        {
            var file = await vaults.ReadAsync(vault, path, ct);
            context.Response.Headers.ETag = $"\"{file.Revision}\"";
            context.Response.Headers["X-Revision"] = file.Revision.ToString();
            if (file.Text is not null)
            {
                context.Response.ContentType = file.ContentType ?? "text/plain; charset=utf-8";
                await context.Response.WriteAsync(file.Text, ct);
                return;
            }

            context.Response.ContentType = file.ContentType ?? "application/octet-stream";
            await context.Response.Body.WriteAsync(file.Bytes ?? [], ct);
        });

        app.MapPut("/api/vault/file", async (HttpContext context, string path, string? vault, VaultService vaults, CancellationToken ct) =>
        {
            using var buffer = new MemoryStream();
            await context.Request.Body.CopyToAsync(buffer, ct);
            var force = string.Equals(context.Request.Headers["X-Force"], "true", StringComparison.OrdinalIgnoreCase);
            long? expected = null;
            if (!force && long.TryParse(context.Request.Headers.IfMatch.ToString().Trim('"'), out var revision)) expected = revision;
            var type = context.Request.ContentType;
            var file = await vaults.WriteBytesAsync(vault, path, buffer.ToArray(), type, expected, ct);
            return Results.Ok(new { path = file.Path, revision = file.Revision });
        });

        app.MapDelete("/api/vault/file", async (string path, string? vault, VaultService vaults, CancellationToken ct) =>
        {
            await vaults.DeleteAsync(vault, path, ct);
            return Results.NoContent();
        });

        app.MapPost("/api/vault/move", async (MoveBody body, string? vault, VaultService vaults, CancellationToken ct) =>
        {
            await vaults.MoveAsync(vault, body.From, body.To, ct);
            return Results.NoContent();
        });

        app.MapPost("/api/vault/folder", async (FolderBody body, string? vault, VaultService vaults, CancellationToken ct) =>
        {
            var folder = await vaults.CreateFolderAsync(vault, body.Path, ct);
            return Results.Ok(new { path = folder.Path, revision = folder.Revision });
        });

        app.MapGet("/api/vault/export", async (string? vault, VaultService vaults, CancellationToken ct) =>
        {
            var bytes = await vaults.ExportZipAsync(vault, ct);
            var name = string.IsNullOrWhiteSpace(vault) ? "mosaic" : vault.Trim();
            return Results.File(bytes, "application/zip", name + ".zip");
        });

        app.MapPost("/api/vault/import", async (HttpContext context, string? vault, VaultService vaults, CancellationToken ct) =>
        {
            using var buffer = new MemoryStream();
            await context.Request.Body.CopyToAsync(buffer, ct);
            var count = await vaults.ImportZipAsync(vault, buffer.ToArray(), ct);
            return Results.Ok(new { imported = count });
        });

        app.MapGet("/api/tokens", async (HttpContext context, TokenService tokens, CancellationToken ct) =>
        {
            RequireAdmin(context);
            return Results.Ok(await tokens.ListAsync(ct));
        });

        app.MapPost("/api/tokens", async (MintBody body, HttpContext context, TokenService tokens, CancellationToken ct) =>
        {
            RequireAdmin(context);
            var created = await tokens.MintAsync(body.Name, body.ExpiresInDays, ct);
            return Results.Ok(created);
        });

        app.MapDelete("/api/tokens/{id:guid}", async (Guid id, HttpContext context, TokenService tokens, CancellationToken ct) =>
        {
            RequireAdmin(context);
            var revoked = await tokens.RevokeAsync(id, ct);
            return revoked ? Results.NoContent() : Results.NotFound();
        });
    }

    private static void RequireAdmin(HttpContext context)
    {
        if (!BearerAuthMiddleware.GetActor(context).IsAdmin)
        {
            throw new VaultException("Only the admin token can mint or revoke personal access tokens.");
        }
    }

    public sealed record CreateVaultBody(string Name);
    public sealed record MoveBody(string From, string To);
    public sealed record FolderBody(string Path);
    public sealed record MintBody(string Name, int? ExpiresInDays);
}
