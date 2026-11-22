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
        Assert.DoesNotContain("\"tag\":\"Script\"", json);
        Assert.Equal(11, ComponentCatalogTools.Catalog.Length);
    }
}
