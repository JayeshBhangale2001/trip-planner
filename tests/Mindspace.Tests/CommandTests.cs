using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class CommandTests
{
    private const string Canvas = """{"nodes":[{"id":"trip","type":"text","text":"Leh","x":0,"y":0,"width":200,"height":80}],"edges":[]}""";

    [Fact]
    public async Task Trip_files_commit_together_and_a_conflict_writes_nothing()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var created = await commands.Submit(null, "trip-create",
        [
            new("create", "Trips/Plan.mindpage.json", """{"title":"Leh"}""", null),
            new("create", "Trips/Places.database.json", """{"name":"Places"}""", null),
            new("create", "Trips/Route.canvas", Canvas, null)
        ], default);
        Assert.False(created.Replayed);
        Assert.Equal(3, created.Files.Count);
        Assert.Equal("""{"title":"Leh"}""", (await t.Vault.ReadAsync(null, "Trips/Plan.mindpage.json", default)).Text);
        Assert.Contains("nodes", (await t.Vault.ReadAsync(null, "Trips/Route.canvas", default)).Text);
        var page = await t.Vault.ReadAsync(null, "Trips/Plan.mindpage.json", default);
        await t.Vault.WriteTextAsync(null, page.Path, """{"title":"Changed"}""", null, page.Revision, false, default);
        var before = await t.Vault.TreeAsync(null, default);
        var error = await Assert.ThrowsAsync<VaultException>(() => commands.Submit(null, "trip-update",
        [
            new("update", page.Path, """{"title":"Stale"}""", page.Revision),
            new("create", "Trips/Extra.md", "nope", null)
        ], default));
        Assert.Contains("Nothing was written", error.Message);
        Assert.Equal("""{"title":"Changed"}""", (await t.Vault.ReadAsync(null, page.Path, default)).Text);
        Assert.Equal(before.Count, (await t.Vault.TreeAsync(null, default)).Count);
    }

    [Fact]
    public async Task Same_key_replays_and_a_different_input_is_rejected()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var first = await commands.Submit(null, "note-once", [new("create", "Notes/A.md", "Leh", null)], default);
        var replay = await commands.Submit(null, "note-once", [new("create", "Notes/A.md", "Leh", null)], default);
        Assert.True(replay.Replayed);
        Assert.Equal(first.Files[0].Revision, (await t.Vault.ReadAsync(null, "Notes/A.md", default)).Revision);
        var error = await Assert.ThrowsAsync<VaultException>(() => commands.Submit(null, "note-once", [new("create", "Notes/A.md", "Other", null)], default));
        Assert.Contains("different input", error.Message);
        Assert.Equal("Leh", (await t.Vault.ReadAsync(null, "Notes/A.md", default)).Text);
    }

    [Fact]
    public async Task Trash_restore_keeps_identity_and_refuses_an_occupied_path()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var created = await commands.Submit(null, "place-create", [new("create", "India/Leh.md", "Leh", null)], default);
        var file = await t.Vault.ReadAsync(null, "India/Leh.md", default);
        Assert.Equal(created.Files[0].PublicId, file.PublicId);
        await commands.Submit(null, "place-trash", [new("trash", file.Path, null, file.Revision)], default);
        await Assert.ThrowsAsync<VaultException>(() => t.Vault.ReadAsync(null, file.Path, default));
        var trashed = Assert.Single(await commands.Trash(null, default));
        Assert.Equal(file.PublicId, trashed.PublicId);
        Assert.Equal(file.Path, trashed.OriginalPath);
        await t.Vault.WriteTextAsync(null, file.Path, "Occupied", null, null, true, default);
        var occupied = await Assert.ThrowsAsync<VaultException>(() => commands.Submit(null, "place-restore", [new("restore", file.Path, null, trashed.Revision)], default));
        Assert.Contains("occupied", occupied.Message);
        Assert.Equal("Occupied", (await t.Vault.ReadAsync(null, file.Path, default)).Text);
        await t.Vault.DeleteAsync(null, file.Path, default);
        var restored = await commands.Submit(null, "place-restore", [new("restore", file.Path, null, trashed.Revision)], default);
        var back = await t.Vault.ReadAsync(null, file.Path, default);
        Assert.Equal(file.PublicId, back.PublicId);
        Assert.Equal("Leh", back.Text);
        Assert.Equal(back.Revision, restored.Files[0].Revision);
        Assert.Empty(await commands.Trash(null, default));
    }

    [Fact]
    public async Task Undo_restores_the_previous_text_or_fails_without_a_partial_write()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        await commands.Submit(null, "edit-create", [new("create", "Notes/A.md", "One", null)], default);
        var file = await t.Vault.ReadAsync(null, "Notes/A.md", default);
        await commands.Submit(null, "edit-update", [new("update", file.Path, "Two", file.Revision)], default);
        var undone = await commands.Undo(null, "edit-update", default);
        Assert.False(undone.Replayed);
        Assert.Equal("One", (await t.Vault.ReadAsync(null, file.Path, default)).Text);
        var replay = await commands.Undo(null, "edit-update", default);
        Assert.True(replay.Replayed);
        var current = await t.Vault.ReadAsync(null, file.Path, default);
        await t.Vault.WriteTextAsync(null, current.Path, "Three", null, current.Revision, false, default);
        await Assert.ThrowsAsync<VaultException>(() => commands.Undo(null, "edit-create", default));
        Assert.Equal("Three", (await t.Vault.ReadAsync(null, current.Path, default)).Text);
    }

    [Fact]
    public async Task A_reader_and_another_vault_cannot_use_the_command()
    {
        await using var t = await TestVault.Open();
        await t.Vault.CreateAsync("Other", default);
        await t.Vault.WriteTextAsync("Other", "Stay.md", "Stay", null, null, true, default);
        var ada = new VaultAccessContext();
        ada.SetActor(new Actor(Guid.NewGuid(), "Ada", false, "ada", "ada@example.test"));
        await new VaultService(t.Db, ada).OpenAsync(null, default);
        var personal = new CommandService(t.Db, ada);
        await personal.Submit(null, "personal-note", [new("create", "Ada.md", "Ada", null)], default);
        var missing = await Assert.ThrowsAsync<VaultNotFoundException>(() => personal.Submit("Other", "cross-vault", [new("create", "Stolen.md", "no", null)], default));
        Assert.Contains("Other", missing.Message);
        Assert.Equal("Stay", (await t.Vault.ReadAsync("Other", "Stay.md", default)).Text);
        var reader = new VaultAccessContext();
        reader.SetActor(new Actor(Guid.NewGuid(), "Ada", false, "ada", "ada@example.test", Guid.NewGuid(), "vault:read"));
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => new CommandService(t.Db, reader).Submit(null, "reader-write", [new("create", "Nope.md", "no", null)], default));
        Assert.Contains(await new CommandTools(personal).List(), item => item.Key == "personal-note");
    }
}
