using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class ConnectorTests
{
    private static VaultAccessContext Access(string subject, string? scope = null)
    {
        var access = new VaultAccessContext();
        access.SetActor(new Actor(Guid.NewGuid(), subject, false, subject, subject + "@example.test", scope is null ? null : Guid.NewGuid(), scope));
        return access;
    }

    private static IDataProtectionProvider Protector() =>
        new ServiceCollection().AddDataProtection().Services.BuildServiceProvider().GetRequiredService<IDataProtectionProvider>();

    [Fact]
    public async Task Mock_secret_is_stored_encrypted_and_never_returned()
    {
        await using var t = await TestVault.Open();
        var alice = Access("alice");
        var service = new ConnectorService(t.Db, alice, Protector());
        const string secret = "synthetic-token";
        await service.SaveAsync(ConnectorService.Mock, secret, CancellationToken.None);
        var stored = await t.Db.ConnectorCredentials.AsNoTracking().SingleAsync();
        Assert.DoesNotContain(secret, stored.Ciphertext);
        var listed = Assert.Single(await service.ListAsync(CancellationToken.None));
        Assert.True(listed.Configured);
        Assert.Equal("local", listed.Delivery);
        var json = System.Text.Json.JsonSerializer.Serialize(listed);
        Assert.DoesNotContain(secret, json);
        var result = await service.InvokeAsync(ConnectorService.Mock, CancellationToken.None);
        Assert.Equal(secret.Length, result.SecretLength);
        Assert.DoesNotContain(secret, System.Text.Json.JsonSerializer.Serialize(result));
        await service.SaveAsync(ConnectorService.Mock, "rotated-token", CancellationToken.None);
        Assert.Equal(1, await t.Db.ConnectorCredentials.CountAsync());
        var bob = new ConnectorService(t.Db, Access("bob"), Protector());
        Assert.False(Assert.Single(await bob.ListAsync(CancellationToken.None)).Configured);
        await Assert.ThrowsAsync<VaultException>(() => bob.InvokeAsync(ConnectorService.Mock, CancellationToken.None));
        await service.DisconnectAsync(ConnectorService.Mock, CancellationToken.None);
        Assert.False(Assert.Single(await service.ListAsync(CancellationToken.None)).Configured);
        var texts = await t.Db.VaultFiles.Select(file => file.Text).ToListAsync();
        Assert.DoesNotContain(secret, string.Join('\n', texts));
    }

    [Fact]
    public async Task A_read_grant_and_an_anonymous_caller_cannot_store_a_secret()
    {
        await using var t = await TestVault.Open();
        var read = Access("alice", "vault:read");
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => new ConnectorService(t.Db, read, Protector()).SaveAsync(ConnectorService.Mock, "secret", CancellationToken.None));
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => new ConnectorService(t.Db, new VaultAccessContext(), Protector()).ListAsync(CancellationToken.None));
        await Assert.ThrowsAsync<VaultException>(() => new ConnectorService(t.Db, Access("alice"), Protector()).SaveAsync("email", "secret", CancellationToken.None));
    }
}
