using Microsoft.EntityFrameworkCore;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
using System.Text.Json;

namespace Mindspace.Tests;

public sealed class DatabaseBulkTests
{
    internal const string Source = """{"version":1,"name":"Places","properties":[{"id":"name","name":"Name","type":"title"},{"id":"cost","name":"Cost","type":"number"}],"rows":[{"id":"a","values":{"name":"Leh","cost":10},"created":"2026-01-01","updated":"2026-01-01"},{"id":"b","values":{"name":"Srinagar","cost":20},"created":"2026-01-01","updated":"2026-01-01"}],"views":[{"id":"v","name":"Table","type":"table","filters":[],"sorts":[],"filterMode":"and"}],"templates":[]}""";
    [Fact]
    public async Task A_single_file_save_returns_the_latest_conflict_after_another_writer_commits()
    {
        await using var t = await TestVault.Open();
        var file = await t.Vault.WriteTextAsync(null,"A.md","original",null,null,true,default);
        var revision = file.Revision;
        await using var other = new Mindspace.Infrastructure.Data.AppDbContext(
            new DbContextOptionsBuilder<Mindspace.Infrastructure.Data.AppDbContext>().UseSqlite(t.Db.Database.GetDbConnection()).Options);
        var remote = await new VaultService(other).WriteTextAsync(null,file.Path,"remote",null,revision,false,default);
        var error = await Assert.ThrowsAsync<VaultConflictException>(()=>t.Vault.WriteTextAsync(null,file.Path,"stale",null,revision,false,default));
        Assert.Equal(remote.Revision,error.Revision);
        Assert.Equal("remote",error.Text);
        Assert.Equal("remote",(await t.Vault.ReadAsync(null,file.Path,default)).Text);
    }

    [Fact]
    public async Task A_stale_tracked_row_cannot_overwrite_a_second_writers_commit()
    {
        await using var t = await TestVault.Open();
        var file = await t.Vault.WriteTextAsync(null,"Places.database.json",Source,null,null,true,default);
        var preview = await new DatabaseBulkService(t.Vault).Preview(file.Path,["a","b"],"cost","42");
        // Another request commits after this context loaded its original entity.
        await using var other = new Mindspace.Infrastructure.Data.AppDbContext(
            new Microsoft.EntityFrameworkCore.DbContextOptionsBuilder<Mindspace.Infrastructure.Data.AppDbContext>()
                .UseSqlite(t.Db.Database.GetDbConnection()).Options);
        await new VaultService(other).WriteTextAsync(null,file.Path,Source+"\n",null,file.Revision,false,default);
        var commands = new CommandService(t.Db);
        await Assert.ThrowsAsync<VaultException>(()=>commands.Submit(null,"bulk-raced-key",
            [..preview.Operations,new("create","MustNotExist.md","no partial writes",null)],default));
        Assert.Equal(Source+"\n",(await t.Vault.ReadAsync(null,file.Path,default)).Text);
        Assert.DoesNotContain(await t.Vault.TreeAsync(null,default),f=>f.Path=="MustNotExist.md");
        Assert.Empty(await commands.List(null,default));
    }

    [Fact]
    public async Task Mcp_preview_is_read_only_and_frozen_command_replays_and_undoes()
    {
        await using var t = await TestVault.Open();
        var file = await t.Vault.WriteTextAsync(null,"Places.database.json",Source,null,null,true,default);
        var revision = file.Revision;
        var preview = await new DatabaseTools(t.Vault).PreviewBulk(file.Path,["a","b"],"cost","42");
        Assert.Equal(2,preview.Changed);
        Assert.Equal(revision,(await t.Vault.ReadAsync(null,file.Path,default)).Revision);
        Assert.Equal(Source,(await t.Vault.ReadAsync(null,file.Path,default)).Text);
        var commands = new CommandService(t.Db);
        var result = await commands.Submit(null,"bulk-same-key",preview.Operations,default);
        Assert.True((await commands.Submit(null,"bulk-same-key",preview.Operations,default)).Replayed);
        var changed = await t.Vault.ReadAsync(null,file.Path,default);
        Assert.Equal(result.Files[0].Revision,changed.Revision);
        Assert.All(JsonDocument.Parse(changed.Text!).RootElement.GetProperty("rows").EnumerateArray(),r=>Assert.Equal(42,r.GetProperty("values").GetProperty("cost").GetInt32()));
        var delta = await t.Vault.ChangesAsync(null,(await t.Vault.SnapshotAsync(null,default)).Revision,default);
        Assert.Empty(delta.Files);
        await commands.Undo(null,"bulk-same-key",default);
        Assert.Equal(Source,(await t.Vault.ReadAsync(null,file.Path,default)).Text);
    }
    [Fact]
    public async Task Stale_preview_writes_nothing_and_invalid_or_noop_input_has_no_command()
    {
        await using var t = await TestVault.Open();
        var file = await t.Vault.WriteTextAsync(null,"Places.database.json",Source,null,null,true,default);
        var tools = new DatabaseTools(t.Vault);
        var preview = await tools.PreviewBulk(file.Path,["a","b"],"cost","42");
        await t.Vault.WriteTextAsync(null,file.Path,Source+"\n",null,file.Revision,false,default);
        var commands = new CommandService(t.Db);
        await Assert.ThrowsAsync<VaultException>(()=>commands.Submit(null,"bulk-stale-key",preview.Operations,default));
        Assert.Equal(Source+"\n",(await t.Vault.ReadAsync(null,file.Path,default)).Text);
        Assert.Empty(await commands.List(null,default));
        await Assert.ThrowsAsync<VaultException>(()=>tools.PreviewBulk(file.Path,["a","missing"],"cost","42"));
        await Assert.ThrowsAsync<VaultException>(()=>tools.PreviewBulk(file.Path,["a"],"cost","not a number"));
        Assert.Empty((await tools.PreviewBulk(file.Path,["a"],"cost","10")).Operations);
    }
}
