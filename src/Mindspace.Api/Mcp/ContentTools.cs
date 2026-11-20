using System.ComponentModel;
using System.Text.Json;
using ModelContextProtocol.Server;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class ContentTools(ContentService content, VaultService vaults, AiMapService ai)
{
    [McpServerTool(Name = "build_mind_map", ReadOnly = true, Destructive = false, UseStructuredContent = true)]
    [Description("Build a bounded content-aware map from a note or database in the selected approved vault. Includes sections, tables, saved-view records, linked instructions and revision-stamped source references. This does not write source files.")]
    public Task<JsonElement> Build(string path, string? vault = null, string? view_id = null, CancellationToken cancellationToken = default) => content.Build(path, vault, view_id, cancellationToken);
    [McpServerTool(Name = "read_mind_map", ReadOnly = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read a saved .mindmap.json document and file revision. Source references remain in the same approved vault.")]
    public async Task<object> Read(string path, string? vault = null, CancellationToken cancellationToken = default) { var f = await vaults.ReadAsync(vault, path, cancellationToken); return new { f.Path, f.Revision, document = JsonSerializer.Deserialize<JsonElement>(f.Text ?? "") }; }
    [McpServerTool(Name = "write_mind_map", Destructive = true, UseStructuredContent = true)]
    [Description("Save an explicit reviewed map proposal as .mindmap.json without editing source notes. Pass expected_revision for an existing map; source revisions must still match. Use build_mind_map as the schema example; every node must reference a declared source.")]
    public Task<object> Write(string path, string map_json, long? expected_revision = null, string? vault = null, CancellationToken cancellationToken = default) => content.Write(path, map_json, expected_revision, vault, cancellationToken);
    [McpServerTool(Name = "suggest_mind_map", Destructive = false, UseStructuredContent = true)]
    [Description("On explicit user request, use the account's privately configured OpenAI key to propose a map for preview. Sends selected source snippets to OpenAI; consumes one of 20 daily attempts. Never saves or rewrites source notes. Alternatively ChatGPT can curate build_mind_map output and call write_mind_map after review.")]
    public Task<JsonElement> Suggest(string path, string? vault = null, CancellationToken cancellationToken = default) => ai.Suggest(path, vault, cancellationToken);
    [McpServerTool(Name = "read_drawing", ReadOnly = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read an editable Excalidraw scene, embedded assets, Mermaid metadata and revision.")]
    public async Task<object> ReadDrawing(string path, string? vault = null, CancellationToken cancellationToken = default) { var f = await vaults.ReadAsync(vault, path, cancellationToken); return new { f.Path, f.Revision, document = ContentService.ValidateDrawing(f.Text ?? "") }; }
    [McpServerTool(Name = "write_drawing", Destructive = true, UseStructuredContent = true)]
    [Description("Save a complete editable .excalidraw scene. Read first and pass expected_revision for updates. Use convert_mermaid to create editable diagram elements.")]
    public async Task<object> WriteDrawing(string path, string drawing_json, long? expected_revision = null, string? vault = null, CancellationToken cancellationToken = default) { if (!path.EndsWith(".excalidraw")) throw new VaultException("Drawing paths end with .excalidraw."); var d = ContentService.ValidateDrawing(drawing_json); var f = await vaults.WriteTextAsync(vault, path, d.GetRawText(), null, expected_revision, expected_revision is null, cancellationToken); return new { f.Path, f.Revision }; }
    [McpServerTool(Name = "convert_mermaid", ReadOnly = true, Destructive = false, UseStructuredContent = true)]
    [Description("Convert Mermaid source into an editable Excalidraw document using a bounded local helper; no external AI or network request. Preview then write_drawing to save.")]
    public Task<JsonElement> Convert(string source, CancellationToken cancellationToken = default) => content.Convert(source, cancellationToken);
    [McpServerTool(Name = "get_ai_settings", ReadOnly = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read this account's AI enabled state, key-configured boolean, model and daily usage. Never returns credentials.")]
    public Task<object> Settings(CancellationToken cancellationToken = default) => ai.Settings(cancellationToken);
    [McpServerTool(Name = "set_ai_preferences", Destructive = false, UseStructuredContent = true)]
    [Description("Enable or disable optional map AI for this account. API keys can only be entered privately in Mindspace's AI settings UI, never through MCP.")]
    public Task<object> Preferences(bool enabled, CancellationToken cancellationToken = default) => ai.Save(enabled, null, false, false, cancellationToken);
}
