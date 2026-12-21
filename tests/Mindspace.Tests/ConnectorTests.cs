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
        var listed = (await service.ListAsync(CancellationToken.None)).Single(status => status.Connector == ConnectorService.Mock);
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
        Assert.False((await bob.ListAsync(CancellationToken.None)).Single(status => status.Connector == ConnectorService.Mock).Configured);
        await Assert.ThrowsAsync<VaultException>(() => bob.InvokeAsync(ConnectorService.Mock, CancellationToken.None));
        await service.DisconnectAsync(ConnectorService.Mock, CancellationToken.None);
        Assert.False((await service.ListAsync(CancellationToken.None)).Single(status => status.Connector == ConnectorService.Mock).Configured);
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
    [Fact]
    public async Task Contract_declares_capabilities_and_external_actions_need_explicit_grants()
    {
        await using var t = await TestVault.Open();
        var alice = Access("alice-contract");
        var service = new ConnectorService(t.Db, alice, Protector());
        const string secret = "synthetic-token";
        await service.SaveAsync(ConnectorService.Mock, secret, CancellationToken.None);

        var listed = (await service.ListAsync(CancellationToken.None)).Single(status => status.Connector == ConnectorService.Mock);
        Assert.Equal(1, listed.Version);
        Assert.Equal("local", listed.Delivery);
        Assert.Contains(listed.Capabilities, c => c.Id == "health" && c.Kind == "read" && c.Effect == "local" && !c.RequiresAuthorization);
        Assert.Contains(listed.Capabilities, c => c.Id == "send-test" && c.Kind == "action" && c.Effect == "external" && c.RequiresAuthorization);
        Assert.Empty(listed.Triggers);
        Assert.Empty(listed.GrantedActions);
        Assert.Equal(ConnectorService.RateLimitPerMinute, listed.RateLimitPerMinute);

        // Local actions run without a grant; the external-effect action refuses until authorized.
        var health = await service.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "health");
        Assert.True(health.Ok);
        Assert.Equal("health", health.Action);
        var blocked = await service.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "send-test");
        Assert.False(blocked.Ok);
        Assert.Equal("authorization_required", blocked.ErrorCode);
        Assert.Equal(0, blocked.SecretLength);
        Assert.DoesNotContain(secret, System.Text.Json.JsonSerializer.Serialize(blocked));

        // A read-scoped caller cannot grant authorization.
        var read = Access("alice-contract", "vault:read");
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() =>
            new ConnectorService(t.Db, read, Protector()).GrantAsync(ConnectorService.Mock, "send-test", CancellationToken.None));
        // Local-only actions cannot be granted (they need no authorization), and unknown actions are rejected.
        await Assert.ThrowsAsync<VaultException>(() => service.GrantAsync(ConnectorService.Mock, "health", CancellationToken.None));
        await Assert.ThrowsAsync<VaultException>(() => service.GrantAsync(ConnectorService.Mock, "nope", CancellationToken.None));
        await Assert.ThrowsAsync<VaultException>(() => service.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "nope"));

        await service.GrantAsync(ConnectorService.Mock, "send-test", CancellationToken.None);
        await service.GrantAsync(ConnectorService.Mock, "send-test", CancellationToken.None);
        Assert.Equal(1, await t.Db.ConnectorGrants.CountAsync());
        Assert.Contains("send-test", (await service.ListAsync(CancellationToken.None)).Single(status => status.Connector == ConnectorService.Mock).GrantedActions);
        var sent = await service.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "send-test");
        Assert.True(sent.Ok);
        Assert.Equal("external", sent.Effect);
        Assert.Contains("Nothing was sent outside this server", sent.Detail);
        Assert.DoesNotContain(secret, System.Text.Json.JsonSerializer.Serialize(sent));

        // Revoke blocks it again; another user's grant does not carry over.
        var bob = new ConnectorService(t.Db, Access("bob-contract"), Protector());
        await bob.SaveAsync(ConnectorService.Mock, "bob-token", CancellationToken.None);
        Assert.Equal("authorization_required", (await bob.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "send-test")).ErrorCode);
        await service.RevokeAsync(ConnectorService.Mock, "send-test", CancellationToken.None);
        Assert.Equal("authorization_required", (await service.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "send-test")).ErrorCode);

        // Disconnect revokes grants too, and no vault text ever held the secret.
        await service.GrantAsync(ConnectorService.Mock, "send-test", CancellationToken.None);
        await service.DisconnectAsync(ConnectorService.Mock, CancellationToken.None);
        Assert.Empty((await service.ListAsync(CancellationToken.None)).Single(status => status.Connector == ConnectorService.Mock).GrantedActions);
        Assert.Equal(0, await t.Db.ConnectorGrants.CountAsync(g => g.Subject == "alice-contract"));
        var texts = await t.Db.VaultFiles.Select(file => file.Text).ToListAsync();
        Assert.DoesNotContain(secret, string.Join('\n', texts));
    }

    [Fact]
    public async Task Invoke_is_rate_limited_per_account_and_action()
    {
        await using var t = await TestVault.Open();
        var service = new ConnectorService(t.Db, Access("alice-rate"), Protector());
        await service.SaveAsync(ConnectorService.Mock, "synthetic-token", CancellationToken.None);
        for (var i = 0; i < ConnectorService.RateLimitPerMinute; i++)
            Assert.True((await service.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "health")).Ok);
        var limited = await service.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "health");
        Assert.False(limited.Ok);
        Assert.Equal("rate_limited", limited.ErrorCode);
        // A different action has its own budget.
        Assert.True((await service.InvokeAsync(ConnectorService.Mock, CancellationToken.None, "count-secret")).Ok);
    }

}
