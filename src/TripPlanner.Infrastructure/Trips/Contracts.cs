using TripPlanner.Domain;

namespace TripPlanner.Infrastructure.Trips;

public sealed class TripException(string message) : Exception(message);

public sealed class IdempotencyException(string message) : Exception(message);

public sealed record WriteContext(
    ActorPrincipal Actor,
    string Tool,
    string IdempotencyKey,
    string? ClientName,
    long? ExpectedVersion,
    SourceInput? Source,
    string? PublicBaseUrl = null);

public sealed class SourceInput
{
    public string? Url { get; set; }
    public string? Title { get; set; }
    public string? Note { get; set; }
    public string? Agent { get; set; }
    public double? Confidence { get; set; }
}

public sealed record SuggestedField(string Field, Guid SuggestionId, string Reason, string? CurrentValue, string? ProposedValue);

public sealed record WriteResult
{
    public string Status { get; init; } = "applied";
    public string EntityType { get; init; } = "";
    public Guid EntityId { get; init; }
    public long Version { get; init; }
    public long TripVersion { get; init; }
    public Guid? TripId { get; init; }
    public List<string> AppliedFields { get; init; } = [];
    public List<SuggestedField> SuggestedFields { get; init; } = [];
    public List<string> Warnings { get; init; } = [];
    public string? WebUrl { get; init; }
    public string Summary { get; init; } = "";
    public List<MapLinkPart>? Parts { get; init; }

    public static WriteResult Conflict(string entityType, Guid entityId, long version, Guid tripId, string? webUrl) => new()
    {
        Status = "conflict",
        EntityType = entityType,
        EntityId = entityId,
        Version = version,
        TripVersion = version,
        TripId = tripId,
        WebUrl = webUrl,
        Summary = $"Version conflict. Current version is {version}. Re-read the trip and retry."
    };
}

public sealed class CreateTripRequest
{
    public string? Title { get; set; }
    public string? Summary { get; set; }
    public string? StartDate { get; set; }
    public string? EndDate { get; set; }
    public int? Nights { get; set; }
    public string? OriginCity { get; set; }
    public string? HomeCity { get; set; }
    public int? GroupSizeAdults { get; set; }
    public int? GroupSizeChildren { get; set; }
    public string? TravelStyle { get; set; }
    public string? Currency { get; set; }
    public string? Status { get; set; }
    public List<string>? Tags { get; set; }
}

public sealed class UpdateTripRequest
{
    public string? Title { get; set; }
    public string? Summary { get; set; }
    public string? StartDate { get; set; }
    public string? EndDate { get; set; }
    public int? Nights { get; set; }
    public string? OriginCity { get; set; }
    public string? HomeCity { get; set; }
    public int? GroupSizeAdults { get; set; }
    public int? GroupSizeChildren { get; set; }
    public string? TravelStyle { get; set; }
    public string? Currency { get; set; }
    public string? Status { get; set; }
    public List<string>? Tags { get; set; }
}

public sealed class AddDayRequest
{
    public int? DayNumber { get; set; }
    public string? Date { get; set; }
    public string? Title { get; set; }
    public string? FromPlace { get; set; }
    public string? ToPlace { get; set; }
    public decimal? DriveKmEst { get; set; }
    public decimal? DriveHrsEst { get; set; }
    public string? OvernightCity { get; set; }
    public string? Summary { get; set; }
    public string? Notes { get; set; }
}

public sealed class AddStopRequest
{
    public int? DayNumber { get; set; }
    public Guid? DayId { get; set; }
    public string? Name { get; set; }
    public string? PlaceQuery { get; set; }
    public string? Category { get; set; }
    public string? PlannedTime { get; set; }
    public int? DurationMin { get; set; }
    public string? Notes { get; set; }
    public int? Position { get; set; }
}

public sealed class UpdateStopRequest
{
    public string? Name { get; set; }
    public string? PlaceQuery { get; set; }
    public string? Category { get; set; }
    public string? PlannedTime { get; set; }
    public int? DurationMin { get; set; }
    public string? Notes { get; set; }
    public string? Status { get; set; }
    public int? Position { get; set; }
}

