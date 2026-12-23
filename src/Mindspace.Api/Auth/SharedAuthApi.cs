using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using Mindspace.Infrastructure.Auth;

namespace Mindspace.Api.Auth;

public sealed record AuthTokens(string AccessToken, string RefreshToken, int ExpiresIn);
public sealed record AuthVerification(Guid ChallengeId, string MaskedDestination, int ResendCooldownSeconds, string Message);
public sealed record AuthOutcome(AuthTokens? Tokens, AuthVerification? Verification);
public sealed record AuthReply<T>(int Status, T? Value, string? Error);

public sealed class SharedAuthApi(HttpClient client, IConfiguration configuration, IHostEnvironment environment, IMemoryCache cache, ILogger<SharedAuthApi> logger)
{
    private readonly Uri? origin = ReadOrigin(configuration["SharedAuth:BaseUrl"], environment.IsDevelopment());

    public bool Enabled => origin is not null;

    public Task<AuthReply<AuthOutcome>> AuthenticateAsync(string action, object input, CancellationToken ct)
        => SendAsync<AuthOutcome>(HttpMethod.Post, $"auth/{action}", input, null, ct);

    public Task<AuthReply<AuthTokens>> RefreshAsync(string refreshToken, CancellationToken ct)
        => SendAsync<AuthTokens>(HttpMethod.Post, "auth/refresh", new { refreshToken, client = "mindspace" }, null, ct);

    /// <summary>Checks the identity endpoint with a deliberately invalid bearer; it never uses a user session.</summary>
    public async Task<bool> IsReachableAsync(CancellationToken ct)
    {
        if (origin is null) return false;
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(origin, "auth/mindspace/session"));
            request.Headers.Authorization = new("Bearer", "mindspace-readiness-probe-intentionally-invalid-token");
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            return response.IsSuccessStatusCode || response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden;
        }
        catch (HttpRequestException)
        {
            logger.LogWarning("Shared sign-in readiness probe could not connect to the account service.");
            return false;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Shared sign-in readiness probe exceeded its request timeout.");
            return false;
        }
    }

    public async Task LogoutAsync(string refreshToken, CancellationToken ct)
    {
        await SendAsync<object>(HttpMethod.Post, "auth/logout", new { refreshToken, client = "mindspace" }, null, ct);
    }

    public async Task<AuthReply<Actor>> ResolveAsync(string token, CancellationToken ct)
    {
        var key = "mindspace-auth:" + TokenService.Hash(token);
        if (cache.TryGetValue<Actor>(key, out var cached) && cached is not null) return new(200, cached, null);
        var reply = await SendAsync<SharedIdentity>(HttpMethod.Get, "auth/mindspace/session", null, token, ct);
        var user = reply.Value;
        if (user is null) return new(reply.Status, null, reply.Error);
        if (string.IsNullOrWhiteSpace(user.Subject) || string.IsNullOrWhiteSpace(user.Email) || user.ExpiresAt <= DateTimeOffset.UtcNow)
            return new(401, null, "The account session has expired.");
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(user.Subject));
        var actor = new Actor(new Guid(hash.AsSpan(0, 16)), user.Name ?? user.Email, false, user.Subject, user.Email);
        var until = DateTimeOffset.UtcNow.AddSeconds(20);
        cache.Set(key, actor, until < user.ExpiresAt ? until : user.ExpiresAt);
        return new(200, actor, null);
    }

    private async Task<AuthReply<T>> SendAsync<T>(HttpMethod method, string path, object? payload, string? bearer, CancellationToken ct)
    {
        if (origin is null) return new(404, default, "Account sign-in is unavailable on this server.");
        try
        {
            using var request = new HttpRequestMessage(method, new Uri(origin, path));
            if (payload is not null) request.Content = JsonContent.Create(payload);
            if (bearer is not null) request.Headers.Authorization = new("Bearer", bearer);
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            if (response.StatusCode == HttpStatusCode.NoContent) return new(204, default, null);
            if (response.IsSuccessStatusCode)
            {
                var value = await response.Content.ReadFromJsonAsync<T>(cancellationToken: ct);
                if (value is not null) return new((int)response.StatusCode, value, null);
            }
            else if ((int)response.StatusCode is >= 400 and < 500)
            {
                var error = await response.Content.ReadFromJsonAsync<AuthFailure>(cancellationToken: ct);
                return new((int)response.StatusCode, default, error?.Error ?? error?.Message ?? "The sign-in request was not accepted.");
            }
            logger.LogWarning("Shared sign-in operation {Operation} returned unexpected HTTP status {Status}.", path, (int)response.StatusCode);
        }
        catch (HttpRequestException) { logger.LogWarning("Shared sign-in operation {Operation} could not connect to the account service.", path); }
        catch (JsonException) { logger.LogWarning("Shared sign-in operation {Operation} returned an unreadable response.", path); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Shared sign-in operation {Operation} exceeded its request timeout.", path);
            return new(503, default, "Account sign-in is taking longer than expected. Please try again.");
        }
        return new(503, default, "The shared sign-in service is unavailable.");
    }

    private static Uri? ReadOrigin(string? value, bool development)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && !(development && uri.IsLoopback && uri.Scheme == Uri.UriSchemeHttp)) ||
            uri.UserInfo.Length != 0 || uri.PathAndQuery != "/" || uri.Fragment.Length != 0)
            throw new InvalidOperationException("SharedAuth:BaseUrl must be an HTTPS origin.");
        return uri;
    }

    private sealed record SharedIdentity(string Subject, string Email, string? Name, DateTimeOffset ExpiresAt);
    private sealed record AuthFailure(string? Error, string? Message);
}
