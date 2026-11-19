using System.Net.Mail;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed record VaultMemberInfo(string Subject, string Email, string Role);
public sealed record VaultInviteInfo(Guid Id, string Email, string Role, DateTimeOffset ExpiresAt);
public sealed record VaultShares(IReadOnlyList<VaultMemberInfo> Members, IReadOnlyList<VaultInviteInfo> Invitations);
public sealed record NewVaultInvite(string Code, DateTimeOffset ExpiresAt);

public sealed class VaultSharingService(AppDbContext db, VaultService vaults, VaultAccessContext access)
{
    public async Task<VaultShares> ListAsync(string name, CancellationToken ct)
    {
        var vault = await RequireAccountOwner(name, ct);
        var members = await db.VaultMembers.AsNoTracking().Where(row => row.VaultId == vault.Id)
            .OrderBy(row => row.Email).Select(row => new VaultMemberInfo(row.Subject, row.Email, row.Role)).ToListAsync(ct);
        var now = DateTimeOffset.UtcNow;
        var invitations = await db.VaultInvitations.AsNoTracking().Where(row => row.VaultId == vault.Id && row.AcceptedBy == null)
            .ToListAsync(ct);
        return new(members, invitations.Where(row => row.ExpiresAt > now)
            .Select(row => new VaultInviteInfo(row.Id, row.Email, row.Role, row.ExpiresAt)).ToList());
    }

    public async Task<NewVaultInvite> InviteAsync(string name, string? email, string? role, CancellationToken ct)
    {
        var vault = await RequireAccountOwner(name, ct);
        email = email?.Trim().ToLowerInvariant() ?? string.Empty;
        if (email.Length > 254 || !MailAddress.TryCreate(email, out var address) || address.Address != email)
            throw new VaultException("Enter the recipient's account email.");
        if (role is not ("viewer" or "editor")) throw new VaultException("Choose viewer or editor access.");
        if (string.Equals(email, access.Email, StringComparison.OrdinalIgnoreCase)) throw new VaultException("You already own this vault.");

        var code = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
        var row = new VaultInvitation
        {
            Id = Guid.CreateVersion7(),
            VaultId = vault.Id,
            Email = email,
            Role = role,
            CodeHash = TokenService.Hash(code),
            ExpiresAt = DateTimeOffset.UtcNow.AddDays(7)
        };
        var pending = await db.VaultInvitations.Where(invite =>
            invite.VaultId == vault.Id && invite.Email == email && invite.AcceptedBy == null).ToListAsync(ct);
        db.VaultInvitations.RemoveRange(pending);
        db.VaultInvitations.Add(row);
        await db.SaveChangesAsync(ct);
        return new(code, row.ExpiresAt);
    }

    public async Task<Data.Vault> AcceptAsync(string? code, CancellationToken ct)
    {
        var subject = access.Subject ?? throw new VaultAccessDeniedException();
        var email = access.Email ?? throw new VaultAccessDeniedException();
        code = code?.Trim().ToLowerInvariant();
        if (code?.Length != 48) throw InvalidInvite();
        var hash = TokenService.Hash(code);
        var invite = await db.VaultInvitations.SingleOrDefaultAsync(row => row.CodeHash == hash, ct);
        if (invite is null || invite.ExpiresAt <= DateTimeOffset.UtcNow ||
            !string.Equals(invite.Email, email, StringComparison.OrdinalIgnoreCase) ||
            (invite.AcceptedBy is not null && invite.AcceptedBy != subject))
            throw InvalidInvite();

        var vault = await db.Vaults.SingleAsync(row => row.Id == invite.VaultId, ct);
        if (vault.OwnerSubject == subject) return vault;
        var member = await db.VaultMembers.FindAsync([vault.Id, subject], ct);
        if (invite.AcceptedBy is not null) return member is not null ? vault : throw InvalidInvite();

        if (member is null) db.VaultMembers.Add(new VaultMember { VaultId = vault.Id, Subject = subject, Email = invite.Email, Role = invite.Role });
        else
        {
            member.Role = invite.Role;
            member.Email = invite.Email;
        }
        invite.AcceptedBy = subject;
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            var accepted = await db.VaultInvitations.AsNoTracking().AnyAsync(row => row.Id == invite.Id && row.AcceptedBy == subject, ct);
            var active = await db.VaultMembers.AsNoTracking().AnyAsync(row => row.VaultId == vault.Id && row.Subject == subject, ct);
            if (!accepted || !active) throw InvalidInvite();
        }
        return vault;
    }

    public async Task RevokeMemberAsync(string name, string subject, CancellationToken ct)
    {
        var vault = await RequireAccountOwner(name, ct);
        var member = await db.VaultMembers.FindAsync([vault.Id, subject], ct);
        if (member is null) return;
        var pending = await db.VaultInvitations.Where(row => row.VaultId == vault.Id && row.Email == member.Email && row.AcceptedBy == null)
            .ToListAsync(ct);
        db.VaultInvitations.RemoveRange(pending);
        db.VaultMembers.Remove(member);
        await db.SaveChangesAsync(ct);
    }

    public async Task RevokeInviteAsync(string name, Guid id, CancellationToken ct)
    {
        var vault = await RequireAccountOwner(name, ct);
        var invite = await db.VaultInvitations.FirstOrDefaultAsync(row => row.VaultId == vault.Id && row.Id == id && row.AcceptedBy == null, ct);
        if (invite is null) return;
        db.VaultInvitations.Remove(invite);
        await db.SaveChangesAsync(ct);
    }

    private async Task<Data.Vault> RequireAccountOwner(string name, CancellationToken ct)
    {
        if (access.Subject is null) throw new VaultAccessDeniedException();
        return await vaults.RequireOwnerAsync(name, ct);
    }

    private static VaultException InvalidInvite() => new("That invitation is invalid, expired, or issued to another account.");
}
