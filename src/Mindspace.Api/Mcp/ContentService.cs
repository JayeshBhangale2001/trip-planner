using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Api.Mcp;

public sealed class ContentService(VaultService vaults, IWebHostEnvironment environment)
{
    public async Task<(Dictionary<string, string> Files, Dictionary<string, long> Revisions)> Sources(string? vault, CancellationToken ct)
    {
        var entries = (await vaults.TreeAsync(vault, ct)).Where(f => f.Kind == "file" && (f.Path.EndsWith(".md") || f.Path.EndsWith(".database.json"))).ToArray();
        if (entries.Length > 500 || entries.Sum(f => f.Size) > 4_000_000) throw new VaultException("Map sources exceed 500 documents or 4 MB. Use a smaller vault.");
        var files = new Dictionary<string, string>(); var revisions = new Dictionary<string, long>();
        foreach (var entry in entries) { var f = await vaults.ReadAsync(vault, entry.Path, ct); files[f.Path] = f.Text ?? ""; revisions[f.Path] = f.Revision; }
        return (files, revisions);
    }
    public async Task<JsonElement> Build(string path, string? vault, string? viewId, CancellationToken ct)
    { var (files, revisions) = await Sources(vault, ct); return DataEngine.Run("mapBuild", new { path, files, revisions, options = new { viewId } }); }
    public async Task<object> Write(string path, string document, long? revision, string? vault, CancellationToken ct)
    {
        if (!path.EndsWith(".mindmap.json")) throw new VaultException("Map paths end with .mindmap.json.");
        var (files, revisions) = await Sources(vault, ct); var map = DataEngine.Run("mapValidate", new { document = JsonSerializer.Deserialize<JsonElement>(document), files });
        foreach (var item in map.GetProperty("sources").EnumerateObject())
        {
            if (!revisions.TryGetValue(item.Name, out var current) || item.Value.GetProperty("revision").GetInt64() != current) throw new VaultException("Map source changed; rebuild or preview it again before applying.");
        }
        var f = await vaults.WriteTextAsync(vault, path, map.GetRawText(), null, revision, revision is null, ct); return new { f.Path, f.Revision };
    }
    public static JsonElement ValidateDrawing(string source)
    {
        var data = JsonDocument.Parse(source).RootElement;
        if (data.ValueKind != JsonValueKind.Object || !data.TryGetProperty("type", out var type) || type.GetString() != "excalidraw" || !data.TryGetProperty("elements", out var elements) || elements.ValueKind != JsonValueKind.Array || elements.GetArrayLength() > 2000) throw new VaultException("Invalid Excalidraw document (maximum 2000 elements).");
        return data.Clone();
    }
    private static readonly SemaphoreSlim DiagramSlots = new(1);
    public async Task<JsonElement> Convert(string source, CancellationToken ct)
    {
        if (source.Length > 32768) throw new VaultException("Mermaid source is limited to 32 KB.");
        if (!await DiagramSlots.WaitAsync(TimeSpan.FromSeconds(2), ct)) throw new VaultException("Diagram service is busy. Try again shortly.");
        try
        {
            var helper = Path.Combine(environment.ContentRootPath, "tools", "diagram-engine", "engine.mjs");
            if (!File.Exists(helper)) helper = Path.GetFullPath(Path.Combine(environment.ContentRootPath, "..", "..", "tools", "diagram-engine", "engine.mjs"));
            using var process = new Process { StartInfo = new ProcessStartInfo("node") { RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true } };
            process.StartInfo.ArgumentList.Add("--max-old-space-size=192"); process.StartInfo.ArgumentList.Add(helper); process.Start();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct); timeout.CancelAfter(TimeSpan.FromSeconds(20));
            try
            {
                var output = process.StandardOutput.ReadToEndAsync(timeout.Token); var error = process.StandardError.ReadToEndAsync(timeout.Token);
                await process.StandardInput.WriteAsync(JsonSerializer.Serialize(new { source })); process.StandardInput.Close(); await process.WaitForExitAsync(timeout.Token);
                var result = await output; await error;
                if (process.ExitCode != 0 || result.Length > 1_500_000) throw new VaultException("Could not convert that Mermaid diagram. Check its syntax or reduce its size.");
                return ValidateDrawing(result);
            }
            finally { if (!process.HasExited) process.Kill(true); }
        }
        finally { DiagramSlots.Release(); }
    }
}
