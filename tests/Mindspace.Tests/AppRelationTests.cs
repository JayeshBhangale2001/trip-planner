using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
internal static class AppRelationFixture
{
    public const string Target="App/People.database.json";
    public const string Source="Apps/Expenses/Transactions.database.json";
    public static List<CommandOperation> Operations()
    {
        var starter=DataEngine.Run("appCompositionStarter",new{template="expenses"});
        var ops=starter.GetProperty("files").EnumerateArray().Select(f=>new CommandOperation("create",f.GetProperty("path").GetString()!,f.GetProperty("text").GetString(),null)).ToList();
        var db=JsonNode.Parse(ops[0].Text!)!;db["properties"]!.AsArray().Add(JsonSerializer.SerializeToNode(new{id="people",name="People",type="relation",database=Target}));ops[0]=ops[0] with{Text=db.ToJsonString()};
        var app=JsonNode.Parse(ops[1].Text!)!;app["state"]!["availability"]="Active";
        app["queries"]!["people"]=JsonSerializer.SerializeToNode(new{path=Target,filters=new[]{new{property="status",state="availability"}},sorts=new[]{new{property="name",direction="asc"}},limit=2});
        app["actions"]!["save"]!["fields"]!.AsArray().Add(JsonSerializer.SerializeToNode(new{property="people",query="people",required=true,maxItems=2}));ops[1]=ops[1] with{Text=app.ToJsonString()};
        var rows=new[]{"Ada","Bruno","Chloe","Dee","Excluded"}.Select((name,i)=>new{id="person-"+i,created="2026-11-28",updated="2026-11-28",values=new{name,status=i==4?"Archived":"Active"}});
        ops.Add(new("create",Target,JsonSerializer.Serialize(new{version=1,name="People",properties=new object[]{new{id="name",name="Name",type="title"},new{id="status",name="Status",type="select",options=new[]{"Active","Archived"}}},rows,views=new[]{new{id="all",name="All",type="table",filters=Array.Empty<object>(),filterMode="and",sorts=Array.Empty<object>()}},templates=Array.Empty<object>()}),null));
        return ops;
    }
    public static JsonElement Change(string ids="[\"person-3\",\"person-0\"]")=>JsonSerializer.Deserialize<JsonElement>("""{"action":"save","id":"expense-one","mode":"create","values":{"name":"Lunch","date":"2026-11-28","amount":20,"fee":0,"currency":"INR","category":"Food","paid":false,"notes":"","people":IDS},"state":{"currency":"INR"}}""".Replace("IDS",ids));
}
public sealed class AppRelationTests
{
    [Fact]
    public async Task Options_are_scoped_searchable_paged_and_read_only()
    {
        await using var t=await TestVault.Open();await new CommandService(t.Db).Submit(null,"relation-install",AppRelationFixture.Operations(),default);
        var service=new AppCompositionService(t.Vault);var first=await service.RelationOptions("save","people");
        Assert.Equal(AppRelationFixture.Target,first.Path);Assert.Equal(1,first.DataRevision);Assert.Equal(4,first.Result.GetProperty("count").GetInt32());
        Assert.Equal(new[]{"Ada","Bruno"},first.Result.GetProperty("options").EnumerateArray().Select(o=>o.GetProperty("title").GetString()));
        Assert.Equal("Chloe",(await service.RelationOptions("save","people",search:"CHL")).Result.GetProperty("options")[0].GetProperty("title").GetString());
        Assert.Equal("Dee",(await service.RelationOptions("save","people",page:1)).Result.GetProperty("options")[1].GetProperty("title").GetString());
        Assert.Empty((await service.RelationOptions("save","people",search:"missing")).Result.GetProperty("options").EnumerateArray());
        foreach(var request in new[]{("amount","",0),("people",new string('x',201),0),("people","",-1)})await Assert.ThrowsAsync<VaultException>(()=>service.RelationOptions("save",request.Item1,search:request.Item2,page:request.Item3));
        await Assert.ThrowsAsync<VaultException>(()=>service.RelationOptions("save","people","null"));
        Assert.Equal(1,(await t.Vault.ReadAsync(null,AppRelationFixture.Source,default)).Revision);
    }
    [Fact]
    public async Task Relation_mutations_use_native_ID_arrays_receipts_and_undo()
    {
        await using var t=await TestVault.Open();var commands=new CommandService(t.Db);await commands.Submit(null,"relation-install",AppRelationFixture.Operations(),default);
        var service=new AppCompositionService(t.Vault);var target=await t.Vault.ReadAsync(null,AppRelationFixture.Target,default);var op=await service.PrepareRecord(AppRelationFixture.Change(),1,1);
        await commands.Submit(null,"relation-create",[op],default);Assert.True((await commands.Submit(null,"relation-create",[op],default)).Replayed);
        var stored=await t.Vault.ReadAsync(null,AppRelationFixture.Source,default);Assert.Equal(new[]{"person-3","person-0"},JsonDocument.Parse(stored.Text!).RootElement.GetProperty("rows")[0].GetProperty("values").GetProperty("people").EnumerateArray().Select(v=>v.GetString()));
        Assert.Equal(target.Text,(await t.Vault.ReadAsync(null,AppRelationFixture.Target,default)).Text);
        await commands.Undo(null,"relation-create",default);Assert.Empty(JsonDocument.Parse((await t.Vault.ReadAsync(null,AppRelationFixture.Source,default)).Text!).RootElement.GetProperty("rows").EnumerateArray());
    }
    [Fact]
    public async Task Selection_is_rechecked_against_current_targets_and_never_writes_invalid_values()
    {
        await using var t=await TestVault.Open();var commands=new CommandService(t.Db);await commands.Submit(null,"relation-install",AppRelationFixture.Operations(),default);var service=new AppCompositionService(t.Vault);
        foreach(var ids in new[]{"[]","[\"person-4\"]","[\"missing\"]","[\"person-0\",\"person-0\"]","[\"person-0\",\"person-1\",\"person-2\"]","\"person-0\""})await Assert.ThrowsAsync<VaultException>(()=>service.PrepareRecord(AppRelationFixture.Change(ids),1,1));
        var file=await t.Vault.ReadAsync(null,AppRelationFixture.Target,default);var db=JsonNode.Parse(file.Text!)!;db["rows"]!.AsArray().RemoveAt(0);await commands.Submit(null,"remove-relation-target",[new("update",file.Path,db.ToJsonString(),file.Revision)],default);
        await Assert.ThrowsAsync<VaultException>(()=>service.PrepareRecord(AppRelationFixture.Change("[\"person-0\"]"),1,1));
        Assert.Equal(1,(await t.Vault.ReadAsync(null,AppRelationFixture.Source,default)).Revision);
    }
}
