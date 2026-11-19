using System.Text.Json;
using System.Text.Json.Nodes;

namespace Mindspace.Infrastructure.Vault;

public static class CanvasDocument
{
    private static readonly HashSet<string> Types = ["text", "file", "link", "group"];
    private static readonly HashSet<string> Sides = ["top", "right", "bottom", "left"];
    private static readonly HashSet<string> Ends = ["none", "arrow"];

    public static JsonObject Parse(string json)
    {
        JsonNode? node;
        try
        {
            node = JsonNode.Parse(json);
        }
        catch (JsonException ex)
        {
            throw new VaultException($"Canvas file is not valid JSON. {ex.Message}");
        }

        if (node is not JsonObject root) throw new VaultException("Canvas file must be a JSON object with nodes and edges.");
        if (root["nodes"] is not JsonArray nodes) throw new VaultException("Canvas file is missing a nodes array.");
        if (root["edges"] is JsonArray edges)
        {
            foreach (var edge in edges) ValidateEdge(edge);
        }
        else if (root["edges"] is not null)
        {
            throw new VaultException("Canvas edges must be an array.");
        }
        else
        {
            root["edges"] = new JsonArray();
        }

        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in nodes)
        {
            var id = ValidateNode(item);
            if (!ids.Add(id)) throw new VaultException($"Duplicate canvas node id \"{id}\".");
        }

        return root;
    }

    public static string AddNodes(string json, string nodesJson)
    {
        var root = Parse(string.IsNullOrWhiteSpace(json) ? """{"nodes":[],"edges":[]}""" : json);
        var incoming = ParseArray(nodesJson, "nodes_json");
        var nodes = root["nodes"]!.AsArray();
        var ids = new HashSet<string>(nodes.Select(node => node?["id"]?.GetValue<string>() ?? ""), StringComparer.Ordinal);
        foreach (var item in incoming)
        {
            var copy = item?.DeepClone();
            var id = ValidateNode(copy);
            if (!ids.Add(id)) throw new VaultException($"Duplicate canvas node id \"{id}\".");
            nodes.Add(copy);
        }

        return root.ToJsonString(Serializer);
    }

    public static string AddEdges(string json, string edgesJson)
    {
        var root = Parse(string.IsNullOrWhiteSpace(json) ? """{"nodes":[],"edges":[]}""" : json);
        var incoming = ParseArray(edgesJson, "edges_json");
        var edges = root["edges"]!.AsArray();
        var ids = new HashSet<string>(root["nodes"]!.AsArray().Select(node => node?["id"]?.GetValue<string>() ?? ""), StringComparer.Ordinal);
        foreach (var item in incoming)
        {
            var copy = item?.DeepClone();
            var edge = ValidateEdge(copy);
            if (!ids.Contains(edge.from) || !ids.Contains(edge.to))
            {
                throw new VaultException($"Edge \"{edge.id}\" must connect two nodes that are already on the canvas.");
            }

            edges.Add(copy);
        }

        return root.ToJsonString(Serializer);
    }

    public static string Normalize(string json) => Parse(json).ToJsonString(Serializer);

    private static JsonArray ParseArray(string json, string name)
    {
        try
        {
            if (JsonNode.Parse(json) is JsonArray array) return array;
        }
        catch (JsonException ex)
        {
            throw new VaultException($"{name} is not a JSON array. {ex.Message}");
        }

        throw new VaultException($"{name} must be a JSON array.");
    }

    private static string ValidateNode(JsonNode? node)
    {
        if (node is not JsonObject obj) throw new VaultException("Each canvas node must be an object.");
        var id = RequiredString(obj, "id");
        var type = RequiredString(obj, "type");
        if (!Types.Contains(type)) throw new VaultException($"Canvas node \"{id}\" has unknown type \"{type}\". Use text, file, link, or group.");
        RequiredNumber(obj, "x");
        RequiredNumber(obj, "y");
        RequiredNumber(obj, "width");
        RequiredNumber(obj, "height");
        switch (type)
        {
            case "text" when !IsString(obj["text"]):
                throw new VaultException($"Text node \"{id}\" needs a text string. Markdown and [[wikilinks]] are allowed.");
            case "file" when !IsString(obj["file"], nonEmpty: true):
                throw new VaultException($"File node \"{id}\" needs a file path, for example \"Welcome.md\".");
            case "link" when !IsString(obj["url"], nonEmpty: true):
                throw new VaultException($"Link node \"{id}\" needs a url.");
        }

        return id;
    }

    private static (string id, string from, string to) ValidateEdge(JsonNode? node)
    {
        if (node is not JsonObject obj) throw new VaultException("Each canvas edge must be an object.");
        var id = RequiredString(obj, "id");
        var from = RequiredString(obj, "fromNode");
        var to = RequiredString(obj, "toNode");
        OptionalSet(obj, "fromSide", Sides, "side");
        OptionalSet(obj, "toSide", Sides, "side");
        OptionalSet(obj, "fromEnd", Ends, "end");
        OptionalSet(obj, "toEnd", Ends, "end");
        return (id, from, to);
    }

    private static bool IsString(JsonNode? node, bool nonEmpty = false)
        => node is JsonValue value && value.TryGetValue<string>(out var text)
            && text is not null && (!nonEmpty || !string.IsNullOrWhiteSpace(text));

    private static string RequiredString(JsonObject obj, string key)
    {
        if (obj[key] is JsonValue value && value.TryGetValue<string>(out var text) && text.Trim().Length > 0) return text;
        throw new VaultException($"Canvas {key} must be a non-empty string.");
    }

    private static void RequiredNumber(JsonObject obj, string key)
    {
        if (obj[key] is JsonValue value && value.TryGetValue<double>(out _)) return;
        throw new VaultException($"Canvas {key} must be a number.");
    }

    private static void OptionalSet(JsonObject obj, string key, HashSet<string> allowed, string label)
    {
        if (obj[key] is null) return;
        if (obj[key] is JsonValue value && value.TryGetValue<string>(out var text) && allowed.Contains(text)) return;
        throw new VaultException($"Canvas {key} must be a {label}: {string.Join(", ", allowed)}.");
    }

    private static readonly JsonSerializerOptions Serializer = new() { WriteIndented = true };
}
