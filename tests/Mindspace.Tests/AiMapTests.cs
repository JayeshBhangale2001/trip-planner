using System.Net;
using System.Security.Cryptography;
using Microsoft.Extensions.Configuration;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;

public sealed class AiMapTests
{
    [Fact] public async Task Removing_a_key_cannot_accidentally_replace_it_with_a_draft() {
      await using var t=await TestVault.Open();var access=new VaultAccessContext();access.SetActor(new Actor(Guid.NewGuid(),"A",false,"subject"));
      var config=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{{"AI_MASTER_KEY",Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))}}).Build();
      var service=new AiMapService(t.Db,access,config,new Clients(),new ContentService(t.Vault,null!));
      await service.Save(true,"sk-private-original-key",false,true,default);
      await service.Save(true,"sk-unsaved-draft-key-long",true,true,default);
      Assert.Null((await t.Db.AiPreferences.FindAsync("subject"))!.EncryptedKey);
    }
    [Fact] public async Task Settings_never_return_key_and_delegated_tools_cannot_submit_one() { await using var t = await TestVault.Open(); var access = new VaultAccessContext(); access.SetActor(new Actor(Guid.NewGuid(), "A", false, "subject")); var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { { "AI_MASTER_KEY", Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)) } }).Build(); var service = new AiMapService(t.Db, access, config, new Clients(), new ContentService(t.Vault, null!)); var result = await service.Save(true, "sk-private-test-key-long", false, true, default); var json = System.Text.Json.JsonSerializer.Serialize(result); Assert.Contains("keyConfigured", json); Assert.DoesNotContain("sk-private", json); Assert.DoesNotContain("EncryptedKey", json); access.SetActor(new Actor(Guid.NewGuid(), "A", false, "subject", GrantId: Guid.NewGuid(), Scope: "vault:read vault:write")); await Assert.ThrowsAsync<VaultAccessDeniedException>(() => service.Save(true, "sk-another-private-key", false, true, default)); }
    [Fact] public async Task Failed_provider_attempts_consume_quota_and_twenty_first_is_rejected() { await using var t = await TestVault.Open(); await t.Vault.WriteTextAsync(null, "A.md", "# A\n- Step", null, null, false, default); var access = new VaultAccessContext(); access.SetActor(new Actor(Guid.NewGuid(), "A", false, "subject")); var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { { "AI_MASTER_KEY", Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)) } }).Build(); var factory = new Clients(); var service = new AiMapService(t.Db, access, config, factory, new ContentService(t.Vault, null!)); await service.Save(true, "sk-private-test-key-long", false, true, default); for (var i = 0; i < 20; i++) await Assert.ThrowsAsync<VaultException>(() => service.Suggest("A.md", null, default)); var error = await Assert.ThrowsAsync<VaultException>(() => service.Suggest("A.md", null, default)); Assert.Contains("Daily AI limit", error.Message); Assert.Equal(20, factory.Handler.Calls); }
    private sealed class Clients : IHttpClientFactory { public readonly Failure Handler = new(); public HttpClient CreateClient(string name) => new(Handler, false); }
    private sealed class Failure : HttpMessageHandler { public int Calls; protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) { Calls++; Assert.Equal("https://api.openai.com/v1/responses", request.RequestUri!.ToString()); return Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable)); } }
}
