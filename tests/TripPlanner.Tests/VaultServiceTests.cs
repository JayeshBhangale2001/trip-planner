using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using TripPlanner.Infrastructure.Data;
using TripPlanner.Infrastructure.Vault;

namespace TripPlanner.Tests;

public sealed class VaultServiceTests
{
    [Fact]
    public async Task Notes_round_trip_frontmatter_append_edit_and_conflict()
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
        var other = await db.Vault.OpenAsync("Scratch", CancellationToken.None);
        await db.Vault.WriteTextAsync("Scratch", "Only.md", "secret", null, null, false, CancellationToken.None);
        await Assert.ThrowsAsync<VaultException>(() => db.Vault.ReadAsync(null, "Only.md", CancellationToken.None));
        Assert.Equal("Scratch", other.Name);

        var dir = Path.Combine(Path.GetTempPath(), "mosaic-seed-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        await File.WriteAllTextAsync(Path.Combine(dir, "Seeded.md"), "# Seeded\n");
        await WelcomeSeeder.SeedDirectoryAsync(db.Db, dir, CancellationToken.None);
        await WelcomeSeeder.SeedDirectoryAsync(db.Db, dir, CancellationToken.None);
        Assert.Equal(1, await db.Db.VaultFiles.CountAsync(file => file.Path == "Seeded.md"));
        Directory.Delete(dir, true);
    }

    [Fact]
    public async Task Zip_round_trip_and_delete_folder()
    {
        await using var db = await TestVault.Open();
        await db.Vault.WriteTextAsync(null, "Folder/Note.md", "inside", null, null, false, CancellationToken.None);
        var zip = await db.Vault.ExportZipAsync(null, CancellationToken.None);
        await db.Vault.DeleteAsync(null, "Folder", CancellationToken.None);
        await Assert.ThrowsAsync<VaultException>(() => db.Vault.ReadAsync(null, "Folder/Note.md", CancellationToken.None));
        var imported = await db.Vault.ImportZipAsync(null, zip, CancellationToken.None);
        Assert.True(imported >= 1);
        Assert.Equal("inside", (await db.Vault.ReadAsync(null, "Folder/Note.md", CancellationToken.None)).Text);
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
