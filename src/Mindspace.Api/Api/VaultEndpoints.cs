using System.Text;
using Mindspace.Api.Auth;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Api;

public static class VaultEndpoints
{
    public static void MapVaultEndpoints(this WebApplication app)
    {
        app.MapGet("/api/session", (HttpContext context) =>
        {
            var actor = BearerAuthMiddleware.GetActor(context);
            return Results.Ok(new { name = actor.Name, isAdmin = actor.IsAdmin, account = actor.Subject is not null, accountId = actor.Subject is not null ? actor.Id.ToString("N") : null });
        });

        app.MapGet("/api/vaults", async (VaultService vaults, CancellationToken ct) =>
        {
            var rows = await vaults.ListVaultsAsync(ct);
            return Results.Ok(rows.Select(vault => new { id = vault.Id, name = vault.Name, revision = vault.Revision, files = vault.Files, createdAt = vault.CreatedAt, displayName = vault.DisplayName, role = vault.Role }));
        });

        app.MapPost("/api/vaults", async (CreateVaultBody body, VaultService vaults, WelcomeSeeder seeder, CancellationToken ct) =>
        {
            var template = string.IsNullOrWhiteSpace(body.Template) ? "empty" : body.Template.Trim().ToLowerInvariant();
            if (template is not ("empty" or "welcome")) throw new VaultException("template must be empty or welcome.");
            var vault = await vaults.CreateAsync(body.Name, ct);
            if (template == "welcome") await seeder.SeedVaultAsync(vault.Name, ct);
            return Results.Ok(new { id = vault.Id, name = vault.Name, revision = vault.Revision, displayName = vault.DisplayName, role = "owner" });
        });

        app.MapPost("/api/vaults/rename", async (RenameVaultBody body, VaultService vaults, CancellationToken ct) =>
        {
            var vault = await vaults.RenameVaultAsync(body.From, body.To, ct);
            return Results.Ok(new { id = vault.Id, name = vault.Name, revision = vault.Revision, displayName = vault.DisplayName, role = "owner" });
        });

        app.MapDelete("/api/vaults", async (string name, bool confirm, VaultService vaults, CancellationToken ct) =>
        {
            await vaults.DeleteVaultAsync(name, confirm, ct);
            return Results.NoContent();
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
            var name = VaultService.CleanName(vault);
            return Results.File(bytes, "application/zip", name + ".zip");
        });

        app.MapPost("/api/vault/import", async (HttpContext context, string? vault, bool? includeHidden, VaultService vaults, CancellationToken ct) =>
        {
            using var buffer = new MemoryStream();
            await context.Request.Body.CopyToAsync(buffer, ct);
            var repair = context.Request.Query["identityRepair"].ToString();
            var result = await vaults.ImportZipAsync(vault, buffer.ToArray(), ct, includeHidden == true, string.IsNullOrWhiteSpace(repair) ? null : repair);
            return Results.Ok(new { imported = result.Imported, repairs = result.Repairs });
        });

        app.MapPost("/api/vault/files", async (BulkBody body, string? vault, VaultService vaults, CancellationToken ct) =>
        {
            var incoming = new List<IncomingFile>();
            foreach (var item in body.Files ?? [])
            {
                byte[]? bytes = null;
                if (item.Base64 is not null)
                {
                    try
                    {
                        bytes = item.Base64.Length == 0 ? [] : Convert.FromBase64String(item.Base64);
                    }
                    catch (FormatException)
                    {
                        throw new VaultException($"\"{item.Path}\" is not valid base64.");
                    }
                }

                incoming.Add(new IncomingFile(item.Path ?? "", item.Text, bytes, item.ExpectedRevision));
            }

            var result = await vaults.ImportFilesAsync(body.Vault ?? vault, body.Folder, incoming, body.Conflict, body.IncludeHidden == true, ct);
            return Results.Ok(result);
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

    public sealed record CreateVaultBody(string Name, string? Template);
    public sealed record RenameVaultBody(string From, string To);
    public sealed record BulkBody(string? Vault, string? Folder, string? Conflict, bool? IncludeHidden, List<BulkItem>? Files);
    public sealed record BulkItem(string? Path, string? Text, string? Base64, long? ExpectedRevision = null);
    public sealed record MoveBody(string From, string To);
    public sealed record FolderBody(string Path);
    public sealed record MintBody(string Name, int? ExpiresInDays);
}
