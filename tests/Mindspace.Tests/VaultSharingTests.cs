using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class VaultSharingTests
{
    [Fact]
    public async Task Personal_vaults_are_created_once_and_legacy_tokens_cannot_access_them()
    {
        await using var test = await TestVault.Open();
        var alice = Access("alice");
        var bob = Access("bob");
        var owners = new VaultService(test.Db, alice);
        var readers = new VaultService(test.Db, bob);
        var ct = CancellationToken.None;

        await test.Vault.WriteTextAsync(null, "Old.md", "Legacy", null, null, false, ct);
        var privateVault = await owners.OpenAsync(null, ct);
        await owners.WriteTextAsync(null, "Secret.md", "Personal", null, null, false, ct);
        Assert.Equal(privateVault.Id, (await owners.OpenAsync(VaultService.DefaultName, ct)).Id);
        Assert.Equal("Personal", Assert.Single(await owners.ListVaultsAsync(ct)).DisplayName);
        Assert.NotEqual(privateVault.Id, (await readers.OpenAsync(null, ct)).Id);
        await Assert.ThrowsAsync<VaultNotFoundException>(() => readers.SnapshotAsync(privateVault.Name, ct));
        await Assert.ThrowsAsync<VaultNotFoundException>(() => test.Vault.ExportZipAsync(privateVault.Name, ct));
        Assert.Equal("Mindspace", Assert.Single(await test.Vault.ListVaultsAsync(ct)).Name);
    }

    [Fact]
    public async Task Sharing_checks_recipient_and_role_and_revocation_does_not_restore_access()
    {
        await using var test = await TestVault.Open();
        var alice = Access("alice");
        var bob = Access("bob");
        var carol = Access("carol");
        var owners = new VaultService(test.Db, alice);
        var other = new VaultService(test.Db, bob);
        var shares = new VaultSharingService(test.Db, owners, alice);
        var invited = new VaultSharingService(test.Db, other, bob);
        var uninvited = new VaultSharingService(test.Db, new VaultService(test.Db, carol), carol);
        var ct = CancellationToken.None;

        var vault = await owners.CreateAsync("Shared trip", ct);
        await owners.WriteTextAsync(vault.Name, "Plan.md", "Trip notes", null, null, false, ct);
        var viewer = await shares.InviteAsync(vault.Name, "bob@example.test", "viewer", ct);
        await Assert.ThrowsAsync<VaultException>(() => uninvited.AcceptAsync(viewer.Code, ct));
        await invited.AcceptAsync(viewer.Code, ct);
        Assert.Equal("viewer", (await other.SnapshotAsync(vault.Name, ct)).Role);
        Assert.Contains(await other.ListVaultsAsync(ct), row => row.Name == vault.Name && row.Role == "viewer");
        Assert.Single(await other.SearchAsync(vault.Name, "Trip", 10, ct));
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => other.WriteTextAsync(vault.Name, "Plan.md", "Denied", null, null, false, ct));
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => other.ImportFilesAsync(vault.Name, null, [new("New.md", "Denied", null)], "overwrite", false, ct));
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => invited.InviteAsync(vault.Name, "carol@example.test", "viewer", ct));

        var editor = await shares.InviteAsync(vault.Name, "bob@example.test", "editor", ct);
        await invited.AcceptAsync(editor.Code, ct);
        await other.WriteTextAsync(vault.Name, "Plan.md", "Updated trip", null, null, false, ct);
        Assert.Equal("Updated trip", (await owners.ReadAsync(vault.Name, "Plan.md", ct)).Text);
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => other.RenameVaultAsync(vault.Name, "Not allowed", ct));
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => other.DeleteVaultAsync(vault.Name, true, ct));

        await shares.RevokeMemberAsync(vault.Name, "bob", ct);
        await Assert.ThrowsAsync<VaultException>(() => invited.AcceptAsync(editor.Code, ct));
        await Assert.ThrowsAsync<VaultNotFoundException>(() => other.ChangesAsync(vault.Name, 0, ct));
    }

    private static VaultAccessContext Access(string subject)
    {
        var access = new VaultAccessContext();
        access.SetActor(new Actor(Guid.CreateVersion7(), subject, false, subject, $"{subject}@example.test"));
        return access;
    }
}
