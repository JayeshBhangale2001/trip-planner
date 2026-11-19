using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Auth;

public sealed record TokenListItem(Guid Id, string Name, string TokenPrefix, string Scopes, DateTimeOffset CreatedAt, DateTimeOffset? ExpiresAt, DateTimeOffset? RevokedAt, DateTimeOffset? LastUsedAt);

public sealed record CreatedToken(Guid Id, string Name, string Token, string TokenPrefix, string Scopes, DateTimeOffset? ExpiresAt);

public sealed class TokenService(AppDbContext db, IConfiguration configuration)
{
    public const string AdminConfigKey = "ADMIN_TOKEN";

    public async Task<Actor?> ResolveAsync(string rawToken, CancellationToken ct)
    {
        if (IsConfiguredAdmin(rawToken))
        {
            return new Actor(Guid.Empty, "Admin", true);
        }

        var hash = Hash(rawToken);
        var token = await db.PersonalAccessTokens.FirstOrDefaultAsync(item => item.TokenHash == hash, ct);
        if (token is null || token.RevokedAt is not null || (token.ExpiresAt is not null && token.ExpiresAt < DateTimeOffset.UtcNow))
        {
            return null;
        }

        token.LastUsedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return new Actor(token.Id, token.Name, false);
    }

    public async Task<IReadOnlyList<TokenListItem>> ListAsync(CancellationToken ct)
    {
        var rows = await db.PersonalAccessTokens.OrderByDescending(token => token.CreatedAt).ToListAsync(ct);
        return rows.Select(token => new TokenListItem(token.Id, token.Name, token.TokenPrefix, token.Scopes, token.CreatedAt, token.ExpiresAt, token.RevokedAt, token.LastUsedAt)).ToList();
    }

    public async Task<CreatedToken> MintAsync(string name, int? expiresInDays, CancellationToken ct)
    {
        var cleaned = name.Trim();
        if (cleaned.Length is < 2 or > 80) throw new InvalidOperationException("Token name must be 2–80 characters.");
        var raw = "msk_" + Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var token = new PersonalAccessToken
        {
            Id = Guid.CreateVersion7(),
            Name = cleaned,
            TokenHash = Hash(raw),
            TokenPrefix = raw[..12],
            Scopes = "vault:read,vault:write",
            CreatedAt = DateTimeOffset.UtcNow,
            ExpiresAt = DateTimeOffset.UtcNow.AddDays(expiresInDays is > 0 ? expiresInDays.Value : 90)
        };
        db.PersonalAccessTokens.Add(token);
        await db.SaveChangesAsync(ct);
        return new CreatedToken(token.Id, token.Name, raw, token.TokenPrefix, token.Scopes, token.ExpiresAt);
    }

    public async Task<bool> RevokeAsync(Guid id, CancellationToken ct)
    {
        var token = await db.PersonalAccessTokens.FirstOrDefaultAsync(item => item.Id == id, ct);
        if (token is null) return false;
        token.RevokedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return true;
    }

    public bool IsConfiguredAdmin(string rawToken)
    {
        var admin = configuration[AdminConfigKey];
        return !string.IsNullOrEmpty(admin) && FixedEquals(admin, rawToken);
    }

    public static string Hash(string raw) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));

    private static bool FixedEquals(string left, string right)
    {
        var a = Encoding.UTF8.GetBytes(left);
        var b = Encoding.UTF8.GetBytes(right);
        return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
    }
}
