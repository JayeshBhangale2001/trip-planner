using System.Collections.Concurrent;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed record ConnectorCapability(string Id, string Kind, string Effect, bool RequiresAuthorization);
public sealed record ConnectorStatus(
    string Connector,
    string Label,
    bool Configured,
    string Delivery,
    int Version,
    IReadOnlyList<ConnectorCapability> Capabilities,
    IReadOnlyList<ConnectorCapability> Triggers,
    IReadOnlyList<string> GrantedActions,
    int RateLimitPerMinute);
public sealed record ConnectorResult(
    bool Ok,
    string Connector,
    int SecretLength,
    string Detail,
    string Action,
    string Effect,
    string ErrorCode);

/// <summary>
/// Versioned connector contracts with per-user encrypted credentials. The only
/// adapter is a local mock: it never sends the secret anywhere and never returns
/// it. Capability handlers receive only the secret's length, never the secret.
/// External-effect actions require an explicit per-user grant (ConnectorGrant)
/// before they run at all; the mock's external action records intent locally
/// and still sends nothing outside this server.
/// </summary>
public sealed class ConnectorService(AppDbContext db, VaultAccessContext access, IDataProtectionProvider protection)
{
    public const string Mock = "mock";
    public const int MockContractVersion = 1;
    public const int RateLimitPerMinute = 30;
    private static readonly TimeSpan RateWindow = TimeSpan.FromMinutes(1);
    private static readonly ConcurrentDictionary<string, (int Count, DateTimeOffset WindowStart)> RateCounters = new();

    public static readonly IReadOnlyList<ConnectorCapability> MockCapabilities =
    [
        new("health", "read", "local", false),
        new("count-secret", "action", "local", false),
        new("send-test", "action", "external", true),
    ];

    private IDataProtector Protector => protection.CreateProtector("mindspace-connector-v1");
    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    private static ConnectorCapability Capability(string? action)
    {
        var id = string.IsNullOrWhiteSpace(action) ? "count-secret" : action.Trim();
        return MockCapabilities.SingleOrDefault(item => item.Id == id)
            ?? throw new VaultException($"Unknown mock connector action '{id}'. Use health, count-secret or send-test.");
    }

    public async Task<IReadOnlyList<ConnectorStatus>> ListAsync(CancellationToken ct)
    {
        var subject = Subject;
        var configured = await db.ConnectorCredentials.AsNoTracking().AnyAsync(item => item.Subject == subject && item.Connector == Mock, ct);
        var grants = await db.ConnectorGrants.AsNoTracking()
            .Where(item => item.Subject == subject && item.Connector == Mock)
            .Select(item => item.Action)
            .ToListAsync(ct);
        return [new ConnectorStatus(
            Mock,
            "Mock connector",
            configured,
            "local",
            MockContractVersion,
            MockCapabilities,
            [],
            grants,
            RateLimitPerMinute)];
    }

    public async Task SaveAsync(string connector, string secret, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        if (connector != Mock) throw new VaultException("Only the mock connector is available.");
        if (string.IsNullOrWhiteSpace(secret) || secret.Length > 200) throw new VaultException("Use a secret of 1 to 200 characters.");
        var row = await db.ConnectorCredentials.SingleOrDefaultAsync(item => item.Subject == subject && item.Connector == Mock, ct);
        if (row is null)
        {
            row = new ConnectorCredential { Subject = subject, Connector = Mock };
            db.ConnectorCredentials.Add(row);
        }
        row.Ciphertext = Protector.Protect(secret);
        row.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
    }

    public async Task DisconnectAsync(string connector, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        if (connector != Mock) throw new VaultException("Only the mock connector is available.");
        await db.ConnectorCredentials.Where(item => item.Subject == subject && item.Connector == Mock).ExecuteDeleteAsync(ct);
        // Disconnecting also revokes every action authorization for this connector.
        await db.ConnectorGrants.Where(item => item.Subject == subject && item.Connector == Mock).ExecuteDeleteAsync(ct);
        foreach (var key in RateCounters.Keys.Where(key => key.StartsWith(subject + "|", StringComparison.Ordinal)).ToList())
            RateCounters.TryRemove(key, out _);
    }

