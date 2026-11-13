using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace TripPlanner.Tests;

public sealed class SpaFallbackTests : IAsyncLifetime
{
    private readonly string _root;
    private readonly string? _previousDatabaseUrl;
    private readonly string? _previousEnvironment;
    private readonly WebApplicationFactory<Program> _factory;

    public SpaFallbackTests()
    {
        _previousDatabaseUrl = Environment.GetEnvironmentVariable("DATABASE_URL");
        _previousEnvironment = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT");
        Environment.SetEnvironmentVariable("DATABASE_URL", "Host=127.0.0.1;Port=1;Database=unused;Username=trip;Password=trip;SSL Mode=Disable");
        Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", "Testing");
        _root = Path.Combine(Path.GetTempPath(), "trip-planner-spa-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(_root, "wwwroot"));
        File.WriteAllText(Path.Combine(_root, "wwwroot", "index.html"), "<!doctype html><title>Trip Planner</title><h1>Trip Planner</h1>");
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseContentRoot(_root);
        });
    }

    public Task InitializeAsync() => Task.CompletedTask;

    [Fact]
    public async Task Trip_deep_link_serves_index_html_and_api_stays_an_api()
    {
        var client = _factory.CreateClient();
        var page = await client.GetAsync("/trips/00000000-0000-7000-8000-000000000099");
        var html = await page.Content.ReadAsStringAsync();
        Assert.Equal(System.Net.HttpStatusCode.OK, page.StatusCode);
        Assert.Contains("text/html", page.Content.Headers.ContentType?.MediaType);
        Assert.Contains("Trip Planner", html);

        var api = await client.GetAsync("/api/v1/trips");
        var body = await api.Content.ReadAsStringAsync();
        Assert.Equal(System.Net.HttpStatusCode.Unauthorized, api.StatusCode);
        Assert.DoesNotContain("<title>Trip Planner</title>", body);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        Environment.SetEnvironmentVariable("DATABASE_URL", _previousDatabaseUrl);
        Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", _previousEnvironment);
        if (Directory.Exists(_root))
        {
            Directory.Delete(_root, recursive: true);
        }
    }
}
