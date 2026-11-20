using Mindspace.Api.Mcp;
namespace Mindspace.Api.Api;

public static class ContentEndpoints
{
    public sealed record MapRequest(string Path, string? Vault, string? ViewId = null);
    public sealed record MapWrite(string Path, string MapJson, long? ExpectedRevision, string? Vault);
    public sealed record AiSettings(bool Enabled, string? ApiKey = null, bool RemoveKey = false);
    public sealed record MermaidInput(string Source);
    public static void MapContentEndpoints(this WebApplication app)
    {
        app.MapPost("/api/maps/build", (MapRequest r, ContentService s, CancellationToken ct) => s.Build(r.Path, r.Vault, r.ViewId, ct));
        app.MapPost("/api/maps/suggest", (MapRequest r, AiMapService s, CancellationToken ct) => s.Suggest(r.Path, r.Vault, ct));
        app.MapPost("/api/maps/save", (MapWrite r, ContentService s, CancellationToken ct) => s.Write(r.Path, r.MapJson, r.ExpectedRevision, r.Vault, ct));
        app.MapPost("/api/diagrams/convert", (MermaidInput r, ContentService s, CancellationToken ct) => s.Convert(r.Source, ct));
        app.MapGet("/api/ai/settings", (AiMapService s, CancellationToken ct) => s.Settings(ct));
        app.MapPut("/api/ai/settings", (AiSettings r, AiMapService s, CancellationToken ct) => s.Save(r.Enabled, r.ApiKey, r.RemoveKey, true, ct));
    }
}
