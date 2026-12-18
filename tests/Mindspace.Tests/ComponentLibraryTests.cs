using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;
public sealed class ComponentLibraryTests
{
    internal const string Definition="""{"schemaVersion":1,"kind":"mindspace-component","id":"metric","name":"Counter card","runtime":"declarative-react-1","version":1,"source":"<Card><Heading>{prop(\"Title\")}</Heading><Value property=\"Value\"/><Button action=\"increment\">Add one</Button></Card>","fallback":"Unavailable","disabled":false,"properties":[{"name":"Title","type":"text","default":"Counter"},{"name":"Value","type":"number","default":0}],"previous":[]}""";
    internal const string Page="""{"version":1,"kind":"mindspace-document","id":"page","title":"Counter","properties":{"Count":2},"blocks":[],"bindings":{},"components":[],"actions":[{"id":"increment","label":"Add one","operations":[{"kind":"set-property","property":"Count","expression":"prop(\"Count\") + 1"}]}]}""";
    internal const string Instance="""{"schemaVersion":1,"kind":"mindspace-component-instance","id":"counter-instance","definition":"metric","props":{},"bindings":{"Value":"Count"},"context":"Counter.mindpage.json","disabled":false}""";
    [Fact]
    public async Task Native_action_receipts_recover_a_repeated_click_without_double_writing()
    {
        await using var t=await TestVault.Open();var service=new ComponentLibraryService(t.Vault);
        var page=await t.Vault.WriteTextAsync(null,"Counter.mindpage.json",Page,null,null,true,default);var revision=page.Revision;
        await service.Action(page.Path,"increment",revision,"component-click-once","{}",revision,null,default);
        var once=await t.Vault.ReadAsync(null,page.Path,default);var after=once.Revision;
        Assert.Equal(3,JsonDocument.Parse(once.Text!).RootElement.GetProperty("properties").GetProperty("Count").GetInt32());
        var replay=await service.Action(page.Path,"increment",revision,"component-click-once","{}",revision,null,default);
        Assert.Contains("true",JsonSerializer.Serialize(replay));
        Assert.Equal(after,(await t.Vault.ReadAsync(null,page.Path,default)).Revision);
    }

