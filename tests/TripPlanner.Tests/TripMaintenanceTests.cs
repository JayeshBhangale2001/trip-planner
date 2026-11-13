using Microsoft.EntityFrameworkCore;
using TripPlanner.Domain;
using TripPlanner.Infrastructure.Trips;

namespace TripPlanner.Tests;

public sealed class TripMaintenanceTests
{
    [Fact]
    public async Task Link_duplicates_are_per_target_and_can_move_or_delete()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var actor = TestActors.Human();
        var trip = await svc.CreateTripAsync(TestActors.Ctx(actor, "create_trip", "maint-trip-01"), new CreateTripRequest { Title = "Links" }, CancellationToken.None);
        var placeA = await svc.AddPlaceAsync(TestActors.Ctx(actor, "add_place", "maint-place-a1"), trip.EntityId, new AddPlaceRequest { Name = "Khajjiar" }, CancellationToken.None);
        var placeB = await svc.AddPlaceAsync(TestActors.Ctx(actor, "add_place", "maint-place-b1"), trip.EntityId, new AddPlaceRequest { Name = "Chamba" }, CancellationToken.None);
        const string url = "https://example.test/khajjiar";

        var first = await svc.AddLinkAsync(TestActors.Ctx(actor, "add_link", "maint-link-0001"), trip.EntityId, new AddLinkRequest
        {
            Url = url,
            Label = "Meadow",
            Kind = "photo",
            EntityType = "place",
            EntityId = placeA.EntityId
        }, CancellationToken.None);
        var again = await svc.AddLinkAsync(TestActors.Ctx(actor, "add_link", "maint-link-0002"), trip.EntityId, new AddLinkRequest
        {
            Url = url,
            Label = "Meadow",
            Kind = "photo",
            EntityType = "place",
            EntityId = placeA.EntityId
        }, CancellationToken.None);
        var other = await svc.AddLinkAsync(TestActors.Ctx(actor, "add_link", "maint-link-0003"), trip.EntityId, new AddLinkRequest
        {
            Url = url,
            Label = "Town",
            Kind = "history",
            EntityType = "place",
            EntityId = placeB.EntityId
        }, CancellationToken.None);

        Assert.Equal(first.EntityId, again.EntityId);
        Assert.NotEqual(first.EntityId, other.EntityId);
        Assert.Equal(2, await handle.Db.Links.CountAsync());

        const string movable = "https://example.test/movable";
        await svc.AddLinkAsync(TestActors.Ctx(actor, "add_link", "maint-link-0004"), trip.EntityId, new AddLinkRequest
        {
            Url = movable,
            Label = "On the place",
            Kind = "photo",
            EntityType = "place",
            EntityId = placeA.EntityId
        }, CancellationToken.None);
        var day = await svc.AddDayAsync(TestActors.Ctx(actor, "add_day", "maint-day-0001"), trip.EntityId, new AddDayRequest { DayNumber = 1, Title = "Drive" }, CancellationToken.None);
        var moved = await svc.AddLinkAsync(TestActors.Ctx(actor, "add_link", "maint-link-0005"), trip.EntityId, new AddLinkRequest
        {
            Url = movable,
            Label = "Moved",
            Kind = "map",
            EntityType = "day",
            EntityId = day.EntityId,
            Reattach = true
        }, CancellationToken.None);
        var movedLink = await handle.Db.Links.SingleAsync(link => link.Url == movable);
        Assert.Equal(moved.EntityId, movedLink.Id);
        Assert.Equal(day.EntityId, movedLink.EntityId);
        Assert.Equal("day", movedLink.EntityType);
        Assert.Equal("Moved", movedLink.Label);
        Assert.Equal(2, await handle.Db.Links.CountAsync(link => link.Url == url));

        var updated = await svc.UpdateLinkAsync(TestActors.Ctx(actor, "update_link", "maint-link-0006"), trip.EntityId, new UpdateLinkRequest
        {
            LinkId = other.EntityId,
            Label = "Town history",
            Kind = "history"
        }, CancellationToken.None);
        Assert.Contains("label", updated.AppliedFields);
        Assert.Equal("Town history", (await handle.Db.Links.SingleAsync(link => link.Id == other.EntityId)).Label);

