using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using TripPlanner.Domain;
using TripPlanner.Infrastructure.Data;
using TripPlanner.Infrastructure.Trips;

namespace TripPlanner.Tests;

public sealed class EditProtectionTests
{
    [Fact]
    public async Task Agent_write_to_a_human_edited_field_becomes_a_suggestion()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var agent = TestActors.Agent();
        var human = TestActors.Human();

        var created = await svc.CreateTripAsync(TestActors.Ctx(agent, "create_trip", "create-trip-01"), new CreateTripRequest
        {
            Title = "Himachal",
            Summary = "Draft from research",
            TravelStyle = "package"
        }, CancellationToken.None);

        await svc.UpdateTripAsync(TestActors.Ctx(human, "update_trip", "human-summary-01"), created.EntityId, new UpdateTripRequest
        {
            Summary = "My summary"
        }, CancellationToken.None);

        var ai = await svc.UpdateTripAsync(TestActors.Ctx(agent, "update_trip", "agent-summary-01"), created.EntityId, new UpdateTripRequest
        {
            Summary = "AI summary",
            Title = "Himachal April 2027"
        }, CancellationToken.None);

        var trip = await handle.Db.Trips.SingleAsync();
        Assert.Equal("partially_applied", ai.Status);
        Assert.Equal("My summary", trip.Summary);
        Assert.Equal("Himachal April 2027", trip.Title);
        Assert.Contains("summary", ai.SuggestedFields.Select(field => field.Field));
        Assert.Equal(1, await handle.Db.Suggestions.CountAsync(item => item.Status == "pending"));

        var meta = FieldMetaDocument.Parse(trip.FieldMetaJson);
        Assert.Equal("user", meta.Fields["summary"].Owner);
        Assert.Equal("agent", meta.Fields["title"].Owner);
    }

    [Fact]
    public async Task Accepting_a_suggestion_applies_the_value_and_keeps_the_field_human_owned()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var agent = TestActors.Agent();
        var human = TestActors.Human();
        var created = await svc.CreateTripAsync(TestActors.Ctx(agent, "create_trip", "create-trip-02"), new CreateTripRequest { Title = "Himachal", Summary = "Draft" }, CancellationToken.None);
        await svc.UpdateTripAsync(TestActors.Ctx(human, "update_trip", "human-summary-02"), created.EntityId, new UpdateTripRequest { Summary = "My summary" }, CancellationToken.None);
        var ai = await svc.UpdateTripAsync(TestActors.Ctx(agent, "update_trip", "agent-summary-02"), created.EntityId, new UpdateTripRequest { Summary = "AI summary" }, CancellationToken.None);

        await svc.ResolveSuggestionAsync(TestActors.Ctx(human, "resolve_suggestion", "accept-02"), ai.SuggestedFields[0].SuggestionId, "accept", CancellationToken.None);

        var trip = await handle.Db.Trips.SingleAsync();
        Assert.Equal("AI summary", trip.Summary);
        Assert.Equal("user", FieldMetaDocument.Parse(trip.FieldMetaJson).Fields["summary"].Owner);
        Assert.Equal("accepted", (await handle.Db.Suggestions.SingleAsync()).Status);
    }

    [Fact]
    public async Task Stale_expected_version_does_not_write_and_can_be_retried()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var human = TestActors.Human();
        var created = await svc.CreateTripAsync(TestActors.Ctx(human, "create_trip", "create-trip-03"), new CreateTripRequest { Title = "Himachal" }, CancellationToken.None);
        var request = new UpdateTripRequest { Title = "Renamed" };
        var conflict = await svc.UpdateTripAsync(TestActors.Ctx(human, "update_trip", "rename-03", expectedVersion: 99), created.EntityId, request, CancellationToken.None);

        Assert.Equal("conflict", conflict.Status);
        Assert.Equal("Himachal", (await handle.Db.Trips.SingleAsync()).Title);

        var applied = await svc.UpdateTripAsync(TestActors.Ctx(human, "update_trip", "rename-03", expectedVersion: created.Version), created.EntityId, request, CancellationToken.None);
        Assert.Equal("applied", applied.Status);
        Assert.Equal("Renamed", (await handle.Db.Trips.SingleAsync()).Title);
    }
}

