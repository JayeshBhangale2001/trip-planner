using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class VaultIndexTests
{
    [Fact]
    public async Task Backfill_assigns_ids_without_rewriting_content()
    {
        await using var t = await TestVault.Open();
        var file = await t.Vault.WriteTextAsync(null, "Notes/A.md", "Keep me", null, null, true, default);
        var before = file.Revision;
        file.PublicId = null;
        await t.Db.SaveChangesAsync();
        await VaultSchema.BackfillPublicIdsAsync(t.Db);
        var after = await t.Vault.ReadAsync(null, "Notes/A.md", default);
        Assert.Equal("Keep me", after.Text);
        Assert.Equal(before, after.Revision);
        Assert.Matches("^mf_[0-9a-f]{32}$", after.PublicId);
    }

    [Fact]
    public async Task Move_keeps_the_public_id_and_duplicate_gets_a_new_one()
    {
        await using var t = await TestVault.Open();
        var file = await t.Vault.WriteTextAsync(null, "India/Place.md", "Leh", null, null, true, default);
        await t.Vault.MoveAsync(null, "India/Place.md", "Travel/Place.md", default);
        var moved = await t.Vault.ReadAsync(null, "Travel/Place.md", default);
        Assert.Equal(file.PublicId, moved.PublicId);
        var copy = await t.Vault.WriteTextAsync(null, "Travel/Place copy.md", "Leh", null, null, true, default);
        Assert.NotEqual(moved.PublicId, copy.PublicId);
    }

    [Fact]
    public async Task Export_reimport_restores_identity_and_conflict_needs_repair()
    {
        await using var source = await TestVault.Open();
        var page = """{"version":1,"kind":"mindspace-document","id":"page","title":"Trip","properties":{},"blocks":[{"id":"link","type":"link","url":"India/Leh.md","text":"Leh"}],"bindings":{"places":"India/Places.database.json"},"actions":[{"id":"go","label":"Go","target":"India/Places.database.json","operations":[]}],"components":[]}""";
        var db = """{"version":1,"name":"Places","properties":[{"id":"title","name":"Name","type":"title"},{"id":"cost","name":"Cost","type":"number"},{"id":"total","name":"Total","type":"formula","formula":"prop(\"Cost\")"}],"rows":[{"id":"leh","values":{"title":"Leh","cost":5}}],"views":[]}""";
        await source.Vault.WriteTextAsync(null, "Trip.mindpage.json", page, null, null, true, default);
        await source.Vault.WriteTextAsync(null, "India/Places.database.json", db, null, null, true, default);
        await source.Vault.WriteTextAsync(null, "India/Leh.md", "[[Trip]]", null, null, true, default);
        var original = await source.Vault.ReadAsync(null, "Trip.mindpage.json", default);
        var zip = await source.Vault.ExportZipAsync(null, default);
        await source.Vault.DeleteAsync(null, "Trip.mindpage.json", default);
        var restored = await source.Vault.ImportZipAsync(null, zip, default);
        Assert.True(restored.Imported >= 1);
        var again = await source.Vault.ReadAsync(null, "Trip.mindpage.json", default);
        Assert.Equal(original.PublicId, again.PublicId);
        Assert.Equal(page, again.Text);
        await using var other = await TestVault.Open();
        await other.Vault.CreateAsync("Other", default);
        var imported = await other.Vault.ImportZipAsync("Other", zip, default);
        Assert.Equal(original.PublicId, (await other.Vault.ReadAsync("Other", "Trip.mindpage.json", default)).PublicId);
        Assert.Empty(imported.Repairs);
        await other.Vault.WriteTextAsync("Other", "Trip.mindpage.json", "changed", null, null, false, default);
        var changed = await other.Vault.ReadAsync("Other", "Trip.mindpage.json", default);
        await Assert.ThrowsAsync<VaultException>(() => other.Vault.ImportZipAsync("Other", zip, default));
        Assert.Equal("changed", (await other.Vault.ReadAsync("Other", "Trip.mindpage.json", default)).Text);
        Assert.Equal(changed.PublicId, (await other.Vault.ReadAsync("Other", "Trip.mindpage.json", default)).PublicId);
        var repaired = await other.Vault.ImportZipAsync("Other", zip, default, identityRepair: "new-id");
        Assert.NotEmpty(repaired.Repairs);
        Assert.Equal("changed", (await other.Vault.ReadAsync("Other", "Trip.mindpage.json", default)).Text);
    }

    [Fact]
    public async Task Ambiguous_manifest_fails_visibly()
    {
        await using var t = await TestVault.Open();
        var zip = ManifestZip("""{"version":1,"files":[{"publicId":"mf_0123456789abcdef0123456789abcdef","path":"A.md","sha256":"abc"},{"publicId":"mf_0123456789abcdef0123456789abcdef","path":"B.md","sha256":"def"}]}""");
        var error = await Assert.ThrowsAsync<VaultException>(() => t.Vault.ImportZipAsync(null, zip, default));
        Assert.Contains("Ambiguous identity", error.Message);
    }

    [Fact]
    public async Task Index_resolves_legacy_paths_and_renamed_columns_without_changing_source()
    {
        await using var t = await TestVault.Open();
        var store = new VaultIndexStore(Path.Combine(Path.GetTempPath(), "mindspace-index-tests", Guid.NewGuid().ToString("N")));
        var service = new VaultIndexService(t.Vault, store);
        var db = """{"version":1,"name":"Places","properties":[{"id":"cost","name":"Cost","type":"number"}],"rows":[{"id":"leh","values":{"cost":5}}],"views":[]}""";
        var file = await t.Vault.WriteTextAsync(null, "Places.database.json", db, null, null, true, default);
        await service.Rebuild(null, default);
        var byPath = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.Resolve(null, "Places.database.json#cost", default)))!;
        Assert.Equal("resolved", byPath["status"]!.GetValue<string>());
        Assert.Equal(file.PublicId, byPath["publicId"]!.GetValue<string>());
        var renamed = db.Replace("\"name\":\"Cost\"", "\"name\":\"Price\"", StringComparison.Ordinal);
        await t.Vault.WriteTextAsync(null, "Places.database.json", renamed, null, file.Revision, false, default);
        var byId = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.Resolve(null, file.PublicId + "#cost", default)))!;
        Assert.Equal("Price", byId["columnName"]!.GetValue<string>());
        Assert.Equal(renamed, (await t.Vault.ReadAsync(null, "Places.database.json", default)).Text);
        var missing = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.Resolve(null, "mf_0123456789abcdef0123456789abcdef", default)))!;
        Assert.Equal("missing", missing["status"]!.GetValue<string>());
    }

    [Fact]
    public async Task Rebuild_is_atomic_and_recovery_replaces_a_corrupt_index()
    {
        await using var t = await TestVault.Open();
        var root = Path.Combine(Path.GetTempPath(), "mindspace-index-tests", Guid.NewGuid().ToString("N"));
        var store = new VaultIndexStore(root);
        var service = new VaultIndexService(t.Vault, store);
        await t.Vault.WriteTextAsync(null, "A.md", "[[B]]", null, null, true, default);
        await service.Rebuild(null, default);
        var vaultId = (await t.Vault.OpenAsync(null, default)).Id.ToString("N");
        var sources = await t.Vault.IdentitySourcesAsync(null, default);
        store.Stage(vaultId, sources.Select(source => (new IndexedFile(source.PublicId, source.Path, source.Revision, "hash", "file", false), IndexProjector.Project(source.PublicId, source.Path, source.Text))).ToList());
        Assert.Equal("ready", store.Status(vaultId).State);
        store.Publish(vaultId);
        File.WriteAllText(Path.Combine(root, vaultId + ".index.sqlite"), "not a database");
        Assert.Equal("corrupt", store.Status(vaultId).State);
        var recovered = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.Recover(null, default)))!;
        Assert.Equal("ready", recovered["state"]!.GetValue<string>());
        Assert.Equal("[[B]]", (await t.Vault.ReadAsync(null, "A.md", default)).Text);
    }

    [Fact]
    public async Task Query_is_bounded_and_isolated_between_vaults()
    {
        await using var t = await TestVault.Open();
        var root = Path.Combine(Path.GetTempPath(), "mindspace-index-tests", Guid.NewGuid().ToString("N"));
        var service = new VaultIndexService(t.Vault, new VaultIndexStore(root));
        await t.Vault.WriteTextAsync(null, "Notes/A.md", "alpha", null, null, true, default);
        await service.Rebuild(null, default);
        var page = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.Query(null, 0, 1, "path,publicId", "kind|eq|file", "path", "Notes", false, default)))!;
        Assert.Equal(1, page["returned"]!.GetValue<int>());
        Assert.True(page["limited"]!.GetValue<bool>());
        await t.Vault.CreateAsync("Other", default);
        var other = new VaultIndexService(t.Vault, new VaultIndexStore(root));
        var foreign = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await other.Resolve("Other", page["rows"]![0]!["publicId"]!.GetValue<string>(), default)))!;
        Assert.Equal("missing", foreign["status"]!.GetValue<string>());
        Assert.DoesNotContain("Notes/A.md", foreign.ToJsonString());
    }

    [Fact]
    public async Task Incremental_refresh_updates_one_file_and_rejects_a_stale_revision()
    {
        await using var t = await TestVault.Open();
        var store = new VaultIndexStore(Path.Combine(Path.GetTempPath(), "mindspace-index-tests", Guid.NewGuid().ToString("N")));
        var service = new VaultIndexService(t.Vault, store);
        var a = await t.Vault.WriteTextAsync(null, "A.md", "[[B.md]]", null, null, true, default);
        var aRevision = a.Revision;
        await t.Vault.WriteTextAsync(null, "C.md", "[[A.md]]", null, null, true, default);
        await service.Rebuild(null, default);
        var vaultId = (await t.Vault.OpenAsync(null, default)).Id.ToString("N");
        Assert.Equal(1, store.Status(vaultId).IndexRevision);
        Assert.Equal(2, store.Status(vaultId).Files);
        var edited = await t.Vault.WriteTextAsync(null, "A.md", "plain now", null, aRevision, false, default);
        await Assert.ThrowsAsync<VaultException>(() => service.RefreshFile(null, "A.md", 999, default));
        Assert.Equal(1, store.Status(vaultId).IndexRevision);
        Assert.Equal(aRevision, store.Find(vaultId, a.PublicId!).Revision);
        var refreshed = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.RefreshFile(null, "A.md", aRevision, default)))!;
        Assert.Equal("ready", refreshed["status"]!.GetValue<string>());
        Assert.True(refreshed["refreshed"]!.GetValue<bool>());
        Assert.Equal(2, refreshed["indexRevision"]!.GetValue<long>());
        Assert.Equal(edited.Revision, store.Find(vaultId, a.PublicId!).Revision);
        Assert.Equal(2, store.Status(vaultId).Files);
        Assert.Empty(store.Issues(vaultId, 20));
        var retried = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.RefreshFile(null, "A.md", null, default)))!;
        Assert.Equal(2, retried["indexRevision"]!.GetValue<long>());
        await t.Vault.MoveAsync(null, "A.md", "Moved/A.md", default);
        var moved = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.RefreshFile(null, a.PublicId!, null, default)))!;
        Assert.Equal("Moved/A.md", moved["path"]!.GetValue<string>());
        Assert.Equal("Moved/A.md", store.Find(vaultId, a.PublicId!).Path);
        Assert.Null(store.Find(vaultId, "A.md").PublicId);
        Assert.Equal("plain now", (await t.Vault.ReadAsync(null, "Moved/A.md", default)).Text);
    }

    [Fact]
    public async Task Incremental_refresh_adds_a_new_file_but_needs_a_published_index()
    {
        await using var t = await TestVault.Open();
        var store = new VaultIndexStore(Path.Combine(Path.GetTempPath(), "mindspace-index-tests", Guid.NewGuid().ToString("N")));
        var service = new VaultIndexService(t.Vault, store);
        await t.Vault.WriteTextAsync(null, "A.md", "alpha", null, null, true, default);
        var missing = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.RefreshFile(null, "A.md", null, default)))!;
        Assert.Equal("missing", missing["status"]!.GetValue<string>());
        Assert.False(missing["refreshed"]!.GetValue<bool>());
        await service.Rebuild(null, default);
        var vaultId = (await t.Vault.OpenAsync(null, default)).Id.ToString("N");
        var b = await t.Vault.WriteTextAsync(null, "B.md", "[[A.md]]", null, null, true, default);
        var added = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.RefreshFile(null, "B.md", 0, default)))!;
        Assert.True(added["refreshed"]!.GetValue<bool>());
        Assert.Equal(2, store.Status(vaultId).Files);
        Assert.Equal(b.Revision, store.Find(vaultId, b.PublicId!).Revision);
        Assert.Empty(store.Issues(vaultId, 20));
        var d = await t.Vault.WriteTextAsync(null, "D.md", "delta", null, null, true, default);
        await Assert.ThrowsAsync<VaultException>(() => service.RefreshFile(null, "D.md", 5, default));
        Assert.Equal(2, store.Status(vaultId).Files);
        Assert.Null(store.Find(vaultId, d.PublicId!).PublicId);
    }

    [Fact]
    public async Task Incremental_remove_deletes_one_entry_and_is_idempotent()
    {
        await using var t = await TestVault.Open();
        var store = new VaultIndexStore(Path.Combine(Path.GetTempPath(), "mindspace-index-tests", Guid.NewGuid().ToString("N")));
        var service = new VaultIndexService(t.Vault, store);
        var a = await t.Vault.WriteTextAsync(null, "A.md", "alpha", null, null, true, default);
        var aRevision = a.Revision;
        await t.Vault.WriteTextAsync(null, "C.md", "[[A.md]]", null, null, true, default);
        await service.Rebuild(null, default);
        var vaultId = (await t.Vault.OpenAsync(null, default)).Id.ToString("N");
        await Assert.ThrowsAsync<VaultException>(() => service.RemoveFile(null, a.PublicId!, 999, default));
        Assert.Equal(2, store.Status(vaultId).Files);
        await t.Vault.DeleteAsync(null, "A.md", default);
        var removed = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.RemoveFile(null, a.PublicId!, aRevision, default)))!;
        Assert.True(removed["removed"]!.GetValue<bool>());
        Assert.Equal(2, removed["indexRevision"]!.GetValue<long>());
        Assert.Equal(1, store.Status(vaultId).Files);
        Assert.Null(store.Find(vaultId, a.PublicId!).PublicId);
        Assert.Contains(store.Issues(vaultId, 20), issue => issue.Contains("A.md", StringComparison.Ordinal));
        var again = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await service.RemoveFile(null, a.PublicId!, null, default)))!;
        Assert.False(again["removed"]!.GetValue<bool>());
        Assert.Equal(2, again["indexRevision"]!.GetValue<long>());
        Assert.Equal("[[A.md]]", (await t.Vault.ReadAsync(null, "C.md", default)).Text);
    }

    [Fact]
    public void Synthetic_indexes_record_10k_and_100k_baselines()
    {
        var root = Path.Combine(Path.GetTempPath(), "mindspace-index-tests", Guid.NewGuid().ToString("N"));
        var store = new VaultIndexStore(root);
        var ten = Measure(store, "ten", 10_000);
        var hundred = Measure(store, "hundred", 100_000);
        Assert.InRange(ten.BuildMs, 0, 30_000);
        Assert.InRange(hundred.BuildMs, 0, 90_000);
        Assert.True(ten.QueryMs < 2_000);
        Assert.Equal(50, ten.Returned);
        Assert.Equal(50, hundred.Returned);
        Console.WriteLine($"index baseline 10k build {ten.BuildMs} ms query {ten.QueryMs} ms allocated {ten.Allocated} bytes; 100k build {hundred.BuildMs} ms query {hundred.QueryMs} ms allocated {hundred.Allocated} bytes");
    }

    private static (long BuildMs, long QueryMs, long Allocated, int Returned) Measure(VaultIndexStore store, string vaultId, int count)
    {
        var files = new List<(IndexedFile File, IndexProjection Projection)>(count);
        for (var i = 0; i < count; i++)
        {
            var id = "mf_" + i.ToString("x32");
            var path = "Notes/File-" + i + ".md";
            files.Add((new IndexedFile(id, path, 1, "hash", "file", false), new IndexProjection([], [], [], [new ProjectedLink("Notes/File-0.md", "wikilink")], [], [])));
        }
        var allocatedBefore = GC.GetAllocatedBytesForCurrentThread();
        var build = System.Diagnostics.Stopwatch.StartNew();
        store.Rebuild(vaultId, files);
        build.Stop();
        var query = System.Diagnostics.Stopwatch.StartNew();
        var page = store.Query(vaultId, new IndexQueryRequest(0, 50, null, [new IndexQueryFilter("kind", "eq", "file")], [new IndexQuerySort("path", false)], "File-1", false));
        query.Stop();
        return (build.ElapsedMilliseconds, query.ElapsedMilliseconds, GC.GetAllocatedBytesForCurrentThread() - allocatedBefore, page.Returned);
    }

    private static byte[] ManifestZip(string manifest)
    {
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, true))
        {
            var entry = archive.CreateEntry(ReferenceAdapter.ManifestName);
            using var writer = new StreamWriter(entry.Open(), Encoding.UTF8);
            writer.Write(manifest);
        }
        return stream.ToArray();
    }
}
