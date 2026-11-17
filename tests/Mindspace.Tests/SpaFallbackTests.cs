using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Mindspace.Tests;

public sealed class SpaFallbackTests : IAsyncLifetime
{
    private readonly string _root;
    private readonly WebApplicationFactory<Program> _factory;

    public SpaFallbackTests()
    {
        Environment.SetEnvironmentVariable("ADMIN_TOKEN", "test-admin-token");
        Environment.SetEnvironmentVariable("DATABASE_URL", "Host=127.0.0.1;Port=1;Database=unused;Username=mindspace;Password=mindspace");
        Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", "Testing");
        _root = Path.Combine(Path.GetTempPath(), "mindspace-spa-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(_root, "wwwroot"));
        File.WriteAllText(Path.Combine(_root, "wwwroot", "index.html"), "<!doctype html><title>Mindspace</title><h1>Mindspace</h1>");
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ADMIN_TOKEN", "test-admin-token");
            builder.UseContentRoot(_root);
        });
    }

    public Task InitializeAsync() => Task.CompletedTask;

    [Fact]
    public async Task Deep_link_serves_index_html_and_the_api_stays_an_api()
    {
        var client = _factory.CreateClient();
        var page = await client.GetAsync("/notes/welcome");
        var html = await page.Content.ReadAsStringAsync();
        Assert.Equal(System.Net.HttpStatusCode.OK, page.StatusCode);
        Assert.Contains("text/html", page.Content.Headers.ContentType?.MediaType);
        Assert.Contains("Mindspace", html);

        var database = await client.GetAsync("/v/Mindspace/Trips.database.json");
        Assert.Equal(System.Net.HttpStatusCode.OK, database.StatusCode);
        Assert.Contains("text/html", database.Content.Headers.ContentType?.MediaType);

        var api = await client.GetAsync("/api/vault/snapshot");
        var body = await api.Content.ReadAsStringAsync();
        Assert.Equal(System.Net.HttpStatusCode.Unauthorized, api.StatusCode);
        Assert.DoesNotContain("<title>Mindspace</title>", body);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
