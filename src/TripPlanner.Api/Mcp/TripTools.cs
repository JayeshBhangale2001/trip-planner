using System.ComponentModel;
using ModelContextProtocol;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;
using TripPlanner.Api.Auth;
using TripPlanner.Domain;
using TripPlanner.Infrastructure.Trips;

namespace TripPlanner.Api.Mcp;

[McpServerToolType]
public sealed class TripTools(TripWriteService writes, TripQueryService queries, IHttpContextAccessor http)
{
    [McpServerTool(Name = "list_trips", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List the user's trips. Use this before create_trip, and when the user refers to a trip without an id.")]
    public Task<IReadOnlyList<TripListItem>> ListTrips(
        [Description("idea, planning, booked, ongoing, done, archived, or any.")] string? status = null,
        [Description("Free text matched against the title and summary.")] string? query = null,
        [Description("Maximum rows. Default 20, maximum 100.")] int? limit = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => queries.ListTripsAsync(Actor(), status, query, limit ?? 20, BaseUrl(), cancellationToken));

    [McpServerTool(Name = "get_trip", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read one trip, including days, stops, places, route options, package quotes, links, notes, and pending suggestions. Call this before any write.")]
    public Task<TripDetail> GetTrip(
        [Description("Trip id from list_trips or search.")] string trip_id,
        CancellationToken cancellationToken = default) =>
        Guard(() => queries.GetTripAsync(Actor(), ParseId(trip_id, "trip_id"), null, BaseUrl(), cancellationToken));

    [McpServerTool(Name = "search", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Search trips, days, stops, places, routes, quotes, and notes. Use this when the user asks where something was written down.")]
    public Task<IReadOnlyList<SearchHit>> Search(
        [Description("Text to find, for example Khajjiar or Southern Travels.")] string query,
        [Description("Limit the search to one trip.")] string? trip_id = null,
        int? limit = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => queries.SearchAsync(Actor(), query, trip_id is null ? null : ParseId(trip_id, "trip_id"), limit ?? 20, BaseUrl(), cancellationToken));

    [McpServerTool(Name = "list_suggestions", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List AI suggestions waiting for the user. Use this when a write came back as suggested, or the user asks what is pending.")]
    public Task<IReadOnlyList<SuggestionDto>> ListSuggestions(
        [Description("Trip id. Omit to list pending suggestions across trips.")] string? trip_id = null,
        [Description("pending, accepted, rejected, or any. Default pending.")] string? status = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => queries.ListSuggestionsAsync(Actor(), trip_id is null ? null : ParseId(trip_id, "trip_id"), status, cancellationToken));

    [McpServerTool(Name = "create_trip", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Create a trip only after list_trips or search shows it does not already exist. Do not use this to add days or quotes.")]
    public Task<WriteResult> CreateTrip(
        [Description("Short trip title, for example Himachal 8N/9D April 2027.")] string title,
        [Description("Unique per logical write. Send the same key to retry a failed call safely.")] string idempotency_key,
        RequestContext<CallToolRequestParams> context,
        string? summary = null,
        [Description("yyyy-MM-dd.")] string? start_date = null,
        [Description("yyyy-MM-dd.")] string? end_date = null,
        int? nights = null,
        string? origin_city = null,
        int? group_size_adults = null,
        int? group_size_children = null,
        [Description("package, diy, or mixed. This user prefers package.")] string? travel_style = null,
        [Description("ISO currency. Default INR.")] string? currency = null,
        [Description("idea, planning, booked, ongoing, done, or archived.")] string? status = null,
        List<string>? tags = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.CreateTripAsync(Ctx("create_trip", idempotency_key, null, source, context), new CreateTripRequest
        {
            Title = title,
            Summary = summary,
            StartDate = start_date,
            EndDate = end_date,
            Nights = nights,
            OriginCity = origin_city,
            GroupSizeAdults = group_size_adults,
            GroupSizeChildren = group_size_children,
            TravelStyle = travel_style,
            Currency = currency,
            Status = status,
            Tags = tags
        }, cancellationToken));

    [McpServerTool(Name = "update_trip", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Change trip-level fields such as dates, group size, status, or summary. User-edited fields come back as suggestions instead of being overwritten.")]
    public Task<WriteResult> UpdateTrip(
        string trip_id,
        string idempotency_key,
        RequestContext<CallToolRequestParams> context,
        string? title = null,
        string? summary = null,
        string? start_date = null,
        string? end_date = null,
        int? nights = null,
        string? origin_city = null,
        int? group_size_adults = null,
        int? group_size_children = null,
        string? travel_style = null,
        string? status = null,
        List<string>? tags = null,
        [Description("Version from the last get_trip. If it is stale the result status is conflict.")] long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.UpdateTripAsync(Ctx("update_trip", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new UpdateTripRequest
        {
            Title = title,
            Summary = summary,
            StartDate = start_date,
            EndDate = end_date,
            Nights = nights,
            OriginCity = origin_city,
            GroupSizeAdults = group_size_adults,
            GroupSizeChildren = group_size_children,
            TravelStyle = travel_style,
            Status = status,
            Tags = tags
        }, cancellationToken));

    [McpServerTool(Name = "add_day", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Create or update one itinerary day by day_number. Use add_stop for sights on that day. Do not put overnight hotels here; mention the city in overnight_city.")]
    public Task<WriteResult> AddDay(
        string trip_id,
        string idempotency_key,
        [Description("1-based day number.")] int day_number,
        RequestContext<CallToolRequestParams> context,
        string? title = null,
        string? date = null,
        string? from_place = null,
        string? to_place = null,
        string? overnight_city = null,
        string? summary = null,
        [Description("Longer notes for this day. Markdown links are shown in the itinerary.")] string? notes = null,
        decimal? drive_km_est = null,
        decimal? drive_hrs_est = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.AddDayAsync(Ctx("add_day", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new AddDayRequest
        {
            DayNumber = day_number,
            Title = title,
            Date = date,
            FromPlace = from_place,
            ToPlace = to_place,
            OvernightCity = overnight_city,
            Summary = summary,
            Notes = notes,
            DriveKmEst = drive_km_est,
            DriveHrsEst = drive_hrs_est
        }, cancellationToken));

    [McpServerTool(Name = "add_stop", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Add one sightseeing or transfer stop to a day. A stop with the same name on that day is updated. Do not use this for the overnight hotel.")]
    public Task<WriteResult> AddStop(
        string trip_id,
        string idempotency_key,
        int day_number,
        string name,
        RequestContext<CallToolRequestParams> context,
        [Description("Geocodable text, for example Khajjiar, Himachal Pradesh.")] string? place_query = null,
        [Description("sight, food, viewpoint, temple, trek, transfer, activity, or other.")] string? category = null,
        [Description("Local time HH:mm.")] string? planned_time = null,
        int? duration_min = null,
        string? notes = null,
        [Description("1-based position. Omit to append.")] int? position = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.AddStopAsync(Ctx("add_stop", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new AddStopRequest
        {
            DayNumber = day_number,
            Name = name,
            PlaceQuery = place_query,
            Category = category,
            PlannedTime = planned_time,
            DurationMin = duration_min,
            Notes = notes,
            Position = position
        }, cancellationToken));

    [McpServerTool(Name = "update_stop", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Edit a stop the user or an earlier call already created. User-edited fields become suggestions.")]
    public Task<WriteResult> UpdateStop(
        string trip_id,
        string idempotency_key,
        string stop_id,
        RequestContext<CallToolRequestParams> context,
        string? name = null,
        string? place_query = null,
        string? category = null,
        string? planned_time = null,
        int? duration_min = null,
        string? notes = null,
        [Description("planned, done, or skipped.")] string? status = null,
        int? position = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default)
    {
        _ = trip_id;
        return Guard(() => writes.UpdateStopAsync(Ctx("update_stop", idempotency_key, expected_version, source, context), ParseId(stop_id, "stop_id"), new UpdateStopRequest
        {
            Name = name,
            PlaceQuery = place_query,
            Category = category,
            PlannedTime = planned_time,
            DurationMin = duration_min,
            Notes = notes,
            Status = status,
            Position = position
        }, cancellationToken));
    }

    [McpServerTool(Name = "add_place", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Save a place that matters to the trip (a town, pass, temple, or viewpoint), even when it is not yet a stop on a day.")]
    public Task<WriteResult> AddPlace(
        string trip_id,
        string idempotency_key,
        string name,
        RequestContext<CallToolRequestParams> context,
        string? region = null,
        [Description("city, sight, pass, temple, viewpoint, or airport.")] string? kind = null,
        string? notes = null,
        double? lat = null,
        double? lng = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.AddPlaceAsync(Ctx("add_place", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new AddPlaceRequest
        {
            Name = name,
            Region = region,
            Kind = kind,
            Notes = notes,
            Lat = lat,
            Lng = lng
        }, cancellationToken));

    [McpServerTool(Name = "add_route_option", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Save a route option such as Route A or a Spiti circuit. Pass ordered point labels. The same code updates the existing option. Do not suggest trains or buses; this user books a tour package.")]
    public Task<WriteResult> AddRouteOption(
        string trip_id,
        string idempotency_key,
        string name,
        RequestContext<CallToolRequestParams> context,
        [Description("Short code such as A, G1, or H.")] string? code = null,
        bool? is_primary = null,
        [Description("driving, walking, or transit.")] string? mode = null,
        string? summary = null,
        string? difficulty = null,
        string? best_time = null,
        string? vehicle = null,
        int? nights = null,
        [Description("Ordered stop labels, for example Amritsar airport, Dalhousie, Khajjiar.")] List<string>? points = null,
        string? notes = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.AddRouteAsync(Ctx("add_route_option", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new AddRouteRequest
        {
            Code = code,
            Name = name,
            IsPrimary = is_primary,
            Mode = mode,
            Summary = summary,
            Difficulty = difficulty,
            BestTime = best_time,
            Vehicle = vehicle,
            Nights = nights,
            Points = points,
            Notes = notes
        }, cancellationToken));

    [McpServerTool(Name = "add_package_quote", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Save an operator tour-package quote. Put each inclusion and exclusion in its own string. The same operator and package name updates the existing quote.")]
    public Task<WriteResult> AddPackageQuote(
        string trip_id,
        string idempotency_key,
        string operator_name,
        RequestContext<CallToolRequestParams> context,
        string? package_name = null,
        string? operator_phone = null,
        string? operator_website = null,
        int? nights = null,
        int? pax_quoted = null,
        [Description("Price per person in the quote currency, usually INR.")] decimal? price_per_person = null,
        decimal? price_total = null,
        string? currency = null,
        bool? tax_included = null,
        decimal? gst_pct = null,
        string? vehicle = null,
        string? hotel_category = null,
        [Description("EP, CP, MAP, or AP. MAP means breakfast and dinner.")] string? meal_plan = null,
        List<string>? inclusions = null,
        List<string>? exclusions = null,
        string? status = null,
        string? notes = null,
        string? url = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.AddQuoteAsync(Ctx("add_package_quote", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new AddQuoteRequest
        {
            OperatorName = operator_name,
            PackageName = package_name,
            OperatorPhone = operator_phone,
            OperatorWebsite = operator_website,
            Nights = nights,
            PaxQuoted = pax_quoted,
            PricePerPerson = price_per_person,
            PriceTotal = price_total,
            Currency = currency,
            TaxIncluded = tax_included,
            GstPct = gst_pct,
            Vehicle = vehicle,
            HotelCategory = hotel_category,
            MealPlan = meal_plan,
            Inclusions = inclusions,
            Exclusions = exclusions,
            Status = status,
            Notes = notes,
            Url = url
        }, cancellationToken));

    [McpServerTool(Name = "add_link", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Save a link on a trip, day, stop, route, or place. The same URL can be attached to different items. The same URL on the same item is stored once. Set reattach=true to move an existing URL onto a new item instead of adding another copy.")]
    public Task<WriteResult> AddLink(
        string trip_id,
        string idempotency_key,
        string url,
        RequestContext<CallToolRequestParams> context,
        string? label = null,
        [Description("map, photo, image, history, flight, booking, operator, or info.")] string? kind = null,
        [Description("day, stop, route, place, or trip.")] string? entity_type = null,
        string? entity_id = null,
        int? part = null,
        int? part_count = null,
        [Description("Move an existing copy of this URL onto entity_type/entity_id.")] bool? reattach = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.AddLinkAsync(Ctx("add_link", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new AddLinkRequest
        {
            Url = url,
            Label = label,
            Kind = kind,
            EntityType = entity_type,
            EntityId = entity_id is null ? null : ParseId(entity_id, "entity_id"),
            Part = part,
            PartCount = part_count,
            Reattach = reattach
        }, cancellationToken));

    [McpServerTool(Name = "add_note", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Save a research note, decision, warning, or to-do. Use this for the summary of a research session and for anything that should not overwrite a structured field.")]
    public Task<WriteResult> AddNote(
        string trip_id,
        string idempotency_key,
        string body_md,
        RequestContext<CallToolRequestParams> context,
        string? title = null,
        [Description("research, decision, todo, or warning.")] string? kind = null,
        bool? pinned = null,
        string? entity_type = null,
        string? entity_id = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.AddNoteAsync(Ctx("add_note", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new AddNoteRequest
        {
            Title = title,
            BodyMd = body_md,
            Kind = kind,
            Pinned = pinned,
            EntityType = entity_type,
            EntityId = entity_id is null ? null : ParseId(entity_id, "entity_id")
        }, cancellationToken));

    [McpServerTool(Name = "build_map_links", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Build Google Maps path-style direction links. Each link has at most 10 stops; longer routes are split and the next part starts where the previous part ended. Use this instead of writing URLs by hand.")]
    public Task<WriteResult> BuildMapLinks(
        string trip_id,
        string idempotency_key,
        RequestContext<CallToolRequestParams> context,
        string? route_id = null,
        int? day_number = null,
        List<string>? points = null,
        [Description("Origin + waypoints + destination. Default 10. Maximum 11.")] int? max_points_per_link = null,
        [Description("driving or walking.")] string? travel_mode = null,
        bool? save = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.BuildMapLinksAsync(Ctx("build_map_links", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new BuildMapLinksRequest
        {
            RouteId = route_id is null ? null : ParseId(route_id, "route_id"),
            DayNumber = day_number,
            Points = points,
            MaxPointsPerLink = max_points_per_link,
            TravelMode = travel_mode,
            Save = save
        }, cancellationToken));

    [McpServerTool(Name = "resolve_suggestion", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Accept or reject one pending suggestion. Use this only when the user explicitly tells you to accept or reject it.")]
    public Task<WriteResult> ResolveSuggestion(
        string trip_id,
        string idempotency_key,
        string suggestion_id,
        [Description("accept or reject.")] string action,
        RequestContext<CallToolRequestParams> context,
        SourceInput? source = null,
        CancellationToken cancellationToken = default)
    {
        _ = trip_id;
        return Guard(() => writes.ResolveSuggestionAsync(Ctx("resolve_suggestion", idempotency_key, null, source, context), ParseId(suggestion_id, "suggestion_id"), action, cancellationToken));
    }

    [McpServerTool(Name = "update_day", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Update one existing day by day_number. Use this to set only the date, notes, or title without rewriting the rest of the day. Same behavior as add_day when the day already exists.")]
    public Task<WriteResult> UpdateDay(
        string trip_id,
        string idempotency_key,
        int day_number,
        RequestContext<CallToolRequestParams> context,
        string? title = null,
        [Description("yyyy-MM-dd or an ISO date-time. Only the calendar day is stored.")] string? date = null,
        string? from_place = null,
        string? to_place = null,
        string? overnight_city = null,
        string? summary = null,
        string? notes = null,
        decimal? drive_km_est = null,
        decimal? drive_hrs_est = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.AddDayAsync(Ctx("update_day", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new AddDayRequest
        {
            DayNumber = day_number,
            Title = title,
            Date = date,
            FromPlace = from_place,
            ToPlace = to_place,
            OvernightCity = overnight_city,
            Summary = summary,
            Notes = notes,
            DriveKmEst = drive_km_est,
            DriveHrsEst = drive_hrs_est
        }, cancellationToken));

    [McpServerTool(Name = "update_link", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Change a link's label, kind, or which day, stop, route, or place it is attached to. Use clear_attachment=true to make it a trip-level link.")]
    public Task<WriteResult> UpdateLink(
        string trip_id,
        string idempotency_key,
        string link_id,
        RequestContext<CallToolRequestParams> context,
        string? label = null,
        string? kind = null,
        string? entity_type = null,
        string? entity_id = null,
        bool? clear_attachment = null,
        string? url = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.UpdateLinkAsync(Ctx("update_link", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new UpdateLinkRequest
        {
            LinkId = ParseId(link_id, "link_id"),
            Label = label,
            Kind = kind,
            EntityType = entity_type,
            EntityId = entity_id is null ? null : ParseId(entity_id, "entity_id"),
            ClearAttachment = clear_attachment == true,
            Url = url
        }, cancellationToken));

    [McpServerTool(Name = "delete_link", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Remove a link by id, every link attached to one day/stop/route/place, or unattached trip-level links (unattached=true). Records who deleted it.")]
    public Task<WriteResult> DeleteLink(
        string trip_id,
        string idempotency_key,
        RequestContext<CallToolRequestParams> context,
        string? link_id = null,
        string? entity_type = null,
        string? entity_id = null,
        [Description("Delete links that are not attached to a day, stop, place, or route.")] bool? unattached = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.DeleteLinksAsync(Ctx("delete_link", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new DeleteLinkRequest
        {
            LinkId = link_id is null ? null : ParseId(link_id, "link_id"),
            EntityType = entity_type,
            EntityId = entity_id is null ? null : ParseId(entity_id, "entity_id"),
            Unattached = unattached
        }, cancellationToken));

    [McpServerTool(Name = "delete_stop", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Remove one stop from a day. Later stops are renumbered. Records who deleted it.")]
    public Task<WriteResult> DeleteStop(
        string trip_id,
        string idempotency_key,
        string stop_id,
        RequestContext<CallToolRequestParams> context,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default)
    {
        _ = trip_id;
        return Guard(() => writes.DeleteStopAsync(Ctx("delete_stop", idempotency_key, expected_version, source, context), ParseId(stop_id, "stop_id"), cancellationToken));
    }

    [McpServerTool(Name = "delete_note", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Remove one note. Records who deleted it.")]
    public Task<WriteResult> DeleteNote(
        string trip_id,
        string idempotency_key,
        string note_id,
        RequestContext<CallToolRequestParams> context,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default)
    {
        _ = trip_id;
        return Guard(() => writes.DeleteNoteAsync(Ctx("delete_note", idempotency_key, expected_version, source, context), ParseId(note_id, "note_id"), cancellationToken));
    }

    [McpServerTool(Name = "delete_place", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Remove one place. Records who deleted it. Links already attached to the place are left in place until you delete them.")]
    public Task<WriteResult> DeletePlace(
        string trip_id,
        string idempotency_key,
        string place_id,
        RequestContext<CallToolRequestParams> context,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default)
    {
        _ = trip_id;
        return Guard(() => writes.DeletePlaceAsync(Ctx("delete_place", idempotency_key, expected_version, source, context), ParseId(place_id, "place_id"), cancellationToken));
    }

    [McpServerTool(Name = "reorder_stops", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Set the order of stops on a day. Pass stop ids in the new order. Stops you omit stay after the ones you list, in their previous order.")]
    public Task<WriteResult> ReorderStops(
        string trip_id,
        string idempotency_key,
        RequestContext<CallToolRequestParams> context,
        List<string>? stop_ids = null,
        int? day_number = null,
        string? day_id = null,
        long? expected_version = null,
        SourceInput? source = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => writes.ReorderStopsAsync(Ctx("reorder_stops", idempotency_key, expected_version, source, context), ParseId(trip_id, "trip_id"), new ReorderStopsRequest
        {
            DayNumber = day_number,
            DayId = day_id is null ? null : ParseId(day_id, "day_id"),
            StopIds = stop_ids?.Select(id => ParseId(id, "stop_ids")).ToList()
        }, cancellationToken));

    private WriteContext Ctx(string tool, string key, long? expected, SourceInput? source, RequestContext<CallToolRequestParams> context)
    {
        var client = context.Server.ClientInfo?.Name;
        return new WriteContext(http.HttpContext!.GetActor().AsAgent(client), tool, key, client, expected, source, BaseUrl());
    }

    private ActorPrincipal Actor() => http.HttpContext!.GetActor().AsAgent(null);

    private string BaseUrl() => http.HttpContext!.BaseUrl();

    private static Guid ParseId(string value, string name)
    {
        if (!Guid.TryParse(value, out var id))
        {
            throw new TripException($"{name} must be a UUID.");
        }

        return id;
    }

    private static async Task<T> Guard<T>(Func<Task<T>> action)
    {
        try
        {
            return await action();
        }
        catch (Exception ex) when (ex is TripException or IdempotencyException)
        {
            throw new McpException(ex.Message);
        }
    }
}
