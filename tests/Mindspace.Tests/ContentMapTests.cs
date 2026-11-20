using System.Security.Cryptography;
using System.Text.Json;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;

public sealed class ContentMapTests
{
    [Fact] public void Related_database_maps_stay_within_the_bounded_engine_budget() {
        object Definition(bool relation) => new {version=1,name="Catalog",properties=relation ? new object[]{new{id="title",name="Name",type="title"},new{id="ref",name="Related",type="relation",database="Other.database.json"}} : new object[]{new{id="title",name="Name",type="title"}},rows=Enumerable.Range(0,50).Select(i=>new{id="r"+i,values=new Dictionary<string,object>{{"title","Row "+i+new string('x',300)},{"ref",new[]{"r0"}}},created="2026-01-01",updated="2026-01-01"}),views=new[]{new{id="v",name="All",type="table",filters=Array.Empty<object>(),sorts=Array.Empty<object>(),filterMode="and"}},templates=Array.Empty<object>()};
        var files=new Dictionary<string,string>{{"Plan.database.json",JsonSerializer.Serialize(Definition(true))},{"Other.database.json",JsonSerializer.Serialize(Definition(false))}};
        var result=DataEngine.Run("mapBuild",new{path="Plan.database.json",files,revisions=new Dictionary<string,int>(),options=new{}});
        Assert.Equal(50,result.GetProperty("root").GetProperty("children")[0].GetProperty("children").GetArrayLength());
        var saved=DataEngine.Run("mapValidate",new{document=result,files});Assert.Equal(1,saved.GetProperty("version").GetInt32());
    }
    [Fact] public async Task Renaming_a_note_moves_its_paired_map_and_source_references() {
        await using var t=await TestVault.Open();var f=await t.Vault.WriteTextAsync(null,"A.md","# A",null,null,false,default);
        var map=DataEngine.Run("mapBuild",new{path="A.md",files=new Dictionary<string,string>{{"A.md",f.Text!}},revisions=new Dictionary<string,long>{{"A.md",f.Revision}},options=new{}});
        await t.Vault.WriteTextAsync(null,"A.mindmap.json",map.GetRawText(),null,null,false,default);
        await t.Vault.MoveAsync(null,"A.md","Folder/B.md",default);
        var moved=await t.Vault.ReadAsync(null,"Folder/B.mindmap.json",default);using var d=JsonDocument.Parse(moved.Text!);
        Assert.Equal("Folder/B.md",d.RootElement.GetProperty("sourcePath").GetString());Assert.True(d.RootElement.GetProperty("sources").TryGetProperty("Folder/B.md",out _));
    }
    [Fact] public void Shared_map_engine_includes_table_rows_and_full_sections() { var result = DataEngine.Run("mapBuild", new { path = "A.md", files = new Dictionary<string, string> { { "A.md", "# A\n## Session\n| Exercise | Sets |\n|---|---|\n| Row | 3 |" } }, revisions = new Dictionary<string, int> { { "A.md", 2 } }, options = new { } }); var source = result.GetProperty("sources").GetProperty("A.md"); Assert.Equal(2, source.GetProperty("revision").GetInt32()); Assert.Contains("Sets: 3", result.GetRawText()); }
    [Fact] public void Private_keys_are_encrypted_and_bound_to_account() { var key = RandomNumberGenerator.GetBytes(32); var encrypted = AiMapService.Encrypt("a", "private-openai-key", key); Assert.DoesNotContain("private-openai-key", encrypted); Assert.Equal("private-openai-key", AiMapService.Decrypt("a", encrypted, key)); Assert.ThrowsAny<CryptographicException>(() => AiMapService.Decrypt("b", encrypted, key)); }
    [Fact] public void Maps_cannot_reference_missing_or_stale_sources() { var source = "# A"; var doc = DataEngine.Run("mapBuild", new { path = "A.md", files = new Dictionary<string, string> { { "A.md", source } }, revisions = new Dictionary<string, int> { { "A.md", 2 } }, options = new { } }); ContentDocument.Validate("A.mindmap.json", doc.GetRawText(), new Dictionary<string, (string, long)> { { "A.md", (source, 2) } }); Assert.Throws<VaultException>(() => ContentDocument.Validate("A.mindmap.json", doc.GetRawText(), new Dictionary<string, (string, long)> { { "A.md", ("changed", 3) } })); Assert.Throws<VaultException>(() => ContentDocument.Validate("A.mindmap.json", doc.GetRawText(), new Dictionary<string, (string, long)>())); }
    [Fact] public async Task Generic_file_writes_validate_drawing_documents() { await using var db = await TestVault.Open(); await Assert.ThrowsAsync<VaultException>(() => db.Vault.WriteTextAsync(null, "Bad.excalidraw", "{}", null, null, false, CancellationToken.None)); var f = await db.Vault.WriteTextAsync(null, "Good.excalidraw", "{\"type\":\"excalidraw\",\"elements\":[]}", null, null, false, CancellationToken.None); Assert.Equal("application/json", f.ContentType); }
}
