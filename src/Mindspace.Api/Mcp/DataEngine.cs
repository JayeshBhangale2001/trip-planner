using System.Text.Json.Nodes;
using Mindspace.Infrastructure.Vault;
using System.Text.Json;
using Jint;
using ModelContextProtocol;

namespace Mindspace.Api.Mcp;

public static class DataEngine
{
    private static readonly SemaphoreSlim Slots = new(2);
    private static readonly string Source = ReadSource();
    private static string ReadSource() { using var stream = typeof(DataEngine).Assembly.GetManifestResourceStream("Mindspace.Api.Mcp.data-engine.js")!; using var reader = new StreamReader(stream); return reader.ReadToEnd(); }
    public static JsonElement Run(string operation, object payload)
    {
        if (!Slots.Wait(TimeSpan.FromSeconds(3))) throw new McpException("Calculation service is busy; retry shortly.");
        try
        {
            // No AllowClr, host objects, I/O or eval of user expressions. The shared bounded parser evaluates formulas.
            var isMap = operation is "mapBuild" or "mapValidate";
            using var engine = new Engine(o => o.LimitMemory(isMap ? 64_000_000 : 32_000_000).MaxStatements(isMap ? 4_000_000 : 2_000_000).TimeoutInterval(TimeSpan.FromSeconds(isMap ? 6 : 3)).LimitRecursion(128));
            var input = JsonSerializer.Serialize(payload);
            if(operation=="mapBuild") {
                // Hash source bytes in the host, avoiding a boxed JS value per UTF-16 character.
                // Only server-read source contents are supplied by the public map service.
                var data=JsonNode.Parse(input)!.AsObject();var digests=new JsonObject();
                foreach(var file in data["files"]!.AsObject())digests[file.Key]=ContentDocument.Digest(file.Value!.GetValue<string>());
                data["digests"]=digests;input=data.ToJsonString();
            }
            engine.Execute(Source);
            var result = engine.Invoke("mindspaceData", operation, input).AsString();
            return JsonDocument.Parse(result).RootElement.Clone();
        }
        catch (Exception e) when (e is not OperationCanceledException) { throw new McpException("Data operation failed: " + e.Message); }
        finally { Slots.Release(); }
    }
}