public sealed class PartialUpdateTests
{
    [Fact]
    public async Task Setting_only_a_day_date_persists()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var human = TestActors.Human();
        var created = await svc.CreateTripAsync(TestActors.Ctx(human, "create_trip", "partial-trip-01"), new CreateTripRequest { Title = "Dates" }, CancellationToken.None);
        await svc.AddDayAsync(TestActors.Ctx(human, "add_day", "partial-day-01"), created.EntityId, new AddDayRequest { DayNumber = 1, Title = "Arrival" }, CancellationToken.None);

        var updated = await svc.AddDayAsync(TestActors.Ctx(human, "add_day", "partial-day-02"), created.EntityId, new AddDayRequest { DayNumber = 1, Date = "2027-05-02" }, CancellationToken.None);

        Assert.Equal("applied", updated.Status);
        Assert.Contains("date", updated.AppliedFields);
        Assert.Equal(new DateOnly(2027, 5, 2), (await handle.Db.Days.SingleAsync()).Date);
        Assert.Equal("Arrival", (await handle.Db.Days.SingleAsync()).Title);
    }

    [Fact]
    public async Task Setting_only_trip_dates_and_group_size_persists()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var human = TestActors.Human();
        var created = await svc.CreateTripAsync(TestActors.Ctx(human, "create_trip", "partial-trip-02"), new CreateTripRequest { Title = "Group" }, CancellationToken.None);

        var updated = await svc.UpdateTripAsync(TestActors.Ctx(human, "update_trip", "partial-trip-03"), created.EntityId, new UpdateTripRequest
        {
            StartDate = "2027-06-01",
            EndDate = "2027-06-09",
            GroupSizeAdults = 6
        }, CancellationToken.None);

        var trip = await handle.Db.Trips.SingleAsync();
        Assert.Equal("applied", updated.Status);
        Assert.Equal(new DateOnly(2027, 6, 1), trip.StartDate);
        Assert.Equal(new DateOnly(2027, 6, 9), trip.EndDate);
        Assert.Equal(6, trip.GroupSizeAdults);
        Assert.Equal("Group", trip.Title);
    }

    [Fact]
    public async Task Changing_an_existing_date_and_group_size_persists_the_new_values()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var agent = TestActors.Agent();
        var created = await svc.CreateTripAsync(TestActors.Ctx(agent, "create_trip", "change-trip-01"), new CreateTripRequest
        {
            Title = "Himachal",
            StartDate = "2027-04-20",
            EndDate = "2027-04-28",
            GroupSizeAdults = 7
        }, CancellationToken.None);
        await svc.AddDayAsync(TestActors.Ctx(agent, "add_day", "change-day-01"), created.EntityId, new AddDayRequest
        {
            DayNumber = 3,
            Title = "Dainkund",
            Date = "2027-04-22"
        }, CancellationToken.None);

        var day = await svc.AddDayAsync(TestActors.Ctx(agent, "add_day", "change-day-02"), created.EntityId, new AddDayRequest
        {
            DayNumber = 3,
            Date = "2027-05-02T18:30:00Z"
        }, CancellationToken.None);
        var trip = await svc.UpdateTripAsync(TestActors.Ctx(agent, "update_trip", "change-trip-02"), created.EntityId, new UpdateTripRequest
        {
            StartDate = "2027-06-01",
            EndDate = "2027-06-10",
            GroupSizeAdults = 4
        }, CancellationToken.None);

        Assert.Equal("applied", day.Status);
        Assert.Contains("date", day.AppliedFields);
        Assert.Equal(new DateOnly(2027, 5, 2), (await handle.Db.Days.SingleAsync()).Date);
        Assert.Equal("Dainkund", (await handle.Db.Days.SingleAsync()).Title);
        Assert.Equal("applied", trip.Status);
        var stored = await handle.Db.Trips.SingleAsync();
        Assert.Equal(new DateOnly(2027, 6, 1), stored.StartDate);
        Assert.Equal(new DateOnly(2027, 6, 10), stored.EndDate);
        Assert.Equal(4, stored.GroupSizeAdults);
    }
}

