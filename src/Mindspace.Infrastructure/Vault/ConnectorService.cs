using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed record ConnectorStatus(string Connector, string Label, bool Configured, string Delivery);
public sealed record ConnectorResult(bool Ok, string Connector, int SecretLength, string Detail);

/// <summary>Per-user connector secrets. The mock connector never sends the secret and never returns it.</summary>
public sealed class ConnectorService(AppDbContext db, VaultAccessContext access, IDataProtectionProvider protection)
{
    public const string Mock = "mock";
    private IDataProtector Protector => protection.CreateProtector("mindspace-connector-v1");
    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    public async Task<IReadOnlyList<ConnectorStatus>> ListAsync(CancellationToken ct)
    {
        var subject = Subject;
        var configured = await db.ConnectorCredentials.AsNoTracking().AnyAsync(item => item.Subject == subject && item.Connector == Mock, ct);
        return [new ConnectorStatus(Mock, "Mock connector", configured, "local")];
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
    }

    public async Task<ConnectorResult> InvokeAsync(string connector, CancellationToken ct)
    {
        var subject = Subject;
        if (connector != Mock) throw new VaultException("Only the mock connector is available.");
        var row = await db.ConnectorCredentials.AsNoTracking().SingleOrDefaultAsync(item => item.Subject == subject && item.Connector == Mock, ct)
            ?? throw new VaultException("Connect the mock connector first.");
        string secret;
        try { secret = Protector.Unprotect(row.Ciphertext); }
        catch (Exception ex) when (ex is System.Security.Cryptography.CryptographicException or FormatException)
        { throw new VaultException("The stored credential could not be read. Connect it again."); }
        return new ConnectorResult(true, Mock, secret.Length, "The mock connector counted the secret and did not send it.");
    }
}
