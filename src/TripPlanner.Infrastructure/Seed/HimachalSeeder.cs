using System.Reflection;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TripPlanner.Domain;
using TripPlanner.Infrastructure.Data;

namespace TripPlanner.Infrastructure.Seed;

public sealed class HimachalSeeder(AppDbContext db)
{
    public const string SeedKey = "himachal-apr-2027";

    public async Task SeedAsync(CancellationToken ct)
    {
        if (await db.Trips.IgnoreQueryFilters().AnyAsync(trip => trip.SeedKey == SeedKey, ct))
        {
            return;
        }

        await using var stream = OpenSeed() ?? throw new InvalidOperationException("Himachal seed resource is missing.");
        var file = await JsonSerializer.DeserializeAsync<SeedFile>(stream, TripJson.Options, ct) ?? throw new InvalidOperationException("Himachal seed JSON is empty.");
        var now = DateTimeOffset.UtcNow;
        var actor = ActorPrincipal.Seed;
        var source = new Source
        {
            Id = Guid.CreateVersion7(),
            Title = "Himachal trip planner",
            Note = "Imported from himachal-trip-planner.html. Researched 12 Nov 2026. Booked as operator tour packages; no train or bus plan.",
            AgentName = "Seed",
            ClientName = "seed",
            ToolName = "seed",
            RetrievedAt = now,
            ActorId = actor.Id,
            ActorName = actor.Name
        };
        db.Sources.Add(source);

        var trip = new Trip
        {
            Id = Guid.CreateVersion7(),
            SeedKey = file.SeedKey,
            Title = file.Title,
            Summary = file.Summary,
            Status = file.Status,
            StartDate = ParseDate(file.StartDate),
            EndDate = ParseDate(file.EndDate),
            Nights = file.Nights,
            OriginCity = file.OriginCity,
            HomeCity = file.HomeCity,
            GroupSizeAdults = file.GroupSizeAdults,
            GroupSizeChildren = file.GroupSizeChildren,
            TravelStyle = file.TravelStyle,
            Currency = file.Currency,
            Timezone = file.Timezone,
            TagsJson = TripJson.WriteList(file.Tags),
            Version = 1,
            CreatedAt = now,
            UpdatedAt = now,
            CreatedByActorId = actor.Id,
            CreatedByName = actor.Name,
            SourceId = source.Id,
            FieldMetaJson = Owned(now, "title", "summary", "status", "startDate", "endDate", "nights", "originCity", "groupSizeAdults", "travelStyle", "tags")
        };
        db.Trips.Add(trip);

        foreach (var place in file.Places)
        {
            db.Places.Add(new Place
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                Name = place.Name,
                Region = place.Region,
                Kind = place.Kind,
                Notes = place.Notes,
                Version = 1,
                CreatedAt = now,
                UpdatedAt = now,
                CreatedByActorId = actor.Id,
                CreatedByName = actor.Name,
                SourceId = source.Id,
                FieldMetaJson = Owned(now, "name", "notes", "kind")
            });
        }