public sealed class IdempotencyTests
{
    [Fact]
    public async Task Same_key_and_payload_returns_the_original_trip()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var human = TestActors.Human();
        var request = new CreateTripRequest { Title = "Spiti", Summary = "June" };
        var first = await svc.CreateTripAsync(TestActors.Ctx(human, "create_trip", "same-key-0001"), request, CancellationToken.None);
        var second = await svc.CreateTripAsync(TestActors.Ctx(human, "create_trip", "same-key-0001"), request, CancellationToken.None);

        Assert.Equal("duplicate", second.Status);
        Assert.Equal(first.EntityId, second.EntityId);
        Assert.Equal(1, await handle.Db.Trips.CountAsync());
    }

    [Fact]
    public async Task Same_key_with_different_arguments_is_rejected()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var human = TestActors.Human();
        await svc.CreateTripAsync(TestActors.Ctx(human, "create_trip", "same-key-0002"), new CreateTripRequest { Title = "Spiti" }, CancellationToken.None);

        await Assert.ThrowsAsync<IdempotencyException>(() => svc.CreateTripAsync(
            TestActors.Ctx(human, "create_trip", "same-key-0002"),
            new CreateTripRequest { Title = "Ladakh" },
            CancellationToken.None));
        Assert.Equal(1, await handle.Db.Trips.CountAsync());
    }
}

public sealed class MapLinkBuilderTests
{
    [Fact]
    public void Routes_longer_than_ten_stops_split_and_overlap()
    {
        var points = Enumerable.Range(1, 12).Select(number => $"Stop {number}").ToList();
        var parts = MapLinkBuilder.Build(points, 10);

        Assert.Equal(2, parts.Count);
        Assert.Equal(10, parts[0].Points.Count);
        Assert.Equal("Stop 10", parts[1].Points[0]);
        Assert.Equal(3, parts[1].Points.Count);
        Assert.Equal(1, parts[0].Part);
        Assert.Equal(2, parts[0].Of);
        Assert.StartsWith("https://www.google.com/maps/dir/", parts[0].Url);
        Assert.Contains("Stop%2010", parts[0].Url);
        Assert.DoesNotContain("travelmode", parts[0].Url);
    }
}

public sealed class ConnectionStringTests
{
    [Fact]
    public void Postgres_url_becomes_an_npgsql_connection_string()
    {
        var internalUrl = PostgresConnection.Normalize("postgres://trip:p%40ss@dpg-abc-a/trip_planner");
        Assert.Contains("Host=dpg-abc-a", internalUrl);
        Assert.Contains("Password=p@ss", internalUrl);
        Assert.Contains("Database=trip_planner", internalUrl);
        Assert.Contains("SSL Mode=Disable", internalUrl, StringComparison.OrdinalIgnoreCase);

        var external = PostgresConnection.Normalize("postgresql://trip:secret@db.example.com:5433/trip_planner?sslmode=require");
        Assert.Contains("Port=5433", external);
        Assert.Contains("SSL Mode=Require", external, StringComparison.OrdinalIgnoreCase);
        Assert.Equal("Host=localhost;Database=trip", PostgresConnection.Normalize("Host=localhost;Database=trip"));
    }
}

internal static class TestActors
{
    public static ActorPrincipal Human() => new(Guid.Parse("00000000-0000-7000-8000-000000000010"), "You", "user", true, "trips:read,trips:write");

    public static ActorPrincipal Agent() => new(Guid.Parse("00000000-0000-7000-8000-000000000020"), "Grok Bot", "agent", false, "trips:read,trips:write");

    public static WriteContext Ctx(ActorPrincipal actor, string tool, string key, long? expectedVersion = null) =>
        new(actor, tool, key, actor.Name, expectedVersion, new SourceInput { Agent = actor.Name, Note = "test" });
}

internal sealed class TestDb : IAsyncDisposable
{
    private readonly SqliteConnection _connection;
    public AppDbContext Db { get; }

    private TestDb(SqliteConnection connection, AppDbContext db)
    {
        _connection = connection;
        Db = db;
    }

    public static TestDb Open()
    {
        var connection = new SqliteConnection("Data Source=:memory:");
        connection.Open();
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        var db = new AppDbContext(options);
        db.Database.EnsureCreated();
        return new TestDb(connection, db);
    }

    public async ValueTask DisposeAsync()
    {
        await Db.DisposeAsync();
        await _connection.DisposeAsync();
    }
}
