using Microsoft.EntityFrameworkCore;
using TripPlanner.Domain;

namespace TripPlanner.Infrastructure.Trips;

public sealed partial class TripWriteService
{
    public Task<WriteResult> UpdateLinkAsync(WriteContext ctx, Guid tripId, UpdateLinkRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            if (request.LinkId is not Guid linkId)
            {
                throw new TripException("link_id is required.");
            }

            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var link = await db.Links.FirstOrDefaultAsync(item => item.Id == linkId && item.TripId == trip.Id, ct) ?? throw new TripException("Link not found.");
            return await MoveLinkAsync(ctx, trip, link, request.ClearAttachment ? null : Clean(request.EntityType)?.ToLowerInvariant() ?? link.EntityType, request.ClearAttachment ? null : request.EntityId ?? link.EntityId, Clean(request.Label), Clean(request.Kind)?.ToLowerInvariant(), ct, Clean(request.Url));
        }, ct);

    public Task<WriteResult> DeleteLinksAsync(WriteContext ctx, Guid tripId, DeleteLinkRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var query = db.Links.Where(link => link.TripId == trip.Id);
            if (request.LinkId is Guid linkId)
            {
                query = query.Where(link => link.Id == linkId);
            }
            else if (request.Unattached == true)
            {
                query = query.Where(link => link.EntityId == null || link.EntityType == null || link.EntityType == "trip");
            }
            else if (!string.IsNullOrWhiteSpace(request.EntityType) && request.EntityId is Guid entityId)
            {
                var entityType = request.EntityType.Trim().ToLowerInvariant();
                query = query.Where(link => link.EntityType == entityType && link.EntityId == entityId);
            }
            else
            {
                throw new TripException("Provide link_id, entity_type and entity_id, or unattached=true.");
            }

            var links = await query.ToListAsync(ct);
            if (links.Count == 0)
            {
                throw new TripException("No matching links.");
            }

            return await SoftDeleteAsync(ctx, trip, links.Select(link => (Entity: (EntityBase)link, Type: "link", Name: link.Label)).ToList(), "link", ct);
        }, ct);

    public Task<WriteResult> DeleteStopAsync(WriteContext ctx, Guid stopId, CancellationToken ct) =>
        Once(ctx, new { stopId }, async () =>
        {
            var stop = await db.Stops.FirstOrDefaultAsync(item => item.Id == stopId, ct) ?? throw new TripException("Stop not found.");
            var trip = await LoadTripAsync(stop.TripId, ct);
            var result = await SoftDeleteAsync(ctx, trip, [(stop, "stop", stop.Name)], "stop", ct);
            var remaining = await db.Stops.Where(item => item.DayId == stop.DayId && item.Id != stop.Id).OrderBy(item => item.Seq).ToListAsync(ct);
            for (var i = 0; i < remaining.Count; i++)
            {
                remaining[i].Seq = i + 1;
            }

            return result;
        }, ct);

    public Task<WriteResult> DeleteNoteAsync(WriteContext ctx, Guid noteId, CancellationToken ct) =>
        Once(ctx, new { noteId }, async () =>
        {
            var note = await db.Notes.FirstOrDefaultAsync(item => item.Id == noteId, ct) ?? throw new TripException("Note not found.");
            var trip = await LoadTripAsync(note.TripId, ct);
            return await SoftDeleteAsync(ctx, trip, [(note, "note", note.Title)], "note", ct);
        }, ct);

    public Task<WriteResult> DeletePlaceAsync(WriteContext ctx, Guid placeId, CancellationToken ct) =>
        Once(ctx, new { placeId }, async () =>
        {
            var place = await db.Places.FirstOrDefaultAsync(item => item.Id == placeId, ct) ?? throw new TripException("Place not found.");
            var trip = await LoadTripAsync(place.TripId, ct);
            return await SoftDeleteAsync(ctx, trip, [(place, "place", place.Name)], "place", ct);
        }, ct);

    public Task<WriteResult> ReorderStopsAsync(WriteContext ctx, Guid tripId, ReorderStopsRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            if (request.StopIds is not { Count: > 0 })
            {
                throw new TripException("stop_ids is required.");
            }

            var trip = await LoadTripAsync(tripId, ct);
            var day = await FindDayAsync(trip.Id, request.DayId, request.DayNumber, ct);
            var stops = await db.Stops.Where(stop => stop.DayId == day.Id).ToListAsync(ct);
            var ordered = new List<Stop>();
            foreach (var id in request.StopIds)
            {
                var stop = stops.FirstOrDefault(item => item.Id == id);
                if (stop is not null && !ordered.Contains(stop))
                {
                    ordered.Add(stop);
                }
            }

            foreach (var rest in stops.OrderBy(item => item.Seq).ThenBy(item => item.Name))
            {
                if (!ordered.Contains(rest))
                {
                    ordered.Add(rest);
                }
            }

            for (var i = 0; i < ordered.Count; i++)
            {
                ordered[i].Seq = i + 1;
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            trip.Version++;
            trip.UpdatedAt = now;
            AddLog(trip.Id, "day", day.Id, "reorder", ctx, source.Id, "stops", null, string.Join(',', ordered.Select(item => item.Id)), trip.Version, now);
            return new WriteResult
            {
                Status = "applied",
                EntityType = "day",
                EntityId = day.Id,
                Version = day.Version,
                TripVersion = trip.Version,
                TripId = trip.Id,
                AppliedFields = ["stops"],
                WebUrl = Web(ctx, trip.Id, "#itinerary"),
                Summary = $"Reordered {ordered.Count} stops on day {day.DayNumber}."
            };
        }, ct);

    private async Task<WriteResult> MoveLinkAsync(WriteContext ctx, Trip trip, Link link, string? entityType, Guid? entityId, string? label, string? kind, CancellationToken ct, string? url = null)
    {
        var now = DateTimeOffset.UtcNow;
        var source = AddSource(ctx, now);
        var applied = new List<string>();
        if (entityType != link.EntityType || entityId != link.EntityId)
        {
            link.EntityType = entityType;
            link.EntityId = entityId;
            applied.Add("attachment");
        }

        if (label is not null && label != link.Label)
        {
            link.Label = label;
            applied.Add("label");
        }

        if (kind is not null && kind != link.Kind)
        {
            link.Kind = kind;
            applied.Add("kind");
        }

        if (url is not null && url != link.Url)
        {
            link.Url = url;
            applied.Add("url");
        }

        if (applied.Count == 0)
        {
            return new WriteResult
            {
                Status = "applied",
                EntityType = "link",
                EntityId = link.Id,
                Version = link.Version,
                TripVersion = trip.Version,
                TripId = trip.Id,
                Summary = "No changes.",
                WebUrl = Web(ctx, trip.Id, "#itinerary")
            };
        }

        link.Version++;
        link.UpdatedAt = now;
        link.UpdatedByActorId = ctx.Actor.Id;
        link.UpdatedByName = ctx.Actor.Name;
        link.SourceId = source.Id;
        trip.Version++;
        trip.UpdatedAt = now;
        AddLog(trip.Id, "link", link.Id, "update", ctx, source.Id, string.Join(',', applied), null, link.Url, link.Version, now);
        return new WriteResult
        {
            Status = "applied",
            EntityType = "link",
            EntityId = link.Id,
            Version = link.Version,
            TripVersion = trip.Version,
            TripId = trip.Id,
            AppliedFields = applied,
            WebUrl = Web(ctx, trip.Id, "#itinerary"),
            Summary = $"Updated link \"{link.Label}\"."
        };
    }

    private Task<WriteResult> SoftDeleteAsync(WriteContext ctx, Trip trip, IReadOnlyList<(EntityBase Entity, string Type, string Name)> rows, string entityType, CancellationToken ct)
    {
        _ = ct;
        var now = DateTimeOffset.UtcNow;
        var source = AddSource(ctx, now);
        foreach (var row in rows)
        {
            row.Entity.DeletedAt = now;
            row.Entity.UpdatedAt = now;
            row.Entity.UpdatedByActorId = ctx.Actor.Id;
            row.Entity.UpdatedByName = ctx.Actor.Name;
            row.Entity.SourceId = source.Id;
            row.Entity.Version++;
            AddLog(trip.Id, row.Type, row.Entity.Id, "delete", ctx, source.Id, "deletedAt", null, row.Name, row.Entity.Version, now);
        }

        trip.Version++;
        trip.UpdatedAt = now;
        var first = rows[0];
        return Task.FromResult(new WriteResult
        {
            Status = "applied",
            EntityType = entityType,
            EntityId = first.Entity.Id,
            Version = first.Entity.Version,
            TripVersion = trip.Version,
            TripId = trip.Id,
            AppliedFields = ["deletedAt"],
            WebUrl = Web(ctx, trip.Id, "#itinerary"),
            Summary = rows.Count == 1 ? $"Removed {first.Type} \"{first.Name}\"." : $"Removed {rows.Count} {entityType}s."
        });
    }

    private static void PlaceStop(List<Stop> siblings, Stop stop, int position)
    {
        var ordered = siblings.Where(item => item.Id != stop.Id).OrderBy(item => item.Seq).ThenBy(item => item.Name, StringComparer.Ordinal).ToList();
        var index = Math.Clamp(position, 1, ordered.Count + 1) - 1;
        ordered.Insert(index, stop);
        for (var i = 0; i < ordered.Count; i++)
        {
            ordered[i].Seq = i + 1;
        }
    }
}
