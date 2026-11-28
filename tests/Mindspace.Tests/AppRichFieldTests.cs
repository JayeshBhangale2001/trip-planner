using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
public sealed class AppRichFieldTests
{
 [Fact] public async Task Markdown_metadata_and_exact_values_use_existing_query_command_and_undo_contracts()
 {
  await using var t=await TestVault.Open();var starter=DataEngine.Run("appCompositionStarter",new{template="expenses"});var files=starter.GetProperty("files").EnumerateArray().ToArray();
  var db=JsonNode.Parse(files[0].GetProperty("text").GetString()!)!;db["properties"]!.AsArray().Single(p=>p!["id"]!.GetValue<string>()=="notes")!["contentFormat"]="markdown";
  var app=JsonNode.Parse(files[1].GetProperty("text").GetString()!)!;app["actions"]!["save"]!["fields"]!.AsArray().Single(f=>f!["property"]!.GetValue<string>()=="notes")!["required"]=true;
  var path=files[0].GetProperty("path").GetString()!;var commands=new CommandService(t.Db);await commands.Submit(null,"install-rich",[new("create",path,db.ToJsonString(),null),new("create","Mindspace.app.json",app.ToJsonString(),null)],default);
  var service=new AppCompositionService(t.Vault);const string markdown="# Train\n\n**Progress**\n\n<script>literal</script>\n\n[[Exact wiki]]\n";
  JsonElement Change(string value)=>JsonSerializer.SerializeToElement(new{action="save",id="rich",mode="create",state=new{},values=new{name="Train",date="2026-11-28",amount=10,fee=0,currency="INR",category="Health",paid=false,notes=value}});
  await Assert.ThrowsAsync<VaultException>(()=>service.PrepareRecord(Change("** **"),1,1));await Assert.ThrowsAsync<VaultException>(()=>service.PrepareRecord(Change(new string('x',10001)),1,1));
  var op=await service.PrepareRecord(Change(markdown),1,1);await commands.Submit(null,"save-rich",[op],default);Assert.True((await commands.Submit(null,"save-rich",[op],default)).Replayed);
  var query=await service.Query("transactions");Assert.Equal("markdown",query.Result.GetProperty("properties").EnumerateArray().Single(p=>p.GetProperty("id").GetString()=="notes").GetProperty("contentFormat").GetString());Assert.Equal(markdown,query.Result.GetProperty("rows")[0].GetProperty("values").GetProperty("notes").GetString());
  await Assert.ThrowsAsync<VaultConflictException>(()=>service.PrepareRecord(Change(markdown),1,1));await commands.Undo(null,"save-rich",default);Assert.Empty((await service.Query("transactions")).Result.GetProperty("rows").EnumerateArray());
 }
}
