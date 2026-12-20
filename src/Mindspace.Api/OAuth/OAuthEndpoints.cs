using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Mindspace.Api.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.OAuth;

public static class OAuthEndpoints
{
    public static void MapOAuthEndpoints(this WebApplication app)
    {
        app.MapGet("/.well-known/oauth-protected-resource", (OAuthService oauth) => oauth.Enabled ? Results.Ok(new {
            resource = oauth.Resource, authorization_servers = new[] {oauth.Issuer}, scopes_supported = OAuthService.Scopes, bearer_methods_supported = new[]{"header"}
        }) : Results.NotFound());
        app.MapGet("/.well-known/oauth-authorization-server", (OAuthService oauth) => oauth.Enabled ? Results.Ok(AuthorizationServerMetadata(oauth)) : Results.NotFound());
        app.MapPost("/oauth/register", async (HttpContext ctx, OAuthService oauth, CancellationToken ct) => {
            ctx.Response.Headers.CacheControl = "no-store";
            if (!oauth.Enabled || !oauth.DcrEnabled) return Results.NotFound();
            JsonElement metadata;
            try { metadata = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body, cancellationToken: ct); }
            catch (JsonException) { throw new OAuthFailure("invalid_client_metadata"); }
            var client = await oauth.RegisterAsync(metadata, ct);
            return Results.Json(new {
                client_id = client.ClientId, client_id_issued_at = client.ClientIdIssuedAt, client_name = client.ClientName,
                redirect_uris = client.RedirectUris, grant_types = client.GrantTypes, response_types = client.ResponseTypes,
                scope = client.Scope, token_endpoint_auth_method = client.TokenEndpointAuthMethod
            }, statusCode: StatusCodes.Status201Created);
        }).RequireRateLimiting("account-auth");
        app.MapGet("/oauth/authorize", async (HttpContext ctx, OAuthService oauth, CancellationToken ct) => {
            ctx.Response.Headers.CacheControl = "no-store";
            await oauth.ValidateAsync(ReadRequest(ctx), ct);
            return Results.Redirect("/connect/chatgpt" + ctx.Request.QueryString);
        }).RequireRateLimiting("account-auth");
        app.MapGet("/oauth/request", async (HttpContext ctx, OAuthService oauth, CancellationToken ct) => {
            var request = ReadRequest(ctx); var scope = await oauth.ValidateAsync(request, ct);
            ctx.Response.Headers.CacheControl = "no-store";
            var clientName = await oauth.ClientNameAsync(request.ClientId, ct) ?? "ChatGPT";
            return Results.Ok(new {clientName, scope, issuer = oauth.Issuer});
        });
        app.MapPost("/api/oauth/authorize", async (HttpContext ctx, GrantBody body, OAuthService oauth, VaultService vaults, CancellationToken ct) => {
            SameOrigin(ctx, oauth);
            ctx.Response.Headers.CacheControl = "no-store";
            var redirect = await oauth.Authorize(BearerAuthMiddleware.GetActor(ctx), body.Request, body.VaultIds, vaults, ct);
            return Results.Ok(new {redirect});
        }).RequireRateLimiting("account-auth");
        app.MapPost("/oauth/token", async (HttpContext ctx, OAuthService oauth, CancellationToken ct) => {
            ctx.Response.Headers.CacheControl = "no-store";
            if (!ctx.Request.HasFormContentType) throw new OAuthFailure("invalid_request");
            var f = await ctx.Request.ReadFormAsync(ct);
            var grant = f["grant_type"].ToString();
            if (grant is not ("authorization_code" or "refresh_token")) throw new OAuthFailure("unsupported_grant_type");
            var tokens = await oauth.Exchange(f["client_id"].ToString(), f["resource"].ToString(), f["code"], f["redirect_uri"], f["code_verifier"], grant == "refresh_token" ? f["refresh_token"].ToString() : null, ct);
            return Results.Ok(new {access_token=tokens.AccessToken, refresh_token=tokens.RefreshToken, expires_in=tokens.ExpiresIn, token_type="Bearer", scope=tokens.Scope});
        }).RequireRateLimiting("account-auth");
        app.MapPost("/oauth/revoke", async (HttpContext ctx, OAuthService oauth, CancellationToken ct) => {
            ctx.Response.Headers.CacheControl = "no-store";
            if (!ctx.Request.HasFormContentType) throw new OAuthFailure("invalid_request");
            var f = await ctx.Request.ReadFormAsync(ct); await oauth.RevokeToken(f["token"].ToString(), f["client_id"].ToString(), ct); return Results.Ok();
        }).RequireRateLimiting("account-auth");
        app.MapGet("/api/oauth/connections", async (HttpContext ctx, AppDbContext db, OAuthService oauth, CancellationToken ct) => {
            ctx.Response.Headers.CacheControl = "no-store";
            var actor = BearerAuthMiddleware.GetActor(ctx);
            if (actor.Subject is null || actor.GrantId is not null) throw new OAuthFailure("access_denied");
            var grants = await db.OAuthGrants.AsNoTracking().Where(g => g.Subject == actor.Subject && g.CodeUsed && g.RevokedAt == null).ToListAsync(ct);
            var clientIds = grants.Select(g => g.ClientId).Distinct().ToList();
            var clientNames = await db.OAuthClients.AsNoTracking().Where(c => clientIds.Contains(c.ClientId))
                .ToDictionaryAsync(c => c.ClientId, c => c.ClientName, ct);
            return Results.Ok(grants.Select(g => new {g.Id,g.ClientId,ClientName = clientNames.GetValueOrDefault(g.ClientId, g.ClientId == oauth.ClientId ? "ChatGPT" : "MCP client"),g.Scope,g.CreatedAt,g.RefreshExpiresAt,g.VaultIdsJson}).ToList());
        });
        app.MapDelete("/api/oauth/connections/{id:guid}", async (Guid id, HttpContext ctx, AppDbContext db, OAuthService oauth, CancellationToken ct) => {
            SameOrigin(ctx, oauth, native: true); var actor = BearerAuthMiddleware.GetActor(ctx);
            if (actor.Subject is null || actor.GrantId is not null) throw new OAuthFailure("access_denied");
            await db.OAuthGrants.Where(g => g.Id == id && g.Subject == actor.Subject).ExecuteUpdateAsync(s => s.SetProperty(g => g.RevokedAt, DateTimeOffset.UtcNow), ct);
            return Results.NoContent();
        });
    }
    private static Dictionary<string, object> AuthorizationServerMetadata(OAuthService oauth)
    {
        var metadata = new Dictionary<string, object>
        {
            ["issuer"] = oauth.Issuer,
            ["authorization_endpoint"] = oauth.Issuer + "/oauth/authorize",
            ["token_endpoint"] = oauth.Issuer + "/oauth/token",
            ["revocation_endpoint"] = oauth.Issuer + "/oauth/revoke",
            ["authorization_response_iss_parameter_supported"] = true,
            ["response_types_supported"] = new[] {"code"},
            ["grant_types_supported"] = new[] {"authorization_code", "refresh_token"},
            ["code_challenge_methods_supported"] = new[] {"S256"},
            ["token_endpoint_auth_methods_supported"] = new[] {"none"},
            ["scopes_supported"] = OAuthService.Scopes
        };
        if (oauth.DcrEnabled) metadata["registration_endpoint"] = oauth.RegistrationEndpoint;
        return metadata;
    }
    private static void SameOrigin(HttpContext ctx, OAuthService oauth, bool native = false) {
        var origin = ctx.Request.Headers.Origin.ToString();
        if (origin.Length > 0 && origin != oauth.Issuer && !(native && origin is "https://localhost" or "capacitor://localhost")) throw new OAuthFailure("access_denied");
    }
    private static AuthorizationRequest ReadRequest(HttpContext ctx) {
        var q=ctx.Request.Query;
        return new(q["client_id"].ToString(),q["redirect_uri"].ToString(),q["response_type"].ToString(),q["code_challenge"].ToString(),q["code_challenge_method"].ToString(),q["scope"].ToString(),q["state"].ToString(),q["resource"].ToString());
    }
    public sealed record GrantBody(AuthorizationRequest Request, Guid[] VaultIds);
}
