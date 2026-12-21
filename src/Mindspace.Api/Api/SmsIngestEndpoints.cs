using System.Text.Json.Nodes;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Sms;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Api;

/// <summary>
/// POST /api/sms-ingest accepts one SMS from (a) the Mindspace APK outbox using a
/// per-device token (Authorization: Bearer msd_… or X-Device-Token), or (b) a
/// signed-in user pasting/importing text on the web. Device registration and
/// revocation always require a normal user session — a device token cannot mint
/// or revoke device tokens.
/// </summary>
public static class SmsIngestEndpoints
{
    public static void MapSmsIngestEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/sms-ingest");
        group.MapPost("", async (SmsIngestBody body, HttpContext context, SmsIngestService service, CancellationToken ct) =>
        {
            var request = new SmsIngestRequest(body.Sender ?? "", body.Body ?? "",
                DateTimeOffset.TryParse(body.ReceivedAt, out var at) ? at : null, body.Vault, body.ClientFingerprint);
            var deviceRaw = DeviceToken(context);
            if (deviceRaw is not null || context.Items.ContainsKey("smsDevice"))
            {
                var identity = context.Items["smsDeviceIdentity"] as SmsDeviceIdentity
                    ?? (deviceRaw is not null ? await service.ResolveDeviceAsync(deviceRaw, ct) : null);
                if (identity is null) throw new VaultAccessDeniedException();
                return Results.Ok(await service.IngestDeviceAsync(identity, request, ct));
            }
            return Results.Ok(await service.IngestForSubjectAsync(request, ct));
        }).RequireRateLimiting("sms-ingest");

        group.MapPost("/transactions/{id}/sync", async (string id, HttpContext context, WalletSmsSyncService sync, CancellationToken ct) =>
        {
            RequireUserToken(context);
            return Results.Ok(await sync.SyncTransactionAsync(id, null, ct));
        });

        group.MapPost("/transactions/{id}/learn", async (string id, HttpContext context, WalletSmsLearningService learn, CancellationToken ct) =>
        {
            RequireUserToken(context);
            return Results.Ok(await learn.LearnFromTransactionAsync(id, null, ct));
        });

        group.MapPost("/import/preview", async (JsonObject snapshot, HttpContext context, WalletSmsImportService import, CancellationToken ct) =>
        {
            RequireUserToken(context);
            return Results.Ok(await import.PreviewAsync(snapshot, null, DateTimeOffset.UtcNow, ct));
        });

        group.MapPost("/import/apply", async (JsonObject snapshot, HttpContext context, WalletSmsImportService import, CancellationToken ct) =>
        {
            RequireUserToken(context);
            return Results.Ok(await import.ApplyAsync(snapshot, null, DateTimeOffset.UtcNow, ct));
        });

        group.MapPost("/auto-sync", async (HttpContext context, WalletSmsSyncService sync, CancellationToken ct) =>
        {
            RequireUserToken(context);
            return Results.Ok(await sync.AutoSyncAsync(null, WalletSmsSyncService.AutoSyncCap, ct));
        });

        group.MapPost("/devices", async (RegisterDeviceBody body, HttpContext context, SmsIngestService service, CancellationToken ct) =>
        {
            RequireUserToken(context);
            var created = await service.RegisterDeviceAsync(body.Label ?? "", body.Vault, ct);
            return Results.Ok(new
            {
                id = created.Device.Id,
                label = created.Device.Label,
                vault = created.Device.VaultName,
                token = created.RawToken,
                tokenPrefix = created.Device.TokenPrefix,
                createdAt = created.Device.CreatedAt,
            });
        });

        group.MapGet("/devices", async (HttpContext context, SmsIngestService service, CancellationToken ct) =>
        {
            RequireUserToken(context);
            return Results.Ok(await service.ListDevicesAsync(ct));
        });

        group.MapDelete("/devices/{id:guid}", async (Guid id, HttpContext context, SmsIngestService service, CancellationToken ct) =>
        {
            RequireUserToken(context);
            var revoked = await service.RevokeDeviceAsync(id, ct);
            return revoked ? Results.NoContent() : Results.NotFound();
        });
    }

    private static string? DeviceToken(HttpContext context)
    {
        var header = context.Request.Headers["X-Device-Token"].ToString();
        if (!string.IsNullOrWhiteSpace(header)) return header.Trim();
        var authorization = context.Request.Headers.Authorization.ToString();
        if (authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            var raw = authorization["Bearer ".Length..].Trim();
            if (raw.StartsWith(SmsIngestService.TokenPrefixKind, StringComparison.Ordinal)) return raw;
        }
        return null;
    }

    private static void RequireUserToken(HttpContext context)
    {
        if (context.Items.ContainsKey("smsDevice") || DeviceToken(context) is not null)
            throw new VaultAccessDeniedException();
    }

    public sealed record SmsIngestBody(string? Sender, string? Body, string? ReceivedAt, string? Vault, string? ClientFingerprint);
    public sealed record RegisterDeviceBody(string? Label, string? Vault);
}
