using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Mindspace.Api.Auth;

namespace Mindspace.Tests;

public sealed class SharedAuthFailureTests
{
    [Fact]
    public async Task Timeout_returns_retry_hint_and_does_not_log_credentials_or_exception_details()
    {
        var log = new RecordingLogger();
        using var client = new HttpClient(new Handler((_, _) => throw new TaskCanceledException("secret-password")));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var auth = Create(client, cache, log);
        var reply = await auth.AuthenticateAsync("login", new { identifier = "private@example.test", password = "secret-password" }, CancellationToken.None);
        Assert.Equal(503, reply.Status);
        Assert.Contains("try again", reply.Error);
        Assert.Single(log.Messages);
        Assert.Contains("timeout", log.Messages[0]);
        Assert.DoesNotContain("secret-password", string.Join("", log.Messages));
        Assert.DoesNotContain("private@example.test", string.Join("", log.Messages));
    }

    [Fact]
    public async Task Caller_cancellation_is_not_misreported_as_service_failure()
    {
        var log = new RecordingLogger();
        using var client = new HttpClient(new Handler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK))));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var auth = Create(client, cache, log);
        using var cancelled = new CancellationTokenSource();
        cancelled.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => auth.AuthenticateAsync("login", new { }, cancelled.Token));
        Assert.Empty(log.Messages);
    }

    [Theory]
    [InlineData(503, "service-unavailable-response-with-secret")]
    [InlineData(200, "{\"tokens\":{\"accessToken\":\"secret-access\",\"refreshToken\":\"secret-refresh\",\"expiresIn\":\"not-a-number\"}}")]
    public async Task Diagnostics_record_failure_category_without_response_bodies(int status, string body)
    {
        var log = new RecordingLogger();
        using var client = new HttpClient(new Handler((_, _) => Task.FromResult(new HttpResponseMessage((HttpStatusCode)status) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") })));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var reply = await Create(client, cache, log).AuthenticateAsync("login", new { }, CancellationToken.None);
        Assert.Equal(503, reply.Status);
        Assert.Single(log.Messages);
        Assert.Contains("auth/login", log.Messages[0]);
        Assert.DoesNotContain("secret", string.Join("", log.Messages));
    }

    private static SharedAuthApi Create(HttpClient client, IMemoryCache cache, ILogger<SharedAuthApi> logger)
        => new(client, new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["SharedAuth:BaseUrl"] = "https://identity.example.test" }).Build(), new TestEnvironment(), cache, logger);

    private sealed class Handler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => send(request, cancellationToken);
    }
    private sealed class RecordingLogger : ILogger<SharedAuthApi>
    {
        public List<string> Messages { get; } = [];
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel level) => true;
        public void Log<TState>(LogLevel level, EventId id, TState state, Exception? exception, Func<TState, Exception?, string> formatter) => Messages.Add(formatter(state, exception));
    }
    private sealed class TestEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";
        public string ApplicationName { get; set; } = "Tests";
        public string ContentRootPath { get; set; } = ".";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
