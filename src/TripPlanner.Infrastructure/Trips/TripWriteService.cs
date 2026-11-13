using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TripPlanner.Domain;
using TripPlanner.Infrastructure.Data;

namespace TripPlanner.Infrastructure.Trips;

public sealed partial class TripWriteService(AppDbContext db, ITripChangeNotifier notifier)
{
    private static readonly HashSet<string> TripStatuses = new(StringComparer.OrdinalIgnoreCase)
    {
        "idea", "planning", "booked", "ongoing", "done", "archived"
    };

    private static readonly HashSet<string> TravelStyles = new(StringComparer.OrdinalIgnoreCase)
    {
        "package", "diy", "mixed"
    };

    private static readonly HashSet<string> StopStatuses = new(StringComparer.OrdinalIgnoreCase)
    {
        "planned", "done", "skipped"
    };

    private static readonly Dictionary<string, string> PropertyAliases = new(StringComparer.OrdinalIgnoreCase)
    {
        ["tags"] = nameof(Trip.TagsJson),
        ["points"] = nameof(RouteOption.PointsJson),
        ["inclusions"] = nameof(PackageQuote.InclusionsJson),
        ["exclusions"] = nameof(PackageQuote.ExclusionsJson)
    };

    public Task<WriteResult> CreateTripAsync(WriteContext ctx, CreateTripRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var title = Required(request.Title, "title");
            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var trip = NewTrip(ctx, now, source.Id);
            var draft = new Draft("{}", ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("title", null, title, value => trip.Title = value);
            ApplyTripFields(draft, trip, request.Summary, request.StartDate, request.EndDate, request.Nights, request.OriginCity, request.HomeCity, request.GroupSizeAdults, request.GroupSizeChildren, request.TravelStyle, request.Currency, request.Status, request.Tags);
            db.Trips.Add(trip);
            return await CompleteAsync(ctx, draft, trip, trip, "trip", "create", source, now, $"Created trip \"{trip.Title}\".", null, ct);
        }, ct);

    public Task<WriteResult> UpdateTripAsync(WriteContext ctx, Guid tripId, UpdateTripRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var draft = new Draft(trip.FieldMetaJson, ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("title", trip.Title, Clean(request.Title), value => trip.Title = value);
            ApplyTripFields(draft, trip, request.Summary, request.StartDate, request.EndDate, request.Nights, request.OriginCity, request.HomeCity, request.GroupSizeAdults, request.GroupSizeChildren, request.TravelStyle, request.Currency, request.Status, request.Tags);
            trip.SourceId = source.Id;
            return await CompleteAsync(ctx, draft, trip, trip, "trip", "update", source, now, $"Updated trip \"{trip.Title}\".", null, ct);
        }, ct);

    public Task<WriteResult> AddDayAsync(WriteContext ctx, Guid tripId, AddDayRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            if (request.DayNumber is null or < 1)
            {
                throw new TripException("day_number must be 1 or greater.");
            }

            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var day = await db.Days.FirstOrDefaultAsync(item => item.TripId == trip.Id && item.DayNumber == request.DayNumber, ct);
            var created = day is null;
            day ??= new Day
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                DayNumber = request.DayNumber.Value,
                CreatedAt = now,
                CreatedByActorId = ctx.Actor.Id,
                CreatedByName = ctx.Actor.Name,
                Title = $"Day {request.DayNumber}"
            };
            if (created)
            {
                db.Days.Add(day);
            }