public sealed class AddPlaceRequest
{
    public string? Name { get; set; }
    public string? Region { get; set; }
    public string? Kind { get; set; }
    public string? Notes { get; set; }
    public double? Lat { get; set; }
    public double? Lng { get; set; }
}

public sealed class AddRouteRequest
{
    public string? Code { get; set; }
    public string? Name { get; set; }
    public bool? IsPrimary { get; set; }
    public string? Mode { get; set; }
    public string? Summary { get; set; }
    public string? Difficulty { get; set; }
    public string? BestTime { get; set; }
    public string? Vehicle { get; set; }
    public int? Nights { get; set; }
    public List<string>? Points { get; set; }
    public string? Notes { get; set; }
}

public sealed class AddQuoteRequest
{
    public string? OperatorName { get; set; }
    public string? OperatorPhone { get; set; }
    public string? OperatorWebsite { get; set; }
    public string? PackageName { get; set; }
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
    public List<string>? Inclusions { get; set; }
    public List<string>? Exclusions { get; set; }
    public string? Status { get; set; }
    public string? Notes { get; set; }
    public string? Url { get; set; }
}

public sealed class AddLinkRequest
{
    public string? EntityType { get; set; }
    public Guid? EntityId { get; set; }
    public string? Kind { get; set; }
    public string? Label { get; set; }
    public string? Url { get; set; }
    public int? Part { get; set; }
    public int? PartCount { get; set; }
    public bool? Reattach { get; set; }
}

public sealed class AddNoteRequest
{
    public Guid? NoteId { get; set; }
    public string? Title { get; set; }
    public string? BodyMd { get; set; }
    public string? Kind { get; set; }
    public bool? Pinned { get; set; }
    public string? EntityType { get; set; }
    public Guid? EntityId { get; set; }
}

public sealed class BuildMapLinksRequest
{
    public Guid? RouteId { get; set; }
    public int? DayNumber { get; set; }
    public List<string>? Points { get; set; }
    public int? MaxPointsPerLink { get; set; }
    public string? TravelMode { get; set; }
    public bool? Save { get; set; }
}

public sealed class ResolveSuggestionRequest
{
    public string? Action { get; set; }
}

public sealed record FieldOwnershipDto(string Owner, string? Actor, DateTimeOffset At);

public sealed record TripListItem(
    Guid Id,
    string Title,
    string Status,
    DateOnly? StartDate,
    DateOnly? EndDate,
    int? Nights,
    int GroupSizeAdults,
    string TravelStyle,
    long Version,
    DateTimeOffset UpdatedAt,
    int PendingSuggestions,
    string WebUrl);

public sealed record TripDetail(
    Guid Id,
    string Title,
    string? Summary,
    string Status,
    DateOnly? StartDate,
    DateOnly? EndDate,
    int? Nights,
    string? OriginCity,
    string? HomeCity,
    int GroupSizeAdults,
    int GroupSizeChildren,
    string TravelStyle,
    string Currency,
    string Timezone,
    IReadOnlyList<string> Tags,
    long Version,
    IReadOnlyDictionary<string, FieldOwnershipDto> FieldMeta,
    IReadOnlyList<string> UserOwnedFields,
    IReadOnlyList<DayDto> Days,
    IReadOnlyList<PlaceDto> Places,
    IReadOnlyList<RouteDto> Routes,
    IReadOnlyList<QuoteDto> Quotes,
    IReadOnlyList<LinkDto> Links,
    IReadOnlyList<NoteDto> Notes,
    IReadOnlyList<SuggestionDto> Suggestions,
    DateTimeOffset UpdatedAt,
    string WebUrl);

public sealed record DayDto(
    Guid Id,
    int DayNumber,
    DateOnly? Date,
    string Title,
    string? FromPlace,
    string? ToPlace,
    decimal? DriveKmEst,
    decimal? DriveHrsEst,
    string? OvernightCity,
    string? Summary,
    string? Notes,
    long Version,
    IReadOnlyList<string> UserOwnedFields,
    IReadOnlyList<StopDto> Stops);

