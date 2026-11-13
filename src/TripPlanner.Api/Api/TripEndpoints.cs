using Microsoft.EntityFrameworkCore;
using TripPlanner.Api.Auth;
using TripPlanner.Infrastructure.Auth;
using TripPlanner.Infrastructure.Data;
using TripPlanner.Infrastructure.Trips;

namespace TripPlanner.Api;

public static class TripEndpoints
{
    public static void MapTripEndpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api/v1");

        api.MapGet("/me", (HttpContext http) =>
        {
            var actor = http.GetActor();
            return Results.Ok(new MeDto(actor.Name, actor.Kind, actor.IsAdmin, actor.Scopes));
        });

        api.MapGet("/me/tokens", async (HttpContext http, TokenService tokens, CancellationToken ct) =>
        {
            if (!http.GetActor().IsAdmin)
            {
                return Results.Json(new { title = "Only the admin token can manage personal access tokens." }, statusCode: StatusCodes.Status403Forbidden);
            }

            return Results.Ok(await tokens.ListAsync(ct));
        });

        api.MapPost("/me/tokens", async (HttpContext http, TokenService tokens, MintTokenRequest body, CancellationToken ct) =>
        {
            if (!http.GetActor().IsAdmin)
            {
                return Results.Json(new { title = "Only the admin token can mint personal access tokens." }, statusCode: StatusCodes.Status403Forbidden);
            }

            var created = await tokens.MintAsync(body.Name, body.Scopes, body.ExpiresInDays, ct);
            return Results.Ok(created);
        });

        api.MapDelete("/me/tokens/{id:guid}", async (HttpContext http, TokenService tokens, Guid id, CancellationToken ct) =>
        {
            if (!http.GetActor().IsAdmin)
            {
                return Results.Json(new { title = "Only the admin token can revoke personal access tokens." }, statusCode: StatusCodes.Status403Forbidden);
            }

            var revoked = await tokens.RevokeAsync(id, ct);
            return revoked ? Results.NoContent() : Results.NotFound();
        });

        api.MapGet("/trips", async (HttpContext http, TripQueryService queries, string? status, string? q, int? limit, CancellationToken ct) =>
        {
            var trips = await queries.ListTripsAsync(http.GetActor(), status, q, limit ?? 50, http.BaseUrl(), ct);
            return Results.Ok(trips);
        });

        api.MapPost("/trips", async (HttpContext http, TripWriteService writes, CreateTripRequest body, CancellationToken ct) =>
        {
            var result = await writes.CreateTripAsync(Context(http, "create_trip"), body, ct);
            return FromWrite(result);
        });

        api.MapGet("/trips/{id:guid}", async (HttpContext http, TripQueryService queries, Guid id, CancellationToken ct) =>
        {
            var trip = await queries.GetTripAsync(http.GetActor(), id, null, http.BaseUrl(), ct);
            http.Response.Headers.ETag = $"\"v{trip.Version}\"";
            return Results.Ok(trip);
        });

        api.MapPatch("/trips/{id:guid}", async (HttpContext http, TripWriteService writes, Guid id, UpdateTripRequest body, CancellationToken ct) =>
        {
            var result = await writes.UpdateTripAsync(Context(http, "update_trip"), id, body, ct);
            return FromWrite(result);
        });

        api.MapPost("/trips/{id:guid}/days", async (HttpContext http, TripWriteService writes, Guid id, AddDayRequest body, CancellationToken ct) =>
            FromWrite(await writes.AddDayAsync(Context(http, "add_day"), id, body, ct)));

        api.MapPost("/days/{dayId:guid}/stops", async (HttpContext http, TripWriteService writes, AppDbContext db, Guid dayId, AddStopRequest body, CancellationToken ct) =>
        {
            var tripId = await db.Days.Where(day => day.Id == dayId).Select(day => day.TripId).FirstOrDefaultAsync(ct);
            if (tripId == Guid.Empty)
            {
                throw new TripException("Day not found.");
            }

            body.DayId = dayId;
            return FromWrite(await writes.AddStopAsync(Context(http, "add_stop"), tripId, body, ct));
        });

        api.MapPatch("/stops/{id:guid}", async (HttpContext http, TripWriteService writes, Guid id, UpdateStopRequest body, CancellationToken ct) =>
            FromWrite(await writes.UpdateStopAsync(Context(http, "update_stop"), id, body, ct)));

        api.MapDelete("/stops/{id:guid}", async (HttpContext http, TripWriteService writes, Guid id, CancellationToken ct) =>
            FromWrite(await writes.DeleteStopAsync(Context(http, "delete_stop"), id, ct)));

        api.MapPost("/days/{dayId:guid}/stops/reorder", async (HttpContext http, TripWriteService writes, AppDbContext db, Guid dayId, ReorderStopsRequest body, CancellationToken ct) =>
        {
            var tripId = await db.Days.Where(day => day.Id == dayId).Select(day => day.TripId).FirstOrDefaultAsync(ct);
            if (tripId == Guid.Empty)
            {
                throw new TripException("Day not found.");
            }

            body.DayId = dayId;
            return FromWrite(await writes.ReorderStopsAsync(Context(http, "reorder_stops"), tripId, body, ct));
        });

        api.MapPost("/trips/{id:guid}/places", async (HttpContext http, TripWriteService writes, Guid id, AddPlaceRequest body, CancellationToken ct) =>
            FromWrite(await writes.AddPlaceAsync(Context(http, "add_place"), id, body, ct)));

