using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.OAuth;

public sealed record AuthorizationRequest(string ClientId, string RedirectUri, string ResponseType, string CodeChallenge, string CodeChallengeMethod, string Scope, string State, string Resource);
public sealed record OAuthTokens(string AccessToken, string RefreshToken, int ExpiresIn, string Scope);
public sealed record RegisteredOAuthClient(string ClientId, long ClientIdIssuedAt, string ClientName, string[] RedirectUris, string Scope, string[] GrantTypes, string[] ResponseTypes, string TokenEndpointAuthMethod);
public sealed class OAuthFailure(string code) : Exception(code);

// OAuth is a delegation layer over the existing shared account identity, never a password directory.
public sealed class OAuthService(AppDbContext db, IConfiguration config, IHostEnvironment env)
{
    public string Issuer => (config["Mcp:OAuth:PublicUrl"] ?? "").TrimEnd('/');
    public string Resource => Issuer + "/mcp";
    public string ClientId => config["Mcp:OAuth:ClientId"] ?? "mindspace-chatgpt";
    public string RegistrationEndpoint => Issuer + "/oauth/register";
    // RFC 7591 dynamic registration admits public MCP clients (PKCE, no client
    // secret) that cannot be pre-configured, such as Wabi. Registration alone
    // grants nothing: the signed-in user's consent screen still decides.
    // Set Mcp:OAuth:DcrEnabled=false to turn it off.
    public bool DcrEnabled => !string.Equals(config["Mcp:OAuth:DcrEnabled"], "false", StringComparison.OrdinalIgnoreCase);
    public bool Enabled => Uri.IsWellFormedUriString(Issuer, UriKind.Absolute) && Uri.TryCreate(Issuer, UriKind.Absolute, out var url)
        && (url.Scheme == "https" || env.IsDevelopment() && url.IsLoopback)
        && url.AbsolutePath == "/" && url.Query == "" && url.Fragment == "" && url.UserInfo == ""
        && (Redirects.Length > 0 || DcrEnabled);
    private string[] Redirects => config.GetSection("Mcp:OAuth:RedirectUris").Get<string[]>() ?? [];
    public static readonly string[] Scopes = ["vault:read", "vault:write", "vault:manage"];
    private static readonly string[] SupportedGrantTypes = ["authorization_code", "refresh_token"];

    private async Task<OAuthClient?> FindClientAsync(string? clientId, CancellationToken ct) =>
        string.IsNullOrWhiteSpace(clientId) ? null
            : await db.OAuthClients.AsNoTracking().SingleOrDefaultAsync(c => c.ClientId == clientId, ct);

    private static string[] ParseStringArray(string json)
    {
        try { return JsonSerializer.Deserialize<string[]>(json) ?? []; }
        catch (JsonException) { return []; }
    }

    public async Task<string?> ClientNameAsync(string? clientId, CancellationToken ct) =>
        (await FindClientAsync(clientId, ct))?.ClientName;

    private async Task<bool> ClientKnownAsync(string? clientId, CancellationToken ct) =>
        clientId == ClientId || await FindClientAsync(clientId, ct) is not null;

    private async Task<bool> RedirectAllowedAsync(string clientId, string redirectUri, CancellationToken ct)
    {
        if (clientId == ClientId) return Redirects.Contains(redirectUri, StringComparer.Ordinal);
        var client = await FindClientAsync(clientId, ct);
        return client is not null && ParseStringArray(client.RedirectUrisJson).Contains(redirectUri, StringComparer.Ordinal);
    }

    public async Task<RegisteredOAuthClient> RegisterAsync(JsonElement metadata, CancellationToken ct)
    {
        if (!Enabled || !DcrEnabled || metadata.ValueKind != JsonValueKind.Object) throw new OAuthFailure("invalid_client_metadata");

        var redirects = ReadStringArray(metadata, "redirect_uris", null);
        if (redirects is null || redirects.Length is < 1 or > 5 || redirects.Distinct(StringComparer.Ordinal).Count() != redirects.Length)
            throw new OAuthFailure("invalid_client_metadata");
        foreach (var redirect in redirects)
        {
            if (redirect.Length == 0 || redirect.Length > 2048
                || !Uri.TryCreate(redirect, UriKind.Absolute, out var uri)
                || uri.Scheme != "https" || uri.Fragment != "" || uri.UserInfo != "")
                throw new OAuthFailure("invalid_client_metadata");
        }

        var grantTypes = ReadStringArray(metadata, "grant_types", null) ?? ["authorization_code", "refresh_token"];
        if (grantTypes.Length == 0 || grantTypes.Except(SupportedGrantTypes).Any() || !grantTypes.Contains("authorization_code"))
            throw new OAuthFailure("invalid_client_metadata");

        var responseTypes = ReadStringArray(metadata, "response_types", null) ?? ["code"];
        if (responseTypes.Length == 0 || responseTypes.Except(["code"]).Any())
            throw new OAuthFailure("invalid_client_metadata");

        var authMethod = ReadString(metadata, "token_endpoint_auth_method") ?? "none";
        if (authMethod != "none") throw new OAuthFailure("invalid_client_metadata");

        var name = ReadString(metadata, "client_name")?.Trim();
        if (name is { Length: > 100 } || (name is not null && name.Any(char.IsControl)))
            throw new OAuthFailure("invalid_client_metadata");
        if (string.IsNullOrEmpty(name)) name = "MCP client";

        var scopes = ReadScopes(metadata);
        if (scopes.Except(Scopes).Any()) throw new OAuthFailure("invalid_client_metadata");
        if (scopes.Length == 0) scopes = ["vault:read"];

        var now = DateTimeOffset.UtcNow;
        var client = new OAuthClient
        {
            Id = Guid.CreateVersion7(), ClientId = Random("mscc_"), ClientName = name,
            RedirectUrisJson = JsonSerializer.Serialize(redirects), Scope = string.Join(' ', scopes),
            GrantTypesJson = JsonSerializer.Serialize(grantTypes.Distinct().ToArray()),
            ResponseTypesJson = JsonSerializer.Serialize(responseTypes.Distinct().ToArray()),
            TokenEndpointAuthMethod = "none", CreatedAt = now
        };
        db.OAuthClients.Add(client);
        await db.SaveChangesAsync(ct);
        return new RegisteredOAuthClient(client.ClientId, now.ToUnixTimeSeconds(), name, redirects, client.Scope,
            ParseStringArray(client.GrantTypesJson), ParseStringArray(client.ResponseTypesJson), "none");
    }

