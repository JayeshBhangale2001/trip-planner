using TripPlanner.Infrastructure.Auth;

namespace TripPlanner.Api.Auth;

public sealed class BearerAuthMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, TokenService tokens)
    {
        var path = context.Request.Path;
        var requiresAuth = path.StartsWithSegments("/api") || path.StartsWithSegments("/mcp");
        if (!requiresAuth)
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

        var actor = await tokens.ResolveAsync(raw, context.RequestAborted);
        if (actor is null)
        {
            await Deny(context);
            return;
        }

        context.Items["actor"] = actor;
        await next(context);
    }

    public static Actor GetActor(HttpContext context) =>
        context.Items["actor"] as Actor ?? throw new InvalidOperationException("Request is not authenticated.");

    private static string? ReadToken(HttpContext context)
    {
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
        context.Response.Headers.WWWAuthenticate = "Bearer";
        await context.Response.WriteAsJsonAsync(new { title = "A bearer token is required.", status = 401 });
    }
}
