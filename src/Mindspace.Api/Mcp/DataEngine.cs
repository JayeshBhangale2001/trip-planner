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
            using var engine = new Engine(o => o.LimitMemory(32_000_000).MaxStatements(2_000_000).TimeoutInterval(TimeSpan.FromSeconds(3)).LimitRecursion(128));
            engine.Execute(Source);
            var result = engine.Invoke("mindspaceData", operation, JsonSerializer.Serialize(payload)).AsString();
            return JsonDocument.Parse(result).RootElement.Clone();
        }
        catch (Exception e) when (e is not OperationCanceledException) { throw new McpException("Data operation failed: " + e.Message); }
        finally { Slots.Release(); }
    }
}
