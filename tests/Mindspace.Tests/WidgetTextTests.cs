using System.Text.Json;
using Mindspace.Api.Mcp;

namespace Mindspace.Tests;

public sealed class WidgetTextTests
{
    [Fact]
    public void Log_food_line_matches_the_card_example()
    {
        var payload = JsonDocument.Parse("""
            {
              "status": "logged",
              "entries": [{ "label": "Paneer", "quantity": 120, "unit": "g", "calories": 318 }],
              "today": { "remaining": 1240, "goal": { "calories": 2000 } }
            }
            """).RootElement;
        Assert.Equal("Logged Paneer 120 g, 318 kcal, 1,240 of 2,000 left today", WidgetText.Summarize("log_food", payload));
    }

    [Fact]
    public void Ambiguous_food_says_nothing_was_saved()
    {
        var payload = JsonDocument.Parse("""
            { "status": "needs_input", "items": [{ "status": "ambiguous", "text": "paneer" }] }
            """).RootElement;
        Assert.Equal("Need a choice before logging (1 food). Nothing was saved", WidgetText.Summarize("log_food", payload));
    }

    [Fact]
    public void Generic_tools_stay_on_one_line()
    {
        var wrapped = JsonDocument.Parse("""{ "result": [1, 2] }""").RootElement;
        Assert.Equal("List Vaults: 2 items", WidgetText.Summarize("list_vaults", wrapped));
        Assert.Equal("Profile: alice", WidgetText.Summarize("get_profile", JsonDocument.Parse("""{ "id": "alice" }""").RootElement));
    }

    [Fact]
    public void Every_widget_is_self_contained_html()
    {
        foreach (var kind in WidgetHtml.Kinds)
        {
            var html = WidgetHtml.Document(kind);
            Assert.StartsWith("<!doctype html>", html);
            Assert.Contains("id=\"card\"", html);
            Assert.Contains("ui/initialize", html);
            Assert.Contains("2026-01-26", html);
            Assert.Contains("ui/notifications/initialized", html);
            Assert.Contains("ui/notifications/size-changed", html);
            Assert.Contains("ResizeObserver", html);
            Assert.Contains("openai:set_globals", html);
            Assert.Contains("window.openai", html);
            Assert.DoesNotContain("<script src=", html);
            Assert.DoesNotContain("<link ", html);
            Assert.DoesNotContain("cdn.", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("unpkg", html, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("googleapis", html, StringComparison.OrdinalIgnoreCase);
        }
        Assert.Equal("ui://mindspace/v2/fitness/log-food.mcp-app.html", WidgetText.McpAppUri("log_food"));
        Assert.Equal("ui://mindspace/v2/result.mcp-app.html", WidgetText.McpAppUri("list_vaults"));
        Assert.Contains("undo_last_fitness_write", WidgetHtml.Document("log-food"));
        Assert.Contains("Open in Mindspace", WidgetHtml.Document("generic"));
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../tools/mcp-widgets/html"));
        Directory.CreateDirectory(root);
        foreach (var kind in WidgetHtml.Kinds)
            File.WriteAllText(Path.Combine(root, kind + ".html"), WidgetHtml.Document(kind));
    }
}
