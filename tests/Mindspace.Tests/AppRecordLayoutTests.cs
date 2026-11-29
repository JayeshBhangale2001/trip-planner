using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
internal static class AppRecordLayoutFixture
{
 public static JsonNode Source(string source){var app=JsonNode.Parse(source)!;var form=Find(app,"entry-form");var fields=app["actions"]!["save"]!["fields"]!.AsArray().Reverse().Select(f=>new{property=f!["property"]!.GetValue<string>(),label="Display "+f["property"]!.GetValue<string>()}).ToArray();form["recordLayout"]=JsonSerializer.SerializeToNode(new{columns=2,sections=new[]{new{id="native",title="Arrange your entry",fields}}});return app;}
 public static JsonNode Find(JsonNode app,string id){JsonNode? found=null;void Walk(JsonNode n){if(n["id"]?.GetValue<string>()==id)found=n;if(n["slots"] is JsonObject slots)foreach(var slot in slots)foreach(var child in slot.Value!.AsArray())Walk(child!);}foreach(var screen in app["screens"]!.AsArray())Walk(screen!["root"]!);return found??throw new Exception("fixture node missing");}
 public static List<CommandOperation> Install(){var starter=DataEngine.Run("appCompositionStarter",new{template="expenses"});return starter.GetProperty("files").EnumerateArray().Select(f=>new CommandOperation("create",f.GetProperty("path").GetString()!,f.GetProperty("text").GetString(),null)).ToList();}
}
public sealed class AppRecordLayoutTests
{
 [Fact] public async Task Layout_publication_is_revision_checked_replayable_and_independent_of_native_record_undo()
 {
  await using var t=await TestVault.Open();var commands=new CommandService(t.Db);await commands.Submit(null,"install-layout",AppRecordLayoutFixture.Install(),default);var service=new AppCompositionService(t.Vault);var root=await service.Read();var source=AppRecordLayoutFixture.Source(root.Source).ToJsonString();var op=await service.Prepare(source,root.Revision);await commands.Submit(null,"publish-layout",[op],default);Assert.True((await commands.Submit(null,"publish-layout",[op],default)).Replayed);Assert.Contains("Arrange your entry",(await service.Read()).Source);await Assert.ThrowsAsync<VaultConflictException>(()=>service.Prepare(source,root.Revision));
  const string path="Apps/Expenses/Transactions.database.json";Assert.Equal(1,(await t.Vault.ReadAsync(null,path,default)).Revision);
  var change=JsonSerializer.SerializeToElement(new{action="save",id="arranged",mode="create",state=new{},values=new{name="Lunch",date="2026-11-29",amount=20,fee=2,currency="INR",category="Food",paid=false,notes="Original native text"}});
  var record=await service.PrepareRecord(change,2,1);await commands.Submit(null,"save-arranged",[record],default);var q=await service.Query("transactions");Assert.Equal("Original native text",q.Result.GetProperty("rows")[0].GetProperty("values").GetProperty("notes").GetString());Assert.Equal(22,q.Result.GetProperty("rows")[0].GetProperty("values").GetProperty("total").GetInt32());
  await commands.Undo(null,"publish-layout",default);Assert.DoesNotContain("recordLayout",(await service.Read()).Source);Assert.Single((await service.Query("transactions")).Result.GetProperty("rows").EnumerateArray());await commands.Undo(null,"save-arranged",default);Assert.Empty((await service.Query("transactions")).Result.GetProperty("rows").EnumerateArray());
 }
 [Fact] public async Task Layouts_cannot_hide_action_fields_or_reference_unavailable_properties()
 {
  await using var t=await TestVault.Open();await new CommandService(t.Db).Submit(null,"install-layout",AppRecordLayoutFixture.Install(),default);var service=new AppCompositionService(t.Vault);var root=await service.Read();var app=AppRecordLayoutFixture.Source(root.Source);var fields=AppRecordLayoutFixture.Find(app,"entry-form")["recordLayout"]!["sections"]![0]!["fields"]!.AsArray();fields.RemoveAt(0);await Assert.ThrowsAsync<VaultException>(()=>service.Prepare(app.ToJsonString(),1));Assert.Equal(root.Source,(await service.Read()).Source);
  app=AppRecordLayoutFixture.Source(root.Source);AppRecordLayoutFixture.Find(app,"entry-form")["recordLayout"]!["sections"]![0]!["fields"]![0]!["property"]="not-a-property";await Assert.ThrowsAsync<VaultException>(()=>service.Prepare(app.ToJsonString(),1));
 }
 [Fact] public void MCP_catalog_exposes_bounded_native_layout_contracts()
 {
  var catalog=DataEngine.Run("appCompositionCatalog",new{});Assert.Equal(30,catalog.GetProperty("ui.record-form").GetProperty("recordLayout").GetProperty("maxFields").GetInt32());Assert.Equal(3,catalog.GetProperty("ui.records").GetProperty("recordLayout").GetProperty("columns").GetArrayLength());Assert.False(catalog.GetProperty("ui.heading").TryGetProperty("recordLayout",out _));
 }
}
