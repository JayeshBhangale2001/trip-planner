using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Mindspace.Api.Auth;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Tests;

public sealed class SharedAuthFlowTests
{
    [Fact]
    public async Task Web_login_keeps_refresh_in_a_cookie_and_opens_the_accounts_personal_vault()
    {
        Environment.SetEnvironmentVariable("DATABASE_URL", "Host=127.0.0.1;Port=1;Database=unused;Username=mindspace;Password=mindspace");
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("SharedAuth:BaseUrl", "https://identity.example.test");
            builder.ConfigureServices(services =>
            {
                var remove = services.Where(descriptor => descriptor.ServiceType == typeof(AppDbContext)
                    || descriptor.ServiceType == typeof(DbContextOptions<AppDbContext>)
                    || (descriptor.ServiceType.IsGenericType && descriptor.ServiceType.GetGenericTypeDefinition().Name.Contains("IDbContextOptionsConfiguration"))).ToList();
                foreach (var descriptor in remove) services.Remove(descriptor);
                services.AddDbContext<AppDbContext>(options => options.UseSqlite(connection));
                services.AddHttpClient<SharedAuthApi>().ConfigurePrimaryHttpMessageHandler(() => new FakeIdentity());
            });
        });
        using (var scope = factory.Services.CreateScope())
            await VaultSchema.EnsureAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>());

        using var client = factory.CreateClient(new() { BaseAddress = new Uri("https://localhost") });
        var loginBody = new { identifier = "person@example.test", password = "local fixture password" };
        using var rejected = await client.PostAsJsonAsync("/api/auth/login", loginBody);
        Assert.Equal(HttpStatusCode.Forbidden, rejected.StatusCode);

        using var readiness = await client.GetAsync("/api/auth/ready");
        Assert.Equal(HttpStatusCode.OK, readiness.StatusCode);
        Assert.Equal("no-store", readiness.Headers.CacheControl.ToString());
        using (var status = JsonDocument.Parse(await readiness.Content.ReadAsStringAsync()))
        {
            Assert.True(status.RootElement.GetProperty("enabled").GetBoolean());
            Assert.True(status.RootElement.GetProperty("ready").GetBoolean());
        }

        client.DefaultRequestHeaders.Add("X-Mindspace-Auth", "web");
        using var login = await client.PostAsJsonAsync("/api/auth/login", loginBody);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var cookie = Assert.Single(login.Headers.GetValues("Set-Cookie"));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("refreshToken", await login.Content.ReadAsStringAsync());

        using var refreshed = await client.PostAsJsonAsync("/api/auth/refresh", new { });
        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
        Assert.DoesNotContain("rotated-refresh", await refreshed.Content.ReadAsStringAsync());
        var rotatedCookie = Assert.Single(refreshed.Headers.GetValues("Set-Cookie"));
        Assert.Contains("rotated-refresh", rotatedCookie);

        using var nativeClient = factory.CreateClient(new() { BaseAddress = new Uri("https://localhost") });
        nativeClient.DefaultRequestHeaders.Add("X-Mindspace-Auth", "native");
        nativeClient.DefaultRequestHeaders.Add("Origin", "https://localhost");
        using var nativeLogin = await nativeClient.PostAsJsonAsync("/api/auth/login", loginBody);
        Assert.Equal(HttpStatusCode.OK, nativeLogin.StatusCode);
        Assert.False(nativeLogin.Headers.TryGetValues("Set-Cookie", out _));
        using var nativeLoginBody = JsonDocument.Parse(await nativeLogin.Content.ReadAsStringAsync());
        Assert.Equal("first-refresh", nativeLoginBody.RootElement.GetProperty("tokens").GetProperty("refreshToken").GetString());
        using var nativeRefresh = await nativeClient.PostAsJsonAsync("/api/auth/refresh", new { refreshToken = "first-refresh" });
        Assert.Equal(HttpStatusCode.OK, nativeRefresh.StatusCode);
        using var nativeRefreshBody = JsonDocument.Parse(await nativeRefresh.Content.ReadAsStringAsync());
        Assert.Equal("rotated-refresh", nativeRefreshBody.RootElement.GetProperty("tokens").GetProperty("refreshToken").GetString());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "eyJfixture.session.signature");
        using var vault = await client.GetAsync("/api/vault/snapshot");
        Assert.Equal(HttpStatusCode.OK, vault.StatusCode);
        var payload = await vault.Content.ReadAsStringAsync();
        Assert.Contains("\"displayName\":\"Personal\"", payload);
        Assert.Contains("\"role\":\"owner\"", payload);
        using var snapshot = JsonDocument.Parse(payload);
        var name = snapshot.RootElement.GetProperty("name").GetString();
        using var sharing = await client.GetAsync($"/api/vault/sharing?vault={name}");
        Assert.Equal(HttpStatusCode.OK, sharing.StatusCode);
        using var invite = await client.PostAsJsonAsync("/api/vault/sharing/invites",
            new { vault = name, email = "guest@example.test", role = "viewer" });
        Assert.Equal(HttpStatusCode.OK, invite.StatusCode);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "eyJguest.session.signature");
        using var forbidden = await client.GetAsync($"/api/vault/sharing?vault={name}");
        Assert.Equal(HttpStatusCode.NotFound, forbidden.StatusCode);
        using var invitation = JsonDocument.Parse(await invite.Content.ReadAsStringAsync());
        var code = invitation.RootElement.GetProperty("code").GetString();
        using var accepted = await client.PostAsJsonAsync("/api/vault/sharing/accept", new { code });
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        using var shared = await client.GetAsync($"/api/vault/snapshot?vault={name}");
        Assert.Equal(HttpStatusCode.OK, shared.StatusCode);
        Assert.Contains("\"role\":\"viewer\"", await shared.Content.ReadAsStringAsync());
    }

    private sealed class FakeIdentity : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            switch (request.RequestUri?.AbsolutePath)
            {
                case "/auth/login":
                    Assert.Contains("\"client\":\"mindspace\"", await request.Content!.ReadAsStringAsync(cancellationToken));
                    return Reply(new { tokens = new { accessToken = "eyJfixture.session.signature", refreshToken = "first-refresh", expiresIn = 900 } });
                case "/auth/refresh":
                    Assert.Contains("first-refresh", await request.Content!.ReadAsStringAsync(cancellationToken));
                    return Reply(new { accessToken = "eyJfixture.session.signature", refreshToken = "rotated-refresh", expiresIn = 900 });
                case "/auth/mindspace/session":
                    if (request.Headers.Authorization?.Parameter == "mindspace-readiness-probe-intentionally-invalid-token")
                        return new HttpResponseMessage(HttpStatusCode.Unauthorized);
                    if (request.Headers.Authorization?.Parameter == "eyJguest.session.signature")
                        return Reply(new { subject = "guest-2", email = "guest@example.test", name = "Guest", expiresAt = DateTimeOffset.UtcNow.AddMinutes(15) });
                    Assert.Equal("eyJfixture.session.signature", request.Headers.Authorization?.Parameter);
                    return Reply(new { subject = "person-1", email = "person@example.test", name = "Person", expiresAt = DateTimeOffset.UtcNow.AddMinutes(15) });
                default:
                    return new HttpResponseMessage(HttpStatusCode.NotFound);
            }
        }

        private static HttpResponseMessage Reply(object body) => new(HttpStatusCode.OK) { Content = JsonContent.Create(body) };
    }
}
