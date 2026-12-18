using Mindspace.Api.Mcp;

namespace Mindspace.Api.Api;

public static class IndexEndpoints
{
    public static void MapIndexEndpoints(this WebApplication app)
    {
        app.MapGet("/api/vault/index", async (string? vault, VaultIndexService index, CancellationToken ct) =>
            Results.Ok(await index.Inspect(vault, ct)));
        app.MapPost("/api/vault/index/rebuild", async (string? vault, VaultIndexService index, CancellationToken ct) =>
            Results.Ok(await index.Rebuild(vault, ct)));
        app.MapPost("/api/vault/index/recover", async (string? vault, VaultIndexService index, CancellationToken ct) =>
            Results.Ok(await index.Recover(vault, ct)));
        app.MapPost("/api/vault/index/files/refresh", async (string reference, long? expectedIndexedRevision, string? vault, VaultIndexService index, CancellationToken ct) =>
            Results.Ok(await index.RefreshFile(vault, reference, expectedIndexedRevision, ct)));
        app.MapPost("/api/vault/index/files/remove", async (string reference, long? expectedIndexedRevision, string? vault, VaultIndexService index, CancellationToken ct) =>
            Results.Ok(await index.RemoveFile(vault, reference, expectedIndexedRevision, ct)));
        app.MapGet("/api/vault/index/resolve", async (string reference, string? vault, VaultIndexService index, CancellationToken ct) =>
            Results.Ok(await index.Resolve(vault, reference, ct)));
        app.MapGet("/api/vault/index/query", async (string? vault, int offset, int limit, string? select, string? filters, string? sorts, string? search, bool related, VaultIndexService index, CancellationToken ct) =>
            Results.Ok(await index.Query(vault, offset, limit, select, filters, sorts, search, related, ct)));
    }
}
