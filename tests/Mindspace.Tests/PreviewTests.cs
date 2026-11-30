using System.Text.Json;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
public sealed class PreviewTests
{
    [Fact]
    public async Task Preview_is_read_only_until_sharing_is_explicit()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        await commands.Submit(null, "preview-install", AppRowTests.Install(), default);
        var previews = new PreviewService(t.Vault);
        var before = await t.Vault.TreeAsync(null, default);
        var preview = await previews.Preview("app", null);
        Assert.False(preview.GetProperty("shared").GetBoolean());
        Assert.Equal(360, preview.GetProperty("frames")[1].GetProperty("width").GetInt32());
        Assert.Equal(before.Count, (await t.Vault.TreeAsync(null, default)).Count);
        await Assert.ThrowsAsync<VaultException>(() => previews.Share("app-preview1", "2026-11-30T03:00:00Z", "app", null, false));
        var op = await previews.Share("app-preview1", "2026-11-30T03:00:00Z", "app", null, true);
        Assert.Equal("create", op.Kind);
        Assert.Equal("Previews/app-preview1.preview.json", op.Path);
        Assert.DoesNotContain(await t.Vault.TreeAsync(null, default), f => f.Path == op.Path);
        await commands.Submit(null, "preview-share", [op], default);
        Assert.True((await commands.Submit(null, "preview-share", [op], default)).Replayed);
        var stored = await t.Vault.ReadAsync(null, op.Path, default);
        Assert.Contains("mindspace-preview", stored.Text);
        Assert.DoesNotContain("accessToken", stored.Text);
        await commands.Undo(null, "preview-share", default);
        await Assert.ThrowsAsync<VaultException>(() => t.Vault.ReadAsync(null, op.Path, default));
    }
}