    [Fact]
    public async Task Publish_preserves_identity_and_pins_both_source_and_schema()
    {
        await using var t=await TestVault.Open();var service=new ComponentLibraryService(t.Vault);
        var first=await service.Write("Card.component.json",Definition);
        var draft=JsonNode.Parse(first.Source)!;draft["source"]="<Text>Version two</Text>";draft["properties"]=new JsonArray();
        var published=await service.Write(first.Path,draft.ToJsonString(),first.Revision);
        var stored=JsonDocument.Parse(published.Source).RootElement;
        Assert.Equal(2,stored.GetProperty("version").GetInt32());
        Assert.Equal("metric",stored.GetProperty("id").GetString());
        Assert.Equal(2,stored.GetProperty("previous")[0].GetProperty("properties").GetArrayLength());
        Assert.Equal(JsonDocument.Parse(Definition).RootElement.GetProperty("source").GetString(),stored.GetProperty("previous")[0].GetProperty("source").GetString());
        await Assert.ThrowsAsync<VaultConflictException>(()=>service.Write(first.Path,Definition,first.Revision));
        await Assert.ThrowsAsync<VaultException>(()=>service.Write("Duplicate.component.json",Definition));
        await Assert.ThrowsAsync<VaultException>(()=>service.Write(first.Path,Definition));
        Assert.Equal(published.Source,(await service.Read(first.Path)).Source);
    }
    [Fact]
    public async Task Instances_validate_typed_bindings_and_saving_never_runs_an_action()
    {
        await using var t=await TestVault.Open();var service=new ComponentLibraryService(t.Vault);
        await service.Write("Card.component.json",Definition);
        var page=await t.Vault.WriteTextAsync(null,"Counter.mindpage.json",Page,null,null,true,default);var revision=page.Revision;
        var instance=await service.Write("Counter.component-instance.json",Instance);
        Assert.Equal(Page,(await t.Vault.ReadAsync(null,page.Path,default)).Text);
        Assert.Equal(revision,(await t.Vault.ReadAsync(null,page.Path,default)).Revision);
        var bad=JsonNode.Parse(instance.Source)!;bad["bindings"]!["Value"]="Missing";
        await Assert.ThrowsAsync<VaultException>(()=>service.Write(instance.Path,bad.ToJsonString(),instance.Revision));
        Assert.Equal(instance.Source,(await service.Read(instance.Path)).Source);
        bad["disabled"]=true;bad["definition"]="missing";
        await service.Write(instance.Path,bad.ToJsonString(),instance.Revision);
        Assert.Equal(Page,(await t.Vault.ReadAsync(null,page.Path,default)).Text);
    }
    [Fact]
    public async Task Invalid_jsx_and_identity_changes_do_not_modify_saved_files()
    {
        await using var t=await TestVault.Open();var service=new ComponentLibraryService(t.Vault);
        var first=await service.Write("Card.component.json",Definition);var bad=JsonNode.Parse(first.Source)!;
        bad["source"]="<Card onClick=\"steal\"/>";
        await Assert.ThrowsAsync<VaultException>(()=>service.Write(first.Path,bad.ToJsonString(),first.Revision));
        bad=JsonNode.Parse(first.Source)!;bad["id"]="changed";
        await Assert.ThrowsAsync<VaultException>(()=>service.Write(first.Path,bad.ToJsonString(),first.Revision));
        Assert.Equal(first.Source,(await service.Read(first.Path)).Source);
    }
    [Fact]
    public async Task File_moves_keep_context_native_canvas_and_definition_references()
    {
        await using var t=await TestVault.Open();var service=new ComponentLibraryService(t.Vault);
        await service.Write("Card.component.json",Definition);
        await t.Vault.WriteTextAsync(null,"Counter.mindpage.json",Page,null,null,true,default);
        await service.Write("Counter.component-instance.json",Instance);
        var page=JsonNode.Parse(Page)!;page["blocks"]=JsonNode.Parse("""[{"id":"widget","type":"component","instancePath":"Counter.component-instance.json"}]""");
        await t.Vault.WriteTextAsync(null,"Host.mindpage.json",page.ToJsonString(),null,null,true,default);
        await t.Vault.WriteCanvasAsync(null,"Board.canvas","""{"nodes":[{"id":"w","type":"file","file":"Counter.component-instance.json","x":0,"y":0,"width":300,"height":200}],"edges":[]}""",null,default);
        await t.Vault.MoveAsync(null,"Counter.mindpage.json","Moved.mindpage.json",default);
        Assert.Contains("Moved.mindpage.json",(await service.Read("Counter.component-instance.json")).Source);
        await t.Vault.MoveAsync(null,"Counter.component-instance.json","Moved.component-instance.json",default);
        Assert.Contains("Moved.component-instance.json",(await t.Vault.ReadAsync(null,"Host.mindpage.json",default)).Text);
        Assert.Contains("Moved.component-instance.json",(await t.Vault.ReadAsync(null,"Board.canvas",default)).Text);
        await t.Vault.MoveAsync(null,"Card.component.json","Renamed.component.json",default);
        var registry=await service.List();Assert.Equal("Renamed.component.json",registry.GetProperty("definitions").GetProperty("metric").GetProperty("path").GetString());
        Assert.Equal("metric",JsonDocument.Parse((await service.Read("Moved.component-instance.json")).Source).RootElement.GetProperty("definition").GetString());
    }
    [Fact]
    public async Task Export_bundle_includes_library_manifest_and_source_without_writes()
    {
        await using var t=await TestVault.Open();var service=new ComponentLibraryService(t.Vault);
        await service.Write("Card.component.json",Definition);
        await t.Vault.WriteTextAsync(null,"Counter.mindpage.json",Page,null,null,true,default);
        await service.Write("Counter.component-instance.json",Instance);
        var page=JsonNode.Parse(Page)!;page["blocks"]=JsonNode.Parse("""[{"id":"widget","type":"component","instancePath":"Counter.component-instance.json"}]""");
        var host=await t.Vault.WriteTextAsync(null,"Host.mindpage.json",page.ToJsonString(),null,null,true,default);
        var exported=await new DocumentTools(t.Vault).ExportBundle("Host.mindpage.json");
        using var doc=JsonDocument.Parse(JsonSerializer.Serialize(exported));
        var manifest=doc.RootElement.GetProperty("bundle").GetProperty("manifest");
        var components=manifest.GetProperty("components");
        Assert.Equal(1,components.GetArrayLength());
        var entry=components[0];
        Assert.Equal("library",entry.GetProperty("kind").GetString());
        Assert.Equal("metric",entry.GetProperty("id").GetString());
        Assert.Equal("Counter.component-instance.json",entry.GetProperty("instancePath").GetString());
        Assert.Equal("Card.component.json",entry.GetProperty("definitionPath").GetString());
        Assert.Equal(JsonDocument.Parse(Definition).RootElement.GetProperty("source").GetString(),entry.GetProperty("source").GetString());
        Assert.Equal("metric",entry.GetProperty("manifest").GetProperty("id").GetString());
        Assert.Equal(host.Revision,(await t.Vault.ReadAsync(null,"Host.mindpage.json",default)).Revision);
        var ghost=JsonNode.Parse(Page)!;ghost["blocks"]=JsonNode.Parse("""[{"id":"ghost","type":"component","instancePath":"Ghost.component-instance.json"}]""");
        await t.Vault.WriteTextAsync(null,"GhostHost.mindpage.json",ghost.ToJsonString(),null,null,true,default);
        var ghostExported=await new DocumentTools(t.Vault).ExportBundle("GhostHost.mindpage.json");
        using var ghostDoc=JsonDocument.Parse(JsonSerializer.Serialize(ghostExported));
        var ghostManifest=ghostDoc.RootElement.GetProperty("bundle").GetProperty("manifest");
        Assert.Equal(0,ghostManifest.GetProperty("components").GetArrayLength());
        Assert.Contains(ghostManifest.GetProperty("notices").EnumerateArray(),n=>n.GetProperty("message").GetString()!.Contains("missing from the supplied"));
    }
}