        api.MapDelete("/places/{id:guid}", async (HttpContext http, TripWriteService writes, Guid id, CancellationToken ct) =>
            FromWrite(await writes.DeletePlaceAsync(Context(http, "delete_place"), id, ct)));

        api.MapPost("/trips/{id:guid}/routes", async (HttpContext http, TripWriteService writes, Guid id, AddRouteRequest body, CancellationToken ct) =>
            FromWrite(await writes.AddRouteAsync(Context(http, "add_route_option"), id, body, ct)));

        api.MapPost("/trips/{id:guid}/routes/{routeId:guid}/map-links", async (HttpContext http, TripWriteService writes, Guid id, Guid routeId, CancellationToken ct) =>
            FromWrite(await writes.BuildMapLinksAsync(Context(http, "build_map_links"), id, new BuildMapLinksRequest { RouteId = routeId, Save = true }, ct)));

        api.MapPost("/trips/{id:guid}/quotes", async (HttpContext http, TripWriteService writes, Guid id, AddQuoteRequest body, CancellationToken ct) =>
            FromWrite(await writes.AddQuoteAsync(Context(http, "add_package_quote"), id, body, ct)));

        api.MapPost("/trips/{id:guid}/links", async (HttpContext http, TripWriteService writes, Guid id, AddLinkRequest body, CancellationToken ct) =>
            FromWrite(await writes.AddLinkAsync(Context(http, "add_link"), id, body, ct)));

        api.MapPatch("/trips/{id:guid}/links/{linkId:guid}", async (HttpContext http, TripWriteService writes, Guid id, Guid linkId, UpdateLinkRequest body, CancellationToken ct) =>
        {
            body.LinkId = linkId;
            return FromWrite(await writes.UpdateLinkAsync(Context(http, "update_link"), id, body, ct));
        });

        api.MapDelete("/trips/{id:guid}/links/{linkId:guid}", async (HttpContext http, TripWriteService writes, Guid id, Guid linkId, CancellationToken ct) =>
            FromWrite(await writes.DeleteLinksAsync(Context(http, "delete_link"), id, new DeleteLinkRequest { LinkId = linkId }, ct)));

        api.MapDelete("/trips/{id:guid}/links", async (HttpContext http, TripWriteService writes, Guid id, string? entityType, Guid? entityId, bool? unattached, CancellationToken ct) =>
            FromWrite(await writes.DeleteLinksAsync(Context(http, "delete_link"), id, new DeleteLinkRequest { EntityType = entityType, EntityId = entityId, Unattached = unattached }, ct)));

        api.MapPost("/trips/{id:guid}/notes", async (HttpContext http, TripWriteService writes, Guid id, AddNoteRequest body, CancellationToken ct) =>
            FromWrite(await writes.AddNoteAsync(Context(http, "add_note"), id, body, ct)));

        api.MapPatch("/notes/{id:guid}", async (HttpContext http, TripWriteService writes, Guid id, Guid tripId, AddNoteRequest body, CancellationToken ct) =>
        {
            body.NoteId = id;
            return FromWrite(await writes.AddNoteAsync(Context(http, "add_note"), tripId, body, ct));
        });

        api.MapDelete("/notes/{id:guid}", async (HttpContext http, TripWriteService writes, Guid id, CancellationToken ct) =>
            FromWrite(await writes.DeleteNoteAsync(Context(http, "delete_note"), id, ct)));

        api.MapGet("/trips/{id:guid}/suggestions", async (HttpContext http, TripQueryService queries, Guid id, string? status, CancellationToken ct) =>
            Results.Ok(await queries.ListSuggestionsAsync(http.GetActor(), id, status, ct)));

        api.MapPost("/suggestions/{id:guid}/accept", async (HttpContext http, TripWriteService writes, Guid id, CancellationToken ct) =>
            FromWrite(await writes.ResolveSuggestionAsync(Context(http, "resolve_suggestion"), id, "accept", ct)));

        api.MapPost("/suggestions/{id:guid}/reject", async (HttpContext http, TripWriteService writes, Guid id, CancellationToken ct) =>
            FromWrite(await writes.ResolveSuggestionAsync(Context(http, "resolve_suggestion"), id, "reject", ct)));

        api.MapGet("/search", async (HttpContext http, TripQueryService queries, string q, Guid? tripId, int? limit, CancellationToken ct) =>
            Results.Ok(await queries.SearchAsync(http.GetActor(), q, tripId, limit ?? 20, http.BaseUrl(), ct)));
    }

    private static WriteContext Context(HttpContext http, string tool)
    {
        var key = http.Request.Headers.TryGetValue("Idempotency-Key", out var header) && !string.IsNullOrWhiteSpace(header)
            ? header.ToString()
            : Guid.NewGuid().ToString("N");
        long? expected = null;
        if (http.Request.Headers.TryGetValue("If-Match", out var match))
        {
            var raw = match.ToString().Trim().Trim('"');
            if (raw.StartsWith('v') && long.TryParse(raw[1..], out var version))
            {
                expected = version;
            }
        }

        return new WriteContext(http.GetActor().AsHuman(), tool, key, null, expected, new SourceInput { Agent = "You", Note = "Edited in the trip workspace." }, http.BaseUrl());
    }

    private static IResult FromWrite(WriteResult result) =>
        result.Status == "conflict"
            ? Results.Json(result, statusCode: StatusCodes.Status412PreconditionFailed)
            : Results.Ok(result);

}

public sealed class MintTokenRequest
{
    public string Name { get; set; } = "";
    public string? Scopes { get; set; }
    public int? ExpiresInDays { get; set; }
}
