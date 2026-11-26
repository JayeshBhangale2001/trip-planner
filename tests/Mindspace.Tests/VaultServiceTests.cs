using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class VaultServiceTests
{
    [Fact]
    public async Task Poll_cursor_uses_change_ids_across_vaults_and_multi_file_moves()
    {
        await using var db = await TestVault.Open();
        var ct = CancellationToken.None;
        await db.Vault.CreateAsync("Other", ct);
        for (var i = 0; i < 8; i++)
            await db.Vault.WriteTextAsync("Other", $"Other{i}.md", "other", null, null, false, ct);
        await db.Vault.WriteTextAsync(null, "Folder/A.md", "A", null, null, false, ct);
        await db.Vault.WriteTextAsync(null, "Folder/B.md", "B", null, null, false, ct);
        var snapshot = await db.Vault.SnapshotAsync(null, ct);
        var quiet = await db.Vault.ChangesAsync(null, snapshot.Revision, ct);
        Assert.False(quiet.Reset);
        Assert.Empty(quiet.Files);
        Assert.Equal(snapshot.Revision, quiet.Revision);
        await db.Vault.MoveAsync(null, "Folder", "Moved", ct);
        var moved = await db.Vault.ChangesAsync(null, snapshot.Revision, ct);
        Assert.False(moved.Reset);
        Assert.Contains(moved.Files, f => f.Path == "Folder/A.md" && f.Deleted);
        Assert.Contains(moved.Files, f => f.Path == "Moved/A.md" && !f.Deleted);
        Assert.Contains(moved.Files, f => f.Path == "Moved/B.md" && !f.Deleted);
        Assert.DoesNotContain(moved.Files, f => f.Path.StartsWith("Other"));
        Assert.Empty((await db.Vault.ChangesAsync(null, moved.Revision, ct)).Files);
        Assert.Equal(moved.Revision, (await db.Vault.SnapshotAsync(null, ct)).Revision);
    }

    [Fact]
    public async Task Expired_and_future_cursors_reset_once_to_a_usable_snapshot()
    {
        await using var db = await TestVault.Open();
        var ct = CancellationToken.None;
        await db.Vault.WriteTextAsync(null, "A.md", "first", null, null, false, ct);
        var first = await db.Vault.SnapshotAsync(null, ct);
        for (var i = 0; i < 205; i++)
            await db.Vault.WriteTextAsync(null, "A.md", $"version {i}", null, null, false, ct);
        foreach (var since in new[] { first.Revision, long.MaxValue, -1L })
        {
            var reset = await db.Vault.ChangesAsync(null, since, ct);
            Assert.True(reset.Reset);
            Assert.Contains(reset.Files, f => f.Path == "A.md" && f.Text == "version 204");
            var quiet = await db.Vault.ChangesAsync(null, reset.Revision, ct);
            Assert.False(quiet.Reset);
            Assert.Empty(quiet.Files);
        }
    }

    [Fact]
    public async Task Notes_save_reload_frontmatter_append_edit_and_conflict()
    {
        await using var db = await TestVault.Open();
        var created = await db.Vault.WriteTextAsync(null, "Welcome", "# Welcome\n\nHello", """{"tags":["start"]}""", null, true, CancellationToken.None);
        Assert.Equal("Welcome.md", created.Path);
        Assert.Contains("tags: [start]", created.Text);
        await Assert.ThrowsAsync<VaultException>(() => db.Vault.WriteTextAsync(null, "Welcome.md", "x", null, null, true, CancellationToken.None));

        var appended = await db.Vault.AppendAsync(null, "Welcome.md", "\n## Next\n\nLater", CancellationToken.None);
        Assert.Contains("## Next", appended.Text);
        var edited = await db.Vault.EditAsync(null, "Welcome.md", null, null, false, "Next", "Soon", appended.Revision, CancellationToken.None);
        Assert.Contains("Soon", edited.Text);
        Assert.DoesNotContain("Later", edited.Text);
        var replaced = await db.Vault.EditAsync(null, "Welcome.md", "Hello", "Hi", false, null, null, edited.Revision, CancellationToken.None);
        Assert.Contains("Hi", replaced.Text);

        var conflict = await Assert.ThrowsAsync<VaultConflictException>(() => db.Vault.WriteTextAsync(null, "Welcome.md", "nope", null, 1, false, CancellationToken.None));
        Assert.Equal(replaced.Revision, conflict.Revision);
        Assert.Contains("Hi", await db.Vault.ReadAsync(null, "Welcome.md", CancellationToken.None).ContinueWith(task => task.Result.Text));
    }

    [Fact]
    public async Task Rename_updates_wikilinks_and_canvas_file_nodes_and_skips_code()
    {
        await using var db = await TestVault.Open();
        await db.Vault.WriteTextAsync(null, "Notes/B.md", "# B\n", null, null, false, CancellationToken.None);
        await db.Vault.WriteTextAsync(null, "A.md", "See [[B]] and [[Notes/B|the note]].\n\n```\n[[B]]\n```\n", null, null, false, CancellationToken.None);
        await db.Vault.WriteCanvasAsync(null, "Board.canvas", """
            {"nodes":[{"id":"f","type":"file","file":"Notes/B.md","x":0,"y":0,"width":40,"height":40}],"edges":[]}
            """, null, CancellationToken.None);

        await db.Vault.MoveAsync(null, "Notes/B.md", "Archive/C.md", CancellationToken.None);
        var note = (await db.Vault.ReadAsync(null, "A.md", CancellationToken.None)).Text!;
        Assert.Contains("[[C]]", note);
        Assert.Contains("[[Archive/C|the note]]", note);
        Assert.Contains("```\n[[B]]\n```", note);
        var canvas = (await db.Vault.ReadAsync(null, "Board.canvas", CancellationToken.None)).Text!;
        Assert.Contains("\"Archive/C.md\"", canvas);
        Assert.DoesNotContain("Notes/B.md", canvas);
    }

    [Fact]
    public async Task Search_tags_backlinks_daily_note_and_canvas_edges()
    {
        await using var db = await TestVault.Open();
        await db.Vault.WriteTextAsync(null, "Welcome.md", "---\ntags: [welcome]\n---\n\n# Welcome\n\nSee [[Links]] #idea\n", null, null, false, CancellationToken.None);
        await db.Vault.WriteTextAsync(null, "Links.md", "Back to [[Welcome]].\n", null, null, false, CancellationToken.None);
        await db.Vault.WriteTextAsync(null, "Templates/Daily.md", "# {{title}}\n\n{{date}}\n", null, null, false, CancellationToken.None);

        var hits = await db.Vault.SearchAsync(null, "idea", 10, CancellationToken.None);
        Assert.Contains(hits, hit => hit.Path == "Welcome.md");
        var tags = await db.Vault.ListTagsAsync(null, CancellationToken.None);
        Assert.Contains(tags, tag => tag.Tag == "welcome" && tag.Paths.Contains("Welcome.md"));
        Assert.Contains(tags, tag => tag.Tag == "idea");
        var backlinks = await db.Vault.BacklinksAsync(null, "Welcome.md", CancellationToken.None);
        Assert.Contains(backlinks, hit => hit.Path == "Links.md");

        var daily = await db.Vault.DailyNoteAsync(null, "2026-11-15", CancellationToken.None);
        Assert.Equal("Daily Notes/2026-11-15.md", daily.Path);
        Assert.Contains("# 2026-11-15", daily.Text);
        var again = await db.Vault.DailyNoteAsync(null, "2026-11-15", CancellationToken.None);
        Assert.Equal(daily.Revision, again.Revision);

        await db.Vault.WriteCanvasAsync(null, "Maps/Board.canvas", """{"nodes":[],"edges":[]}""", null, CancellationToken.None);
        var canvas = await db.Vault.AddCanvasNodesAsync(null, "Maps/Board.canvas", """[{"id":"a","type":"text","text":"Hello [[Welcome]]","x":0,"y":0,"width":200,"height":80}]""", CancellationToken.None);
        Assert.Contains("Hello [[Welcome]]", canvas.Text);
    }

    [Fact]
    public async Task Canvas_edge_must_reference_real_nodes_and_bad_json_is_rejected()
    {
        await using var db = await TestVault.Open();
        await db.Vault.WriteCanvasAsync(null, "Map.canvas", """{"nodes":[{"id":"a","type":"text","text":"Hi","x":1,"y":2,"width":3,"height":4}],"edges":[]}""", null, CancellationToken.None);
        await Assert.ThrowsAsync<VaultException>(() => db.Vault.AddCanvasEdgesAsync(null, "Map.canvas", """[{"id":"e","fromNode":"missing","toNode":"a"}]""", CancellationToken.None));
        await Assert.ThrowsAsync<VaultException>(() => db.Vault.WriteCanvasAsync(null, "Map.canvas", """{"nodes":[{"id":"a","type":"card"}]}""", null, CancellationToken.None));
        var added = await db.Vault.AddCanvasEdgesAsync(null, "Map.canvas", """[{"id":"e","fromNode":"a","toNode":"a","fromSide":"right","toSide":"left","toEnd":"arrow","label":"loop"}]""", CancellationToken.None);
        Assert.Contains("\"label\": \"loop\"", added.Text);
    }

    [Fact]
    public async Task Second_vault_is_separate_and_seed_runs_once()
    {
        await using var db = await TestVault.Open();
        var other = await db.Vault.CreateAsync("Scratch", CancellationToken.None);
        await db.Vault.WriteTextAsync("Scratch", "Only.md", "secret", null, null, false, CancellationToken.None);
        await Assert.ThrowsAsync<VaultException>(() => db.Vault.ReadAsync(null, "Only.md", CancellationToken.None));
        Assert.Equal("Scratch", other.Name);

        var dir = Path.Combine(Path.GetTempPath(), "mindspace-seed-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        await File.WriteAllTextAsync(Path.Combine(dir, "Seeded.md"), "# Seeded\n");
        await WelcomeSeeder.SeedDirectoryAsync(db.Db, dir, CancellationToken.None);
        await WelcomeSeeder.SeedDirectoryAsync(db.Db, dir, CancellationToken.None);
        Assert.Equal(1, await db.Db.VaultFiles.CountAsync(file => file.Path == "Seeded.md"));
        Directory.Delete(dir, true);
    }

    [Fact]
    public async Task Zip_export_import_and_delete_folder()
    {
        await using var db = await TestVault.Open();
        await db.Vault.WriteTextAsync(null, "Folder/Note.md", "inside", null, null, false, CancellationToken.None);
        var zip = await db.Vault.ExportZipAsync(null, CancellationToken.None);
        await db.Vault.DeleteAsync(null, "Folder", CancellationToken.None);
        await Assert.ThrowsAsync<VaultException>(() => db.Vault.ReadAsync(null, "Folder/Note.md", CancellationToken.None));
        var imported = await db.Vault.ImportZipAsync(null, zip, CancellationToken.None);
        Assert.True(imported.Imported >= 1);
        Assert.Equal("inside", (await db.Vault.ReadAsync(null, "Folder/Note.md", CancellationToken.None)).Text);
    }

    [Fact]
    public async Task Legacy_default_vault_keeps_its_notes_under_the_new_name()
    {
        await using var db = await TestVault.Open();
        var id = Guid.CreateVersion7();
        db.Db.Vaults.Add(new Vault
        {
            Id = id,
            Name = "Mosaic",
            Revision = 3,
            CreatedAt = DateTimeOffset.UtcNow
        });
        db.Db.VaultFiles.Add(new VaultFile
        {
            Id = Guid.CreateVersion7(),
            VaultId = id,
            Path = "Welcome.md",
            Text = "kept",
            Size = 4,
            Revision = 1,
            UpdatedAt = DateTimeOffset.UtcNow
        });
        await db.Db.SaveChangesAsync();

        await VaultSchema.EnsureAsync(db.Db);

        var renamed = await db.Db.Vaults.SingleAsync();
        Assert.Equal(VaultService.DefaultName, renamed.Name);
        Assert.Equal(id, renamed.Id);
        Assert.Equal("kept", (await db.Db.VaultFiles.SingleAsync()).Text);
    }

    [Fact]
    public async Task Vaults_can_be_created_renamed_and_deleted_and_changes_stay_separate()
    {
        await using var db = await TestVault.Open();
        var created = await db.Vault.CreateAsync("Notes", CancellationToken.None);
        await db.Vault.WriteTextAsync("Notes", "Only.md", "secret", null, null, false, CancellationToken.None);
        await Assert.ThrowsAsync<VaultExistsException>(() => db.Vault.CreateAsync("Notes", CancellationToken.None));
        await Assert.ThrowsAsync<VaultNotFoundException>(() => db.Vault.ReadAsync("Missing", "Only.md", CancellationToken.None));

        var renamed = await db.Vault.RenameVaultAsync("Notes", "Archive", CancellationToken.None);
        Assert.Equal(created.Id, renamed.Id);
        Assert.Equal("secret", (await db.Vault.ReadAsync("Archive", "Only.md", CancellationToken.None)).Text);

        await db.Vault.WriteTextAsync(null, "Home.md", "home", null, null, false, CancellationToken.None);
        var home = await db.Vault.ChangesAsync(null, 0, CancellationToken.None);
        var archive = await db.Vault.ChangesAsync("Archive", 0, CancellationToken.None);
        Assert.Contains(home.Files, file => file.Path == "Home.md");
        Assert.DoesNotContain(home.Files, file => file.Path == "Only.md");
        Assert.Contains(archive.Files, file => file.Path == "Only.md");

        await Assert.ThrowsAsync<VaultException>(() => db.Vault.DeleteVaultAsync("Archive", false, CancellationToken.None));
        Assert.Equal("secret", (await db.Vault.ReadAsync("Archive", "Only.md", CancellationToken.None)).Text);
        await db.Vault.DeleteVaultAsync("Archive", true, CancellationToken.None);
        await Assert.ThrowsAsync<VaultNotFoundException>(() => db.Vault.ReadAsync("Archive", "Only.md", CancellationToken.None));
        Assert.Equal("home", (await db.Vault.ReadAsync(null, "Home.md", CancellationToken.None)).Text);
    }

    [Fact]
    public async Task Bulk_upload_skips_hidden_folders_and_resolves_name_conflicts()
    {
        await using var db = await TestVault.Open();
        await db.Vault.WriteTextAsync(null, "Notes/Welcome.md", "old", null, null, false, CancellationToken.None);
        var batch = new IncomingFile[]
        {
            new("Notes/Welcome.md", "new", null),
            new(".obsidian/app.json", "{}", null),
            new(".trash/gone.md", "x", null),
            new("Notes/Picture.png", null, [1, 2, 3])
        };

        var skipped = await db.Vault.ImportFilesAsync(null, null, batch, "skip", false, CancellationToken.None);
        Assert.Equal("old", (await db.Vault.ReadAsync(null, "Notes/Welcome.md", CancellationToken.None)).Text);
        Assert.Contains(skipped.Files, file => file.Path == "Notes/Welcome.md" && file.Status == "skipped");
        Assert.DoesNotContain(skipped.Files, file => file.Status == "imported" && file.Path.Contains(".obsidian"));
        Assert.Equal("imported", skipped.Files.Single(file => file.Path == "Notes/Picture.png").Status);

        var kept = await db.Vault.ImportFilesAsync(null, null, [new IncomingFile("Notes/Welcome.md", "copy", null)], "keep", false, CancellationToken.None);
        Assert.Equal("renamed", kept.Files.Single().Status);
        Assert.Equal("Notes/Welcome 1.md", kept.Files.Single().Path);
        Assert.Equal("copy", (await db.Vault.ReadAsync(null, kept.Files.Single().Path, CancellationToken.None)).Text);

        var replaced = await db.Vault.ImportFilesAsync(null, null, [new IncomingFile("Notes/Welcome.md", "fresh", null)], "overwrite", true, CancellationToken.None);
        Assert.Equal("overwritten", replaced.Files.Single().Status);
        Assert.Equal("fresh", (await db.Vault.ReadAsync(null, "Notes/Welcome.md", CancellationToken.None)).Text);
    }
}

public sealed class TestVault : IAsyncDisposable
{
    private readonly SqliteConnection _connection;
    public AppDbContext Db { get; }
    public VaultService Vault { get; }

    private TestVault(SqliteConnection connection, AppDbContext db)
    {
        _connection = connection;
        Db = db;
        Vault = new VaultService(db);
    }

    public static async Task<TestVault> Open()
    {
        var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await VaultSchema.EnsureAsync(db);
        return new TestVault(connection, db);
    }

    public async ValueTask DisposeAsync()
    {
        await Db.DisposeAsync();
        await _connection.DisposeAsync();
    }
}
