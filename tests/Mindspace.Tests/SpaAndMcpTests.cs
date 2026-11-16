using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Mindspace.Api;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Tests;

public sealed class SpaAndMcpTests : IAsyncLifetime
{
    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly WebApplicationFactory<Program> _factory;

    public SpaAndMcpTests()
    {
        Environment.SetEnvironmentVariable("ADMIN_TOKEN", "test-admin-token");
        Environment.SetEnvironmentVariable("DATABASE_URL", "Host=127.0.0.1;Port=1;Database=unused;Username=mindspace;Password=mindspace");
        Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", "Testing");
        _connection.Open();
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ADMIN_TOKEN", "test-admin-token");
            builder.ConfigureServices(services =>
            {
                var remove = services.Where(descriptor =>
                    descriptor.ServiceType == typeof(AppDbContext) ||
                    descriptor.ServiceType == typeof(DbContextOptions<AppDbContext>) ||
                    (descriptor.ServiceType.IsGenericType && descriptor.ServiceType.GetGenericTypeDefinition().Name.Contains("IDbContextOptionsConfiguration"))).ToList();
                foreach (var descriptor in remove) services.Remove(descriptor);
                services.AddDbContext<AppDbContext>(options => options.UseSqlite(_connection));
            });
        });
    }

    public async Task InitializeAsync()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await VaultSchema.EnsureAsync(db);
    }

    [Fact]
    public async Task Unknown_pages_serve_the_app_and_api_requires_a_token()
    {
        var client = _factory.CreateClient();
        var page = await client.GetAsync("/v/Mindspace/Welcome.md");
        var html = await page.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, page.StatusCode);
        Assert.Contains("text/html", page.Content.Headers.ContentType?.MediaType);
        Assert.Contains("Mindspace", html);

        var api = await client.GetAsync("/api/vault/snapshot");
        Assert.Equal(HttpStatusCode.Unauthorized, api.StatusCode);
        var mcp = await client.GetAsync("/mcp");
        Assert.Equal(HttpStatusCode.Unauthorized, mcp.StatusCode);
        var health = await client.GetAsync("/healthz");
        Assert.Equal(HttpStatusCode.OK, health.StatusCode);
    }

    [Fact]
    public async Task Mcp_lists_vault_tools_and_can_write_a_note()
    {
        var client = _factory.CreateClient();
        var list = await PostMcp(client, """{"jsonrpc":"2.0","id":1,"method":"tools/list"}""");
        Assert.Contains("list_files", list);
        Assert.Contains("write_canvas", list);
        Assert.Contains("get_daily_note", list);
        Assert.Contains("list_vaults", list);
        Assert.Contains("create_vault", list);
        Assert.Contains("rename_vault", list);
        Assert.Contains("delete_vault", list);
        Assert.Contains("import_files", list);

        var created = await PostMcp(client, """
            {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_note","arguments":{"path":"From MCP.md","content":"# From MCP\n\nSee [[Welcome]]."}}}
            """);
        Assert.Contains("From MCP.md", created);

        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var note = await db.VaultFiles.SingleAsync(file => file.Path == "From MCP.md");
        Assert.Contains("[[Welcome]]", note.Text);
    }

    [Fact]
    public async Task Authenticated_put_saves_a_note()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "test-admin-token");
        var put = await client.PutAsync("/api/vault/file?path=Rest.md", new StringContent("# Rest\n", Encoding.UTF8, "text/markdown"));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var got = await client.GetAsync("/api/vault/file?path=Rest.md");
        Assert.Equal("# Rest\n", await got.Content.ReadAsStringAsync());

        var created = await PostMcp(client, """
            {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_vault","arguments":{"name":"Scratch","template":"empty"}}}
            """);
        Assert.Contains("Scratch", created);
        var blocked = await PostMcp(client, """
            {"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"delete_vault","arguments":{"vault":"Scratch","confirm":false}}}
            """);
        Assert.Contains("confirm", blocked);
        var imported = await PostMcp(client, """
            {"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"import_files","arguments":{"vault":"Scratch","files_json":"[{\"path\":\"Hello.md\",\"content\":\"hi\"}]","conflict":"skip"}}}
            """);
        Assert.Contains("Hello.md", imported);
        using var check = _factory.Services.CreateScope();
        var files = check.ServiceProvider.GetRequiredService<AppDbContext>().VaultFiles;
        Assert.Contains(await files.ToListAsync(), file => file.Path == "Hello.md" && file.Text == "hi");
        var session = await client.GetStringAsync("/api/session");
        Assert.Contains("true", session);
    }

    [Fact]
    public async Task Capacitor_origins_can_call_the_api_and_still_need_a_token()
    {
        Assert.True(CapacitorCors.IsAllowed("https://localhost"));
        Assert.True(CapacitorCors.IsAllowed("http://localhost"));
        Assert.True(CapacitorCors.IsAllowed("capacitor://localhost"));
        Assert.True(CapacitorCors.IsAllowed("https://localhost:4200"));
        Assert.True(CapacitorCors.IsAllowed("http://127.0.0.1:8080"));
        Assert.False(CapacitorCors.IsAllowed("https://evil.example"));
        Assert.False(CapacitorCors.IsAllowed("https://localhost.evil.example"));
        Assert.False(CapacitorCors.IsAllowed(null));

        var client = _factory.CreateClient();
        var preflight = new HttpRequestMessage(HttpMethod.Options, "/api/vaults");
        preflight.Headers.Add("Origin", "https://localhost");
        preflight.Headers.Add("Access-Control-Request-Method", "GET");
        preflight.Headers.Add("Access-Control-Request-Headers", "authorization");
        var allowed = await client.SendAsync(preflight);
        Assert.Equal(HttpStatusCode.NoContent, allowed.StatusCode);
        Assert.Equal("https://localhost", allowed.Headers.GetValues("Access-Control-Allow-Origin").Single());

        var denied = new HttpRequestMessage(HttpMethod.Get, "/api/vaults");
        denied.Headers.Add("Origin", "https://localhost");
        var unauthorized = await client.SendAsync(denied);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);
        Assert.Equal("https://localhost", unauthorized.Headers.GetValues("Access-Control-Allow-Origin").Single());

        var evil = new HttpRequestMessage(HttpMethod.Get, "/api/vaults");
        evil.Headers.Add("Origin", "https://evil.example");
        var blocked = await client.SendAsync(evil);
        Assert.Equal(HttpStatusCode.Unauthorized, blocked.StatusCode);
        Assert.False(blocked.Headers.Contains("Access-Control-Allow-Origin"));
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _connection.DisposeAsync();
    }

    private static async Task<string> PostMcp(HttpClient client, string json)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/mcp")
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json")
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", "test-admin-token");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));
        var response = await client.SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, body);
        return body;
    }
}
