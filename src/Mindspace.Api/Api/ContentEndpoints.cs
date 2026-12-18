using Mindspace.Api.Mcp;
namespace Mindspace.Api.Api;

public static class ContentEndpoints
{
    public sealed record BulkPreview(string Path, string[] Ids, string Property, string Text, string? Vault);
    public sealed record BulkPreviewMany(string Path, string[] Ids, DatabaseBulkEditInput[] Edits, string? Vault);
    public sealed record PromotionPreview(string Path,string? Vault);
    public sealed record PromotionWrite(string Path,string Destination,long ExpectedSourceRevision,string Identity,string? Vault);
    public sealed record MapRequest(string Path, string? Vault, string? ViewId = null);
    public sealed record MapWrite(string Path, string MapJson, long? ExpectedRevision, string? Vault);
    public sealed record AiSettings(bool Enabled, string? ApiKey = null, bool RemoveKey = false);
    public sealed record MermaidInput(string Source);
    public static void MapContentEndpoints(this WebApplication app)
    {
        app.MapPost("/api/databases/bulk-preview", (BulkPreview r, DatabaseBulkService s, CancellationToken ct) => s.Preview(r.Path, r.Ids, r.Property, r.Text, r.Vault, ct));
        app.MapPost("/api/databases/bulk-edits-preview", (BulkPreviewMany r, DatabaseBulkService s, CancellationToken ct) => s.PreviewMany(r.Path, r.Ids, r.Edits, r.Vault, ct));
        app.MapPost("/api/documents/promotion/preview", (PromotionPreview r,DocumentPromotionService s,CancellationToken ct)=>s.Preview(r.Path,r.Vault,ct));
        app.MapPost("/api/documents/promote", (PromotionWrite r,DocumentPromotionService s,CancellationToken ct)=>s.Promote(r.Path,r.Destination,r.ExpectedSourceRevision,r.Identity,r.Vault,ct));
        app.MapPost("/api/maps/build", (MapRequest r, ContentService s, CancellationToken ct) => s.Build(r.Path, r.Vault, r.ViewId, ct));
        app.MapPost("/api/maps/suggest", (MapRequest r, AiMapService s, CancellationToken ct) => s.Suggest(r.Path, r.Vault, ct));
        app.MapPost("/api/maps/save", (MapWrite r, ContentService s, CancellationToken ct) => s.Write(r.Path, r.MapJson, r.ExpectedRevision, r.Vault, ct));
        app.MapPost("/api/diagrams/convert", (MermaidInput r, ContentService s, CancellationToken ct) => s.Convert(r.Source, ct));
        app.MapGet("/api/ai/settings", (AiMapService s, CancellationToken ct) => s.Settings(ct));
        app.MapPut("/api/ai/settings", (AiSettings r, AiMapService s, CancellationToken ct) => s.Save(r.Enabled, r.ApiKey, r.RemoveKey, true, ct));
    }
}
