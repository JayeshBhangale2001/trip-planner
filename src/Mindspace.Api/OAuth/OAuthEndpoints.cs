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
        app.MapGet("/.well-known/oauth-authorization-server", (OAuthService oauth) => oauth.Enabled ? Results.Ok(new {
            issuer = oauth.Issuer, authorization_endpoint = oauth.Issuer + "/oauth/authorize", token_endpoint = oauth.Issuer + "/oauth/token",
            revocation_endpoint = oauth.Issuer + "/oauth/revoke", authorization_response_iss_parameter_supported = true,
            response_types_supported = new[]{"code"}, grant_types_supported = new[]{"authorization_code","refresh_token"},
            code_challenge_methods_supported = new[]{"S256"}, token_endpoint_auth_methods_supported = new[]{"none"}, scopes_supported = OAuthService.Scopes
        }) : Results.NotFound());
        app.MapGet("/oauth/authorize", (HttpContext ctx, OAuthService oauth) => {
            ctx.Response.Headers.CacheControl = "no-store";
            oauth.Validate(ReadRequest(ctx));
            return Results.Redirect("/connect/chatgpt" + ctx.Request.QueryString);
        }).RequireRateLimiting("account-auth");
        app.MapGet("/oauth/request", (HttpContext ctx, OAuthService oauth) => {
            var request = ReadRequest(ctx); var scope = oauth.Validate(request);
            ctx.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new {clientName = "ChatGPT", scope, issuer = oauth.Issuer});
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
        app.MapGet("/api/oauth/connections", async (HttpContext ctx, AppDbContext db, CancellationToken ct) => {
            ctx.Response.Headers.CacheControl = "no-store";
            var actor = BearerAuthMiddleware.GetActor(ctx);
            if (actor.Subject is null || actor.GrantId is not null) throw new OAuthFailure("access_denied");
            return Results.Ok(await db.OAuthGrants.AsNoTracking().Where(g => g.Subject == actor.Subject && g.CodeUsed && g.RevokedAt == null)
                .Select(g => new {g.Id,g.ClientId,g.Scope,g.CreatedAt,g.RefreshExpiresAt,g.VaultIdsJson}).ToListAsync(ct));
        });
        app.MapDelete("/api/oauth/connections/{id:guid}", async (Guid id, HttpContext ctx, AppDbContext db, OAuthService oauth, CancellationToken ct) => {
            SameOrigin(ctx, oauth, native: true); var actor = BearerAuthMiddleware.GetActor(ctx);
            if (actor.Subject is null || actor.GrantId is not null) throw new OAuthFailure("access_denied");
            await db.OAuthGrants.Where(g => g.Id == id && g.Subject == actor.Subject).ExecuteUpdateAsync(s => s.SetProperty(g => g.RevokedAt, DateTimeOffset.UtcNow), ct);
            return Results.NoContent();
        });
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
