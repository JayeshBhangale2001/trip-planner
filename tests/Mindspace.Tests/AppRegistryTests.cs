using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
public sealed class AppRegistryTests
{
    [Fact]
    public async Task Switching_apps_does_not_copy_or_rewrite_the_original_app()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        await commands.Submit(null, "apps-install", AppRowTests.Install(), default);
        var original = (await t.Vault.ReadAsync(null, "Mindspace.app.json", default)).Text;
        var apps = new AppRegistryService(t.Vault);
        var listed = await apps.List();
        Assert.Equal("default", listed.GetProperty("active").GetString());
        var ops = await apps.Add("trips", "Trips");
        Assert.Equal(2, ops.GetArrayLength());
        var prepared = ops.EnumerateArray().Select(op => new CommandOperation(op.GetProperty("kind").GetString()!, op.GetProperty("path").GetString()!, op.GetProperty("text").GetString(), op.TryGetProperty("expectedRevision", out var revision) ? revision.GetInt64() : null)).ToList();
        await commands.Submit(null, "apps-add", prepared, default);
        Assert.Equal(original, (await t.Vault.ReadAsync(null, "Mindspace.app.json", default)).Text);
        var before = (await t.Vault.ReadAsync(null, "Apps/trips.app.json", default)).Text;
        await Assert.ThrowsAsync<VaultException>(() => apps.Switch("missing", true));
        var switched = await apps.Switch("trips", false);
        Assert.Equal("Mindspace.apps.json", switched.Path);
        await commands.Submit(null, "apps-switch", [switched], default);
        Assert.Equal(before, (await t.Vault.ReadAsync(null, "Apps/trips.app.json", default)).Text);
        Assert.Equal(original, (await t.Vault.ReadAsync(null, "Mindspace.app.json", default)).Text);
        Assert.Equal("trips", (await apps.List()).GetProperty("active").GetString());
    }
}
