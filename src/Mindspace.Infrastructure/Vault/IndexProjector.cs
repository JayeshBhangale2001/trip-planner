using System.Text.Json;
using System.Text.RegularExpressions;

namespace Mindspace.Infrastructure.Vault;

public sealed record IndexProjection(
    IReadOnlyList<ProjectedBlock> Blocks,
    IReadOnlyList<ProjectedField> Fields,
    IReadOnlyList<ProjectedRow> Rows,
    IReadOnlyList<ProjectedLink> Links,
    IReadOnlyList<ProjectedDependency> Dependencies,
    IReadOnlyList<string> Errors);

public sealed record ProjectedBlock(string Id, string? ParentId, string Type, string? Name);
public sealed record ProjectedField(string Id, string Name, string Kind, string? Expression);
public sealed record ProjectedRow(string Id);
public sealed record ProjectedLink(string ToRef, string Kind);
public sealed record ProjectedDependency(string Consumer, string Dependency);

public static partial class IndexProjector
{
    public static IndexProjection Project(string publicId, string path, string? text)
    {
        if (string.IsNullOrEmpty(text)) return Empty();
        try
        {
            if (path.EndsWith(".mindpage.json", StringComparison.OrdinalIgnoreCase)) return Page(publicId, text);
            if (path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase)) return Database(publicId, text);
            if (path.EndsWith(".md", StringComparison.OrdinalIgnoreCase)) return Markdown(publicId, text);
        }
        catch (JsonException e)
        {
            return new IndexProjection([], [], [], [], [], ["Could not read " + path + ": " + e.Message]);
        }
        return Empty();
    }

    private static IndexProjection Empty() => new([], [], [], [], [], []);

    private static IndexProjection Markdown(string publicId, string text)
    {
        var links = new List<ProjectedLink>();
        foreach (Match match in WikiPattern().Matches(text))
        {
            var target = match.Groups[1].Value.Split('|')[0].Trim();
            if (target.Length > 0) links.Add(new ProjectedLink(target, "wikilink"));
        }
        return new IndexProjection([], [], [], links, [], []);
    }

    private static IndexProjection Page(string publicId, string text)
    {
        using var doc = JsonDocument.Parse(text);
        var root = doc.RootElement;
        var blocks = new List<ProjectedBlock>();
        var fields = new List<ProjectedField>();
        var links = new List<ProjectedLink>();
        var deps = new List<ProjectedDependency>();
        if (root.TryGetProperty("properties", out var properties) && properties.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in properties.EnumerateObject())
                fields.Add(new ProjectedField(property.Name, property.Name, "property", null));
        }
        if (root.TryGetProperty("bindings", out var bindings) && bindings.ValueKind == JsonValueKind.Object)
        {
            foreach (var binding in bindings.EnumerateObject())
                if (binding.Value.ValueKind == JsonValueKind.String)
                    links.Add(new ProjectedLink(binding.Value.GetString() ?? "", "binding"));
        }
        if (root.TryGetProperty("actions", out var actions) && actions.ValueKind == JsonValueKind.Array)
        {
            foreach (var action in actions.EnumerateArray())
            {
                var id = String(action, "id") ?? "action";
                blocks.Add(new ProjectedBlock(id, null, "action", String(action, "label")));
                if (String(action, "target") is { } target) links.Add(new ProjectedLink(target, "action"));
                CollectExpressions(publicId, id, action, deps);
            }
        }
        if (root.TryGetProperty("blocks", out var blockArray)) WalkBlocks(publicId, null, blockArray, blocks, links, deps);
        return new IndexProjection(blocks, fields, [], links, deps, []);
    }

    private static void WalkBlocks(string publicId, string? parent, JsonElement array, List<ProjectedBlock> blocks, List<ProjectedLink> links, List<ProjectedDependency> deps)
    {
        if (array.ValueKind != JsonValueKind.Array) return;
        foreach (var block in array.EnumerateArray())
        {
            var id = String(block, "id") ?? "block";
            var type = String(block, "type") ?? "block";
            blocks.Add(new ProjectedBlock(id, parent, type, String(block, "text") ?? String(block, "property")));
            if (type is "link" or "image" && String(block, "url") is { } url) links.Add(new ProjectedLink(url, type));
            if (String(block, "expression") is { } expression) Dependencies(publicId, id, expression, deps);
            foreach (var key in new[] { "visibleWhen", "disabledWhen", "validate", "filter" })
                if (String(block, key) is { } rule) Dependencies(publicId, id, rule, deps);
            if (block.TryGetProperty("children", out var children)) WalkBlocks(publicId, id, children, blocks, links, deps);
        }
    }

    private static IndexProjection Database(string publicId, string text)
    {
        using var doc = JsonDocument.Parse(text);
        var root = doc.RootElement;
        var fields = new List<ProjectedField>();
        var rows = new List<ProjectedRow>();
        var links = new List<ProjectedLink>();
        var deps = new List<ProjectedDependency>();
        if (root.TryGetProperty("properties", out var properties) && properties.ValueKind == JsonValueKind.Array)
        {
            foreach (var property in properties.EnumerateArray())
            {
                var id = String(property, "id") ?? "column";
                var name = String(property, "name") ?? id;
                var kind = String(property, "type") ?? "text";
                var formula = String(property, "formula");
                fields.Add(new ProjectedField(id, name, kind, formula));
                if (formula is not null) Dependencies(publicId, id, formula, deps);
                if (String(property, "database") is { } database) links.Add(new ProjectedLink(database, "relation"));
            }
        }
        if (root.TryGetProperty("rows", out var rowArray) && rowArray.ValueKind == JsonValueKind.Array)
            foreach (var row in rowArray.EnumerateArray())
                if (String(row, "id") is { } id) rows.Add(new ProjectedRow(id));
        return new IndexProjection([], fields, rows, links, deps, []);
    }

    private static void CollectExpressions(string publicId, string consumer, JsonElement node, List<ProjectedDependency> deps)
    {
        if (node.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in node.EnumerateObject())
            {
                if (property.Name is "expression" or "disabled" && property.Value.ValueKind == JsonValueKind.String)
                    Dependencies(publicId, consumer, property.Value.GetString() ?? "", deps);
                else CollectExpressions(publicId, consumer, property.Value, deps);
            }
        }
        else if (node.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in node.EnumerateArray()) CollectExpressions(publicId, consumer, item, deps);
        }
    }

    private static void Dependencies(string publicId, string consumer, string expression, List<ProjectedDependency> deps)
    {
        foreach (Match match in PropPattern().Matches(expression))
            deps.Add(new ProjectedDependency(publicId + ":" + consumer, match.Groups[1].Value));
    }

    private static string? String(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;

    [GeneratedRegex(@"\[\[([^\]\n]+)\]\]")]
    private static partial Regex WikiPattern();

    [GeneratedRegex(@"prop\(\s*""((?:\\.|[^""\\])*)""\s*\)")]
    private static partial Regex PropPattern();
}
