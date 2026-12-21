using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Connectors;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

/// <summary>Mock-HTTP contract tests for the real Wallet by BudgetBakers connector.
/// No live Wallet writes happen here: every response is synthetic.</summary>
public sealed class ConnectorWalletTests
{
    private const string Token = "wallet-token-synthetic-1234567890";
    private const string Marker = "wallet-sms-sync:11111111-2222-3333-4444-555555555555";

    private sealed class FakeHandler : HttpMessageHandler
    {
        public Queue<Func<HttpRequestMessage, HttpResponseMessage>> Responses { get; } = new();
        public List<(string Method, string Url, string? Authorization, string Body)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            Requests.Add((request.Method.Method, request.RequestUri!.ToString(), request.Headers.Authorization?.ToString(), body));
            var respond = Responses.Count > 0 ? Responses.Dequeue() : _ => Json("""{"results":[{"inputIndex":0,"id":"rec-default"}]}""");
            return respond(request);
        }
    }

    private static HttpResponseMessage Json(string body, HttpStatusCode status = HttpStatusCode.OK, Action<HttpResponseMessage>? configure = null)
    {
        var response = new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        configure?.Invoke(response);
        return response;
    }

    private static VaultAccessContext Access(string subject)
    {
        var access = new VaultAccessContext();
        access.SetActor(new Actor(Guid.NewGuid(), subject, false, subject, subject + "@example.test"));
        return access;
    }

    private static IDataProtectionProvider Protector() =>
        new ServiceCollection().AddDataProtection().Services.BuildServiceProvider().GetRequiredService<IDataProtectionProvider>();

    private static string Subject() => "user-" + Guid.NewGuid().ToString("N")[..12];

    private static (ConnectorService Service, FakeHandler Handler, List<TimeSpan> Delays) WalletService(TestVault t, string subject)
    {
        var handler = new FakeHandler();
        var delays = new List<TimeSpan>();
        var client = new WalletBudgetbakersClient(
            new HttpClient(handler) { BaseAddress = new Uri(WalletBudgetbakersClient.DefaultBaseAddress) },
            (span, _) => { lock (delays) delays.Add(span); return Task.CompletedTask; });
        return (new ConnectorService(t.Db, Access(subject), Protector(), client), handler, delays);
    }

    private static JsonObject Payload(string json) => JsonNode.Parse(json)!.AsObject();

    [Fact]
    public async Task WalletTokenIsStoredEncryptedAndNeverReturned()
    {
        await using var t = await TestVault.Open();
        var (service, _, _) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        var stored = await t.Db.ConnectorCredentials.AsNoTracking().SingleAsync();
        Assert.DoesNotContain(Token, stored.Ciphertext);

        var statuses = await service.ListAsync(CancellationToken.None);
        var wallet = statuses.Single(s => s.Connector == ConnectorService.WalletBudgetbakers);
        Assert.True(wallet.Configured);
        Assert.Equal("external", wallet.Delivery);
        Assert.Contains(wallet.Capabilities, c => c.Id == "create-record" && c.RequiresAuthorization);
        Assert.DoesNotContain(Token, JsonSerializer.Serialize(statuses));

        var health = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "health", null, CancellationToken.None);
        Assert.True(health.Ok);
        Assert.DoesNotContain(Token, JsonSerializer.Serialize(health));
    }

    [Fact]
    public async Task CreateRecordNeedsGrantBeforeAnyHttpThenPostsSignedAmountWithMarker()
    {
        await using var t = await TestVault.Open();
        var (service, handler, _) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        var payload = Payload($$"""{"accountId":"acc-1","amountMinor":-1250,"currencyCode":"INR","counterParty":"DMART","title":"DMART","marker":"{{Marker}}"}""");

        var blocked = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "create-record", payload, CancellationToken.None);
        Assert.False(blocked.Ok);
        Assert.Equal("authorization_required", blocked.ErrorCode);
        Assert.Empty(handler.Requests);

        await service.GrantAsync(ConnectorService.WalletBudgetbakers, "create-record", CancellationToken.None);
        handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"id":"rec-42"}]}"""));
        var created = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "create-record", payload, CancellationToken.None);
        Assert.True(created.Ok);
        Assert.Equal("rec-42", created.Data!["walletRecordId"]!.GetValue<string>());
        Assert.DoesNotContain(Token, JsonSerializer.Serialize(created));

        var request = Assert.Single(handler.Requests);
        Assert.Equal("POST", request.Method);
        Assert.Contains("/records", request.Url);
        Assert.Equal("Bearer " + Token, request.Authorization);
        var body = JsonNode.Parse(request.Body)!.AsArray();
        var record = Assert.Single(body)!.AsObject();
        Assert.Equal("acc-1", record["accountId"]!.GetValue<string>());
        Assert.Equal(-12.50m, record["amount"]!["value"]!.GetValue<decimal>());
        Assert.Equal("INR", record["amount"]!["currencyCode"]!.GetValue<string>());
        Assert.Contains(Marker, record["note"]!.GetValue<string>());
        Assert.Contains("DMART", record["note"]!.GetValue<string>());
    }

    [Fact]
    public async Task CreateTransferUsesNewPairingMode()
    {
        await using var t = await TestVault.Open();
        var (service, handler, _) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        await service.GrantAsync(ConnectorService.WalletBudgetbakers, "create-transfer", CancellationToken.None);
        handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"id":"src-1","createdMirrorRecordId":"mirror-1"}]}"""));
        var payload = Payload($$"""{"accountId":"acc-src","destinationAccountId":"acc-dst","amountMinor":50000,"currencyCode":"INR","marker":"{{Marker}}"}""");
        var result = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "create-transfer", payload, CancellationToken.None);
        Assert.True(result.Ok);
        Assert.Equal("mirror-1", result.Data!["mirrorRecordId"]!.GetValue<string>());

        var record = JsonNode.Parse(Assert.Single(handler.Requests).Body)!.AsArray()[0]!.AsObject();
        Assert.Equal("acc-src", record["accountId"]!.GetValue<string>());
        Assert.Equal(-500m, record["amount"]!["value"]!.GetValue<decimal>());
        Assert.Equal("new", record["transfer"]!["pairingMode"]!.GetValue<string>());
        Assert.Equal("acc-dst", record["transfer"]!["accountId"]!.GetValue<string>());
    }

    [Fact]
    public async Task WritesAreSpacedAtLeastTwentySecondsApart()
    {
        await using var t = await TestVault.Open();
        var (service, handler, delays) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        await service.GrantAsync(ConnectorService.WalletBudgetbakers, "create-record", CancellationToken.None);
        handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"id":"r1"}]}"""));
        handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"id":"r2"}]}"""));
        var payload = Payload($$"""{"accountId":"acc-1","amountMinor":-100,"currencyCode":"INR","marker":"{{Marker}}"}""");
        Assert.True((await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "create-record", payload, CancellationToken.None)).Ok);
        Assert.True((await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "create-record", payload, CancellationToken.None)).Ok);
        Assert.Contains(delays, span => span >= TimeSpan.FromSeconds(19));
    }

    [Fact]
    public async Task ListAccountsPagesWithLimit200FollowingNextOffset()
    {
        await using var t = await TestVault.Open();
        var (service, handler, _) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        handler.Responses.Enqueue(_ => Json("""{"accounts":[{"id":"a1","name":"HDFC Savings"}],"nextOffset":"200"}"""));
        handler.Responses.Enqueue(_ => Json("""{"accounts":[{"id":"a2","name":"IDFC Credit Card"}]}"""));
        var result = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "list-accounts", null, CancellationToken.None);
        Assert.True(result.Ok);
        Assert.Equal(2, result.Data!["count"]!.GetValue<int>());
        Assert.Equal(2, handler.Requests.Count);
        Assert.Contains("limit=200", handler.Requests[0].Url);
        Assert.Contains("offset=200", handler.Requests[1].Url);
    }

    [Fact]
    public async Task FindByMarkerSearchesRecordsByNoteContains()
    {
        await using var t = await TestVault.Open();
        var (service, handler, _) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        handler.Responses.Enqueue(_ => Json("""{"records":[{"id":"rec-9","note":"DMART wallet-sms-sync:11111111-2222-3333-4444-555555555555"}]}"""));
        var result = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "find-by-marker",
            Payload($$"""{"marker":"{{Marker}}"}"""), CancellationToken.None);
        Assert.True(result.Ok);
        Assert.True(result.Data!["found"]!.GetValue<bool>());
        Assert.Contains("note=contains.", handler.Requests[0].Url);
        Assert.Contains("wallet-sms-sync", handler.Requests[0].Url);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, "auth_error")]
    [InlineData(HttpStatusCode.Forbidden, "auth_error")]
    [InlineData(HttpStatusCode.Conflict, "conflict")]
    public async Task WalletHttpErrorsMapToStableCodes(HttpStatusCode status, string expected)
    {
        await using var t = await TestVault.Open();
        var (service, handler, _) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        handler.Responses.Enqueue(_ => Json("""{"message":"synthetic failure"}""", status));
        var result = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "list-accounts", null, CancellationToken.None);
        Assert.False(result.Ok);
        Assert.Equal(expected, result.ErrorCode);
        Assert.DoesNotContain(Token, JsonSerializer.Serialize(result));
    }

    [Fact]
    public async Task Wallet429MapsToRateLimitedWithRetryAfter()
    {
        await using var t = await TestVault.Open();
        var (service, handler, _) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        handler.Responses.Enqueue(_ => Json("""{"message":"slow down"}""", HttpStatusCode.TooManyRequests,
            response => response.Headers.RetryAfter = new System.Net.Http.Headers.RetryConditionHeaderValue(TimeSpan.FromSeconds(42))));
        var result = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "list-accounts", null, CancellationToken.None);
        Assert.False(result.Ok);
        Assert.Equal("rate_limited", result.ErrorCode);
        Assert.Contains("42", result.Detail);
    }

    [Fact]
    public async Task PerItemErrorInSuccessfulResponseIsSurfacedNotHidden()
    {
        await using var t = await TestVault.Open();
        var (service, handler, _) = WalletService(t, Subject());
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        await service.GrantAsync(ConnectorService.WalletBudgetbakers, "create-record", CancellationToken.None);
        handler.Responses.Enqueue(_ => Json("""{"results":[{"inputIndex":0,"error":"Account currency mismatch"}]}"""));
        var payload = Payload($$"""{"accountId":"acc-1","amountMinor":-100,"currencyCode":"INR","marker":"{{Marker}}"}""");
        var result = await service.InvokeAsync(ConnectorService.WalletBudgetbakers, "create-record", payload, CancellationToken.None);
        Assert.False(result.Ok);
        Assert.Contains("currency mismatch", result.Detail);
    }

    [Fact]
    public async Task UnknownConnectorAndActionAreRejected()
    {
        await using var t = await TestVault.Open();
        var (service, _, _) = WalletService(t, Subject());
        await Assert.ThrowsAsync<VaultException>(() => service.SaveAsync("email", "secret", CancellationToken.None));
        await service.SaveAsync(ConnectorService.WalletBudgetbakers, Token, CancellationToken.None);
        await Assert.ThrowsAsync<VaultException>(() => service.GrantAsync(ConnectorService.WalletBudgetbakers, "nope", CancellationToken.None));
        await Assert.ThrowsAsync<VaultException>(() => service.InvokeAsync(ConnectorService.WalletBudgetbakers, "nope", null, CancellationToken.None));
    }
}
