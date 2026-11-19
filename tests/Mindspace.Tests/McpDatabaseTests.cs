using System.Text.Json;
using Mindspace.Api.Mcp;
using ModelContextProtocol;

namespace Mindspace.Tests;

public sealed class McpDatabaseTests
{
    private static object Definition() => new { version = 1, name = "Trip", properties = new object[] { new { id = "title", name = "Name", type = "title" }, new { id = "price", name = "Price", type = "number" }, new { id = "total", name = "Total", type = "formula", formula = "prop(\"Price\") * 2" } }, rows = new[] { new { id = "r", values = new { title = "Hotel", price = 120 }, created = "2026-11-19", updated = "2026-11-19" } }, views = new[] { new { id = "view", name = "Table", type = "table", filters = Array.Empty<object>(), sorts = Array.Empty<object>(), filterMode = "and" } }, templates = Array.Empty<object>() };
    [Fact] public void Shared_database_engine_validates_and_calculates_view_cells() { var db = JsonSerializer.Serialize(Definition()); var result = DataEngine.Run("query", new { databases = new Dictionary<string, string> { { "Trip.database.json", db } }, path = "Trip.database.json", view = "view", offset = 0, limit = 20 }); Assert.Equal(240, result.GetProperty("rows")[0].GetProperty("cells").GetProperty("total").GetProperty("value").GetInt32()); Assert.Equal(1, result.GetProperty("total").GetInt32()); }
    [Fact] public void Same_inline_field_engine_ignores_code_and_comments() { var result = DataEngine.Run("inline", new { source = "Price:: 10\nTotal:: =prop(\"Price\") * 3\n```\nHidden:: 42\n```\n%% Secret:: 6 %%" }); Assert.Contains(result.EnumerateArray(), f => f.GetProperty("name").GetString() == "Total" && f.GetProperty("value").GetInt32() == 30); Assert.DoesNotContain(result.EnumerateArray(), f => f.GetProperty("name").GetString() == "Hidden"); }
    [Fact] public void Formula_does_not_execute_arbitrary_javascript() { Assert.Throws<McpException>(() => DataEngine.Run("formula", new { expression = "globalThis.process.exit()", values = new { } })); }
    [Fact] public void Invalid_database_schema_is_rejected() { Assert.Throws<McpException>(() => DataEngine.Run("validate", new { source = "{\"version\":1}" })); }
    [Fact] public void Csv_uses_the_web_exporter_including_calculations() { var db = JsonSerializer.Serialize(Definition()); var result = DataEngine.Run("csv", new { databases = new Dictionary<string, string> { { "Trip.database.json", db } }, path = "Trip.database.json", view = "view", offset = 0, limit = 20 }); Assert.Contains("240", result.GetString()); Assert.Contains("Hotel", result.GetString()); }
    [Fact] public void Circular_calculations_return_cell_errors() { var definition = System.Text.Json.Nodes.JsonNode.Parse(JsonSerializer.Serialize(Definition()))!; definition["properties"]![2]!["formula"] = "prop(\"Total\")"; var result = DataEngine.Run("query", new { databases = new Dictionary<string, string> { { "Trip.database.json", definition.ToJsonString() } }, path = "Trip.database.json", view = "view", offset = 0, limit = 10 }); Assert.True(result.GetProperty("rows")[0].GetProperty("cells").GetProperty("total").TryGetProperty("error", out _)); }
}