    private static string[]? ReadStringArray(JsonElement metadata, string property, string[]? fallback)
    {
        if (!metadata.TryGetProperty(property, out var value)) return fallback;
        if (value.ValueKind != JsonValueKind.Array) throw new OAuthFailure("invalid_client_metadata");
        var items = new List<string>();
        foreach (var item in value.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.String) throw new OAuthFailure("invalid_client_metadata");
            items.Add(item.GetString()!);
        }
        return items.ToArray();
    }

    private static string? ReadString(JsonElement metadata, string property)
    {
        if (!metadata.TryGetProperty(property, out var value)) return null;
        if (value.ValueKind != JsonValueKind.String) throw new OAuthFailure("invalid_client_metadata");
        return value.GetString();
    }

    private static string[] ReadScopes(JsonElement metadata)
    {
        if (!metadata.TryGetProperty("scope", out var value)) return [];
        var text = value.ValueKind switch
        {
            JsonValueKind.String => value.GetString() ?? "",
            JsonValueKind.Array => string.Join(' ', value.EnumerateArray().Select(item =>
                item.ValueKind == JsonValueKind.String ? item.GetString() ?? "" : throw new OAuthFailure("invalid_client_metadata"))),
            _ => throw new OAuthFailure("invalid_client_metadata")
        };
        return text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Distinct(StringComparer.Ordinal).ToArray();
    }

    public async Task<string> ValidateAsync(AuthorizationRequest r, CancellationToken ct)
    {
        if (r is null) throw new OAuthFailure("invalid_request");
        if (!Enabled) throw new OAuthFailure("invalid_client");
        var dynamic = r.ClientId == ClientId ? null : await FindClientAsync(r.ClientId, ct);
        if (r.ClientId != ClientId && dynamic is null) throw new OAuthFailure("invalid_client");
        if (!Uri.TryCreate(r.RedirectUri, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.Fragment != "" || uri.UserInfo != "") throw new OAuthFailure("invalid_request");
        var allowedRedirects = r.ClientId == ClientId ? Redirects : ParseStringArray(dynamic!.RedirectUrisJson);
        if (!allowedRedirects.Contains(r.RedirectUri, StringComparer.Ordinal)) throw new OAuthFailure("invalid_request");
        if (r.ResponseType != "code" || r.CodeChallengeMethod != "S256" || !Regex.IsMatch(r.CodeChallenge ?? "", "^[A-Za-z0-9_-]{43}$") || string.IsNullOrWhiteSpace(r.State) || r.State.Length > 2048 || r.Resource != Resource) throw new OAuthFailure("invalid_request");
        var scopes = (r.Scope ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries).Distinct().Order().ToArray();
        if (!scopes.Contains("vault:read") || scopes.Except(Scopes).Any()) throw new OAuthFailure("invalid_scope");
        if (dynamic is not null)
        {
            var registered = dynamic.Scope.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (registered.Length > 0 && scopes.Except(registered).Any()) throw new OAuthFailure("invalid_scope");
        }
        return string.Join(' ', scopes);
    }

    public async Task<string> Authorize(Actor actor, AuthorizationRequest request, Guid[] selected, VaultService vaults, CancellationToken ct)
    {
        var scope = await ValidateAsync(request, ct);
        if (selected is null) throw new OAuthFailure("invalid_request");
        if (actor.Subject is null || actor.GrantId is not null) throw new OAuthFailure("access_denied");
        var visible = await vaults.ListVaultsAsync(ct);
        selected = selected.Distinct().ToArray();
        if (selected.Length == 0 || selected.Except(visible.Select(v => v.Id)).Any()) throw new OAuthFailure("access_denied");
        var now = DateTimeOffset.UtcNow;
        var code = Random("msc_");
        db.OAuthGrants.Add(new OAuthGrant {
            Id = Guid.CreateVersion7(), Subject = actor.Subject, Email = actor.Email ?? "", Name = actor.Name,
            ClientId = request.ClientId, RedirectUri = request.RedirectUri, Resource = Resource, Scope = scope,
            VaultIdsJson = JsonSerializer.Serialize(selected), CodeHash = TokenService.Hash(code), Challenge = request.CodeChallenge,
            CodeExpiresAt = now.AddMinutes(5), CreatedAt = now, AccessExpiresAt = now, RefreshExpiresAt = now
        });
        await db.SaveChangesAsync(ct);
        return Microsoft.AspNetCore.WebUtilities.QueryHelpers.AddQueryString(request.RedirectUri, new Dictionary<string,string?> { ["code"] = code, ["state"] = request.State, ["iss"] = Issuer });
    }

    public async Task<OAuthTokens> Exchange(string client, string resource, string? code, string? redirect, string? verifier, string? refresh, CancellationToken ct)
    {
        if (!Enabled || !await ClientKnownAsync(client, ct)) throw new OAuthFailure("invalid_client");
        if (resource != Resource) throw new OAuthFailure("invalid_target");
        var isRefresh = refresh is not null;
        var hash = TokenService.Hash(isRefresh ? refresh! : code ?? "");
        var grant = await (isRefresh ? db.OAuthGrants.Where(g => g.RefreshHash == hash) : db.OAuthGrants.Where(g => g.CodeHash == hash)).AsNoTracking().SingleOrDefaultAsync(ct);
        var now = DateTimeOffset.UtcNow;
        if (grant is null || grant.RevokedAt is not null || grant.ClientId != client || grant.Resource != resource || !await RedirectAllowedAsync(client, grant.RedirectUri, ct)) throw new OAuthFailure("invalid_grant");
        if (!isRefresh && (grant.CodeUsed || grant.CodeExpiresAt <= now || grant.RedirectUri != redirect || !Regex.IsMatch(verifier ?? "", "^[A-Za-z0-9._~-]{43,128}$") || Challenge(verifier!) != grant.Challenge)) throw new OAuthFailure("invalid_grant");
        if (isRefresh && grant.RefreshExpiresAt <= now) throw new OAuthFailure("invalid_grant");
        var access = Random("mso_"); var rotated = Random("msr_");
        // Conditional update makes code consumption and refresh rotation single-use, including concurrent requests.
        var query = db.OAuthGrants.Where(g => g.Id == grant.Id && g.RevokedAt == null);
        query = isRefresh ? query.Where(g => g.RefreshHash == hash) : query.Where(g => !g.CodeUsed);
        var count = await query.ExecuteUpdateAsync(s => s.SetProperty(g => g.CodeUsed, true)
            .SetProperty(g => g.AccessHash, TokenService.Hash(access)).SetProperty(g => g.AccessExpiresAt, now.AddMinutes(15))
            .SetProperty(g => g.RefreshHash, TokenService.Hash(rotated)).SetProperty(g => g.RefreshExpiresAt, isRefresh ? grant.RefreshExpiresAt : now.AddDays(30)), ct);
        if (count != 1) throw new OAuthFailure("invalid_grant");
        return new(access, rotated, 900, grant.Scope);
    }

    public async Task<Actor?> Resolve(string raw, CancellationToken ct)
    {
        if (!Enabled) return null;
        var hash = TokenService.Hash(raw);
        var grant = await db.OAuthGrants.AsNoTracking().SingleOrDefaultAsync(g => g.AccessHash == hash, ct);
        if (grant is null || grant.RevokedAt is not null || grant.AccessExpiresAt <= DateTimeOffset.UtcNow || grant.Resource != Resource) return null;
        if (!await ClientKnownAsync(grant.ClientId, ct) || !await RedirectAllowedAsync(grant.ClientId, grant.RedirectUri, ct)) return null;
        return new Actor(grant.Id, grant.Name, false, grant.Subject, grant.Email, grant.Id, grant.Scope, JsonSerializer.Deserialize<Guid[]>(grant.VaultIdsJson) ?? []);
    }
    public async Task RevokeToken(string token, string client, CancellationToken ct)
    {
        if (!await ClientKnownAsync(client, ct)) throw new OAuthFailure("invalid_client");
        var hash = TokenService.Hash(token);
        await db.OAuthGrants.Where(g => g.ClientId == client && (g.AccessHash == hash || g.RefreshHash == hash)).ExecuteUpdateAsync(s => s.SetProperty(g => g.RevokedAt, DateTimeOffset.UtcNow), ct);
    }
    public static string Challenge(string verifier) => Convert.ToBase64String(SHA256.HashData(Encoding.ASCII.GetBytes(verifier))).TrimEnd('=').Replace('+','-').Replace('/','_');
    private static string Random(string prefix) => prefix + Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
}