            var draft = new Draft(day.FieldMetaJson, ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("title", created ? null : day.Title, Clean(request.Title), value => day.Title = value);
            draft.Set("date", created ? null : Format(day.Date), NormalizeDate(request.Date), value => day.Date = ParseDate(value, "date"));
            draft.Set("fromPlace", created ? null : day.FromPlace, Clean(request.FromPlace), value => day.FromPlace = value);
            draft.Set("toPlace", created ? null : day.ToPlace, Clean(request.ToPlace), value => day.ToPlace = value);
            draft.SetDecimal("driveKmEst", created ? null : day.DriveKmEst, request.DriveKmEst, value => day.DriveKmEst = value);
            draft.SetDecimal("driveHrsEst", created ? null : day.DriveHrsEst, request.DriveHrsEst, value => day.DriveHrsEst = value);
            draft.Set("overnightCity", created ? null : day.OvernightCity, Clean(request.OvernightCity), value => day.OvernightCity = value);
            draft.Set("summary", created ? null : day.Summary, Clean(request.Summary), value => day.Summary = value);
            draft.Set("notes", created ? null : day.Notes, request.Notes is null ? null : request.Notes.Trim(), value => day.Notes = value);
            if (created && string.IsNullOrWhiteSpace(day.Title))
            {
                day.Title = $"Day {day.DayNumber}";
            }

            day.SourceId = source.Id;
            return await CompleteAsync(ctx, draft, trip, day, "day", created ? "create" : "update", source, now, $"{(created ? "Added" : "Updated")} day {day.DayNumber}.", "#itinerary", ct);
        }, ct);

    public Task<WriteResult> AddStopAsync(WriteContext ctx, Guid tripId, AddStopRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var name = Required(request.Name, "name");
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var day = await FindDayAsync(trip.Id, request.DayId, request.DayNumber, ct);
            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var normalized = NormalizeName(name);
            var existing = await db.Stops.Where(stop => stop.DayId == day.Id).ToListAsync(ct);
            var stop = existing.FirstOrDefault(item => NormalizeName(item.Name) == normalized);
            var created = stop is null;
            stop ??= new Stop
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                DayId = day.Id,
                CreatedAt = now,
                CreatedByActorId = ctx.Actor.Id,
                CreatedByName = ctx.Actor.Name,
                Seq = existing.Count + 1,
                Name = name,
                Category = "sight",
                Status = "planned"
            };
            if (created)
            {
                db.Stops.Add(stop);
            }

            var draft = new Draft(stop.FieldMetaJson, ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("name", created ? null : stop.Name, name, value => stop.Name = value);
            draft.Set("placeQuery", created ? null : stop.PlaceQuery, Clean(request.PlaceQuery), value => stop.PlaceQuery = value);
            draft.Set("category", created ? null : stop.Category, Clean(request.Category)?.ToLowerInvariant(), value => stop.Category = value);
            draft.Set("plannedTime", created ? null : stop.PlannedTime, Clean(request.PlannedTime), value => stop.PlannedTime = value);
            draft.SetInt("durationMin", created ? null : stop.DurationMin, request.DurationMin, value => stop.DurationMin = value);
            draft.Set("notes", created ? null : stop.Notes, Clean(request.Notes), value => stop.Notes = value);
            if (created || request.Position is not null)
            {
                PlaceStop(existing, stop, request.Position ?? existing.Count + 1);
            }

            stop.SourceId = source.Id;
            return await CompleteAsync(ctx, draft, trip, stop, "stop", created ? "create" : "update", source, now, $"{(created ? "Added" : "Updated")} stop \"{stop.Name}\" on day {day.DayNumber}.", "#itinerary", ct);
        }, ct);

    public Task<WriteResult> UpdateStopAsync(WriteContext ctx, Guid stopId, UpdateStopRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var stop = await db.Stops.FirstOrDefaultAsync(item => item.Id == stopId, ct) ?? throw new TripException("Stop not found.");
            var trip = await LoadTripAsync(stop.TripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var draft = new Draft(stop.FieldMetaJson, ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("name", stop.Name, Clean(request.Name), value => stop.Name = value);
            draft.Set("placeQuery", stop.PlaceQuery, Clean(request.PlaceQuery), value => stop.PlaceQuery = value);
            draft.Set("category", stop.Category, Clean(request.Category)?.ToLowerInvariant(), value => stop.Category = value);
            draft.Set("plannedTime", stop.PlannedTime, Clean(request.PlannedTime), value => stop.PlannedTime = value);
            draft.SetInt("durationMin", stop.DurationMin, request.DurationMin, value => stop.DurationMin = value);
            draft.Set("notes", stop.Notes, Clean(request.Notes), value => stop.Notes = value);
            if (request.Status is not null)
            {
                var status = request.Status.Trim().ToLowerInvariant();
                if (!StopStatuses.Contains(status))
                {
                    throw new TripException("status must be planned, done, or skipped.");
                }

                draft.Set("status", stop.Status, status, value => stop.Status = value);
            }

            if (request.Position is int position)
            {
                var siblings = await db.Stops.Where(item => item.DayId == stop.DayId).ToListAsync(ct);
                PlaceStop(siblings, stop, position);
            }

            stop.SourceId = source.Id;
            return await CompleteAsync(ctx, draft, trip, stop, "stop", "update", source, now, $"Updated stop \"{stop.Name}\".", "#itinerary", ct);
        }, ct);

    public Task<WriteResult> AddPlaceAsync(WriteContext ctx, Guid tripId, AddPlaceRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var name = Required(request.Name, "name");
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var normalized = NormalizeName(name);
            var existing = await db.Places.Where(place => place.TripId == trip.Id).ToListAsync(ct);
            var place = existing.FirstOrDefault(item => NormalizeName(item.Name) == normalized);
            var created = place is null;
            place ??= new Place
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                Name = name,
                CreatedAt = now,
                CreatedByActorId = ctx.Actor.Id,
                CreatedByName = ctx.Actor.Name
            };
            if (created)
            {
                db.Places.Add(place);
            }

            var draft = new Draft(place.FieldMetaJson, ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("name", created ? null : place.Name, name, value => place.Name = value);
            draft.Set("region", created ? null : place.Region, Clean(request.Region), value => place.Region = value);
            draft.Set("kind", created ? null : place.Kind, Clean(request.Kind), value => place.Kind = value);
            draft.Set("notes", created ? null : place.Notes, Clean(request.Notes), value => place.Notes = value);
            draft.SetDouble("lat", created ? null : place.Lat, request.Lat, value => place.Lat = value);
            draft.SetDouble("lng", created ? null : place.Lng, request.Lng, value => place.Lng = value);
            place.SourceId = source.Id;
            return await CompleteAsync(ctx, draft, trip, place, "place", created ? "create" : "update", source, now, $"{(created ? "Added" : "Updated")} place \"{place.Name}\".", "#overview", ct);
        }, ct);

    public Task<WriteResult> AddRouteAsync(WriteContext ctx, Guid tripId, AddRouteRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var name = Required(request.Name, "name");
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var code = Clean(request.Code)?.ToUpperInvariant();
            var routes = await db.RouteOptions.Where(route => route.TripId == trip.Id).ToListAsync(ct);
            var route = code is null
                ? routes.FirstOrDefault(item => NormalizeName(item.Name) == NormalizeName(name))
                : routes.FirstOrDefault(item => string.Equals(item.Code, code, StringComparison.OrdinalIgnoreCase));
            var created = route is null;
            route ??= new RouteOption
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                Code = code ?? "",
                Name = name,
                Mode = "driving",
                CreatedAt = now,
                CreatedByActorId = ctx.Actor.Id,
                CreatedByName = ctx.Actor.Name
            };
            if (created)
            {
                db.RouteOptions.Add(route);
            }

            var draft = new Draft(route.FieldMetaJson, ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("code", created ? null : route.Code, code, value => route.Code = value);
            draft.Set("name", created ? null : route.Name, name, value => route.Name = value);
            draft.Set("summary", created ? null : route.Summary, Clean(request.Summary), value => route.Summary = value);
            draft.Set("difficulty", created ? null : route.Difficulty, Clean(request.Difficulty), value => route.Difficulty = value);
            draft.Set("bestTime", created ? null : route.BestTime, Clean(request.BestTime), value => route.BestTime = value);
            draft.Set("vehicle", created ? null : route.Vehicle, Clean(request.Vehicle), value => route.Vehicle = value);
            draft.Set("notes", created ? null : route.Notes, Clean(request.Notes), value => route.Notes = value);
            draft.Set("mode", created ? null : route.Mode, Clean(request.Mode)?.ToLowerInvariant(), value => route.Mode = value);
            draft.SetInt("nights", created ? null : route.Nights, request.Nights, value => route.Nights = value);
            if (request.IsPrimary is bool primary)
            {
                draft.Set("isPrimary", created ? null : route.IsPrimary.ToString(), primary.ToString(), value => route.IsPrimary = bool.Parse(value));
            }

            if (request.Points is not null)
            {
                draft.Set("points", created ? null : route.PointsJson, TripJson.WriteList(request.Points), value => route.PointsJson = value);
            }

            if (route.IsPrimary)
            {
                foreach (var other in routes.Where(item => item.Id != route.Id && item.IsPrimary))
                {
                    other.IsPrimary = false;
                }
            }

            route.SourceId = source.Id;
            var parts = request.Points is { Count: >= 2 }
                ? MapLinkBuilder.Build(request.Points, 10, route.Mode)
                : null;
            return await CompleteAsync(ctx, draft, trip, route, "route", created ? "create" : "update", source, now, $"{(created ? "Added" : "Updated")} route {route.Code} {route.Name}.", "#routes", ct, parts);
        }, ct);

    public Task<WriteResult> AddQuoteAsync(WriteContext ctx, Guid tripId, AddQuoteRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var operatorName = Required(request.OperatorName, "operator_name");
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var packageName = Clean(request.PackageName) ?? operatorName;
            var quotes = await db.PackageQuotes.Where(quote => quote.TripId == trip.Id).ToListAsync(ct);
            var quote = quotes.FirstOrDefault(item =>
                NormalizeName(item.OperatorName) == NormalizeName(operatorName) &&
                NormalizeName(item.PackageName) == NormalizeName(packageName));
            var created = quote is null;
            quote ??= new PackageQuote
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                OperatorName = operatorName,
                PackageName = packageName,
                Currency = "INR",
                Status = "received",
                CreatedAt = now,
                CreatedByActorId = ctx.Actor.Id,
                CreatedByName = ctx.Actor.Name
            };
            if (created)
            {
                db.PackageQuotes.Add(quote);
            }

            var draft = new Draft(quote.FieldMetaJson, ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("operatorName", created ? null : quote.OperatorName, operatorName, value => quote.OperatorName = value);
            draft.Set("packageName", created ? null : quote.PackageName, packageName, value => quote.PackageName = value);
            draft.Set("operatorPhone", created ? null : quote.OperatorPhone, Clean(request.OperatorPhone), value => quote.OperatorPhone = value);
            draft.Set("operatorWebsite", created ? null : quote.OperatorWebsite, Clean(request.OperatorWebsite), value => quote.OperatorWebsite = value);
            draft.Set("vehicle", created ? null : quote.Vehicle, Clean(request.Vehicle), value => quote.Vehicle = value);
            draft.Set("hotelCategory", created ? null : quote.HotelCategory, Clean(request.HotelCategory), value => quote.HotelCategory = value);
            draft.Set("mealPlan", created ? null : quote.MealPlan, Clean(request.MealPlan), value => quote.MealPlan = value);
            draft.Set("notes", created ? null : quote.Notes, Clean(request.Notes), value => quote.Notes = value);
            draft.Set("url", created ? null : quote.Url, Clean(request.Url), value => quote.Url = value);
            draft.Set("currency", created ? null : quote.Currency, Clean(request.Currency)?.ToUpperInvariant(), value => quote.Currency = value);
            draft.SetInt("nights", created ? null : quote.Nights, request.Nights, value => quote.Nights = value);
            draft.SetInt("paxQuoted", created ? null : quote.PaxQuoted, request.PaxQuoted, value => quote.PaxQuoted = value);
            draft.SetDecimal("pricePerPerson", created ? null : quote.PricePerPerson, request.PricePerPerson, value => quote.PricePerPerson = value);
            draft.SetDecimal("priceTotal", created ? null : quote.PriceTotal, request.PriceTotal, value => quote.PriceTotal = value);
            draft.SetDecimal("gstPct", created ? null : quote.GstPct, request.GstPct, value => quote.GstPct = value);
            if (request.TaxIncluded is bool taxIncluded)
            {
                draft.Set("taxIncluded", created ? null : quote.TaxIncluded?.ToString(), taxIncluded.ToString(), value => quote.TaxIncluded = bool.Parse(value));
            }

            if (request.Status is not null)
            {
                draft.Set("status", created ? null : quote.Status, request.Status.Trim().ToLowerInvariant(), value => quote.Status = value);
            }

            if (request.Inclusions is not null)
            {
                draft.Set("inclusions", created ? null : quote.InclusionsJson, TripJson.WriteList(request.Inclusions), value => quote.InclusionsJson = value);
            }

            if (request.Exclusions is not null)
            {
                draft.Set("exclusions", created ? null : quote.ExclusionsJson, TripJson.WriteList(request.Exclusions), value => quote.ExclusionsJson = value);
            }

            quote.SourceId = source.Id;
            var warnings = await QuoteWarningsAsync(trip.Id, request.Exclusions, ct);
            return await CompleteAsync(ctx, draft, trip, quote, "quote", created ? "create" : "update", source, now, $"{(created ? "Saved" : "Updated")} quote from {quote.OperatorName}.", "#packages", ct, warnings: warnings);
        }, ct);

    public Task<WriteResult> AddLinkAsync(WriteContext ctx, Guid tripId, AddLinkRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var url = Required(request.Url, "url");
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var entityType = Clean(request.EntityType)?.ToLowerInvariant();
            var sameTarget = await db.Links.FirstOrDefaultAsync(link =>
                link.TripId == trip.Id && link.Url == url && link.EntityType == entityType && link.EntityId == request.EntityId, ct);
            if (sameTarget is not null)
            {
                if (request.Reattach == true)
                {
                    return await MoveLinkAsync(ctx, trip, sameTarget, entityType, request.EntityId, Clean(request.Label), Clean(request.Kind)?.ToLowerInvariant(), ct);
                }

                return new WriteResult
                {
                    Status = "applied",
                    EntityType = "link",
                    EntityId = sameTarget.Id,
                    Version = sameTarget.Version,
                    TripVersion = trip.Version,
                    TripId = trip.Id,
                    WebUrl = Web(ctx, trip.Id, "#itinerary"),
                    Summary = "Link already saved on this item."
                };
            }

            if (request.Reattach == true)
            {
                var previous = await db.Links.FirstOrDefaultAsync(link => link.TripId == trip.Id && link.Url == url, ct);
                if (previous is not null)
                {
                    return await MoveLinkAsync(ctx, trip, previous, entityType, request.EntityId, Clean(request.Label), Clean(request.Kind)?.ToLowerInvariant(), ct);
                }
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            var link = new Link
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                EntityType = entityType,
                EntityId = request.EntityId,
                Kind = Clean(request.Kind)?.ToLowerInvariant() ?? "info",
                Label = Clean(request.Label) ?? url,
                Url = url,
                Part = request.Part,
                PartCount = request.PartCount,
                Origin = ctx.Actor.IsHuman ? "manual" : "agent",
                Version = 1,
                CreatedAt = now,
                UpdatedAt = now,
                CreatedByActorId = ctx.Actor.Id,
                CreatedByName = ctx.Actor.Name,
                SourceId = source.Id,
                FieldMetaJson = new FieldMetaDocument().ToJson()
            };
            db.Links.Add(link);
            trip.Version++;
            trip.UpdatedAt = now;
            AddLog(trip.Id, "link", link.Id, "create", ctx, source.Id, "url", null, url, link.Version, now);
            return new WriteResult
            {
                Status = "applied",
                EntityType = "link",
                EntityId = link.Id,
                Version = link.Version,
                TripVersion = trip.Version,
                TripId = trip.Id,
                AppliedFields = ["url", "label"],
                WebUrl = Web(ctx, trip.Id, "#routes"),
                Summary = $"Saved link \"{link.Label}\"."
            };
        }, ct);

    public Task<WriteResult> AddNoteAsync(WriteContext ctx, Guid tripId, AddNoteRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            var now = DateTimeOffset.UtcNow;
            var source = AddSource(ctx, now);
            Note? note = null;
            var created = true;
            if (request.NoteId is Guid noteId)
            {
                note = await db.Notes.FirstOrDefaultAsync(item => item.Id == noteId && item.TripId == trip.Id, ct) ?? throw new TripException("Note not found.");
                created = false;
            }

            note ??= new Note
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                CreatedAt = now,
                CreatedByActorId = ctx.Actor.Id,
                CreatedByName = ctx.Actor.Name,
                Title = Clean(request.Title) ?? "Note",
                BodyMd = request.BodyMd?.Trim() ?? "",
                Kind = Clean(request.Kind)?.ToLowerInvariant() ?? "research"
            };
            if (created)
            {
                db.Notes.Add(note);
            }

            var draft = new Draft(note.FieldMetaJson, ctx.Actor.IsHuman, ctx.Actor.Name, now);
            draft.Set("title", created ? null : note.Title, Clean(request.Title), value => note.Title = value);
            draft.Set("bodyMd", created ? null : note.BodyMd, request.BodyMd?.Trim(), value => note.BodyMd = value);
            draft.Set("kind", created ? null : note.Kind, Clean(request.Kind)?.ToLowerInvariant(), value => note.Kind = value);
            if (request.Pinned is bool pinned)
            {
                draft.Set("pinned", created ? null : note.Pinned.ToString(), pinned.ToString(), value => note.Pinned = bool.Parse(value));
            }

            if (created)
            {
                note.EntityType = Clean(request.EntityType);
                note.EntityId = request.EntityId;
            }

            note.SourceId = source.Id;
            return await CompleteAsync(ctx, draft, trip, note, "note", created ? "create" : "update", source, now, $"{(created ? "Added" : "Updated")} note \"{note.Title}\".", "#notes", ct);
        }, ct);

    public Task<WriteResult> BuildMapLinksAsync(WriteContext ctx, Guid tripId, BuildMapLinksRequest request, CancellationToken ct) =>
        Once(ctx, request, async () =>
        {
            var trip = await LoadTripAsync(tripId, ct);
            if (Conflict(ctx, trip) is { } conflict)
            {
                return conflict;
            }

            List<string> points;
            Guid? entityId = null;
            string? entityType = null;
            if (request.Points is { Count: > 0 })
            {
                points = request.Points;
            }
            else if (request.RouteId is Guid routeId)
            {
                var route = await db.RouteOptions.FirstOrDefaultAsync(item => item.Id == routeId && item.TripId == trip.Id, ct) ?? throw new TripException("Route not found.");
                points = TripJson.ReadList(route.PointsJson);
                entityId = route.Id;
                entityType = "route";
            }
            else if (request.DayNumber is int dayNumber)
            {
                var day = await FindDayAsync(trip.Id, null, dayNumber, ct);
                var stops = await db.Stops.Where(stop => stop.DayId == day.Id).OrderBy(stop => stop.Seq).Select(stop => stop.PlaceQuery ?? stop.Name).ToListAsync(ct);
                points = stops;
                entityId = day.Id;
                entityType = "day";
            }
            else
            {
                throw new TripException("Provide points, route_id, or day_number.");
            }

            var mode = Clean(request.TravelMode)?.ToLowerInvariant() ?? "driving";
            var parts = MapLinkBuilder.Build(points, request.MaxPointsPerLink ?? 10, mode);
            if (request.Save != false && entityId is Guid ownerId)
            {
                var now = DateTimeOffset.UtcNow;
                var source = AddSource(ctx, now);
                var old = await db.Links.Where(link => link.TripId == trip.Id && link.Kind == "map" && link.Origin == "builder" && link.EntityId == ownerId).ToListAsync(ct);
                db.Links.RemoveRange(old);
                foreach (var part in parts)
                {
                    db.Links.Add(new Link
                    {
                        Id = Guid.CreateVersion7(),
                        TripId = trip.Id,
                        EntityType = entityType,
                        EntityId = ownerId,
                        Kind = "map",
                        Label = parts.Count == 1 ? part.Label : $"Part {part.Part} of {part.Of}: {part.Label}",
                        Url = part.Url,
                        Part = part.Part,
                        PartCount = part.Of,
                        Origin = "builder",
                        Version = 1,
                        CreatedAt = now,
                        UpdatedAt = now,
                        CreatedByActorId = ctx.Actor.Id,
                        CreatedByName = ctx.Actor.Name,
                        SourceId = source.Id
                    });
                }

                trip.Version++;
                trip.UpdatedAt = now;
            }

            return new WriteResult
            {
                Status = "applied",
                EntityType = entityType ?? "map",
                EntityId = entityId ?? trip.Id,
                Version = trip.Version,
                TripVersion = trip.Version,
                TripId = trip.Id,
                WebUrl = Web(ctx, trip.Id, "#routes"),
                Summary = parts.Count == 0 ? "Need at least two stops to build a directions link." : $"Built {parts.Count} Google Maps link{(parts.Count == 1 ? "" : "s")}. {MapLinkBuilder.MobileNote}",
                Parts = parts.ToList(),
                Warnings = parts.Count == 0 ? ["Need at least two stops."] : []
            };
        }, ct);

    public Task<WriteResult> ResolveSuggestionAsync(WriteContext ctx, Guid suggestionId, string action, CancellationToken ct) =>
        Once(ctx, new { suggestionId, action }, async () =>
        {
            var suggestion = await db.Suggestions.FirstOrDefaultAsync(item => item.Id == suggestionId, ct) ?? throw new TripException("Suggestion not found.");
            if (!string.Equals(suggestion.Status, "pending", StringComparison.OrdinalIgnoreCase))
            {
                throw new TripException($"Suggestion is already {suggestion.Status}.");
            }

            var trip = await LoadTripAsync(suggestion.TripId, ct);
            var verb = action.Trim().ToLowerInvariant();
            var now = DateTimeOffset.UtcNow;
            if (verb == "accept")
            {
                var target = await LoadEntityAsync(suggestion.EntityType, suggestion.EntityId, ct);
                var proposed = JsonSerializer.Deserialize<string>(suggestion.ProposedValueJson, TripJson.Options) ?? "";
                SetProperty(target, suggestion.FieldPath, proposed);
                var meta = FieldMetaDocument.Parse(target.FieldMetaJson);
                meta.Fields[suggestion.FieldPath] = new FieldOwnership { Owner = "user", Actor = ctx.Actor.Name, At = now };
                target.FieldMetaJson = meta.ToJson();
                target.Version++;
                target.UpdatedAt = now;
                target.UpdatedByActorId = ctx.Actor.Id;
                target.UpdatedByName = ctx.Actor.Name;
                suggestion.Status = "accepted";
            }
            else if (verb == "reject")
            {
                suggestion.Status = "rejected";
            }
            else
            {
                throw new TripException("action must be accept or reject.");
            }

            suggestion.ResolvedAt = now;
            suggestion.ResolvedBy = ctx.Actor.Name;
            trip.Version++;
            trip.UpdatedAt = now;
            var source = AddSource(ctx, now);
            AddLog(trip.Id, "suggestion", suggestion.Id, verb == "accept" ? "accept_suggestion" : "reject_suggestion", ctx, source.Id, suggestion.FieldPath, suggestion.CurrentValueJson, suggestion.ProposedValueJson, trip.Version, now);
            return new WriteResult
            {
                Status = "applied",
                EntityType = "suggestion",
                EntityId = suggestion.Id,
                Version = trip.Version,
                TripVersion = trip.Version,
                TripId = trip.Id,
                AppliedFields = [suggestion.FieldPath],
                WebUrl = Web(ctx, trip.Id, "#suggestions"),
                Summary = verb == "accept" ? "Accepted the suggestion." : "Rejected the suggestion."
            };
        }, ct);

    private async Task<WriteResult> Once(WriteContext ctx, object request, Func<Task<WriteResult>> action, CancellationToken ct)
    {
        if (!ctx.Actor.HasScope("trips:write"))
        {
            throw new TripException("This token does not have trips:write.");
        }

        var key = ctx.IdempotencyKey?.Trim() ?? "";
        if (key.Length < 8 || key.Length > 100)
        {
            throw new TripException("idempotency_key must be 8–100 characters.");
        }

        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { request, ctx.Source }, TripJson.Options))));
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var existing = await db.IdempotencyRecords.FirstOrDefaultAsync(record => record.ActorId == ctx.Actor.Id && record.ToolName == ctx.Tool && record.Key == key, ct);
        if (existing is not null)
        {
            if (!string.Equals(existing.RequestHash, hash, StringComparison.Ordinal))
            {
                throw new IdempotencyException("idempotency_key reused with different arguments.");
            }

            var stored = JsonSerializer.Deserialize<WriteResult>(existing.ResponseJson, TripJson.Options) ?? throw new TripException("Stored idempotent response is unreadable.");
            return stored with { Status = "duplicate" };
        }

        var result = await action();
        if (result.Status == "conflict")
        {
            db.ChangeTracker.Clear();
            await tx.RollbackAsync(ct);
            return result;
        }

        db.IdempotencyRecords.Add(new IdempotencyRecord
        {
            Id = Guid.CreateVersion7(),
            ActorId = ctx.Actor.Id,
            ToolName = ctx.Tool,
            Key = key,
            RequestHash = hash,
            ResponseJson = JsonSerializer.Serialize(result, TripJson.Options),
            CreatedAt = DateTimeOffset.UtcNow
        });

        try
        {
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            await tx.RollbackAsync(ct);
            var raced = await db.IdempotencyRecords.FirstOrDefaultAsync(record => record.ActorId == ctx.Actor.Id && record.ToolName == ctx.Tool && record.Key == key, ct);
            if (raced is not null && string.Equals(raced.RequestHash, hash, StringComparison.Ordinal))
            {
                var stored = JsonSerializer.Deserialize<WriteResult>(raced.ResponseJson, TripJson.Options)!;
                return stored with { Status = "duplicate" };
            }

            throw;
        }

        if (result.TripId is Guid tripId)
        {
            await notifier.NotifyAsync(new TripChange(tripId, result.EntityType, result.EntityId, result.Status, ctx.Actor.Name, result.Summary), ct);
        }

        return result;
    }

    private async Task<WriteResult> CompleteAsync(
        WriteContext ctx,
        Draft draft,
        Trip trip,
        EntityBase entity,
        string entityType,
        string op,
        Source source,
        DateTimeOffset now,
        string summary,
        string? hash,
        CancellationToken ct,
        IReadOnlyList<MapLinkPart>? parts = null,
        IReadOnlyList<string>? warnings = null)
    {
        var suggested = new List<SuggestedField>();
        foreach (var item in draft.Suggested)
        {
            var pending = await db.Suggestions.Where(suggestion => suggestion.EntityId == entity.Id && suggestion.FieldPath == item.Field && suggestion.Status == "pending").ToListAsync(ct);
            foreach (var old in pending)
            {
                old.Status = "superseded";
            }

            var suggestion = new Suggestion
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                EntityType = entityType,
                EntityId = entity.Id,
                FieldPath = item.Field,
                ProposedValueJson = JsonSerializer.Serialize(item.Proposed, TripJson.Options),
                CurrentValueJson = item.Current is null ? null : JsonSerializer.Serialize(item.Current, TripJson.Options),
                ActorId = ctx.Actor.Id,
                ActorName = source.AgentName ?? ctx.Actor.Name,
                SourceId = source.Id,
                Reason = "user-edited field",
                Status = "pending",
                CreatedAt = now
            };
            db.Suggestions.Add(suggestion);
            suggested.Add(new SuggestedField(item.Field, suggestion.Id, suggestion.Reason, item.Current, item.Proposed));
        }

        var changed = draft.Applied.Count > 0 || suggested.Count > 0;
        if (draft.Applied.Count > 0 || suggested.Count > 0)
        {
            entity.Version++;
            entity.FieldMetaJson = draft.Meta.ToJson();
            entity.UpdatedAt = now;
            entity.UpdatedByActorId = ctx.Actor.Id;
            entity.UpdatedByName = ctx.Actor.Name;
            if (entity.CreatedAt == default)
            {
                entity.CreatedAt = now;
            }
        }

        if (changed && !ReferenceEquals(entity, trip))
        {
            trip.Version++;
            trip.UpdatedAt = now;
        }

        if (entity.Version == 0)
        {
            entity.Version = 1;
            entity.FieldMetaJson = draft.Meta.ToJson();
            entity.UpdatedAt = now;
        }

        var status = draft.Applied.Count > 0 && suggested.Count > 0
            ? "partially_applied"
            : suggested.Count > 0 ? "suggested" : "applied";
        if (changed)
        {
            AddLog(trip.Id, entityType, entity.Id, op, ctx, source.Id, string.Join(',', draft.Applied), null, null, entity.Version, now);
        }

        var finalSummary = status switch
        {
            "suggested" => $"Did not overwrite user-edited fields ({string.Join(", ", suggested.Select(item => item.Field))}). Review the suggestions.",
            "partially_applied" => summary + $" Some user-edited fields were left as suggestions ({string.Join(", ", suggested.Select(item => item.Field))}).",
            _ when draft.Applied.Count == 0 && suggested.Count == 0 => "No changes.",
            _ => summary
        };

        return new WriteResult
        {
            Status = status,
            EntityType = entityType,
            EntityId = entity.Id,
            Version = entity.Version,
            TripVersion = trip.Version,
            TripId = trip.Id,
            AppliedFields = draft.Applied.ToList(),
            SuggestedFields = suggested,
            Warnings = warnings?.ToList() ?? [],
            WebUrl = Web(ctx, trip.Id, hash),
            Summary = finalSummary,
            Parts = parts?.ToList()
        };
    }

    private void ApplyTripFields(Draft draft, Trip trip, string? summary, string? startDate, string? endDate, int? nights, string? originCity, string? homeCity, int? adults, int? children, string? travelStyle, string? currency, string? status, List<string>? tags)
    {
        draft.Set("summary", trip.Summary, Clean(summary), value => trip.Summary = value);
        draft.Set("startDate", Format(trip.StartDate), NormalizeDate(startDate), value => trip.StartDate = ParseDate(value, "start_date"));
        draft.Set("endDate", Format(trip.EndDate), NormalizeDate(endDate), value => trip.EndDate = ParseDate(value, "end_date"));
        draft.SetInt("nights", trip.Nights, nights, value => trip.Nights = value);
        draft.Set("originCity", trip.OriginCity, Clean(originCity), value => trip.OriginCity = value);
        draft.Set("homeCity", trip.HomeCity, Clean(homeCity), value => trip.HomeCity = value);
        draft.SetInt("groupSizeAdults", trip.GroupSizeAdults == 0 ? null : trip.GroupSizeAdults, adults, value => trip.GroupSizeAdults = value);
        draft.SetInt("groupSizeChildren", trip.GroupSizeChildren == 0 && children is null ? null : trip.GroupSizeChildren, children, value => trip.GroupSizeChildren = value);
        if (travelStyle is not null)
        {
            var style = travelStyle.Trim().ToLowerInvariant();
            if (!TravelStyles.Contains(style))
            {
                throw new TripException("travel_style must be package, diy, or mixed.");
            }

            draft.Set("travelStyle", trip.TravelStyle, style, value => trip.TravelStyle = value);
        }

        draft.Set("currency", trip.Currency, Clean(currency)?.ToUpperInvariant(), value => trip.Currency = value);
        if (status is not null)
        {
            var normalized = status.Trim().ToLowerInvariant();
            if (!TripStatuses.Contains(normalized))
            {
                throw new TripException("status must be idea, planning, booked, ongoing, done, or archived.");
            }

            draft.Set("status", trip.Status, normalized, value => trip.Status = value);
        }

        if (tags is not null)
        {
            draft.Set("tags", trip.TagsJson, TripJson.WriteList(tags), value => trip.TagsJson = value);
        }
    }

    private async Task<List<string>> QuoteWarningsAsync(Guid tripId, List<string>? exclusions, CancellationToken ct)
    {
        if (exclusions is null || !exclusions.Any(item => item.Contains("jot", StringComparison.OrdinalIgnoreCase)))
        {
            return [];
        }

        var points = await db.RouteOptions.Where(route => route.TripId == tripId).Select(route => route.PointsJson).ToListAsync(ct);
        return points.Any(json => json.Contains("Jot", StringComparison.OrdinalIgnoreCase))
            ? ["Quote excludes Jot Pass, which is on a planned route."]
            : [];
    }

    private Source AddSource(WriteContext ctx, DateTimeOffset now)
    {
        var source = new Source
        {
            Id = Guid.CreateVersion7(),
            Url = Clean(ctx.Source?.Url),
            Title = Clean(ctx.Source?.Title),
            Note = Truncate(Clean(ctx.Source?.Note), 500),
            AgentName = Clean(ctx.Source?.Agent) ?? Clean(ctx.ClientName) ?? ctx.Actor.Name,
            ClientName = Clean(ctx.ClientName),
            ToolName = ctx.Tool,
            Confidence = ctx.Source?.Confidence,
            RetrievedAt = now,
            ActorId = ctx.Actor.Id,
            ActorName = ctx.Actor.Name
        };
        db.Sources.Add(source);
        return source;
    }

    private void AddLog(Guid tripId, string entityType, Guid entityId, string op, WriteContext ctx, Guid? sourceId, string? fields, string? before, string? after, long version, DateTimeOffset now)
    {
        db.ChangeLogs.Add(new ChangeLog
        {
            Id = Guid.CreateVersion7(),
            TripId = tripId,
            EntityType = entityType,
            EntityId = entityId,
            Op = op,
            ActorId = ctx.Actor.Id,
            ActorName = ctx.Actor.Name,
            ActorKind = ctx.Actor.Kind,
            SourceId = sourceId,
            IdempotencyKey = ctx.IdempotencyKey,
            ChangedFields = fields,
            BeforeJson = before,
            AfterJson = after,
            EntityVersion = version,
            At = now
        });
    }

    private static Trip NewTrip(WriteContext ctx, DateTimeOffset now, Guid sourceId) => new()
    {
        Id = Guid.CreateVersion7(),
        CreatedAt = now,
        UpdatedAt = now,
        CreatedByActorId = ctx.Actor.Id,
        CreatedByName = ctx.Actor.Name,
        Currency = "INR",
        Timezone = "Asia/Kolkata",
        TravelStyle = "package",
        Status = "idea",
        SourceId = sourceId
    };

    private WriteResult? Conflict(WriteContext ctx, Trip trip) =>
        ctx.ExpectedVersion is long expected && trip.Version != expected
            ? WriteResult.Conflict("trip", trip.Id, trip.Version, trip.Id, Web(ctx, trip.Id))
            : null;

    private async Task<Trip> LoadTripAsync(Guid id, CancellationToken ct) =>
        await db.Trips.FirstOrDefaultAsync(trip => trip.Id == id, ct) ?? throw new TripException("Trip not found.");

    private async Task<Day> FindDayAsync(Guid tripId, Guid? dayId, int? dayNumber, CancellationToken ct)
    {
        if (dayId is Guid id)
        {
            return await db.Days.FirstOrDefaultAsync(day => day.Id == id && day.TripId == tripId, ct) ?? throw new TripException("Day not found.");
        }

        if (dayNumber is int number)
        {
            return await db.Days.FirstOrDefaultAsync(day => day.TripId == tripId && day.DayNumber == number, ct) ?? throw new TripException($"Day {number} does not exist yet. Call add_day first.");
        }

        throw new TripException("day_number or day_id is required.");
    }

    private async Task<EntityBase> LoadEntityAsync(string entityType, Guid id, CancellationToken ct) => entityType switch
    {
        "trip" => await db.Trips.FirstOrDefaultAsync(item => item.Id == id, ct) ?? throw new TripException("Trip not found."),
        "day" => await db.Days.FirstOrDefaultAsync(item => item.Id == id, ct) ?? throw new TripException("Day not found."),
        "stop" => await db.Stops.FirstOrDefaultAsync(item => item.Id == id, ct) ?? throw new TripException("Stop not found."),
        "place" => await db.Places.FirstOrDefaultAsync(item => item.Id == id, ct) ?? throw new TripException("Place not found."),
        "route" => await db.RouteOptions.FirstOrDefaultAsync(item => item.Id == id, ct) ?? throw new TripException("Route not found."),
        "quote" => await db.PackageQuotes.FirstOrDefaultAsync(item => item.Id == id, ct) ?? throw new TripException("Quote not found."),
        "note" => await db.Notes.FirstOrDefaultAsync(item => item.Id == id, ct) ?? throw new TripException("Note not found."),
        _ => throw new TripException($"Cannot resolve a suggestion for {entityType}.")
    };

    private static void SetProperty(EntityBase target, string field, string raw)
    {
        var propertyName = PropertyAliases.TryGetValue(field, out var alias) ? alias : char.ToUpperInvariant(field[0]) + field[1..];
        var property = target.GetType().GetProperty(propertyName) ?? throw new TripException($"Unknown field '{field}'.");
        var type = Nullable.GetUnderlyingType(property.PropertyType) ?? property.PropertyType;
        object? converted = type == typeof(string) ? raw
            : type == typeof(int) ? int.Parse(raw, CultureInfo.InvariantCulture)
            : type == typeof(long) ? long.Parse(raw, CultureInfo.InvariantCulture)
            : type == typeof(decimal) ? decimal.Parse(raw, CultureInfo.InvariantCulture)
            : type == typeof(double) ? double.Parse(raw, CultureInfo.InvariantCulture)
            : type == typeof(bool) ? bool.Parse(raw)
            : type == typeof(DateOnly) ? DateOnly.Parse(raw, CultureInfo.InvariantCulture)
            : throw new TripException($"Cannot apply field '{field}'.");
        property.SetValue(target, converted);
    }

    private static string Web(WriteContext ctx, Guid tripId, string? hash = null)
    {
        var path = $"/trips/{tripId}{hash}";
        return string.IsNullOrWhiteSpace(ctx.PublicBaseUrl) ? path : ctx.PublicBaseUrl.TrimEnd('/') + path;
    }

    private static string Required(string? value, string name)
    {
        var cleaned = Clean(value);
        return cleaned ?? throw new TripException($"{name} is required.");
    }

    private static string? Clean(string? value)
    {
        if (value is null)
        {
            return null;
        }

        var trimmed = value.Trim();
        return trimmed.Length == 0 ? null : trimmed;
    }

    private static string? Truncate(string? value, int max) =>
        value is null || value.Length <= max ? value : value[..max];

    private static string NormalizeName(string value) =>
        string.Join(' ', value.Trim().ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries));

    private static string? Format(DateOnly? date) => date?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>
    /// Accepts a calendar date or an ISO date-time and returns yyyy-MM-dd.
    /// A time suffix is ignored so a single date field still persists.
    /// </summary>
    private static string? NormalizeDate(string? value)
    {
        var cleaned = Clean(value);
        if (cleaned is null)
        {
            return null;
        }

        if (cleaned.Length >= 10 && DateOnly.TryParseExact(cleaned[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
        {
            return cleaned[..10];
        }

        if (DateTimeOffset.TryParse(cleaned, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var timestamp))
        {
            return timestamp.UtcDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        return cleaned;
    }

    private static DateOnly ParseDate(string value, string name)
    {
        var normalized = NormalizeDate(value) ?? value;
        if (!DateOnly.TryParseExact(normalized, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
        {
            throw new TripException($"{name} must be a date (yyyy-MM-dd).");
        }

        return date;
    }

    private sealed class Draft(string? json, bool human, string actor, DateTimeOffset now)
    {
        public FieldMetaDocument Meta { get; } = FieldMetaDocument.Parse(json);
        public List<string> Applied { get; } = [];
        public List<(string Field, string? Current, string Proposed)> Suggested { get; } = [];

        public void Set(string field, string? current, string? incoming, Action<string> assign)
        {
            var decision = Meta.Decide(field, current, incoming, human, actor, now);
            if (decision.Kind == FieldDecisionKind.Applied)
            {
                assign(decision.Value!);
                Applied.Add(field);
            }
            else if (decision.Kind == FieldDecisionKind.Suggested)
            {
                Suggested.Add((field, current, decision.Value!));
            }
        }

        public void SetInt(string field, int? current, int? incoming, Action<int> assign)
        {
            if (incoming is null)
            {
                return;
            }

            Set(field, current?.ToString(CultureInfo.InvariantCulture), incoming.Value.ToString(CultureInfo.InvariantCulture), value => assign(int.Parse(value, CultureInfo.InvariantCulture)));
        }

        public void SetDecimal(string field, decimal? current, decimal? incoming, Action<decimal> assign)
        {
            if (incoming is null)
            {
                return;
            }

            Set(field, current?.ToString(CultureInfo.InvariantCulture), incoming.Value.ToString(CultureInfo.InvariantCulture), value => assign(decimal.Parse(value, CultureInfo.InvariantCulture)));
        }

        public void SetDouble(string field, double? current, double? incoming, Action<double> assign)
        {
            if (incoming is null)
            {
                return;
            }

            Set(field, current?.ToString(CultureInfo.InvariantCulture), incoming.Value.ToString(CultureInfo.InvariantCulture), value => assign(double.Parse(value, CultureInfo.InvariantCulture)));
        }
    }
}
