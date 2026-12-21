using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Sms;
using Mindspace.Api.OAuth;

namespace Mindspace.Api.Auth;

public sealed class BearerAuthMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, TokenService tokens, SharedAuthApi sharedAuth, VaultAccessContext access, OAuthService oauth, SmsIngestService smsIngest)
    {
        var path = context.Request.Path;
        var requiresAuth = path.StartsWithSegments("/api") || path.StartsWithSegments("/mcp");
        if (!requiresAuth || path.StartsWithSegments("/api/auth"))
        {
            await next(context);
            return;
        }

        var raw = ReadToken(context);
        if (string.IsNullOrWhiteSpace(raw))
        {
            await Deny(context);
            return;
        }

        Actor? actor;
        SmsDeviceIdentity? deviceIdentity = null;
        if (raw.StartsWith(SmsIngestService.TokenPrefixKind, StringComparison.Ordinal))
        {
            deviceIdentity = await smsIngest.ResolveDeviceAsync(raw, context.RequestAborted);
            actor = deviceIdentity is null ? null : new Actor(deviceIdentity.DeviceId, deviceIdentity.Label, false, deviceIdentity.Subject);
        }
        else if (raw.StartsWith("mso_", StringComparison.Ordinal) && !tokens.IsConfiguredAdmin(raw))
        {
            // Delegated tokens are only valid for MCP; never for web APIs or consent.
            if (!path.StartsWithSegments("/mcp") || !context.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) { await Deny(context); return; }
            actor = await oauth.Resolve(raw, context.RequestAborted);
        }
        else if (sharedAuth.Enabled && !tokens.IsConfiguredAdmin(raw) && raw.StartsWith("eyJ", StringComparison.Ordinal) && raw.Count(ch => ch == '.') == 2)
        {
            if (!context.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            {
                await Deny(context);
                return;
            }
            var result = await sharedAuth.ResolveAsync(raw, context.RequestAborted);
            if (result.Status is 429 or >= 500)
            {
                context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                await context.Response.WriteAsJsonAsync(new { title = "The sign-in service is temporarily unavailable." });
                return;
            }
            actor = result.Value;
        }
        else
        {
            actor = await tokens.ResolveAsync(raw, context.RequestAborted);
        }
        if (actor is null)
        {
            await Deny(context);
            return;
        }

        context.Items["actor"] = actor;
        if (deviceIdentity is not null)
        {
            context.Items["smsDevice"] = true;
            context.Items["smsDeviceIdentity"] = deviceIdentity;
        }
        access.SetActor(actor);
        await next(context);
    }

    public static Actor GetActor(HttpContext context) =>
        context.Items["actor"] as Actor ?? throw new InvalidOperationException("Request is not authenticated.");

    private static string? ReadToken(HttpContext context)
    {
        var deviceHeader = context.Request.Headers["X-Device-Token"].ToString();
        if (!string.IsNullOrWhiteSpace(deviceHeader)) return deviceHeader.Trim();
        var header = context.Request.Headers.Authorization.ToString();
        if (header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            return header["Bearer ".Length..].Trim();
        }

        if (context.Request.Query.TryGetValue("access_token", out var query))
        {
            return query.ToString();
        }

        return null;
    }

    private static async Task Deny(HttpContext context)
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        var oauth = context.RequestServices.GetRequiredService<OAuthService>();
        context.Response.Headers.WWWAuthenticate = context.Request.Path.StartsWithSegments("/mcp") && oauth.Enabled
            ? $"Bearer resource_metadata=\"{oauth.Issuer}/.well-known/oauth-protected-resource\"" : "Bearer";
        await context.Response.WriteAsJsonAsync(new { title = "A bearer token is required.", status = 401 });
    }
}
