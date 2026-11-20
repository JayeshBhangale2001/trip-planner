using System.Text.Json;
using System.Text.Json.Nodes;
namespace Mindspace.Infrastructure.Vault;

public static class ContentDocument
{
    public static string Digest(string text) { unchecked { uint h = 2166136261; foreach (var c in text) h = (h ^ c) * 16777619; return h.ToString("x"); } }
    public static string[] SourcePaths(string path,string text) {
        if(path.EndsWith(".excalidraw",StringComparison.OrdinalIgnoreCase))return [];
        try {using var doc=JsonDocument.Parse(text);var sources=doc.RootElement.GetProperty("sources");if(sources.EnumerateObject().Count()>500)throw new VaultException("A map supports at most 500 sources.");return sources.EnumerateObject().Select(p=>p.Name).ToArray();}
        catch(Exception e)when(e is JsonException or InvalidOperationException or KeyNotFoundException){throw new VaultException("Invalid map sources.");}
    }
    public static void Validate(string path, string text, IReadOnlyDictionary<string, (string Text, long Revision)> sources)
    {
        try
        {
            using var document = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = 80 }); var d = document.RootElement;
            if (path.EndsWith(".excalidraw", StringComparison.OrdinalIgnoreCase))
            {
                if (d.GetProperty("type").GetString() != "excalidraw" || d.GetProperty("elements").ValueKind != JsonValueKind.Array || d.GetProperty("elements").GetArrayLength() > 2000) throw new VaultException("Invalid drawing document."); return;
            }
            if (d.GetProperty("version").GetInt32() != 1 || d.GetProperty("origin").GetString() is not ("local" or "curated" or "ai")) throw new VaultException("Unsupported mind map document.");
            var refs = d.GetProperty("sources"); if (refs.EnumerateObject().Count() > 500 || !refs.TryGetProperty(d.GetProperty("sourcePath").GetString()!, out _)) throw new VaultException("Map source is missing.");
            foreach (var source in refs.EnumerateObject())
            {
                if (VaultService.Normalize(source.Name) != source.Name || !sources.TryGetValue(source.Name, out var actual)) throw new VaultException("Map source is outside this vault or unavailable.");
                if (source.Value.GetProperty("revision").GetInt64() != actual.Revision || source.Value.GetProperty("digest").GetString() != Digest(actual.Text)) throw new VaultException("Map source changed. Rebuild or preview the map before saving.");
            }
            var ids = new HashSet<string>(); var count = 0;
            void Walk(JsonElement n, int depth)
            {
                if (++count > 300 || depth > 32 || !ids.Add(n.GetProperty("id").GetString()!) || n.GetProperty("label").GetString() is not { Length: > 0 and <= 500 }) throw new VaultException("Invalid map node."); var s = n.GetProperty("source"); var p = s.GetProperty("path").GetString()!;
                if (!refs.TryGetProperty(p, out _) || !sources.TryGetValue(p, out var source)) throw new VaultException("Node source is unavailable."); var line = s.GetProperty("line").GetInt32(); var end = s.GetProperty("endLine").GetInt32(); if (line < 0 || end < line || end > source.Text.Split('\n').Length + 1) throw new VaultException("Invalid map source range.");
                if (s.TryGetProperty("rowId", out var row) && row.ValueKind == JsonValueKind.String) { using var db = JsonDocument.Parse(source.Text); if (!db.RootElement.GetProperty("rows").EnumerateArray().Any(r => r.GetProperty("id").GetString() == row.GetString())) throw new VaultException("Map record no longer exists."); }
                foreach (var child in n.GetProperty("children").EnumerateArray()) Walk(child, depth + 1);
            }
            Walk(d.GetProperty("root"), 0);
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or KeyNotFoundException or ArgumentException) { throw new VaultException("Invalid map or drawing document."); }
    }
    public static string RewriteMap(string text, string from, string to)
    {
        var d = JsonNode.Parse(text)!.AsObject(); string Move(string p) => p == from ? to : p.StartsWith(from + "/", StringComparison.Ordinal) ? to + p[from.Length..] : p;
        d["sourcePath"] = Move(d["sourcePath"]!.GetValue<string>()); var sources = d["sources"]!.AsObject(); foreach (var p in sources.Select(x => x.Key).ToArray()) { var next = Move(p); if (next != p) { sources[next] = sources[p]!.DeepClone(); sources.Remove(p); } }
        void Walk(JsonNode n) { var source = n["source"]!; source["path"] = Move(source["path"]!.GetValue<string>()); foreach (var c in n["children"]!.AsArray()) Walk(c!); }
        Walk(d["root"]!); return d.ToJsonString();
    }
}
