using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
internal static class AppFileFixture
{
 public const string Source="Apps/Expenses/Transactions.database.json";
 public static List<CommandOperation> Operations(){var starter=DataEngine.Run("appCompositionStarter",new{template="expenses"});var ops=starter.GetProperty("files").EnumerateArray().Select(f=>new CommandOperation("create",f.GetProperty("path").GetString()!,f.GetProperty("text").GetString(),null)).ToList();var db=JsonNode.Parse(ops[0].Text!)!;db["properties"]!.AsArray().Add(JsonSerializer.SerializeToNode(new{id="receipts",name="Receipts",type="files"}));ops[0]=ops[0] with{Text=db.ToJsonString()};var app=JsonNode.Parse(ops[1].Text!)!;app["actions"]!["save"]!["fields"]!.AsArray().Add(JsonSerializer.SerializeToNode(new{property="receipts",folder="Assets/Receipts",extensions=new[]{".pdf",".png",".txt"},maxBytes=1024,maxItems=2,required=true}));ops[1]=ops[1] with{Text=app.ToJsonString()};return ops;}
 public static JsonElement Change(string path)=>JsonSerializer.SerializeToElement(new{action="save",id="expense-file",mode="create",state=new{},values=new{name="Lunch",date="2026-11-28",amount=20,fee=0,currency="INR",category="Food",paid=false,notes="",receipts=new[]{path}}});
}
public sealed class AppFileTests
{
 [Fact] public async Task File_uploads_are_scoped_create_only_and_content_replayable()
 {
  await using var t=await TestVault.Open();await new CommandService(t.Db).Submit(null,"app-file-install",AppFileFixture.Operations(),default);var apps=new AppCompositionService(t.Vault);var service=new AppFileService(t.Vault,apps);var bytes=Encoding.UTF8.GetBytes("PDF fixture");
  var first=await service.Upload("save","receipts",1,"receipt.pdf",Convert.ToBase64String(bytes));Assert.False(first.Replayed);Assert.Contains(Convert.ToHexStringLower(SHA256.HashData(bytes)),first.Path);Assert.EndsWith("-receipt.pdf",first.Path);
  var retry=await service.Upload("save","receipts",1,"receipt.pdf",Convert.ToBase64String(bytes));Assert.True(retry.Replayed);Assert.Equal(first.Revision,retry.Revision);Assert.Equal(1,(await t.Vault.ReadAsync(null,AppFileFixture.Source,default)).Revision);
  await t.Vault.WriteBytesAsync(null,first.Path,Encoding.UTF8.GetBytes("changed"),null,first.Revision,default);await Assert.ThrowsAsync<VaultConflictException>(()=>service.Upload("save","receipts",1,"receipt.pdf",Convert.ToBase64String(bytes)));
 }
 [Fact] public async Task Selection_and_record_undo_preserve_independently_uploaded_files()
 {
  await using var t=await TestVault.Open();var commands=new CommandService(t.Db);await commands.Submit(null,"app-file-install",AppFileFixture.Operations(),default);var apps=new AppCompositionService(t.Vault);var service=new AppFileService(t.Vault,apps);
  var upload=await service.Upload("save","receipts",1,"receipt.pdf",Convert.ToBase64String(new byte[]{1,2,3}));var options=await service.Options("save","receipts","RECEIPT");Assert.Equal(1,options.Result.GetProperty("count").GetInt32());Assert.Equal(upload.Path,options.Result.GetProperty("options")[0].GetProperty("path").GetString());Assert.False(options.Result.GetProperty("options")[0].TryGetProperty("base64",out _));
  var operation=await apps.PrepareRecord(AppFileFixture.Change(upload.Path),1,1);await commands.Submit(null,"attach-app-file",[operation],default);Assert.True((await commands.Submit(null,"attach-app-file",[operation],default)).Replayed);await commands.Undo(null,"attach-app-file",default);Assert.NotNull(await t.Vault.ReadAsync(null,upload.Path,default));
 }
 [Fact] public async Task UTF8_and_empty_files_keep_exact_bytes_when_replayed()
 {
  await using var t=await TestVault.Open();await new CommandService(t.Db).Submit(null,"app-file-install",AppFileFixture.Operations(),default);var service=new AppFileService(t.Vault,new AppCompositionService(t.Vault));
  var bytes=Encoding.UTF8.GetBytes("नोट\nHello");var upload=await service.Upload("save","receipts",1,"note.txt",Convert.ToBase64String(bytes));var stored=await t.Vault.ReadAsync(null,upload.Path,default);Assert.Equal(bytes,Encoding.UTF8.GetBytes(stored.Text!));Assert.True((await service.Upload("save","receipts",1,"note.txt",Convert.ToBase64String(bytes))).Replayed);
  var empty=await service.Upload("save","receipts",1,"empty.pdf","");Assert.Equal(0,empty.Size);Assert.True((await service.Upload("save","receipts",1,"empty.pdf","")).Replayed);
 }
 [Fact] public async Task Moving_a_folder_rewrites_typed_file_links_and_field_configuration()
 {
  await using var t=await TestVault.Open();var commands=new CommandService(t.Db);await commands.Submit(null,"app-file-install",AppFileFixture.Operations(),default);var apps=new AppCompositionService(t.Vault);var service=new AppFileService(t.Vault,apps);var upload=await service.Upload("save","receipts",1,"receipt.pdf","AQID");await commands.Submit(null,"attach-movable-file",[await apps.PrepareRecord(AppFileFixture.Change(upload.Path),1,1)],default);
  await t.Vault.MoveAsync(null,"Assets","Media",default);var root=JsonNode.Parse((await apps.Read()).Source)!;Assert.Equal("Media/Receipts",root["actions"]!["save"]!["fields"]!.AsArray().Last()!["folder"]!.GetValue<string>());var row=JsonNode.Parse((await t.Vault.ReadAsync(null,AppFileFixture.Source,default)).Text!)!["rows"]![0]!;Assert.StartsWith("Media/Receipts/",row["values"]!["receipts"]![0]!.GetValue<string>());
 }
 [Fact] public async Task File_rules_stale_app_and_missing_references_reject_without_writes()
 {
  await using var t=await TestVault.Open();await new CommandService(t.Db).Submit(null,"app-file-install",AppFileFixture.Operations(),default);var apps=new AppCompositionService(t.Vault);var service=new AppFileService(t.Vault,apps);
  await Assert.ThrowsAsync<VaultException>(()=>service.Upload("save","receipts",1,"bad.exe","AQ=="));await Assert.ThrowsAsync<VaultException>(()=>service.Upload("save","receipts",1,"../bad.pdf","AQ=="));await Assert.ThrowsAsync<VaultException>(()=>service.Upload("save","receipts",1,"a.pdf","invalid base64"));await Assert.ThrowsAsync<VaultException>(()=>service.Upload("save","receipts",1,"big.pdf",Convert.ToBase64String(new byte[1025])));await Assert.ThrowsAsync<VaultException>(()=>service.Upload("save","receipts",1,"invalid.txt",Convert.ToBase64String(new byte[]{255,254})));await Assert.ThrowsAsync<VaultConflictException>(()=>service.Upload("save","receipts",0,"a.pdf","AQ=="));
  await Assert.ThrowsAsync<VaultException>(()=>apps.PrepareRecord(AppFileFixture.Change("Assets/Receipts/missing.pdf"),1,1));Assert.Equal(2,(await t.Vault.TreeAsync(null,default)).Count(f=>f.Kind=="file"));
 }
}