        foreach (var route in file.Routes)
        {
            var entity = new RouteOption
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                Code = route.Code,
                Name = route.Name,
                IsPrimary = route.IsPrimary,
                Mode = string.IsNullOrWhiteSpace(route.Mode) ? "driving" : route.Mode,
                Summary = route.Summary,
                Difficulty = route.Difficulty,
                BestTime = route.BestTime,
                Vehicle = route.Vehicle,
                Nights = route.Nights,
                PointsJson = TripJson.WriteList(route.Points),
                Notes = route.Notes,
                Version = 1,
                CreatedAt = now,
                UpdatedAt = now,
                CreatedByActorId = actor.Id,
                CreatedByName = actor.Name,
                SourceId = source.Id,
                FieldMetaJson = Owned(now, "name", "summary", "points", "notes")
            };
            db.RouteOptions.Add(entity);
            AddLinks(trip.Id, "route", entity.Id, route.Links, source.Id, actor, now);
        }

        foreach (var day in file.Days)
        {
            var entity = new Day
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                DayNumber = day.DayNumber,
                Date = ParseDate(day.Date),
                Title = day.Title,
                FromPlace = day.FromPlace,
                ToPlace = day.ToPlace,
                OvernightCity = day.OvernightCity,
                Summary = day.Summary,
                DriveKmEst = day.DriveKmEst,
                DriveHrsEst = day.DriveHrsEst,
                Version = 1,
                CreatedAt = now,
                UpdatedAt = now,
                CreatedByActorId = actor.Id,
                CreatedByName = actor.Name,
                SourceId = source.Id,
                FieldMetaJson = Owned(now, "title", "summary", "overnightCity")
            };
            db.Days.Add(entity);
            var seq = 1;
            foreach (var stop in day.Stops)
            {
                db.Stops.Add(new Stop
                {
                    Id = Guid.CreateVersion7(),
                    TripId = trip.Id,
                    DayId = entity.Id,
                    Seq = seq++,
                    Name = stop.Name,
                    PlaceQuery = stop.PlaceQuery,
                    Category = string.IsNullOrWhiteSpace(stop.Category) ? "sight" : stop.Category,
                    Notes = stop.Notes,
                    Status = "planned",
                    Version = 1,
                    CreatedAt = now,
                    UpdatedAt = now,
                    CreatedByActorId = actor.Id,
                    CreatedByName = actor.Name,
                    SourceId = source.Id,
                    FieldMetaJson = Owned(now, "name", "notes")
                });
            }

            AddLinks(trip.Id, "day", entity.Id, day.Links, source.Id, actor, now);
        }

        foreach (var quote in file.Quotes)
        {
            db.PackageQuotes.Add(new PackageQuote
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                OperatorName = quote.OperatorName,
                OperatorPhone = quote.OperatorPhone,
                OperatorWebsite = quote.OperatorWebsite,
                PackageName = quote.PackageName,
                Nights = quote.Nights,
                PaxQuoted = quote.PaxQuoted,
                PricePerPerson = quote.PricePerPerson,
                PriceTotal = quote.PriceTotal,
                Currency = string.IsNullOrWhiteSpace(quote.Currency) ? "INR" : quote.Currency,
                TaxIncluded = quote.TaxIncluded,
                GstPct = quote.GstPct,
                Vehicle = quote.Vehicle,
                HotelCategory = quote.HotelCategory,
                MealPlan = quote.MealPlan,
                InclusionsJson = TripJson.WriteList(quote.Inclusions),
                ExclusionsJson = TripJson.WriteList(quote.Exclusions),
                Status = string.IsNullOrWhiteSpace(quote.Status) ? "received" : quote.Status,
                Notes = quote.Notes,
                Url = quote.Url,
                Version = 1,
                CreatedAt = now,
                UpdatedAt = now,
                CreatedByActorId = actor.Id,
                CreatedByName = actor.Name,
                SourceId = source.Id,
                FieldMetaJson = Owned(now, "operatorName", "packageName", "pricePerPerson", "notes")
            });
        }

        foreach (var note in file.Notes)
        {
            db.Notes.Add(new Note
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                Title = note.Title,
                BodyMd = note.BodyMd,
                Kind = string.IsNullOrWhiteSpace(note.Kind) ? "research" : note.Kind,
                Pinned = note.Pinned,
                Version = 1,
                CreatedAt = now,
                UpdatedAt = now,
                CreatedByActorId = actor.Id,
                CreatedByName = actor.Name,
                SourceId = source.Id,
                FieldMetaJson = Owned(now, "title", "bodyMd")
            });
        }

        AddLinks(trip.Id, "trip", trip.Id, file.Links, source.Id, actor, now);
        db.ChangeLogs.Add(new ChangeLog
        {
            Id = Guid.CreateVersion7(),
            TripId = trip.Id,
            EntityType = "trip",
            EntityId = trip.Id,
            Op = "create",
            ActorId = actor.Id,
            ActorName = actor.Name,
            ActorKind = actor.Kind,
            SourceId = source.Id,
            ChangedFields = "seed",
            EntityVersion = 1,
            At = now
        });
        await db.SaveChangesAsync(ct);
    }

    private void AddLinks(Guid tripId, string entityType, Guid entityId, List<SeedLink> links, Guid sourceId, ActorPrincipal actor, DateTimeOffset now)
    {
        foreach (var link in links)
        {
            db.Links.Add(new Link
            {
                Id = Guid.CreateVersion7(),
                TripId = tripId,
                EntityType = entityType,
                EntityId = entityId,
                Kind = string.IsNullOrWhiteSpace(link.Kind) ? "info" : link.Kind,
                Label = link.Label,
                Url = link.Url,
                Part = link.Part,
                PartCount = link.PartCount,
                Origin = "seed",
                Version = 1,
                CreatedAt = now,
                UpdatedAt = now,
                CreatedByActorId = actor.Id,
                CreatedByName = actor.Name,
                SourceId = sourceId
            });
        }
    }

    private static string Owned(DateTimeOffset now, params string[] fields)
    {
        var document = new FieldMetaDocument();
        foreach (var field in fields)
        {
            document.Fields[field] = new FieldOwnership { Owner = "agent", Actor = "Seed", At = now };
        }

        return document.ToJson();
    }

    private static DateOnly? ParseDate(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : DateOnly.Parse(value);

    private static Stream? OpenSeed()
    {
        var assembly = typeof(HimachalSeeder).Assembly;
        var name = assembly.GetManifestResourceNames().FirstOrDefault(item => item.EndsWith("himachal-seed.json", StringComparison.Ordinal));
        return name is null ? null : assembly.GetManifestResourceStream(name);
    }
}

