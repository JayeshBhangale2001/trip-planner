using Mindspace.Api.Mcp;

namespace Mindspace.Tests;

public sealed class ComponentCatalogTests
{
    [Fact]
    public void Built_in_catalog_matches_the_restricted_tags_and_rejects_custom_jsx()
    {
        var tool = new ComponentCatalogTools();
        var report = tool.Inspect();
        var json = System.Text.Json.JsonSerializer.Serialize(report);
        Assert.Contains("\"customJsx\":false", json);
        Assert.Contains("\"capabilityBridge\":\"closed\"", json);
        foreach (var tag in new[] { "Card", "Heading", "Text", "Badge", "Button", "Image", "Stack", "Columns", "Value", "Divider", "Link" })
            Assert.Contains(tag, json);
        Assert.Contains("\"variant\"", json);
        Assert.Contains("\"choices\"", json);
        Assert.Contains("CardContent", json);
        Assert.Contains("\"tag\":\"List\"", json);
        Assert.Contains("\"tag\":\"ListItem\"", json);
        Assert.Contains("\"tag\":\"Table\"", json);
        Assert.Contains("\"tag\":\"TableRow\"", json);
        Assert.Contains("\"tag\":\"TableCell\"", json);
        Assert.Contains("\"tag\":\"TableHeaderCell\"", json);
        Assert.DoesNotContain("\"tag\":\"Script\"", json);
        Assert.Equal(23, ComponentCatalogTools.Catalog.GetArrayLength());
    }

    [Fact]
    public void Visual_edits_and_mcp_share_the_same_bounded_template_contract()
    {
        var tool = new ComponentCatalogTools();
        const string source = "<Card><Button action=\"save\">Save</Button></Card>";
        var edited = tool.PrepareEdit(source, 1, "variant", "outline").GetProperty("source").GetString()!;
        Assert.Contains("variant=\"outline\"", edited);
        Assert.Equal(source, tool.PrepareEdit(edited, 1, "variant").GetProperty("source").GetString());
        Assert.ThrowsAny<Exception>(() => tool.PrepareEdit(source, 1, "onClick", "steal()"));
        Assert.ThrowsAny<Exception>(() => tool.PrepareEdit(source, 1, "variant", "unsupported"));
        Assert.ThrowsAny<Exception>(() => tool.PrepareEdit(source, -1, "variant", "outline"));
    }
}
