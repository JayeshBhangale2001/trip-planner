using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TripPlanner.Domain;
using TripPlanner.Infrastructure.Data;

namespace TripPlanner.Infrastructure.Trips;

public sealed class TripQueryService(AppDbContext db)
{
    public async Task<IReadOnlyList<TripListItem>> ListTripsAsync(ActorPrincipal actor, string? status, string? query, int limit, string? publicBaseUrl, CancellationToken ct)
    {
        RequireRead(actor);
        limit = Math.Clamp(limit, 1, 100);
        var trips = db.Trips.AsQueryable();
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("any", StringComparison.OrdinalIgnoreCase))
        {
            var normalized = status.Trim().ToLowerInvariant();
            trips = trips.Where(trip => trip.Status == normalized);
        }

        if (!string.IsNullOrWhiteSpace(query))
        {
            var needle = query.Trim().ToLowerInvariant();
            trips = trips.Where(trip => trip.Title.ToLower().Contains(needle) || (trip.Summary != null && trip.Summary.ToLower().Contains(needle)));
        }

        var rows = await trips.OrderByDescending(trip => trip.UpdatedAt).Take(limit).ToListAsync(ct);
        var ids = rows.Select(trip => trip.Id).ToList();
        var pending = await db.Suggestions
            .Where(suggestion => ids.Contains(suggestion.TripId) && suggestion.Status == "pending")
            .GroupBy(suggestion => suggestion.TripId)
            .Select(group => new { group.Key, Count = group.Count() })
            .ToDictionaryAsync(item => item.Key, item => item.Count, ct);