public sealed class SeedFile
{
    public string SeedKey { get; set; } = "";
    public string Title { get; set; } = "";
    public string? Summary { get; set; }
    public string Status { get; set; } = "planning";
    public string? StartDate { get; set; }
    public string? EndDate { get; set; }
    public int? Nights { get; set; }
    public string? OriginCity { get; set; }
    public string? HomeCity { get; set; }
    public int GroupSizeAdults { get; set; }
    public int GroupSizeChildren { get; set; }
    public string TravelStyle { get; set; } = "package";
    public string Currency { get; set; } = "INR";
    public string Timezone { get; set; } = "Asia/Kolkata";
    public List<string> Tags { get; set; } = [];
    public List<SeedPlace> Places { get; set; } = [];
    public List<SeedRoute> Routes { get; set; } = [];
    public List<SeedDay> Days { get; set; } = [];
    public List<SeedQuote> Quotes { get; set; } = [];
    public List<SeedNote> Notes { get; set; } = [];
    public List<SeedLink> Links { get; set; } = [];
}

public sealed class SeedPlace
{
    public string Name { get; set; } = "";
    public string? Region { get; set; }
    public string? Kind { get; set; }
    public string? Notes { get; set; }
}

public sealed class SeedRoute
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public bool IsPrimary { get; set; }
    public string? Mode { get; set; }
    public string? Summary { get; set; }
    public string? Difficulty { get; set; }
    public string? BestTime { get; set; }
    public string? Vehicle { get; set; }
    public int? Nights { get; set; }
    public List<string> Points { get; set; } = [];
    public string? Notes { get; set; }
    public List<SeedLink> Links { get; set; } = [];
}

public sealed class SeedDay
{
    public int DayNumber { get; set; }
    public string? Date { get; set; }
    public string Title { get; set; } = "";
    public string? FromPlace { get; set; }
    public string? ToPlace { get; set; }
    public string? OvernightCity { get; set; }
    public string? Summary { get; set; }
    public decimal? DriveKmEst { get; set; }
    public decimal? DriveHrsEst { get; set; }
    public List<SeedStop> Stops { get; set; } = [];
    public List<SeedLink> Links { get; set; } = [];
}

public sealed class SeedStop
{
    public string Name { get; set; } = "";
    public string? PlaceQuery { get; set; }
    public string? Category { get; set; }
    public string? Notes { get; set; }
}

public sealed class SeedQuote
{
    public string OperatorName { get; set; } = "";
    public string? OperatorPhone { get; set; }
    public string? OperatorWebsite { get; set; }
    public string PackageName { get; set; } = "";
    public int? Nights { get; set; }
    public int? PaxQuoted { get; set; }
    public decimal? PricePerPerson { get; set; }
    public decimal? PriceTotal { get; set; }
    public string? Currency { get; set; }
    public bool? TaxIncluded { get; set; }
    public decimal? GstPct { get; set; }
    public string? Vehicle { get; set; }
    public string? HotelCategory { get; set; }
    public string? MealPlan { get; set; }
    public List<string> Inclusions { get; set; } = [];
    public List<string> Exclusions { get; set; } = [];
    public string? Status { get; set; }
    public string? Notes { get; set; }
    public string? Url { get; set; }
}

public sealed class SeedNote
{
    public string Title { get; set; } = "";
    public string BodyMd { get; set; } = "";
    public string? Kind { get; set; }
    public bool Pinned { get; set; }
}

public sealed class SeedLink
{
    public string Label { get; set; } = "";
    public string Url { get; set; } = "";
    public string? Kind { get; set; }
    public int? Part { get; set; }
    public int? PartCount { get; set; }
}