    public async Task GrantAsync(string connector, string action, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        if (connector != Mock) throw new VaultException("Only the mock connector is available.");
        var capability = Capability(action);
        if (!capability.RequiresAuthorization)
            throw new VaultException($"The '{capability.Id}' action is local-only and needs no authorization.");
        var existing = await db.ConnectorGrants.SingleOrDefaultAsync(item => item.Subject == subject && item.Connector == Mock && item.Action == capability.Id, ct);
        if (existing is null)
        {
            db.ConnectorGrants.Add(new ConnectorGrant { Subject = subject, Connector = Mock, Action = capability.Id });
            await db.SaveChangesAsync(ct);
        }
    }

    public async Task RevokeAsync(string connector, string action, CancellationToken ct)
    {
        var subject = Subject;
        access.RequireScope("vault:write");
        if (connector != Mock) throw new VaultException("Only the mock connector is available.");
        var capability = Capability(action);
        await db.ConnectorGrants.Where(item => item.Subject == subject && item.Connector == Mock && item.Action == capability.Id).ExecuteDeleteAsync(ct);
    }

    private static bool TryTakeRateSlot(string subject, string action, out int retryAfterSeconds)
    {
        var key = $"{subject}|{Mock}|{action}";
        var now = DateTimeOffset.UtcNow;
        var entry = RateCounters.AddOrUpdate(
            key,
            _ => (1, now),
            (_, current) => current.WindowStart + RateWindow <= now ? (1, now) : (current.Count + 1, current.WindowStart));
        if (entry.Count > RateLimitPerMinute)
        {
            retryAfterSeconds = Math.Max(1, (int)Math.Ceiling((entry.WindowStart + RateWindow - now).TotalSeconds));
            return false;
        }
        retryAfterSeconds = 0;
        return true;
    }

    public async Task<ConnectorResult> InvokeAsync(string connector, CancellationToken ct, string? action = null)
    {
        var subject = Subject;
        if (connector != Mock) throw new VaultException("Only the mock connector is available.");
        var capability = Capability(action);
        if (!TryTakeRateSlot(subject, capability.Id, out var retryAfterSeconds))
            return new ConnectorResult(false, Mock, 0,
                $"Too many mock connector calls. Try again in {retryAfterSeconds} seconds.",
                capability.Id, capability.Effect, "rate_limited");
        var row = await db.ConnectorCredentials.AsNoTracking().SingleOrDefaultAsync(item => item.Subject == subject && item.Connector == Mock, ct)
            ?? throw new VaultException("Connect the mock connector first.");
        if (capability.RequiresAuthorization)
        {
            var granted = await db.ConnectorGrants.AsNoTracking()
                .AnyAsync(item => item.Subject == subject && item.Connector == Mock && item.Action == capability.Id, ct);
            if (!granted)
                return new ConnectorResult(false, Mock, 0,
                    "This mock action has an external effect, so it needs your explicit authorization first. Grant it in Connectors, then try again.",
                    capability.Id, capability.Effect, "authorization_required");
        }
        int secretLength;
        try { secretLength = Protector.Unprotect(row.Ciphertext).Length; }
        catch (Exception ex) when (ex is System.Security.Cryptography.CryptographicException or FormatException)
        { throw new VaultException("The stored credential could not be read. Connect it again."); }
        // Only the length crosses into capability handling; the secret itself never leaves this method.
        var detail = capability.Id switch
        {
            "health" => "The mock connector is reachable locally. Nothing was sent anywhere.",
            "send-test" => "Mock send-test recorded locally after your authorization. Nothing was sent outside this server.",
            _ => "The mock connector counted the secret and did not send it.",
        };
        return new ConnectorResult(true, Mock, secretLength, detail, capability.Id, capability.Effect, "");
    }
}
