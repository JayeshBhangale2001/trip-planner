using Microsoft.EntityFrameworkCore;
using TripPlanner.Infrastructure.Seed;

namespace TripPlanner.Tests;

public sealed class SeedTests
{
    [Fact]
    public async Task Himachal_seed_imports_once_and_includes_routes_days_and_quotes()
    {
        await using var handle = TestDb.Open();
        var seeder = new HimachalSeeder(handle.Db);
        await seeder.SeedAsync(CancellationToken.None);
        await seeder.SeedAsync(CancellationToken.None);

        var trip = await handle.Db.Trips.SingleAsync();
        Assert.Equal(HimachalSeeder.SeedKey, trip.SeedKey);
        Assert.Equal(7, trip.GroupSizeAdults);
        Assert.Equal("package", trip.TravelStyle);
        Assert.Equal(10, await handle.Db.RouteOptions.CountAsync());
        Assert.Equal(9, await handle.Db.Days.CountAsync());
        Assert.True(await handle.Db.Stops.CountAsync() > 10);
        Assert.True(await handle.Db.PackageQuotes.CountAsync() >= 10);
        Assert.Contains("A", await handle.Db.RouteOptions.Select(route => route.Code).ToListAsync());
        Assert.Contains("G1", await handle.Db.RouteOptions.Select(route => route.Code).ToListAsync());
        Assert.True(await handle.Db.Links.CountAsync(link => link.Kind == "map") > 10);
        Assert.DoesNotContain("train", trip.Summary ?? "", StringComparison.OrdinalIgnoreCase);
    }
}
