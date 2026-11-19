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
public sealed class OAuthFailure(string code) : Exception(code);

// OAuth is a delegation layer over the existing shared account identity, never a password directory.
public sealed class OAuthService(AppDbContext db, IConfiguration config, IHostEnvironment env)
{
    public string Issuer => (config["Mcp:OAuth:PublicUrl"] ?? "").TrimEnd('/');
    public string Resource => Issuer + "/mcp";
    public string ClientId => config["Mcp:OAuth:ClientId"] ?? "mindspace-chatgpt";
    public bool Enabled => Uri.IsWellFormedUriString(Issuer, UriKind.Absolute) && Uri.TryCreate(Issuer, UriKind.Absolute, out var url)
        && (url.Scheme == "https" || env.IsDevelopment() && url.IsLoopback)
        && url.AbsolutePath == "/" && url.Query == "" && url.Fragment == "" && url.UserInfo == ""
        && Redirects.Length > 0;
    private string[] Redirects => config.GetSection("Mcp:OAuth:RedirectUris").Get<string[]>() ?? [];
    public static readonly string[] Scopes = ["vault:read", "vault:write", "vault:manage"];

    public string Validate(AuthorizationRequest r)
    {
        if (r is null) throw new OAuthFailure("invalid_request");
        if (!Enabled || r.ClientId != ClientId) throw new OAuthFailure("invalid_client");
        if (!Redirects.Contains(r.RedirectUri, StringComparer.Ordinal) || !Uri.TryCreate(r.RedirectUri, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.Fragment != "" || uri.UserInfo != "") throw new OAuthFailure("invalid_request");
        if (r.ResponseType != "code" || r.CodeChallengeMethod != "S256" || !Regex.IsMatch(r.CodeChallenge ?? "", "^[A-Za-z0-9_-]{43}$") || string.IsNullOrWhiteSpace(r.State) || r.State.Length > 2048 || r.Resource != Resource) throw new OAuthFailure("invalid_request");
        var scopes = (r.Scope ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries).Distinct().Order().ToArray();
        if (!scopes.Contains("vault:read") || scopes.Except(Scopes).Any()) throw new OAuthFailure("invalid_scope");
        return string.Join(' ', scopes);
    }

    public async Task<string> Authorize(Actor actor, AuthorizationRequest request, Guid[] selected, VaultService vaults, CancellationToken ct)
    {
        var scope = Validate(request);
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
        if (!Enabled || client != ClientId) throw new OAuthFailure("invalid_client");
        if (resource != Resource) throw new OAuthFailure("invalid_target");
        var isRefresh = refresh is not null;
        var hash = TokenService.Hash(isRefresh ? refresh! : code ?? "");
        var grant = await (isRefresh ? db.OAuthGrants.Where(g => g.RefreshHash == hash) : db.OAuthGrants.Where(g => g.CodeHash == hash)).AsNoTracking().SingleOrDefaultAsync(ct);
        var now = DateTimeOffset.UtcNow;
        if (grant is null || grant.RevokedAt is not null || grant.ClientId != client || grant.Resource != resource || !Redirects.Contains(grant.RedirectUri, StringComparer.Ordinal)) throw new OAuthFailure("invalid_grant");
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
        if (grant is null || grant.RevokedAt is not null || grant.AccessExpiresAt <= DateTimeOffset.UtcNow || grant.ClientId != ClientId || grant.Resource != Resource || !Redirects.Contains(grant.RedirectUri, StringComparer.Ordinal)) return null;
        return new Actor(grant.Id, grant.Name, false, grant.Subject, grant.Email, grant.Id, grant.Scope, JsonSerializer.Deserialize<Guid[]>(grant.VaultIdsJson) ?? []);
    }
    public async Task RevokeToken(string token, string client, CancellationToken ct)
    {
        if (client != ClientId) throw new OAuthFailure("invalid_client");
        var hash = TokenService.Hash(token);
        await db.OAuthGrants.Where(g => g.ClientId == client && (g.AccessHash == hash || g.RefreshHash == hash)).ExecuteUpdateAsync(s => s.SetProperty(g => g.RevokedAt, DateTimeOffset.UtcNow), ct);
    }
    public static string Challenge(string verifier) => Convert.ToBase64String(SHA256.HashData(Encoding.ASCII.GetBytes(verifier))).TrimEnd('=').Replace('+','-').Replace('/','_');
    private static string Random(string prefix) => prefix + Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
}
