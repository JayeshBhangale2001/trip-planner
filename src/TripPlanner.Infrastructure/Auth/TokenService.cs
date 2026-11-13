using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using TripPlanner.Domain;
using TripPlanner.Infrastructure.Data;
using TripPlanner.Infrastructure.Trips;

namespace TripPlanner.Infrastructure.Auth;

public sealed class TokenService(AppDbContext db, IConfiguration configuration)
{
    public async Task<ActorPrincipal?> ResolveAsync(string rawToken, CancellationToken ct)
    {
        var admin = configuration["ADMIN_TOKEN"];
        if (!string.IsNullOrEmpty(admin) && FixedEquals(admin, rawToken))
        {
            return new ActorPrincipal(ActorPrincipal.AdminId, "Admin", "user", true, "trips:read,trips:write,tokens:manage");
        }

        var hash = Hash(rawToken);
        var token = await db.PersonalAccessTokens.FirstOrDefaultAsync(item => item.TokenHash == hash, ct);
        if (token is null || token.RevokedAt is not null || (token.ExpiresAt is not null && token.ExpiresAt < DateTimeOffset.UtcNow))
        {
            return null;
        }

        token.LastUsedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return new ActorPrincipal(token.Id, token.Name, "agent", false, token.Scopes);
    }

    public async Task<IReadOnlyList<TokenListItem>> ListAsync(CancellationToken ct)
    {
        var rows = await db.PersonalAccessTokens.OrderByDescending(token => token.CreatedAt).ToListAsync(ct);
        return rows.Select(token => new TokenListItem(token.Id, token.Name, token.TokenPrefix, token.Scopes, token.CreatedAt, token.ExpiresAt, token.RevokedAt, token.LastUsedAt)).ToList();
    }

    public async Task<CreatedToken> MintAsync(string name, string? scopes, int? expiresInDays, CancellationToken ct)
    {
        var cleaned = name.Trim();
        if (cleaned.Length < 2 || cleaned.Length > 80)
        {
            throw new TripException("Token name must be 2–80 characters. Use the client name, for example \"Grok Bot\".");
        }

        var raw = "tpk_" + Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var token = new PersonalAccessToken
        {
            Id = Guid.CreateVersion7(),
            Name = cleaned,
            TokenHash = Hash(raw),
            TokenPrefix = raw[..12],
            Scopes = string.IsNullOrWhiteSpace(scopes) ? "trips:read,trips:write" : scopes.Trim(),
            CreatedAt = DateTimeOffset.UtcNow,
            ExpiresAt = expiresInDays is > 0 ? DateTimeOffset.UtcNow.AddDays(expiresInDays.Value) : DateTimeOffset.UtcNow.AddDays(90)
        };
        db.PersonalAccessTokens.Add(token);
        await db.SaveChangesAsync(ct);
        return new CreatedToken(token.Id, token.Name, raw, token.TokenPrefix, token.Scopes, token.ExpiresAt);
    }

    public async Task<bool> RevokeAsync(Guid id, CancellationToken ct)
    {
        var token = await db.PersonalAccessTokens.FirstOrDefaultAsync(item => item.Id == id, ct);
        if (token is null)
        {
            return false;
        }

        token.RevokedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return true;
    }

    public static string Hash(string raw) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));

    private static bool FixedEquals(string left, string right)
    {
        var a = Encoding.UTF8.GetBytes(left);
        var b = Encoding.UTF8.GetBytes(right);
        return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
    }
}
