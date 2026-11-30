using System.Text.Json;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
public sealed class StyleTests
{
    static string Document(string ink = "#152c32") => JsonSerializer.Serialize(new {
        version = 1, kind = "mindspace-styles", colorScheme = "system", radius = 12, space = 8, fontScale = "body",
        light = new { ink, muted = "#586b70", background = "#f4f6f8", surface = "#ffffff", line = "#dbe4e5", accent = "#086d60", accentInk = "#ffffff", focus = "#92400e" },
        dark = new { ink = "#e7f1f2", muted = "#b7c6c8", background = "#10181b", surface = "#1b262a", line = "#314247", accent = "#3dbaa6", accentInk = "#06221d", focus = "#e6a640" },
        pages = new Dictionary<string, object> { ["Welcome.md"] = new { colorScheme = "dark" } }
    });
    [Fact]
    public async Task Vault_styles_prepare_replay_and_undo_without_touching_pages()
    {
        await using var t = await TestVault.Open();
        var styles = new StyleService(t.Vault);
        var missing = await styles.Read();
        Assert.False(missing.Stored);
        Assert.Contains("mindspace-styles", missing.Contract.GetRawText());
        var before = await t.Vault.TreeAsync(null, default);
        var op = await styles.Prepare(Document(), null);
        Assert.Equal(before.Count, (await t.Vault.TreeAsync(null, default)).Count);
        Assert.Equal("create", op.Kind);
        var commands = new CommandService(t.Db);
        await commands.Submit(null, "styles-save", [op], default);
        Assert.True((await commands.Submit(null, "styles-save", [op], default)).Replayed);
        var stored = await styles.Read();
        Assert.True(stored.Stored);
        Assert.Contains("Welcome.md", stored.Source);
        Assert.Equal(before.Count + 1, (await t.Vault.TreeAsync(null, default)).Count);
        await Assert.ThrowsAsync<VaultException>(() => styles.Prepare(Document("#ffffff"), stored.Revision));
        Assert.Equal(stored.Source, (await styles.Read()).Source);
        await Assert.ThrowsAsync<VaultConflictException>(() => styles.Prepare(Document(), 99));
        await commands.Undo(null, "styles-save", default);
        Assert.False((await styles.Read()).Stored);
    }
}