public sealed class UpdateLinkRequest
{
    public Guid? LinkId { get; set; }
    public string? EntityType { get; set; }
    public Guid? EntityId { get; set; }
    public bool ClearAttachment { get; set; }
    public string? Label { get; set; }
    public string? Kind { get; set; }
    public string? Url { get; set; }
}

public sealed class DeleteLinkRequest
{
    public Guid? LinkId { get; set; }
    public string? EntityType { get; set; }
    public Guid? EntityId { get; set; }
    public bool? Unattached { get; set; }
}

public sealed class ReorderStopsRequest
{
    public Guid? DayId { get; set; }
    public int? DayNumber { get; set; }
    public List<Guid>? StopIds { get; set; }
}

public sealed record StopDto(
    Guid Id,
    Guid DayId,
    int Seq,
    string Name,
    string? PlaceQuery,
    string Category,
    string? PlannedTime,
    int? DurationMin,
    string? Notes,
    string Status,
    long Version,
    IReadOnlyList<string> UserOwnedFields);

public sealed record PlaceDto(
    Guid Id,
    string Name,
    string? Region,
    string? Kind,
    string? Notes,
    double? Lat,
    double? Lng,
    long Version,
    IReadOnlyList<string> UserOwnedFields);

public sealed record RouteDto(
    Guid Id,
    string Code,
    string Name,
    bool IsPrimary,
    string Mode,
    string? Summary,
    string? Difficulty,
    string? BestTime,
    string? Vehicle,
    int? Nights,
    IReadOnlyList<string> Points,
    string? Notes,
    long Version,
    IReadOnlyList<string> UserOwnedFields);

public sealed record QuoteDto(
    Guid Id,
    string OperatorName,
    string? OperatorPhone,
    string? OperatorWebsite,
    string PackageName,
    int? Nights,
    int? PaxQuoted,
    decimal? PricePerPerson,
    decimal? PriceTotal,
    string Currency,
    bool? TaxIncluded,
    decimal? GstPct,
    string? Vehicle,
    string? HotelCategory,
    string? MealPlan,
    IReadOnlyList<string> Inclusions,
    IReadOnlyList<string> Exclusions,
    string Status,
    string? Notes,
    string? Url,
    long Version,
    IReadOnlyList<string> UserOwnedFields);

public sealed record LinkDto(
    Guid Id,
    string? EntityType,
    Guid? EntityId,
    string Kind,
    string Label,
    string Url,
    int? Part,
    int? PartCount,
    string Origin);

public sealed record NoteDto(
    Guid Id,
    string Title,
    string BodyMd,
    string Kind,
    bool Pinned,
    string? EntityType,
    Guid? EntityId,
    long Version,
    IReadOnlyList<string> UserOwnedFields,
    DateTimeOffset UpdatedAt);

public sealed record SuggestionDto(
    Guid Id,
    string EntityType,
    Guid EntityId,
    string Field,
    string? CurrentValue,
    string? ProposedValue,
    string? Actor,
    string Reason,
    string Status,
    DateTimeOffset CreatedAt);

public sealed record SearchHit(string EntityType, Guid EntityId, Guid TripId, string Title, string? Snippet, string WebUrl);

public sealed record ChangeDto(Guid Id, string EntityType, Guid EntityId, string Op, string? ActorName, string? ChangedFields, long EntityVersion, DateTimeOffset At);

public sealed record TokenListItem(Guid Id, string Name, string TokenPrefix, string Scopes, DateTimeOffset CreatedAt, DateTimeOffset? ExpiresAt, DateTimeOffset? RevokedAt, DateTimeOffset? LastUsedAt);

public sealed record CreatedToken(Guid Id, string Name, string Token, string TokenPrefix, string Scopes, DateTimeOffset? ExpiresAt);

public sealed record MeDto(string Name, string Kind, bool IsAdmin, string Scopes);
