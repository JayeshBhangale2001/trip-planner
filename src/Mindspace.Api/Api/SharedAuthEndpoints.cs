using Mindspace.Api.Auth;

namespace Mindspace.Api.Api;

public static class SharedAuthEndpoints
{
    private const string CookieName = "mindspace-refresh";
    private const string AuthPath = "/api/auth";

    public static void MapSharedAuthEndpoints(this WebApplication app)
    {
        var group = app.MapGroup(AuthPath).RequireRateLimiting("account-auth");
        group.MapGet("/status", (SharedAuthApi auth) => Results.Ok(new { enabled = auth.Enabled }));
        group.MapGet("/ready", async (HttpContext context, SharedAuthApi auth, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            var ready = auth.Enabled && await auth.IsReachableAsync(ct);
            return Results.Ok(new { enabled = auth.Enabled, ready });
        });
        group.MapPost("/register", (HttpContext ctx, SignUp input, SharedAuthApi auth, CancellationToken ct) =>
            Perform(ctx, auth, "register", input, ct));
        group.MapPost("/login", (HttpContext ctx, SignIn input, SharedAuthApi auth, CancellationToken ct) =>
            Perform(ctx, auth, "login", new { input.Identifier, input.Password, client = "mindspace" }, ct));
        group.MapPost("/verify", (HttpContext ctx, Verify input, SharedAuthApi auth, CancellationToken ct) =>
            Perform(ctx, auth, "verify-otp", new { input.ChallengeId, input.Code, client = "mindspace" }, ct));
        group.MapPost("/resend", (HttpContext ctx, Resend input, SharedAuthApi auth, CancellationToken ct) =>
            Perform(ctx, auth, "resend-otp", input, ct));
        group.MapPost("/refresh", Refresh);
        group.MapPost("/logout", Logout);
    }

    private static async Task<IResult> Perform(HttpContext ctx, SharedAuthApi auth, string action, object input, CancellationToken ct)
    {
        if (!TryMode(ctx, out var native)) return Results.StatusCode(403);
        ctx.Response.Headers.CacheControl = "no-store";
        var result = await auth.AuthenticateAsync(action, input, ct);
        if (result.Value?.Tokens is { } tokens) return SetSession(ctx, tokens, native);
        if (result.Value?.Verification is { } verification) return Results.Json(new { verification }, statusCode: result.Status);
        return Failure(result);
    }

    private static async Task<IResult> Refresh(HttpContext ctx, RefreshBody body, SharedAuthApi auth, CancellationToken ct)
    {
        if (!TryMode(ctx, out var native)) return Results.StatusCode(403);
        ctx.Response.Headers.CacheControl = "no-store";
        var token = ReadRefresh(ctx, body, native);
        if (string.IsNullOrWhiteSpace(token)) return Results.Unauthorized();
        var result = await auth.RefreshAsync(token, ct);
        if (result.Value is { } tokens) return SetSession(ctx, tokens, native);
        if (!native && result.Status is 401 or 403) ctx.Response.Cookies.Delete(CookieName, Options(ctx));
        return Failure(result);
    }

    private static async Task<IResult> Logout(HttpContext ctx, RefreshBody body, SharedAuthApi auth, CancellationToken ct)
    {
        if (!TryMode(ctx, out var native)) return Results.StatusCode(403);
        ctx.Response.Headers.CacheControl = "no-store";
        var token = ReadRefresh(ctx, body, native);
        if (!native) ctx.Response.Cookies.Delete(CookieName, Options(ctx));
        if (!string.IsNullOrWhiteSpace(token)) await auth.LogoutAsync(token, ct);
        return Results.NoContent();
    }

    private static string? ReadRefresh(HttpContext ctx, RefreshBody body, bool native)
        => native ? body.RefreshToken : ctx.Request.Cookies[CookieName];

    private static IResult SetSession(HttpContext ctx, AuthTokens tokens, bool native)
    {
        if (native) return Results.Ok(new { tokens });
        var options = Options(ctx);
        options.MaxAge = TimeSpan.FromDays(30);
        ctx.Response.Cookies.Append(CookieName, tokens.RefreshToken, options);
        return Results.Ok(new { tokens = new { tokens.AccessToken, tokens.ExpiresIn } });
    }

    private static CookieOptions Options(HttpContext ctx) => new()
    {
        HttpOnly = true,
        Secure = !ctx.Request.Host.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase)
            && ctx.Request.Host.Host != "127.0.0.1" || ctx.Request.IsHttps,
        SameSite = SameSiteMode.Strict,
        Path = AuthPath
    };

    private static bool TryMode(HttpContext ctx, out bool native)
    {
        var mode = ctx.Request.Headers["X-Mindspace-Auth"].ToString();
        var origin = ctx.Request.Headers.Origin.ToString();
        native = mode == "native";
        if (native) return origin is "https://localhost" or "capacitor://localhost";
        if (mode != "web") return false;
        if (string.IsNullOrEmpty(origin)) return true;
        return Uri.TryCreate(origin, UriKind.Absolute, out var uri)
            && uri.Authority.Equals(ctx.Request.Host.Value, StringComparison.OrdinalIgnoreCase)
            && uri.Scheme is "http" or "https";
    }

    private static IResult Failure<T>(AuthReply<T> reply)
        => Results.Json(new { title = reply.Error ?? "Sign-in could not be completed." }, statusCode: reply.Status is >= 400 and < 600 ? reply.Status : 502);

    public sealed record SignUp(string Email, string Password, string ConfirmPassword);
    public sealed record SignIn(string Identifier, string Password);
    public sealed record Verify(Guid ChallengeId, string Code);
    public sealed record Resend(Guid ChallengeId);
    public sealed record RefreshBody(string? RefreshToken);
}
