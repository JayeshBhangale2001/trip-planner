using System.Text.Json.Nodes;
namespace Mindspace.Infrastructure.Vault;
/// <summary>Rewrite typed references only; never search/replace user content or executable source.</summary>
public static class ConnectedReferences
{
    public static string Rewrite(string path, string source, string from, string to)
    {
        if (!path.EndsWith(".mindpage.json", StringComparison.OrdinalIgnoreCase) && !path.EndsWith(".database.json", StringComparison.OrdinalIgnoreCase) && !path.EndsWith(".component-instance.json", StringComparison.OrdinalIgnoreCase) && !path.Equals("Mindspace.app.json",StringComparison.OrdinalIgnoreCase)) return source;
        var root = JsonNode.Parse(source)?.AsObject(); if (root is null) return source; var changed = false;
        string Next(string value) => value == from ? to : value.StartsWith(from + "/", StringComparison.Ordinal) ? to + value[from.Length..] : value;
        void Field(JsonObject obj, string key) { if (obj[key] is JsonValue value && value.TryGetValue<string>(out var old)) { var next = Next(old); if (next != old) { obj[key] = next; changed = true; } } }
        void Blocks(JsonArray? blocks) { if (blocks is null) return; foreach (var b in blocks.OfType<JsonObject>()) { if (b["type"]?.GetValue<string>() is "image" or "link") Field(b, "url"); if(b["type"]?.GetValue<string>()=="component") Field(b,"instancePath"); Blocks(b["children"] as JsonArray); } }
        if(path.Equals("Mindspace.app.json",StringComparison.OrdinalIgnoreCase)&&root["kind"]?.GetValue<string>()=="mindspace-app") {
            if(root["version"]?.GetValue<int>()==1){Field(root,"entries");Field(root,"goals");}
            if(root["version"]?.GetValue<int>()==2&&root["queries"] is JsonObject queries)foreach(var q in queries.Select(p=>p.Value).OfType<JsonObject>())Field(q,"path");
            if(root["version"]?.GetValue<int>()==2 && root["actions"] is JsonObject appActions)foreach(var action in appActions.Select(a=>a.Value).OfType<JsonObject>())if(action["kind"]?.GetValue<string>()=="save-record" && action["fields"] is JsonArray fields)foreach(var f in fields.OfType<JsonObject>())Field(f,"folder");
        }
        else if (path.EndsWith(".mindpage.json", StringComparison.OrdinalIgnoreCase))
        {
            if (root["bindings"] is JsonObject bindings) foreach (var key in bindings.Select(x => x.Key).ToArray()) Field(bindings, key);
            if (root["actions"] is JsonArray actions) foreach (var action in actions.OfType<JsonObject>()) Field(action, "target");
            Blocks(root["blocks"] as JsonArray); Blocks(root["trash"] as JsonArray);
        }
        else if(path.EndsWith(".component-instance.json",StringComparison.OrdinalIgnoreCase)) Field(root,"context");
        else
        {
            var documentIds = new List<string>();var fileIds=new List<string>(); if (root["properties"] is JsonArray properties) foreach (var p in properties.OfType<JsonObject>()) { Field(p, "database"); if (p["action"] is JsonObject a) Field(a, "page"); if (p["type"]?.GetValue<string>() == "document" && p["id"] is JsonValue id && id.TryGetValue<string>(out var key)) documentIds.Add(key); if(p["type"]?.GetValue<string>()=="files" && p["id"] is JsonValue fileId && fileId.TryGetValue<string>(out var fileKey))fileIds.Add(fileKey); }
            foreach (var collection in new[] { "rows", "trashedRows" }) if (root[collection] is JsonArray rows) foreach (var row in rows.OfType<JsonObject>()) { Field(row, "page"); if (row["values"] is JsonObject values) {foreach (var key in documentIds) Field(values, key);foreach(var key in fileIds)if(values[key] is JsonArray links)for(var i=0;i<links.Count;i++)if(links[i] is JsonValue link && link.TryGetValue<string>(out var old)){var next=Next(old);if(next!=old){links[i]=next;changed=true;}}} }
        }
        return changed ? root.ToJsonString() : source;
    }
}