        await svc.AddLinkAsync(TestActors.Ctx(actor, "add_link", "maint-link-0007"), trip.EntityId, new AddLinkRequest
        {
            Url = "https://example.test/loose",
            Label = "Loose"
        }, CancellationToken.None);
        var removed = await svc.DeleteLinksAsync(TestActors.Ctx(actor, "delete_link", "maint-link-0008"), trip.EntityId, new DeleteLinkRequest { Unattached = true }, CancellationToken.None);
        Assert.Equal("applied", removed.Status);
        Assert.Equal(0, await handle.Db.Links.CountAsync(link => link.EntityId == null));

        await svc.DeleteLinksAsync(TestActors.Ctx(actor, "delete_link", "maint-link-0009"), trip.EntityId, new DeleteLinkRequest
        {
            EntityType = "place",
            EntityId = placeB.EntityId
        }, CancellationToken.None);
        await svc.DeleteLinksAsync(TestActors.Ctx(actor, "delete_link", "maint-link-0010"), trip.EntityId, new DeleteLinkRequest { LinkId = moved.EntityId }, CancellationToken.None);
        await svc.DeleteLinksAsync(TestActors.Ctx(actor, "delete_link", "maint-link-0011"), trip.EntityId, new DeleteLinkRequest
        {
            EntityType = "place",
            EntityId = placeA.EntityId
        }, CancellationToken.None);
        Assert.Equal(0, await handle.Db.Links.CountAsync());
        Assert.Equal(4, await handle.Db.Links.IgnoreQueryFilters().CountAsync(link => link.DeletedAt != null));
        Assert.Contains("delete", await handle.Db.ChangeLogs.Select(log => log.Op).ToListAsync());
        Assert.True(await handle.Db.Sources.AnyAsync());
    }

    [Fact]
    public async Task Deletes_record_provenance_and_stops_keep_unique_positions()
    {
        await using var handle = TestDb.Open();
        var svc = new TripWriteService(handle.Db, new NoopTripChangeNotifier());
        var actor = TestActors.Human();
        var trip = await svc.CreateTripAsync(TestActors.Ctx(actor, "create_trip", "order-trip-01"), new CreateTripRequest { Title = "Order" }, CancellationToken.None);
        await svc.AddDayAsync(TestActors.Ctx(actor, "add_day", "order-day-0001"), trip.EntityId, new AddDayRequest
        {
            DayNumber = 1,
            Title = "Drive",
            Notes = "See [the meadow](https://example.test/meadow) before dark."
        }, CancellationToken.None);

        var names = new[] { "Alpha", "Beta", "Gamma" };
        var ids = new List<Guid>();
        for (var i = 0; i < names.Length; i++)
        {
            var added = await svc.AddStopAsync(TestActors.Ctx(actor, "add_stop", $"order-stop-{i:00}01"), trip.EntityId, new AddStopRequest { DayNumber = 1, Name = names[i] }, CancellationToken.None);
            ids.Add(added.EntityId);
        }

        var inserted = await svc.AddStopAsync(TestActors.Ctx(actor, "add_stop", "order-stop-0401"), trip.EntityId, new AddStopRequest { DayNumber = 1, Name = "First", Position = 1 }, CancellationToken.None);
        var seqs = await handle.Db.Stops.OrderBy(stop => stop.Seq).Select(stop => new { stop.Name, stop.Seq }).ToListAsync();
        Assert.Equal(["First", "Alpha", "Beta", "Gamma"], seqs.Select(stop => stop.Name).ToArray());
        Assert.Equal([1, 2, 3, 4], seqs.Select(stop => stop.Seq).ToArray());

        ids.Reverse();
        await svc.ReorderStopsAsync(TestActors.Ctx(actor, "reorder_stops", "order-stop-0501"), trip.EntityId, new ReorderStopsRequest { DayNumber = 1, StopIds = ids }, CancellationToken.None);
        var after = await handle.Db.Stops.OrderBy(stop => stop.Seq).Select(stop => stop.Name).ToListAsync();
        Assert.Equal(["Gamma", "Beta", "Alpha", "First"], after);

        var note = await svc.AddNoteAsync(TestActors.Ctx(actor, "add_note", "order-note-0001"), trip.EntityId, new AddNoteRequest { Title = "Packing", BodyMd = "Jackets" }, CancellationToken.None);
        var place = await svc.AddPlaceAsync(TestActors.Ctx(actor, "add_place", "order-place-01"), trip.EntityId, new AddPlaceRequest { Name = "Dalhousie" }, CancellationToken.None);
        await svc.DeleteStopAsync(TestActors.Ctx(actor, "delete_stop", "order-del-stop1"), inserted.EntityId, CancellationToken.None);
        await svc.DeleteNoteAsync(TestActors.Ctx(actor, "delete_note", "order-del-note1"), note.EntityId, CancellationToken.None);
        await svc.DeletePlaceAsync(TestActors.Ctx(actor, "delete_place", "order-del-plac1"), place.EntityId, CancellationToken.None);

        var left = await handle.Db.Stops.OrderBy(stop => stop.Seq).Select(stop => stop.Seq).ToListAsync();
        Assert.Equal([1, 2, 3], left);
        Assert.Equal(0, await handle.Db.Notes.CountAsync());
        Assert.Equal(0, await handle.Db.Places.CountAsync());
        Assert.Equal(3, await handle.Db.ChangeLogs.CountAsync(log => log.Op == "delete"));

        var detail = await new TripQueryService(handle.Db).GetTripAsync(actor, trip.EntityId, null, null, CancellationToken.None);
        Assert.Equal("See [the meadow](https://example.test/meadow) before dark.", detail.Days.Single().Notes);

        await svc.AddDayAsync(TestActors.Ctx(actor, "update_day", "order-day-0002"), trip.EntityId, new AddDayRequest { DayNumber = 1, Notes = "Updated notes" }, CancellationToken.None);
        detail = await new TripQueryService(handle.Db).GetTripAsync(actor, trip.EntityId, null, null, CancellationToken.None);
        Assert.Equal("Updated notes", detail.Days.Single().Notes);
        Assert.Equal("Drive", detail.Days.Single().Title);
    }

    [Fact]
    public async Task A_large_trip_with_duplicate_field_keys_still_loads()
    {
        await using var handle = TestDb.Open();
        var now = DateTimeOffset.Parse("2027-04-20T00:00:00Z");
        var trip = new Trip
        {
            Id = Guid.CreateVersion7(),
            Title = "Busy trip",
            Status = "planning",
            TravelStyle = "package",
            Currency = "INR",
            Timezone = "Asia/Kolkata",
            TagsJson = "[]",
            Version = 246,
            FieldMetaJson = """{"fields":{"summary":{"owner":"user","actor":"You","at":"2027-04-20T00:00:00Z"},"Summary":{"owner":"agent","actor":"Bot","at":"2027-04-21T00:00:00Z"}}}""",
            CreatedAt = now,
            UpdatedAt = now
        };
        handle.Db.Trips.Add(trip);
        for (var i = 0; i < 250; i++)
        {
            var id = Guid.CreateVersion7();
            handle.Db.Places.Add(new Place
            {
                Id = id,
                TripId = trip.Id,
                Name = $"Place {i}",
                FieldMetaJson = "{}",
                CreatedAt = now,
                UpdatedAt = now,
                Version = 1
            });
            handle.Db.Links.Add(new Link
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                EntityType = "place",
                EntityId = id,
                Kind = i % 2 == 0 ? "map" : "flight",
                Label = $"Link {i}",
                Url = $"https://example.test/{i}",
                Origin = "agent",
                FieldMetaJson = "{}",
                CreatedAt = now,
                UpdatedAt = now,
                Version = 1
            });
            handle.Db.Notes.Add(new Note
            {
                Id = Guid.CreateVersion7(),
                TripId = trip.Id,
                Title = $"Note {i}",
                BodyMd = "Body",
                Kind = "research",
                FieldMetaJson = "{}",
                CreatedAt = now,
                UpdatedAt = now,
                Version = 1
            });
        }

        await handle.Db.SaveChangesAsync();
        var detail = await new TripQueryService(handle.Db).GetTripAsync(TestActors.Human(), trip.Id, null, "https://trip-planner-fp1g.onrender.com", CancellationToken.None);
        Assert.Equal(246, detail.Version);
        Assert.Equal(250, detail.Places.Count);
        Assert.Equal(250, detail.Links.Count);
        Assert.Equal(250, detail.Notes.Count);
        Assert.True(detail.FieldMeta.ContainsKey("summary"));
    }
}
