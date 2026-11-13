namespace TripPlanner.Domain;

public abstract class EntityBase
{
    public Guid Id { get; set; }
    public long Version { get; set; }
    public string FieldMetaJson { get; set; } = "{}";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public Guid? CreatedByActorId { get; set; }
    public string? CreatedByName { get; set; }
    public Guid? UpdatedByActorId { get; set; }
    public string? UpdatedByName { get; set; }
    public Guid? SourceId { get; set; }
    public DateTimeOffset? DeletedAt { get; set; }
}

public sealed class Trip : EntityBase
{
    public string? SeedKey { get; set; }
    public string Title { get; set; } = "";
    public string? Summary { get; set; }
    public string Status { get; set; } = "planning";
    public DateOnly? StartDate { get; set; }
    public DateOnly? EndDate { get; set; }
    public int? Nights { get; set; }
    public string? OriginCity { get; set; }
    public string? HomeCity { get; set; }
    public int GroupSizeAdults { get; set; }
    public int GroupSizeChildren { get; set; }
    public string TravelStyle { get; set; } = "package";
    public string Currency { get; set; } = "INR";
    public string Timezone { get; set; } = "Asia/Kolkata";
    public string TagsJson { get; set; } = "[]";

    public List<Day> Days { get; set; } = [];
    public List<Place> Places { get; set; } = [];
    public List<RouteOption> Routes { get; set; } = [];
    public List<PackageQuote> Quotes { get; set; } = [];
    public List<Link> Links { get; set; } = [];
    public List<Note> Notes { get; set; } = [];
    public List<Suggestion> Suggestions { get; set; } = [];
}

public sealed class Day : EntityBase
{
    public Guid TripId { get; set; }
    public Trip? Trip { get; set; }
    public int DayNumber { get; set; }
    public DateOnly? Date { get; set; }
    public string Title { get; set; } = "";
    public string? FromPlace { get; set; }
    public string? ToPlace { get; set; }
    public decimal? DriveKmEst { get; set; }
    public decimal? DriveHrsEst { get; set; }
    public string? OvernightCity { get; set; }
    public string? Summary { get; set; }
    public string? Notes { get; set; }
    public List<Stop> Stops { get; set; } = [];
}

/// <summary>An itinerary item on a day. Named Stop to match the planning language in the product spec.</summary>
public sealed class Stop : EntityBase
{
    public Guid TripId { get; set; }
    public Guid DayId { get; set; }
    public Day? Day { get; set; }
    public int Seq { get; set; }
    public string Name { get; set; } = "";
    public string? PlaceQuery { get; set; }
    public string Category { get; set; } = "sight";
    public string? PlannedTime { get; set; }
    public int? DurationMin { get; set; }
    public string? Notes { get; set; }
    public string Status { get; set; } = "planned";
}

public sealed class Place : EntityBase
{
    public Guid TripId { get; set; }
    public string Name { get; set; } = "";
    public string? Region { get; set; }
    public string? Kind { get; set; }
    public string? Notes { get; set; }
    public double? Lat { get; set; }
    public double? Lng { get; set; }
}

public sealed class RouteOption : EntityBase
{
    public Guid TripId { get; set; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public bool IsPrimary { get; set; }
    public string Mode { get; set; } = "driving";
    public string? Summary { get; set; }
    public string? Difficulty { get; set; }
    public string? BestTime { get; set; }
    public string? Vehicle { get; set; }
    public int? Nights { get; set; }
    public string PointsJson { get; set; } = "[]";
    public string? Notes { get; set; }
}

public sealed class PackageQuote : EntityBase
{
    public Guid TripId { get; set; }
    public string OperatorName { get; set; } = "";
    public string? OperatorPhone { get; set; }
    public string? OperatorWebsite { get; set; }
    public string PackageName { get; set; } = "";
    public int? Nights { get; set; }
    public int? PaxQuoted { get; set; }
    public decimal? PricePerPerson { get; set; }
    public decimal? PriceTotal { get; set; }
    public string Currency { get; set; } = "INR";
    public bool? TaxIncluded { get; set; }
    public decimal? GstPct { get; set; }
    public string? Vehicle { get; set; }
    public string? HotelCategory { get; set; }
    public string? MealPlan { get; set; }
    public string InclusionsJson { get; set; } = "[]";
    public string ExclusionsJson { get; set; } = "[]";
    public string Status { get; set; } = "received";
    public string? Notes { get; set; }
    public string? Url { get; set; }
}

public sealed class Link : EntityBase
{
    public Guid TripId { get; set; }
    public string? EntityType { get; set; }
    public Guid? EntityId { get; set; }
    public string Kind { get; set; } = "info";
    public string Label { get; set; } = "";
    public string Url { get; set; } = "";
    public int? Part { get; set; }
    public int? PartCount { get; set; }
    public string Origin { get; set; } = "manual";
}

public sealed class Note : EntityBase
{
    public Guid TripId { get; set; }
    public string? EntityType { get; set; }
    public Guid? EntityId { get; set; }
    public string Title { get; set; } = "";
    public string BodyMd { get; set; } = "";
    public string Kind { get; set; } = "research";
    public bool Pinned { get; set; }
}

public sealed class Suggestion
{
    public Guid Id { get; set; }
    public Guid TripId { get; set; }
    public Trip? Trip { get; set; }
    public string EntityType { get; set; } = "";
    public Guid EntityId { get; set; }
    public string FieldPath { get; set; } = "";
    public string ProposedValueJson { get; set; } = "null";
    public string? CurrentValueJson { get; set; }
    public Guid? ActorId { get; set; }
    public string? ActorName { get; set; }
    public Guid? SourceId { get; set; }
    public string Reason { get; set; } = "user-edited field";
    public string Status { get; set; } = "pending";
    public DateTimeOffset CreatedAt { get; set; }
    public string? ResolvedBy { get; set; }
    public DateTimeOffset? ResolvedAt { get; set; }
}

public sealed class Source
{
    public Guid Id { get; set; }
    public string? Url { get; set; }
    public string? Title { get; set; }
    public string? Note { get; set; }
    public string? AgentName { get; set; }
    public string? ClientName { get; set; }
    public string? ToolName { get; set; }
    public double? Confidence { get; set; }
    public DateTimeOffset RetrievedAt { get; set; }
    public Guid? ActorId { get; set; }
    public string? ActorName { get; set; }
}

public sealed class ChangeLog
{
    public Guid Id { get; set; }
    public Guid TripId { get; set; }
    public string EntityType { get; set; } = "";
    public Guid EntityId { get; set; }
    public string Op { get; set; } = "update";
    public Guid? ActorId { get; set; }
    public string? ActorName { get; set; }
    public string? ActorKind { get; set; }
    public Guid? SourceId { get; set; }
    public string? IdempotencyKey { get; set; }
    public string? ChangedFields { get; set; }
    public string? BeforeJson { get; set; }
    public string? AfterJson { get; set; }
    public long EntityVersion { get; set; }
    public DateTimeOffset At { get; set; }
}

public sealed class IdempotencyRecord
{
    public Guid Id { get; set; }
    public Guid ActorId { get; set; }
    public string ToolName { get; set; } = "";
    public string Key { get; set; } = "";
    public string RequestHash { get; set; } = "";
    public string ResponseJson { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed class PersonalAccessToken
{
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public string TokenPrefix { get; set; } = "";
    public string Scopes { get; set; } = "trips:read,trips:write";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
    public DateTimeOffset? LastUsedAt { get; set; }
}