        return rows.Select(trip => new TripListItem(
            trip.Id,
            trip.Title,
            trip.Status,
            trip.StartDate,
            trip.EndDate,
            trip.Nights,
            trip.GroupSizeAdults,
            trip.TravelStyle,
            trip.Version,
            trip.UpdatedAt,
            pending.GetValueOrDefault(trip.Id),
            Url(publicBaseUrl, trip.Id))).ToList();
    }

    public async Task<TripDetail> GetTripAsync(ActorPrincipal actor, Guid tripId, DateTimeOffset? changesSince, string? publicBaseUrl, CancellationToken ct)
    {
        RequireRead(actor);
        var trip = await db.Trips.AsNoTracking().FirstOrDefaultAsync(item => item.Id == tripId, ct) ?? throw new TripException("Trip not found.");
        var days = await db.Days.AsNoTracking().Where(day => day.TripId == tripId).OrderBy(day => day.DayNumber).ToListAsync(ct);
        var dayIds = days.Select(day => day.Id).ToList();
        var stops = dayIds.Count == 0
            ? []
            : await db.Stops.AsNoTracking().Where(stop => dayIds.Contains(stop.DayId)).OrderBy(stop => stop.Seq).ToListAsync(ct);
        var places = await db.Places.AsNoTracking().Where(place => place.TripId == tripId).OrderBy(place => place.Name).ToListAsync(ct);
        var routes = await db.RouteOptions.AsNoTracking().Where(route => route.TripId == tripId).OrderByDescending(route => route.IsPrimary).ThenBy(route => route.Code).ToListAsync(ct);
        var quotes = await db.PackageQuotes.AsNoTracking().Where(quote => quote.TripId == tripId).OrderBy(quote => quote.PricePerPerson).ToListAsync(ct);
        var links = await db.Links.AsNoTracking().Where(link => link.TripId == tripId).OrderBy(link => link.Part).ThenBy(link => link.Label).ToListAsync(ct);
        var notes = (await db.Notes.AsNoTracking().Where(note => note.TripId == tripId).ToListAsync(ct))
            .OrderByDescending(note => note.Pinned)
            .ThenByDescending(note => note.UpdatedAt)
            .ToList();
        var suggestions = (await db.Suggestions.AsNoTracking().Where(suggestion => suggestion.TripId == tripId && suggestion.Status == "pending").ToListAsync(ct))
            .OrderByDescending(suggestion => suggestion.CreatedAt)
            .ToList();
        _ = changesSince;

        return new TripDetail(
            trip.Id,
            trip.Title,
            trip.Summary,
            trip.Status,
            trip.StartDate,
            trip.EndDate,
            trip.Nights,
            trip.OriginCity,
            trip.HomeCity,
            trip.GroupSizeAdults,
            trip.GroupSizeChildren,
            trip.TravelStyle,
            trip.Currency,
            trip.Timezone,
            TripJson.ReadList(trip.TagsJson),
            trip.Version,
            Meta(trip.FieldMetaJson),
            UserOwned(trip.FieldMetaJson),
            days.Select(day => new DayDto(
                day.Id, day.DayNumber, day.Date, day.Title, day.FromPlace, day.ToPlace, day.DriveKmEst, day.DriveHrsEst, day.OvernightCity, day.Summary, day.Notes, day.Version, UserOwned(day.FieldMetaJson),
                stops.Where(stop => stop.DayId == day.Id).Select(stop => new StopDto(stop.Id, stop.DayId, stop.Seq, stop.Name, stop.PlaceQuery, stop.Category, stop.PlannedTime, stop.DurationMin, stop.Notes, stop.Status, stop.Version, UserOwned(stop.FieldMetaJson))).ToList()
            )).ToList(),
            places.Select(place => new PlaceDto(place.Id, place.Name, place.Region, place.Kind, place.Notes, place.Lat, place.Lng, place.Version, UserOwned(place.FieldMetaJson))).ToList(),
            routes.Select(route => new RouteDto(route.Id, route.Code, route.Name, route.IsPrimary, route.Mode, route.Summary, route.Difficulty, route.BestTime, route.Vehicle, route.Nights, TripJson.ReadList(route.PointsJson), route.Notes, route.Version, UserOwned(route.FieldMetaJson))).ToList(),
            quotes.Select(quote => new QuoteDto(quote.Id, quote.OperatorName, quote.OperatorPhone, quote.OperatorWebsite, quote.PackageName, quote.Nights, quote.PaxQuoted, quote.PricePerPerson, quote.PriceTotal, quote.Currency, quote.TaxIncluded, quote.GstPct, quote.Vehicle, quote.HotelCategory, quote.MealPlan, TripJson.ReadList(quote.InclusionsJson), TripJson.ReadList(quote.ExclusionsJson), quote.Status, quote.Notes, quote.Url, quote.Version, UserOwned(quote.FieldMetaJson))).ToList(),
            links.Select(link => new LinkDto(link.Id, link.EntityType, link.EntityId, link.Kind, link.Label, link.Url, link.Part, link.PartCount, link.Origin)).ToList(),
            notes.Select(note => new NoteDto(note.Id, note.Title, note.BodyMd, note.Kind, note.Pinned, note.EntityType, note.EntityId, note.Version, UserOwned(note.FieldMetaJson), note.UpdatedAt)).ToList(),
            suggestions.Select(suggestion => new SuggestionDto(suggestion.Id, suggestion.EntityType, suggestion.EntityId, suggestion.FieldPath, Unwrap(suggestion.CurrentValueJson), Unwrap(suggestion.ProposedValueJson), suggestion.ActorName, suggestion.Reason, suggestion.Status, suggestion.CreatedAt)).ToList(),
            trip.UpdatedAt,
            Url(publicBaseUrl, trip.Id));
    }

    public async Task<IReadOnlyList<SuggestionDto>> ListSuggestionsAsync(ActorPrincipal actor, Guid? tripId, string? status, CancellationToken ct)
    {
        RequireRead(actor);
        var query = db.Suggestions.AsNoTracking().AsQueryable();
        if (tripId is Guid id)
        {
            query = query.Where(suggestion => suggestion.TripId == id);
        }

        var normalized = string.IsNullOrWhiteSpace(status) ? "pending" : status.Trim().ToLowerInvariant();
        if (!normalized.Equals("any", StringComparison.OrdinalIgnoreCase))
        {
            query = query.Where(suggestion => suggestion.Status == normalized);
        }

        var rows = await query.OrderByDescending(suggestion => suggestion.CreatedAt).Take(100).ToListAsync(ct);
        return rows.Select(suggestion => new SuggestionDto(suggestion.Id, suggestion.EntityType, suggestion.EntityId, suggestion.FieldPath, Unwrap(suggestion.CurrentValueJson), Unwrap(suggestion.ProposedValueJson), suggestion.ActorName, suggestion.Reason, suggestion.Status, suggestion.CreatedAt)).ToList();
    }

    public async Task<IReadOnlyList<SearchHit>> SearchAsync(ActorPrincipal actor, string query, Guid? tripId, int limit, string? publicBaseUrl, CancellationToken ct)
    {
        RequireRead(actor);
        var needle = query.Trim().ToLowerInvariant();
        if (needle.Length == 0)
        {
            throw new TripException("query is required.");
        }

        limit = Math.Clamp(limit, 1, 50);
        var hits = new List<SearchHit>();

        var trips = db.Trips.AsNoTracking().Where(trip => trip.Title.ToLower().Contains(needle) || (trip.Summary != null && trip.Summary.ToLower().Contains(needle)));
        var days = db.Days.AsNoTracking().Where(day => day.Title.ToLower().Contains(needle) || (day.Summary != null && day.Summary.ToLower().Contains(needle)));
        var stops = db.Stops.AsNoTracking().Where(stop => stop.Name.ToLower().Contains(needle) || (stop.Notes != null && stop.Notes.ToLower().Contains(needle)));
        var places = db.Places.AsNoTracking().Where(place => place.Name.ToLower().Contains(needle) || (place.Notes != null && place.Notes.ToLower().Contains(needle)));
        var routes = db.RouteOptions.AsNoTracking().Where(route => route.Name.ToLower().Contains(needle) || (route.Summary != null && route.Summary.ToLower().Contains(needle)));
        var quotes = db.PackageQuotes.AsNoTracking().Where(quote => quote.OperatorName.ToLower().Contains(needle) || quote.PackageName.ToLower().Contains(needle));
        var notes = db.Notes.AsNoTracking().Where(note => note.Title.ToLower().Contains(needle) || note.BodyMd.ToLower().Contains(needle));

        if (tripId is Guid id)
        {
            trips = trips.Where(trip => trip.Id == id);
            days = days.Where(day => day.TripId == id);
            stops = stops.Where(stop => stop.TripId == id);
            places = places.Where(place => place.TripId == id);
            routes = routes.Where(route => route.TripId == id);
            quotes = quotes.Where(quote => quote.TripId == id);
            notes = notes.Where(note => note.TripId == id);
        }

        hits.AddRange((await trips.Take(limit).ToListAsync(ct)).Select(trip => new SearchHit("trip", trip.Id, trip.Id, trip.Title, trip.Summary, Url(publicBaseUrl, trip.Id))));
        hits.AddRange((await days.Take(limit).ToListAsync(ct)).Select(day => new SearchHit("day", day.Id, day.TripId, day.Title, day.Summary, Url(publicBaseUrl, day.TripId, "#itinerary"))));
        hits.AddRange((await stops.Take(limit).ToListAsync(ct)).Select(stop => new SearchHit("stop", stop.Id, stop.TripId, stop.Name, stop.Notes, Url(publicBaseUrl, stop.TripId, "#itinerary"))));
        hits.AddRange((await places.Take(limit).ToListAsync(ct)).Select(place => new SearchHit("place", place.Id, place.TripId, place.Name, place.Notes, Url(publicBaseUrl, place.TripId))));
        hits.AddRange((await routes.Take(limit).ToListAsync(ct)).Select(route => new SearchHit("route", route.Id, route.TripId, route.Name, route.Summary, Url(publicBaseUrl, route.TripId, "#routes"))));
        hits.AddRange((await quotes.Take(limit).ToListAsync(ct)).Select(quote => new SearchHit("quote", quote.Id, quote.TripId, quote.OperatorName, quote.PackageName, Url(publicBaseUrl, quote.TripId, "#packages"))));
        hits.AddRange((await notes.Take(limit).ToListAsync(ct)).Select(note => new SearchHit("note", note.Id, note.TripId, note.Title, note.BodyMd, Url(publicBaseUrl, note.TripId, "#notes"))));
        return hits.Take(limit).ToList();
    }

    public async Task<IReadOnlyList<ChangeDto>> ChangesAsync(ActorPrincipal actor, Guid tripId, DateTimeOffset? since, CancellationToken ct)
    {
        RequireRead(actor);
        var query = db.ChangeLogs.AsNoTracking().Where(log => log.TripId == tripId);
        if (since is DateTimeOffset after)
        {
            query = query.Where(log => log.At > after);
        }

        var rows = await query.OrderByDescending(log => log.At).Take(100).ToListAsync(ct);
        return rows.Select(log => new ChangeDto(log.Id, log.EntityType, log.EntityId, log.Op, log.ActorName, log.ChangedFields, log.EntityVersion, log.At)).ToList();
    }

    private static void RequireRead(ActorPrincipal actor)
    {
        if (!actor.HasScope("trips:read") && !actor.HasScope("trips:write"))
        {
            throw new TripException("This token does not have trips:read.");
        }
    }

    private static IReadOnlyDictionary<string, FieldOwnershipDto> Meta(string json)
    {
        var document = FieldMetaDocument.Parse(json);
        var meta = new Dictionary<string, FieldOwnershipDto>(StringComparer.OrdinalIgnoreCase);
        foreach (var pair in document.Fields)
        {
            meta[pair.Key] = new FieldOwnershipDto(pair.Value.Owner, pair.Value.Actor, pair.Value.At);
        }

        return meta;
    }

    private static IReadOnlyList<string> UserOwned(string json) => FieldMetaDocument.Parse(json).UserOwnedFields();

    private static string? Unwrap(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return null;
        }

        try
        {
            return JsonSerializer.Deserialize<string>(json, TripJson.Options);
        }
        catch (JsonException)
        {
            return json;
        }
    }

    private static string Url(string? publicBaseUrl, Guid tripId, string? hash = null)
    {
        var path = $"/trips/{tripId}{hash}";
        return string.IsNullOrWhiteSpace(publicBaseUrl) ? path : publicBaseUrl.TrimEnd('/') + path;
    }
}
