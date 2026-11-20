using Mindspace.Api.Mcp;
namespace Mindspace.Tests;
public sealed class BulkRevisionTests
{
 [Fact]
 public async Task Mcp_batch_updates_reject_stale_files_and_preserve_independent_updates()
 {
  await using var t=await TestVault.Open();
  var a=await t.Vault.WriteTextAsync(null,"A.md","original",null,null,false,default);
  var b=await t.Vault.WriteTextAsync(null,"B.md","original",null,null,false,default);
  await t.Vault.WriteTextAsync(null,"A.md","newer user edit",null,a.Revision,false,default);
  var tools=new VaultTools(t.Vault,null!);
  var result=await tools.ImportFiles("""[{"path":"A.md","content":"stale replacement","expected_revision":1},{"path":"B.md","content":"safe replacement","expected_revision":1},{"path":"C.md","content":"new file","expected_revision":0}]""",conflict:"overwrite");
  Assert.Equal(1,result.Failed);Assert.Equal(2,result.Imported);
  Assert.Equal("newer user edit",(await t.Vault.ReadAsync(null,"A.md",default)).Text);
  Assert.Equal("safe replacement",(await t.Vault.ReadAsync(null,"B.md",default)).Text);
  Assert.Equal("new file",(await t.Vault.ReadAsync(null,"C.md",default)).Text);
 }
}
