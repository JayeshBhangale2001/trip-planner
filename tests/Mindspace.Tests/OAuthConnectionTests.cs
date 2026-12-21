using Mindspace.Api.Mcp;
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
using Mindspace.Api.OAuth;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Tests;

public sealed class OAuthConnectionTests : IAsyncLifetime
{
    private readonly SqliteConnection connection = new($"Data Source={System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"mindspace-oauth-{Guid.NewGuid():N}.db")};Pooling=False;Default Timeout=30");
    private WebApplicationFactory<Program> factory = null!;
    private HttpClient client = null!;
    private const string Issuer = "https://mindspace.example.test", Callback = "https://chatgpt.com/connector/oauth/test", Verifier = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    public async Task InitializeAsync()
    {
        Environment.SetEnvironmentVariable("DATABASE_URL", "Host=127.0.0.1;Port=1;Database=unused;Username=mindspace;Password=mindspace");
        await connection.OpenAsync();
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("Testing"); b.UseSetting("SharedAuth:BaseUrl", "https://identity.example.test");
            b.UseSetting("Mcp:OAuth:PublicUrl", Issuer); b.UseSetting("Mcp:OAuth:RedirectUris:0", Callback);
            b.ConfigureServices(services =>
            {
                foreach (var d in services.Where(d => d.ServiceType == typeof(AppDbContext) || d.ServiceType == typeof(DbContextOptions<AppDbContext>) || (d.ServiceType.IsGenericType && d.ServiceType.GetGenericTypeDefinition().Name.Contains("IDbContextOptionsConfiguration"))).ToList()) services.Remove(d);
                services.AddDbContext<AppDbContext>(o => o.UseSqlite(connection.ConnectionString)); services.AddHttpClient<SharedAuthApi>().ConfigurePrimaryHttpMessageHandler(() => new Identity());
            });
        });
        using (var scope = factory.Services.CreateScope()) await VaultSchema.EnsureAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>());
        client = factory.CreateClient(new() { BaseAddress = new Uri(Issuer), AllowAutoRedirect = false });
    }
    private void User(string name) => client.DefaultRequestHeaders.Authorization = new("Bearer", $"eyJ{name}.session.signature");
    private AuthorizationRequest Request(string scope = "vault:read vault:write vault:manage") => new("mindspace-chatgpt", Callback, "code", OAuthService.Challenge(Verifier), "S256", scope, "keep-state", Issuer + "/mcp");
    private async Task<(Guid id, string name)> Vault(string user) { User(user); var r = await client.GetFromJsonAsync<JsonElement>("/api/vaults"); return (r[0].GetProperty("id").GetGuid(), r[0].GetProperty("name").GetString()!); }
    private async Task<string> Code(string user = "alice", string scope = "vault:read vault:write vault:manage")
    {
        var v = await Vault(user); var response = await client.PostAsJsonAsync("/api/oauth/authorize", new { request = Request(scope), vaultIds = new[] { v.id } }); response.EnsureSuccessStatusCode();
        var redirect = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("redirect").GetString()!;
        var q = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(new Uri(redirect).Query); Assert.Equal("keep-state", q["state"]); Assert.Equal(Issuer, q["iss"]); return q["code"].ToString();
    }
    private Task<HttpResponseMessage> Exchange(string code, string verifier = Verifier, string resource = Issuer + "/mcp") => client.PostAsync("/oauth/token", new FormUrlEncodedContent(new Dictionary<string, string> { { "client_id", "mindspace-chatgpt" }, { "grant_type", "authorization_code" }, { "code", code }, { "redirect_uri", Callback }, { "code_verifier", verifier }, { "resource", resource } }));
    private Task<HttpResponseMessage> Refresh(string token) => client.PostAsync("/oauth/token", new FormUrlEncodedContent(new Dictionary<string, string> { { "client_id", "mindspace-chatgpt" }, { "grant_type", "refresh_token" }, { "refresh_token", token }, { "resource", Issuer + "/mcp" } }));
    private async Task<JsonElement> Mcp(string token, string tool, object? args = null, string? protocol = null)
    {
        var parameters = new Dictionary<string,object> { ["name"] = tool, ["arguments"] = args ?? new { } };
        if (protocol is not null) parameters["_meta"] = new Dictionary<string,object> {
            ["io.modelcontextprotocol/protocolVersion"] = protocol,
            ["io.modelcontextprotocol/clientInfo"] = new {name="openai-mcp",version="1.0.0"},
            ["io.modelcontextprotocol/clientCapabilities"] = new {}
        };
        using var request = new HttpRequestMessage(HttpMethod.Post, "/mcp") { Content = JsonContent.Create(new { jsonrpc = "2.0", id = 1, method = "tools/call", @params = parameters }) };
        request.Headers.Authorization = new("Bearer", token); request.Headers.Accept.ParseAdd("application/json, text/event-stream");
        using var response = await client.SendAsync(request); response.EnsureSuccessStatusCode(); var raw = await response.Content.ReadAsStringAsync();
        var data = raw.Contains("data:") ? raw.Split('\n').First(x => x.StartsWith("data:"))[5..].Trim() : raw;
        return JsonDocument.Parse(data).RootElement.Clone();
    }
    private static bool Error(JsonElement reply) => reply.TryGetProperty("error", out _) || reply.GetProperty("result").TryGetProperty("isError", out var e) && e.GetBoolean();

    [Fact]
    public async Task Discovery_advertises_pkce_and_audience_and_invalid_callbacks_are_not_redirected()
    {
        var metadata = await client.GetFromJsonAsync<JsonElement>("/.well-known/oauth-authorization-server"); Assert.Equal("S256", metadata.GetProperty("code_challenge_methods_supported")[0].GetString());
        using var unauth = await client.GetAsync("/mcp"); Assert.Equal(HttpStatusCode.Unauthorized, unauth.StatusCode); Assert.Contains("oauth-protected-resource", unauth.Headers.WwwAuthenticate.ToString());
        var query = "?client_id=mindspace-chatgpt&redirect_uri=https%3A%2F%2Fevil.example%2F&response_type=code&code_challenge=" + OAuthService.Challenge(Verifier) + "&code_challenge_method=S256&scope=vault%3Aread&state=x&resource=" + Uri.EscapeDataString(Issuer + "/mcp");
        using var bad = await client.GetAsync("/oauth/authorize" + query); Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode); Assert.Null(bad.Headers.Location);
    }
    [Fact]
    public async Task Consent_requires_account_and_only_owned_or_shared_vaults()
    {
        var alice = await Vault("alice"); await Vault("bob"); using var wrong = await client.PostAsJsonAsync("/api/oauth/authorize", new { request = Request(), vaultIds = new[] { alice.id } }); Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
        User("alice"); client.DefaultRequestHeaders.Add("Origin", "https://evil.example"); using var csrf = await client.PostAsJsonAsync("/api/oauth/authorize", new { request = Request(), vaultIds = new[] { alice.id } }); Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
    }
    [Fact]
    public async Task Codes_require_pkce_resource_and_single_use()
    {
        var code = await Code(); using var wrong = await Exchange(code, new string('x', 64)); Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        using var target = await Exchange(code, Verifier, "https://tandem.example/mcp"); Assert.Equal(HttpStatusCode.BadRequest, target.StatusCode);
        using var ok = await Exchange(code); Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        using var replay = await Exchange(code); Assert.Equal(HttpStatusCode.BadRequest, replay.StatusCode);
    }
    [Fact]
    public async Task Connection_is_account_scoped_and_cannot_use_web_api_or_consent()
    {
        var alice = await Vault("alice"); var bob = await Vault("bob"); using var response = await Exchange(await Code()); var tokens = await response.Content.ReadFromJsonAsync<JsonElement>(); var token = tokens.GetProperty("access_token").GetString()!;
        var profile = await Mcp(token, "get_profile"); Assert.False(Error(profile)); Assert.Equal("alice", profile.GetProperty("result").GetProperty("structuredContent").GetProperty("id").GetString());
        Assert.True(Error(await Mcp(token, "list_files", new { vault = bob.name })));
        Assert.False(Error(await Mcp(token, "create_note", new { path = "Test.md", content = "# Personal", vault = alice.name })));
        client.DefaultRequestHeaders.Authorization = new("Bearer", token); using var api = await client.GetAsync("/api/vaults"); Assert.Equal(HttpStatusCode.Unauthorized, api.StatusCode);
        using var query = await client.GetAsync("/mcp?access_token=" + token); client.DefaultRequestHeaders.Authorization = null;
        using var queryOnly = await client.GetAsync("/mcp?access_token=" + token); Assert.Equal(HttpStatusCode.Unauthorized, queryOnly.StatusCode);
        using var dbScope = factory.Services.CreateScope(); var grant = await dbScope.ServiceProvider.GetRequiredService<AppDbContext>().OAuthGrants.SingleAsync(); Assert.NotEqual(token, grant.AccessHash); Assert.DoesNotContain("mso_", grant.AccessHash);
    }
    [Fact]
    public async Task Readonly_scope_prevents_writes_and_admin_tokens()
    {
        using var response = await Exchange(await Code(scope: "vault:read")); var tokens = await response.Content.ReadFromJsonAsync<JsonElement>(); var token = tokens.GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(token, "create_note", new { path = "No.md", content = "Denied" })));
        Assert.True(Error(await Mcp(token, "create_vault", new { name = "Denied" })));
        Assert.True(Error(await Mcp(token, "create_server_token", new { name = "Escalate" })));
        Assert.False(Error(await Mcp(token, "list_files")));
    }
    [Fact]
    public async Task Refresh_rotates_and_revoke_invalidates_access_and_refresh()
    {
        using var first = await Exchange(await Code()); var initial = await first.Content.ReadFromJsonAsync<JsonElement>(); var refresh = initial.GetProperty("refresh_token").GetString()!;
        using var next = await Refresh(refresh); Assert.Equal(HttpStatusCode.OK, next.StatusCode); var rotated = await next.Content.ReadFromJsonAsync<JsonElement>();
        using var replay = await Refresh(refresh); Assert.Equal(HttpStatusCode.BadRequest, replay.StatusCode);
        var token = rotated.GetProperty("access_token").GetString()!; Assert.False(Error(await Mcp(token, "get_profile")));
        using var revoke = await client.PostAsync("/oauth/revoke", new FormUrlEncodedContent(new Dictionary<string, string> { { "client_id", "mindspace-chatgpt" }, { "token", rotated.GetProperty("refresh_token").GetString()! } })); Assert.Equal(HttpStatusCode.OK, revoke.StatusCode);
        client.DefaultRequestHeaders.Authorization = new("Bearer", token); using var denied = await client.GetAsync("/mcp"); Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        using var expired = await Refresh(rotated.GetProperty("refresh_token").GetString()!); Assert.Equal(HttpStatusCode.BadRequest, expired.StatusCode);
    }
    [Fact]
    public async Task Revocation_is_owned_by_the_account_and_immediate()
    {
        using var exchange = await Exchange(await Code()); var tokens = await exchange.Content.ReadFromJsonAsync<JsonElement>(); User("alice"); var grants = await client.GetFromJsonAsync<JsonElement>("/api/oauth/connections"); var id = grants[0].GetProperty("id").GetGuid();
        User("bob"); var bob = await client.GetFromJsonAsync<JsonElement>("/api/oauth/connections"); Assert.Equal(0, bob.GetArrayLength()); await client.DeleteAsync("/api/oauth/connections/" + id);
        Assert.False(Error(await Mcp(tokens.GetProperty("access_token").GetString()!, "get_profile")));
        User("alice"); await client.DeleteAsync("/api/oauth/connections/" + id); client.DefaultRequestHeaders.Authorization = new("Bearer", tokens.GetProperty("access_token").GetString()); using var denied = await client.GetAsync("/mcp"); Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
    }

    [Fact]
    public async Task Selected_vaults_are_an_additional_boundary_even_for_the_owner()
    {
        var personal = await Vault("alice");
        using var created = await client.PostAsJsonAsync("/api/vaults", new { name = "Unapproved" }); created.EnsureSuccessStatusCode();
        var hidden = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("name").GetString()!;
        using var exchange = await Exchange(await Code()); var token = (await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(token, "list_files", new { vault = hidden })));
        var listed = (await Mcp(token, "list_vaults")).ToString(); Assert.Contains(personal.name, listed); Assert.DoesNotContain(hidden, listed);
    }
    [Fact]
    public async Task Shared_viewer_cannot_write_and_membership_revocation_is_rechecked()
    {
        var owner = await Vault("alice"); User("alice");
        using var invite = await client.PostAsJsonAsync("/api/vault/sharing/invites", new { vault = owner.name, email = "bob@example.test", role = "viewer" }); invite.EnsureSuccessStatusCode();
        var inviteCode = (await invite.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString()!;
        User("bob"); using var accepted = await client.PostAsJsonAsync("/api/vault/sharing/accept", new { code = inviteCode }); accepted.EnsureSuccessStatusCode();
        using var approval = await client.PostAsJsonAsync("/api/oauth/authorize", new { request = Request(), vaultIds = new[] { owner.id } }); approval.EnsureSuccessStatusCode();
        var uri = (await approval.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("redirect").GetString()!;
        var code = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(new Uri(uri).Query)["code"].ToString();
        using var exchange = await Exchange(code); var token = (await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token, "list_files", new { vault = owner.name })));
        Assert.True(Error(await Mcp(token, "create_note", new { vault = owner.name, path = "Forbidden.md", content = "No" })));
        User("alice"); using var removed = await client.DeleteAsync("/api/vault/sharing/members/bob?vault=" + owner.name); removed.EnsureSuccessStatusCode();
        Assert.True(Error(await Mcp(token, "list_files", new { vault = owner.name })));
    }
    [Fact]
    public async Task Modern_discovery_exposes_object_schemas_for_every_ChatGPT_tool()
    {
        using var exchange = await Exchange(await Code());
        var token = (await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var metadata = new Dictionary<string, object> {
            ["io.modelcontextprotocol/protocolVersion"] = "2026-07-28",
            ["io.modelcontextprotocol/clientInfo"] = new {name="openai-mcp",version="1.0.0"},
            ["io.modelcontextprotocol/clientCapabilities"] = new {}
        };
        using var request = new HttpRequestMessage(HttpMethod.Post, "/mcp") { Content = JsonContent.Create(new {
            jsonrpc="2.0",id=1,method="tools/list",@params=new {_meta=metadata}
        })};
        request.Headers.Authorization = new("Bearer",token);request.Headers.Accept.ParseAdd("application/json, text/event-stream");
        using var response = await client.SendAsync(request);response.EnsureSuccessStatusCode();
        var raw=await response.Content.ReadAsStringAsync();
        var json=raw.Contains("data:")?raw.Split('\n').First(x=>x.StartsWith("data:"))[5..].Trim():raw;
        var tools = JsonDocument.Parse(json).RootElement.GetProperty("result").GetProperty("tools").EnumerateArray().ToArray();
        Assert.Equal(163, tools.Length);
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "log_food");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "log_exercise");
        var food = tools.Single(t => t.GetProperty("name").GetString() == "log_food");
        Assert.Equal("ui://mindspace/v2/fitness/log-food.mcp-app.html", food.GetProperty("_meta").GetProperty("openai/outputTemplate").GetString());
        Assert.Equal("ui://mindspace/v2/fitness/log-food.mcp-app.html", food.GetProperty("_meta").GetProperty("ui").GetProperty("resourceUri").GetString());
        var vaults = tools.Single(t => t.GetProperty("name").GetString() == "list_vaults");
        Assert.Equal("ui://mindspace/v2/result.mcp-app.html", vaults.GetProperty("_meta").GetProperty("openai/outputTemplate").GetString());
        Assert.Equal("ui://mindspace/v2/result.mcp-app.html", vaults.GetProperty("_meta").GetProperty("ui").GetProperty("resourceUri").GetString());
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "search_foods");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "get_day_summary");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "prepare_component_template_edit");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "refresh_vault_index_file");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "remove_vault_index_file");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "prepare_explore_app_install");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "prepare_gym_app_install");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "prepare_wallet_sms_install");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "sync_wallet_sms_transaction");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "sync_eligible_wallet_sms_transactions");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "register_sms_device");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "learn_wallet_sms_transaction");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "preview_wallet_sms_import");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "apply_wallet_sms_import");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "list_vault_apps");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "preview_publication");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "inspect_style_contract");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "prepare_vault_styles");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "run_document_action");
        Assert.Contains(tools, t => t.GetProperty("name").GetString() == "get_document_capabilities");
        foreach (var tool in tools)
        {
            var output = tool.GetProperty("outputSchema");
            Assert.Equal(JsonValueKind.Object, output.ValueKind);
            Assert.Equal("object", output.GetProperty("type").GetString());
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("2026-07-28")]
    public async Task Catalog_outputs_match_array_scalar_and_untyped_results_across_protocols(string? protocol)
    {
        var vault = await Vault("alice");
        using var exchange = await Exchange(await Code());
        var token = (await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var list = await Mcp(token, "list_vaults", protocol:protocol);
        Assert.False(Error(list));
        var content = list.GetProperty("result").GetProperty("structuredContent");
        Assert.Equal(JsonValueKind.Object, content.ValueKind);
        Assert.Equal(vault.name, content.GetProperty("result")[0].GetProperty("name").GetString());
        var formula = await Mcp(token, "evaluate_formula", new {expression="2 + 3"}, protocol);
        Assert.False(Error(formula));
        Assert.Equal(JsonValueKind.Object, formula.GetProperty("result").GetProperty("structuredContent").ValueKind);
        Assert.Equal(5, formula.GetProperty("result").GetProperty("structuredContent").GetProperty("result").GetInt32());
        var created = await Mcp(token, "create_database", new {path="Protocol.database.json",name="Protocol"}, protocol);
        Assert.False(Error(created));
        var read = await Mcp(token,"read_database",new {path="Protocol.database.json"},protocol);
        Assert.False(Error(read));
        Assert.True(read.GetProperty("result").GetProperty("structuredContent").GetProperty("result").GetProperty("revision").GetInt64() > 0);
        var profile = await Mcp(token,"get_profile",protocol:protocol);
        Assert.False(Error(profile));
        Assert.Equal("alice",profile.GetProperty("result").GetProperty("structuredContent").GetProperty("id").GetString());
    }

    [Fact]
    public async Task Diary_mcp_recipe_and_reads_obey_approved_vaults_and_writer_scopes()
    {
        var owner=await Vault("alice"); using var exchange=await Exchange(await Code());
        var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var recipeReply=await Mcp(token,"get_diary_app_recipe"); Assert.False(Error(recipeReply));
        var recipe=recipeReply.GetProperty("result").GetProperty("structuredContent");
        if(recipe.TryGetProperty("result",out var wrapped))recipe=wrapped;
        var operations=recipe.GetProperty("operations").GetRawText();
        Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="install-diary-mcp",operations_json=operations})));
        Assert.False(Error(await Mcp(token,"read_diary_day",new{vault=owner.name,date="2026-11-26"})));
        using var readExchange=await Exchange(await Code("alice","vault:read"));
        var readToken=(await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(readToken,"read_diary_day",new{vault=owner.name,date="2026-11-26"})));
        Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="reader-diary-write",operations_json=operations})));
        using var bobExchange=await Exchange(await Code("bob"));
        var bobToken=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(bobToken,"read_diary_day",new{vault=owner.name,date="2026-11-26"})));
    }

    [Fact]
    public async Task Row_structure_and_bindings_share_MCP_HTTP_validation_and_permissions()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="row-install",operations_json=JsonSerializer.Serialize(AppRowTests.Install())})));
        var edit=AppRowTests.Insert();var reply=await Mcp(token,"prepare_app_structure",new{vault=owner.name,edit_json=edit.GetRawText(),expected_revision=1});Assert.False(Error(reply));var op=reply.GetProperty("result").GetProperty("structuredContent");if(op.TryGetProperty("result",out var inner))op=inner;
        User("alice");using var http=await client.PostAsJsonAsync("/api/apps/structure/prepare",new{vault=owner.name,edit,expectedRevision=1});http.EnsureSuccessStatusCode();var httpOp=await http.Content.ReadFromJsonAsync<JsonElement>();Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(op.GetRawText()),System.Text.Json.Nodes.JsonNode.Parse(httpOp.GetRawText())));
        using var reader=await Exchange(await Code("alice","vault:read"));var readToken=(await reader.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.False(Error(await Mcp(readToken,"prepare_app_structure",new{vault=owner.name,edit_json=edit.GetRawText(),expected_revision=1})));var operations="["+op.GetRawText()+"]";Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="reader-row",operations_json=operations})));Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="row-publish",operations_json=operations})));
        Assert.False(Error(await Mcp(token,"prepare_app_structure",new{vault=owner.name,edit_json=JsonSerializer.Serialize(new{kind="bind-row",node="row-title",property="text",field="category"}),expected_revision=2})));Assert.True(Error(await Mcp(token,"prepare_app_structure",new{vault=owner.name,edit_json=JsonSerializer.Serialize(new{kind="bind-row",node="row-title",property="text",field="absent"}),expected_revision=2})));
        using var bob=await Exchange(await Code("bob"));var bobToken=(await bob.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bobToken,"prepare_app_structure",new{vault=owner.name,edit_json=edit.GetRawText(),expected_revision=2})));
    }

    [Fact]
    public async Task Structure_MCP_and_HTTP_share_preparation_and_writer_account_boundaries()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var starter=DataEngine.Run("appCompositionStarter",new{});var install=starter.GetProperty("files").EnumerateArray().Select(f=>new{kind="create",path=f.GetProperty("path").GetString(),text=f.GetProperty("text").GetString()}).ToArray();Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="structure-install",operations_json=JsonSerializer.Serialize(install)})));
        var edit=new{kind="insert",parent="overview-root",slot="content",node=new{id="extra",component="ui.text",props=new{text="Reusable notes"}}};
        var reply=await Mcp(token,"prepare_app_structure",new{vault=owner.name,edit_json=JsonSerializer.Serialize(edit),expected_revision=1});Assert.False(Error(reply));var op=reply.GetProperty("result").GetProperty("structuredContent");if(op.TryGetProperty("result",out var inner))op=inner;
        User("alice");using var http=await client.PostAsJsonAsync("/api/apps/structure/prepare",new{vault=owner.name,edit,expectedRevision=1});http.EnsureSuccessStatusCode();var httpOp=await http.Content.ReadFromJsonAsync<JsonElement>();Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(op.GetRawText()),System.Text.Json.Nodes.JsonNode.Parse(httpOp.GetRawText())));
        using var reader=await Exchange(await Code("alice","vault:read"));var readToken=(await reader.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.False(Error(await Mcp(readToken,"prepare_app_structure",new{vault=owner.name,edit_json=JsonSerializer.Serialize(edit),expected_revision=1})));var operations="["+op.GetRawText()+"]";Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="reader-structure",operations_json=operations})));Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="structure-publish",operations_json=operations})));Assert.False(Error(await Mcp(token,"undo_vault_command",new{vault=owner.name,key="structure-publish"})));
        using var bob=await Exchange(await Code("bob"));var bobToken=(await bob.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bobToken,"prepare_app_structure",new{vault=owner.name,edit_json=JsonSerializer.Serialize(edit),expected_revision=3})));
    }

    [Fact]
    public async Task Native_definition_tools_share_HTTP_plans_and_account_boundaries()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var starter=DataEngine.Run("appCompositionStarter",new{});var install=starter.GetProperty("files").EnumerateArray().Select(f=>new{kind="create",path=f.GetProperty("path").GetString(),text=f.GetProperty("text").GetString()}).ToArray();Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="definition-install",operations_json=JsonSerializer.Serialize(install)})));
        var args=new{vault=owner.name,node_id="count",definition_id="count-card",name="Count card",path="Components/Count.app-component.json",app_revision=1};
        var reply=await Mcp(token,"promote_app_component_instance",args);Assert.False(Error(reply));var plan=reply.GetProperty("result").GetProperty("structuredContent");if(plan.TryGetProperty("result",out var inner))plan=inner;
        User("alice");using var http=await client.PostAsJsonAsync("/api/apps/components/promote",new{vault=owner.name,node="count",id="count-card",name="Count card",path=args.path,appRevision=1});http.EnsureSuccessStatusCode();var httpPlan=await http.Content.ReadFromJsonAsync<JsonElement>();Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(plan.GetRawText()),System.Text.Json.Nodes.JsonNode.Parse(httpPlan.GetRawText())));
        using var reader=await Exchange(await Code("alice","vault:read"));var readToken=(await reader.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.False(Error(await Mcp(readToken,"promote_app_component_instance",args)));var operations=plan.GetProperty("operations").GetRawText();Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="reader-definition",operations_json=operations})));Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="promote-definition",operations_json=operations})));
        Assert.False(Error(await Mcp(readToken,"list_app_component_definitions",new{vault=owner.name})));var definition=plan.GetProperty("definition").GetRawText();Assert.False(Error(await Mcp(token,"prepare_app_component_definition",new{vault=owner.name,path=args.path,component_json=definition,app_revision=2,expected_revision=1})));
        using var bob=await Exchange(await Code("bob"));var bobToken=(await bob.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bobToken,"list_app_component_definitions",new{vault=owner.name})));Assert.True(Error(await Mcp(bobToken,"promote_app_component_instance",args)));
    }

    [Fact]
    public async Task Composition_mcp_discovery_publish_and_vault_permissions_share_the_native_contract()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());
        var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var starterReply=await Mcp(token,"get_app_composition_starter");Assert.False(Error(starterReply));
        var starter=starterReply.GetProperty("result").GetProperty("structuredContent");if(starter.TryGetProperty("result",out var inner))starter=inner;
        var operations=starter.GetProperty("files").EnumerateArray().Select(f=>new {kind="create",path=f.GetProperty("path").GetString(),text=f.GetProperty("text").GetString()}).ToArray();
        Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="composition-mcp-install",operations_json=JsonSerializer.Serialize(operations)})));
        var read=await Mcp(token,"read_app_composition",new{vault=owner.name});Assert.False(Error(read));
        var document=read.GetProperty("result").GetProperty("structuredContent");if(document.TryGetProperty("result",out inner))document=inner;
        Assert.False(Error(await Mcp(token,"prepare_app_composition",new{vault=owner.name,source=document.GetProperty("source").GetString(),expected_revision=document.GetProperty("revision").GetInt64()})));
        using var readExchange=await Exchange(await Code("alice","vault:read"));var readToken=(await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(readToken,"read_app_composition",new{vault=owner.name})));
        Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="composition-read-denied",operations_json=JsonSerializer.Serialize(operations)})));
        using var bobExchange=await Exchange(await Code("bob"));var bobToken=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(bobToken,"read_app_composition",new{vault=owner.name})));
    }

    [Fact]
    public async Task Record_sequences_share_MCP_HTTP_planning_and_enforce_writer_account_boundaries()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="sequence-install",operations_json=JsonSerializer.Serialize(AppSequenceFixture.Install())})));
        var change=AppSequenceFixture.Change();var reply=await Mcp(token,"prepare_app_record_sequence",new{vault=owner.name,change_json=change.GetRawText(),app_revision=1,data_revision=1});Assert.False(Error(reply));var plan=reply.GetProperty("result").GetProperty("structuredContent");if(plan.TryGetProperty("result",out var inner))plan=inner;Assert.Equal(2,plan.GetProperty("operations").GetArrayLength());
        User("alice");using var http=await client.PostAsJsonAsync("/api/apps/actions/prepare",new{vault=owner.name,change,appRevision=1,dataRevision=1});http.EnsureSuccessStatusCode();var httpPlan=await http.Content.ReadFromJsonAsync<JsonElement>();Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(plan.GetProperty("effects").GetRawText()),System.Text.Json.Nodes.JsonNode.Parse(httpPlan.GetProperty("effects").GetRawText())));Assert.Equal(2,httpPlan.GetProperty("operations").GetArrayLength());
        Assert.True(Error(await Mcp(token,"prepare_app_record_action",new{vault=owner.name,change_json=change.GetRawText(),app_revision=1,data_revision=1})));
        using var reader=await Exchange(await Code("alice","vault:read"));var readToken=(await reader.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.False(Error(await Mcp(readToken,"prepare_app_record_sequence",new{vault=owner.name,change_json=change.GetRawText(),app_revision=1,data_revision=1})));var operations=plan.GetProperty("operations").GetRawText();Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="sequence-reader-denied",operations_json=operations})));Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="sequence-commit",operations_json=operations})));Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="sequence-commit",operations_json=operations})));Assert.False(Error(await Mcp(token,"undo_vault_command",new{vault=owner.name,key="sequence-commit"})));
        using var bob=await Exchange(await Code("bob"));var bobToken=(await bob.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bobToken,"prepare_app_record_sequence",new{vault=owner.name,change_json=change.GetRawText(),app_revision=1,data_revision=3})));
    }

    [Fact]
    public async Task Record_layout_publication_has_MCP_HTTP_parity_and_writer_account_boundaries()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var ops=AppRecordLayoutFixture.Install();Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="layout-install",operations_json=JsonSerializer.Serialize(ops)})));
        var source=AppRecordLayoutFixture.Source(ops[1].Text!).ToJsonString();var prepared=await Mcp(token,"prepare_app_composition",new{vault=owner.name,source,expected_revision=1});Assert.False(Error(prepared));var operation=prepared.GetProperty("result").GetProperty("structuredContent");if(operation.TryGetProperty("result",out var inner))operation=inner;
        User("alice");using var http=await client.PostAsJsonAsync("/api/apps/composition/prepare",new{vault=owner.name,source,expectedRevision=1});http.EnsureSuccessStatusCode();var httpOperation=await http.Content.ReadFromJsonAsync<JsonElement>();Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(operation.GetRawText()),System.Text.Json.Nodes.JsonNode.Parse(httpOperation.GetRawText())));
        using var reader=await Exchange(await Code("alice","vault:read"));var readToken=(await reader.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;var commands=JsonSerializer.Serialize(new[]{operation});Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="layout-reader-denied",operations_json=commands})));Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="layout-publish",operations_json=commands})));
        var read=await Mcp(readToken,"read_app_composition",new{vault=owner.name});Assert.False(Error(read));Assert.Contains("Arrange your entry",read.GetRawText());Assert.True(Error(await Mcp(token,"prepare_app_composition",new{vault=owner.name,source,expected_revision=1})));
        using var bob=await Exchange(await Code("bob"));var bobToken=(await bob.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bobToken,"prepare_app_composition",new{vault=owner.name,source,expected_revision=2})));
    }

    [Fact]
    public async Task Composable_record_actions_use_the_same_MCP_and_HTTP_validation_and_permissions()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var reply=await Mcp(token,"get_app_composition_starter",new{template="expenses"});Assert.False(Error(reply));var starter=reply.GetProperty("result").GetProperty("structuredContent");if(starter.TryGetProperty("result",out var inner))starter=inner;
        static string RichDatabase(string path,string source){if(!path.EndsWith(".database.json"))return source;var db=System.Text.Json.Nodes.JsonNode.Parse(source)!;db["properties"]!.AsArray().Single(p=>p!["id"]!.GetValue<string>()=="notes")!["contentFormat"]="markdown";return db.ToJsonString();}
        var ops=starter.GetProperty("files").EnumerateArray().Select(f=>new{kind="create",path=f.GetProperty("path").GetString(),text=RichDatabase(f.GetProperty("path").GetString()!,f.GetProperty("text").GetString()!)}).ToArray();Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="expense-mcp-install",operations_json=JsonSerializer.Serialize(ops)})));
        var change=JsonSerializer.Deserialize<JsonElement>("""{"action":"save","id":"expense-one","mode":"create","values":{"name":"Lunch","date":"2026-11-27","amount":100,"fee":5,"currency":"INR","category":"Food","paid":true,"notes":"**Progress**\n\n[[Preserve source]]\n"},"state":{"currency":"INR","selected":""}}""");
        var prepared=await Mcp(token,"prepare_app_record_action",new{vault=owner.name,change_json=change.GetRawText(),app_revision=1,data_revision=1});Assert.False(Error(prepared));var operation=prepared.GetProperty("result").GetProperty("structuredContent");if(operation.TryGetProperty("result",out inner))operation=inner;
        User("alice");using var http=await client.PostAsJsonAsync("/api/apps/records/prepare",new{vault=owner.name,change,appRevision=1,dataRevision=1});http.EnsureSuccessStatusCode();var httpOperation=await http.Content.ReadFromJsonAsync<JsonElement>();Assert.Equal(operation.GetProperty("path").GetString(),httpOperation.GetProperty("path").GetString());Assert.Equal(operation.GetProperty("expectedRevision").GetInt64(),httpOperation.GetProperty("expectedRevision").GetInt64());static string Notes(JsonElement op)=>JsonDocument.Parse(op.GetProperty("text").GetString()!).RootElement.GetProperty("rows")[0].GetProperty("values").GetProperty("notes").GetString()!;Assert.Equal(change.GetProperty("values").GetProperty("notes").GetString(),Notes(operation));Assert.Equal(Notes(operation),Notes(httpOperation));
        using var readExchange=await Exchange(await Code("alice","vault:read"));var readToken=(await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(readToken,"prepare_app_record_action",new{vault=owner.name,change_json=change.GetRawText(),app_revision=1,data_revision=1})));
        var operations=JsonSerializer.Serialize(new[]{operation});Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="expense-reader-denied",operations_json=operations})));
        Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="expense-one-write",operations_json=operations})));
        Assert.True(Error(await Mcp(token,"prepare_app_record_action",new{vault=owner.name,change_json=change.GetRawText(),app_revision=1,data_revision=1})));
        using var bobExchange=await Exchange(await Code("bob"));var bobToken=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bobToken,"prepare_app_record_action",new{vault=owner.name,change_json=change.GetRawText(),app_revision=1,data_revision=2})));
    }

    [Fact]
    public async Task App_query_tool_matches_HTTP_and_respects_reader_and_account_permissions()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var reply=await Mcp(token,"get_app_composition_starter",new{template="expenses"});Assert.False(Error(reply));var starter=reply.GetProperty("result").GetProperty("structuredContent");if(starter.TryGetProperty("result",out var inner))starter=inner;
        var ops=starter.GetProperty("files").EnumerateArray().Select(f=>new{kind="create",path=f.GetProperty("path").GetString(),text=f.GetProperty("text").GetString()}).ToArray();Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="pagination-install",operations_json=JsonSerializer.Serialize(ops)})));
        using var readExchange=await Exchange(await Code("alice","vault:read"));var readToken=(await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var query=await Mcp(readToken,"query_app_records",new{vault=owner.name,query="transactions",state_json="{\"page\":9999}"});Assert.False(Error(query));
        var data=query.GetProperty("result").GetProperty("structuredContent");if(!data.TryGetProperty("path",out _) && data.TryGetProperty("result",out inner))data=inner;
        Assert.Equal(0,data.GetProperty("result").GetProperty("page").GetInt32());Assert.Equal(0,data.GetProperty("result").GetProperty("count").GetInt32());
        User("alice");using var http=await client.PostAsJsonAsync("/api/apps/query",new{vault=owner.name,query="transactions",state=new{page=9999}});http.EnsureSuccessStatusCode();var httpData=await http.Content.ReadFromJsonAsync<JsonElement>();Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(data.GetProperty("result").GetRawText()),System.Text.Json.Nodes.JsonNode.Parse(httpData.GetProperty("result").GetRawText())));
        Assert.True(Error(await Mcp(readToken,"query_app_records",new{vault=owner.name,query="transactions",state_json="{\"page\":-1}"})));
        using var bobExchange=await Exchange(await Code("bob"));var bobToken=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bobToken,"query_app_records",new{vault=owner.name,query="transactions"})));
    }

    [Fact]
    public async Task Relation_option_tools_and_HTTP_share_query_scope_and_account_permissions()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="relations-auth-install",operations_json=JsonSerializer.Serialize(AppRelationFixture.Operations(),Mindspace.Api.Mcp.McpJson.Serializer)})));
        using var readExchange=await Exchange(await Code("alice","vault:read"));var readToken=(await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var reply=await Mcp(readToken,"get_app_relation_options",new{vault=owner.name,action="save",property="people",search="chl"});Assert.False(Error(reply));var data=reply.GetProperty("result").GetProperty("structuredContent");if(!data.TryGetProperty("path",out _)&&data.TryGetProperty("result",out var inner))data=inner;
        Assert.Equal("person-2",data.GetProperty("result").GetProperty("options")[0].GetProperty("id").GetString());
        User("alice");using var response=await client.PostAsJsonAsync("/api/apps/relations/options",new{vault=owner.name,action="save",property="people",search="chl",page=0});response.EnsureSuccessStatusCode();var http=await response.Content.ReadFromJsonAsync<JsonElement>();Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(data.GetProperty("result").GetRawText()),System.Text.Json.Nodes.JsonNode.Parse(http.GetProperty("result").GetRawText())));
        var prepared=await Mcp(readToken,"prepare_app_record_action",new{vault=owner.name,change_json=AppRelationFixture.Change().GetRawText(),app_revision=1,data_revision=1});Assert.False(Error(prepared));var operation=prepared.GetProperty("result").GetProperty("structuredContent");if(!operation.TryGetProperty("kind",out _) && operation.TryGetProperty("result",out inner))operation=inner;
        Assert.True(Error(await Mcp(readToken,"submit_vault_command",new{vault=owner.name,key="relation-reader-denied",operations_json=JsonSerializer.Serialize(new[]{operation})})));
        using var bobExchange=await Exchange(await Code("bob"));var bobToken=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bobToken,"get_app_relation_options",new{vault=owner.name,action="save",property="people"})));
    }

    [Fact]
    public async Task App_file_tools_and_HTTP_enforce_writer_scope_even_for_upload_replay()
    {
        var owner=await Vault("alice");using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token,"submit_vault_command",new{vault=owner.name,key="app-files-auth-install",operations_json=JsonSerializer.Serialize(AppFileFixture.Operations(),Mindspace.Api.Mcp.McpJson.Serializer)})));
        var upload=await Mcp(token,"upload_app_file",new{vault=owner.name,action="save",property="receipts",app_revision=1,name="receipt.pdf",base64="AQID"});Assert.False(Error(upload));var data=upload.GetProperty("result").GetProperty("structuredContent");if(!data.TryGetProperty("path",out _)&&data.TryGetProperty("result",out var inner))data=inner;
        using var readExchange=await Exchange(await Code("alice","vault:read"));var reader=(await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.False(Error(await Mcp(reader,"get_app_file_options",new{vault=owner.name,action="save",property="receipts"})));
        Assert.True(Error(await Mcp(reader,"upload_app_file",new{vault=owner.name,action="save",property="receipts",app_revision=1,name="receipt.pdf",base64="AQID"})));
        User("alice");using var response=await client.PostAsJsonAsync("/api/apps/files/upload",new{vault=owner.name,action="save",property="receipts",appRevision=1,name="receipt.pdf",base64="AQID"});response.EnsureSuccessStatusCode();var replay=await response.Content.ReadFromJsonAsync<JsonElement>();Assert.True(replay.GetProperty("replayed").GetBoolean());Assert.Equal(data.GetProperty("path").GetString(),replay.GetProperty("path").GetString());
        using var bobExchange=await Exchange(await Code("bob"));var bob=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;Assert.True(Error(await Mcp(bob,"get_app_file_options",new{vault=owner.name,action="save",property="receipts"})));
    }

    [Fact]
    public async Task Server_discover_reports_tools_without_an_initialize_handshake()
    {
        using var exchange=await Exchange(await Code());
        var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        using var request=new HttpRequestMessage(HttpMethod.Post,"/mcp") { Content=JsonContent.Create(new {
            jsonrpc="2.0",id=1,method="server/discover",@params=new {_meta=new Dictionary<string,object> {
                ["io.modelcontextprotocol/protocolVersion"]="2026-07-28",
                ["io.modelcontextprotocol/clientInfo"]=new {name="openai-mcp",version="1.0.0"},
                ["io.modelcontextprotocol/clientCapabilities"]=new {}
            }}
        })};
        request.Headers.Authorization=new("Bearer",token); request.Headers.Accept.ParseAdd("application/json, text/event-stream");
        using var response=await client.SendAsync(request);response.EnsureSuccessStatusCode();
        var raw=await response.Content.ReadAsStringAsync();
        var json=raw.Contains("data:")?raw.Split('\n').First(x=>x.StartsWith("data:"))[5..].Trim():raw;
        var result=JsonDocument.Parse(json).RootElement.GetProperty("result");
        Assert.Equal(JsonValueKind.Object,result.GetProperty("capabilities").GetProperty("tools").ValueKind);
    }

    [Fact]
    public async Task Modern_tool_adapter_preserves_approved_vaults_and_readonly_permissions()
    {
        var owner=await Vault("alice");
        using var readExchange=await Exchange(await Code("alice","vault:read"));
        var readToken=(await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(readToken,"create_note",new {vault=owner.name,path="Denied.md",content="Denied"},"2026-07-28")));
        using var bobExchange=await Exchange(await Code("bob"));
        var bobToken=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(bobToken,"get_vault_snapshot",new {vault=owner.name},"2026-07-28")));
        Assert.False(Error(await Mcp(bobToken,"list_vaults",protocol:"2026-07-28")));
    }

    [Fact]
    public async Task Profile_descriptor_matches_the_optional_display_fields_in_the_response()
    {
        using var scope = factory.Services.CreateScope();
        var tool = scope.ServiceProvider.GetServices<ModelContextProtocol.Server.McpServerTool>()
            .Single(t => t.ProtocolTool.Name == "get_profile").ProtocolTool;
        var schema = tool.OutputSchema!.Value;
        Assert.Equal(new[] { "id" }, schema.GetProperty("required").EnumerateArray().Select(v => v.GetString()));
        Assert.False(schema.GetProperty("additionalProperties").GetBoolean());
        var properties = schema.GetProperty("properties");
        Assert.Equal("string", properties.GetProperty("email").GetProperty("type").GetString());
        Assert.Equal(1, properties.GetProperty("id").GetProperty("minLength").GetInt32());
        Assert.Equal("\\S", properties.GetProperty("id").GetProperty("pattern").GetString());
        Assert.False(tool.Annotations!.OpenWorldHint);
        var http = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Http.IHttpContextAccessor>();
        http.HttpContext = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        http.HttpContext.Items["actor"] = new Mindspace.Infrastructure.Auth.Actor(Guid.NewGuid(), "No email", false, "stable-no-email", null);
        var profile = ActivatorUtilities.CreateInstance<Mindspace.Api.Mcp.AccountTools>(scope.ServiceProvider).GetProfile();
        var payload = JsonSerializer.SerializeToElement(profile, Mindspace.Api.Mcp.McpJson.Serializer);
        Assert.Equal("stable-no-email", payload.GetProperty("id").GetString());
        Assert.False(payload.TryGetProperty("email", out _));
        http.HttpContext = null;
    }

    [Fact]
    public async Task Tool_catalog_has_complete_file_database_sharing_and_profile_contracts()
    {
        using var exchange = await Exchange(await Code()); var token = (await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        using var request = new HttpRequestMessage(HttpMethod.Post, "/mcp") { Content = JsonContent.Create(new { jsonrpc = "2.0", id = 1, method = "tools/list" }) }; request.Headers.Authorization = new("Bearer", token); request.Headers.Accept.ParseAdd("application/json, text/event-stream");
        using var reply = await client.SendAsync(request); reply.EnsureSuccessStatusCode(); var raw = await reply.Content.ReadAsStringAsync(); var json = raw.Contains("data:") ? raw.Split('\n').First(x => x.StartsWith("data:"))[5..].Trim() : raw;
        var tools = JsonDocument.Parse(json).RootElement.GetProperty("result").GetProperty("tools").EnumerateArray().ToArray();
        foreach (var name in new[] { "list_reminders", "save_reminder", "dismiss_reminder", "delete_reminder", "read_file", "write_file", "delete_file", "move_file", "export_vault", "import_vault_zip", "get_vault_snapshot", "get_vault_changes", "read_database", "write_database", "create_database", "update_database_item", "query_database", "export_database_csv", "import_database_csv", "read_inline_fields", "evaluate_formula", "get_profile", "list_vault_sharing", "invite_vault_member", "accept_vault_invitation", "remove_vault_member", "revoke_vault_invitation", "list_connections", "disconnect_connection", "disconnect_current_connection", "list_server_tokens", "create_server_token", "revoke_server_token" }) Assert.Contains(tools, t => t.GetProperty("name").GetString() == name);
        var profile = tools.Single(t => t.GetProperty("name").GetString() == "get_profile"); Assert.True(profile.GetProperty("_meta").GetProperty("openai/profile").GetBoolean());
        Assert.Empty(profile.GetProperty("inputSchema").GetProperty("properties").EnumerateObject()); Assert.Equal("object", profile.GetProperty("outputSchema").GetProperty("type").GetString());
        var formula = await Mcp(token, "evaluate_formula", new { expression = "2 + 3" }); Assert.False(Error(formula));
    }

    [Fact] public async Task Expired_credentials_and_concurrent_replays_are_rejected(){
        var code=await Code();var results=await Task.WhenAll(Exchange(code),Exchange(code));Assert.Single(results,r=>r.StatusCode==HttpStatusCode.OK);Assert.Single(results,r=>r.StatusCode==HttpStatusCode.BadRequest);
        var tokens=await results.Single(r=>r.IsSuccessStatusCode).Content.ReadFromJsonAsync<JsonElement>();var token=tokens.GetProperty("access_token").GetString()!;
        using(var scope=factory.Services.CreateScope()){var db=scope.ServiceProvider.GetRequiredService<AppDbContext>();await db.OAuthGrants.ExecuteUpdateAsync(s=>s.SetProperty(g=>g.AccessExpiresAt,DateTimeOffset.UtcNow.AddMinutes(-1)).SetProperty(g=>g.RefreshExpiresAt,DateTimeOffset.UtcNow.AddMinutes(-1)));}
        client.DefaultRequestHeaders.Authorization=new("Bearer",token);using var denied=await client.GetAsync("/mcp");Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);
        using var refreshed=await Refresh(tokens.GetProperty("refresh_token").GetString()!);Assert.Equal(HttpStatusCode.BadRequest,refreshed.StatusCode);
        foreach(var result in results)result.Dispose();
    }

    [Fact] public async Task Expanded_tools_create_evaluate_and_conflict_check_saved_content(){
        using var exchange=await Exchange(await Code());var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token,"create_database",new{path="Trips.database.json",name="Trips"})));
        var read=await Mcp(token,"read_database",new{path="Trips.database.json"});Assert.False(Error(read));
        var document=read.GetProperty("result").GetProperty("structuredContent").GetProperty("result");var revision=document.GetProperty("revision").GetInt64();
        Assert.False(Error(await Mcp(token,"update_database_item",new{path="Trips.database.json",collection="properties",id="price",expected_revision=revision,item_json="{\"id\":\"price\",\"name\":\"Price\",\"type\":\"number\"}"})));
        Assert.True(Error(await Mcp(token,"update_database_item",new{path="Trips.database.json",collection="properties",id="price",expected_revision=revision,item_json="{\"id\":\"price\",\"name\":\"Price\",\"type\":\"text\"}"})));
        Assert.False(Error(await Mcp(token,"query_database",new{path="Trips.database.json"})));
        Assert.False(Error(await Mcp(token,"write_file",new{path="Media/test.bin",base64="AQIDBA==",content_type="application/octet-stream"})));
        Assert.Contains("AQIDBA==",(await Mcp(token,"read_file",new{path="Media/test.bin"})).ToString());
        Assert.True(Error(await Mcp(token,"delete_file",new{path="Media/test.bin",confirm=false})));
        Assert.False(Error(await Mcp(token,"delete_file",new{path="Media/test.bin",confirm=true})));
    }
    [Fact] public async Task Reminder_tools_round_trip_with_account_and_scope_isolation()
    {
        var vault=await Vault("alice");
        using var exchange=await Exchange(await Code());
        var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token,"create_note",new {vault=vault.name,path="Reminder.md",content="# Reminder"})));
        var input=new {path="Reminder.md",title="Private appointment",localDateTime="2026-01-01T09:00",timeZone="UTC",repeat="weekly",offsetMinutes=10};
        Assert.False(Error(await Mcp(token,"save_reminder",new {vault=vault.name,input})));
        Assert.Contains("Private appointment",(await Mcp(token,"list_reminders",new {vault=vault.name})).ToString());
        Guid id;
        using(var scope=factory.Services.CreateScope()) {id=(await scope.ServiceProvider.GetRequiredService<AppDbContext>().Reminders.SingleAsync()).Id;}
        Assert.False(Error(await Mcp(token,"dismiss_reminder",new {vault=vault.name,id,through=DateTimeOffset.UtcNow})));
        using var readonlyExchange=await Exchange(await Code("alice","vault:read"));
        var readToken=(await readonlyExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(readToken,"save_reminder",new {vault=vault.name,input})));
        using var bobExchange=await Exchange(await Code("bob"));
        var bobToken=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(bobToken,"list_reminders",new {vault=vault.name})));
        Assert.False(Error(await Mcp(token,"delete_reminder",new {vault=vault.name,id})));
        using(var scope=factory.Services.CreateScope()) Assert.Empty(await scope.ServiceProvider.GetRequiredService<AppDbContext>().Reminders.ToListAsync());
    }
    [Fact]
    public async Task Bulk_preview_is_discoverable_read_only_and_submission_requires_write_scope()
    {
        var vault = await Vault("alice");
        using var exchange = await Exchange(await Code());
        var token = (await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token,"write_database",new {path="Places.database.json",database_json=DatabaseBulkTests.Source,vault=vault.name})));
        User("alice");
        using var invalidPreview = await client.PostAsJsonAsync("/api/databases/bulk-preview",new {path="Places.database.json",ids=new[]{"a","b"},property="cost",text="oops",vault=vault.name});
        Assert.Equal(HttpStatusCode.BadRequest,invalidPreview.StatusCode);
        Assert.Contains("valid number",await invalidPreview.Content.ReadAsStringAsync());
        using var webPreview = await client.PostAsJsonAsync("/api/databases/bulk-preview",new {path="Places.database.json",ids=new[]{"a","b"},property="cost",text="42",vault=vault.name});
        webPreview.EnsureSuccessStatusCode();
        Assert.Equal(2,(await webPreview.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("changed").GetInt32());
        using var readExchange = await Exchange(await Code("alice","vault:read"));
        var readToken = (await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var preview = await Mcp(readToken,"preview_database_bulk_edit",new {path="Places.database.json",row_ids=new[]{"a","b"},property_id="cost",value="42",vault=vault.name});
        Assert.False(Error(preview));
        var payload = preview.GetProperty("result").GetProperty("structuredContent");
        Assert.Equal(2,payload.GetProperty("changed").GetInt32());
        var operations = payload.GetProperty("operations").GetRawText();
        Assert.True(Error(await Mcp(readToken,"submit_vault_command",new {key="bulk-scope-test",operations_json=operations,vault=vault.name})));
        Assert.False(Error(await Mcp(token,"submit_vault_command",new {key="bulk-scope-test",operations_json=operations,vault=vault.name})));
        Assert.False(Error(await Mcp(token,"undo_vault_command",new {key="bulk-scope-test",vault=vault.name})));
        using var bobExchange = await Exchange(await Code("bob"));
        var bobToken = (await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(bobToken,"preview_database_bulk_edit",new {path="Places.database.json",row_ids=new[]{"a"},property_id="cost",value="42",vault=vault.name})));
    }
    [Fact]
    public async Task Component_library_tools_and_http_share_validation_and_account_scopes()
    {
        var vault=await Vault("alice");using var exchange=await Exchange(await Code());
        var token=(await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(token,"write_component_file",new{path="Card.component.json",component_json=ComponentLibraryTests.Definition,vault=vault.name})));
        Assert.Contains("metric",(await Mcp(token,"list_component_library",new{vault=vault.name})).ToString());
        using var readExchange=await Exchange(await Code("alice","vault:read"));
        var readToken=(await readExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.False(Error(await Mcp(readToken,"read_component_file",new{path="Card.component.json",vault=vault.name})));
        Assert.True(Error(await Mcp(readToken,"write_component_file",new{path="Denied.component.json",component_json=ComponentLibraryTests.Definition,vault=vault.name})));
        using var bobExchange=await Exchange(await Code("bob"));var bobToken=(await bobExchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        Assert.True(Error(await Mcp(bobToken,"list_component_library",new{vault=vault.name})));
        User("alice");
        var invalid=ComponentLibraryTests.Definition.Replace("<Card>","<script>");
        using var bad=await client.PostAsJsonAsync("/api/components/write",new{path="Bad.component.json",source=invalid,vault=vault.name});
        Assert.Equal(HttpStatusCode.BadRequest,bad.StatusCode);
        using var listed=await client.GetAsync("/api/components?vault="+Uri.EscapeDataString(vault.name));listed.EnsureSuccessStatusCode();
        Assert.Contains("metric",await listed.Content.ReadAsStringAsync());
        Assert.False(Error(await Mcp(token,"write_document",new{path="Counter.mindpage.json",document_json=ComponentLibraryTests.Page,vault=vault.name})));
        Assert.False(Error(await Mcp(token,"write_component_file",new{path="Counter.component-instance.json",component_json=ComponentLibraryTests.Instance,vault=vault.name})));
        User("alice");
        var click=new{path="Counter.mindpage.json",actionId="increment",expectedRevision=1,idempotencyKey="component-http-once",inputsJson="{}",targetExpectedRevision=1,vault=vault.name};
        using var executed=await client.PostAsJsonAsync("/api/components/action",click);executed.EnsureSuccessStatusCode();
        using var replay=await client.PostAsJsonAsync("/api/components/action",click);replay.EnsureSuccessStatusCode();
        Assert.True((await replay.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("replayed").GetBoolean());

    }
    [Fact]
    public async Task Widget_resources_and_text_fallback_are_exposed()
    {
        using var exchange = await Exchange(await Code());
        var token = (await exchange.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("access_token").GetString()!;
        var profile = await Mcp(token, "get_profile");
        var text = profile.GetProperty("result").GetProperty("content")[0].GetProperty("text").GetString()!;
        Assert.DoesNotContain('\n', text);
        Assert.DoesNotContain('{', text);
        Assert.StartsWith("Profile:", text);
        var listed = await Rpc(token, "resources/list", new { });
        var resources = listed.GetProperty("result").GetProperty("resources").EnumerateArray().ToArray();
        var skybridge = resources.Single(resource => resource.GetProperty("uri").GetString() == "ui://mindspace/fitness/log-food.html");
        var mcpApp = resources.Single(resource => resource.GetProperty("uri").GetString() == "ui://mindspace/v2/fitness/log-food.mcp-app.html");
        Assert.Equal(WidgetHtml.SkybridgeMime, skybridge.GetProperty("mimeType").GetString());
        Assert.Equal(WidgetHtml.McpAppMime, mcpApp.GetProperty("mimeType").GetString());
        Assert.Equal(Issuer, mcpApp.GetProperty("_meta").GetProperty("ui").GetProperty("domain").GetString());
        var read = await Rpc(token, "resources/read", new { uri = "ui://mindspace/v2/fitness/log-food.mcp-app.html" });
        var body = read.GetProperty("result").GetProperty("contents")[0];
        Assert.Equal(WidgetHtml.McpAppMime, body.GetProperty("mimeType").GetString());
        var html = body.GetProperty("text").GetString()!;
        Assert.Contains("id=\"card\"", html);
        Assert.Contains("2026-01-26", html);
        Assert.Contains("ui/notifications/initialized", html);
        Assert.Contains("ui/notifications/size-changed", html);
        Assert.Contains("ResizeObserver", html);
        Assert.Contains("openai:set_globals", html);
        Assert.DoesNotContain("<script src=", html);
        Assert.DoesNotContain("cdn", html, StringComparison.OrdinalIgnoreCase);
    }

    private async Task<JsonElement> Rpc(string token, string method, object parameters)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/mcp") { Content = JsonContent.Create(new { jsonrpc = "2.0", id = 1, method, @params = parameters }) };
        request.Headers.Authorization = new("Bearer", token);
        request.Headers.Accept.ParseAdd("application/json, text/event-stream");
        using var response = await client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        var raw = await response.Content.ReadAsStringAsync();
        var data = raw.Contains("data:") ? raw.Split('\n').First(x => x.StartsWith("data:"))[5..].Trim() : raw;
        return JsonDocument.Parse(data).RootElement.Clone();
    }


    private const string WabiCallback = "https://wabi.example.test/oauth/callback";
    private async Task<JsonElement> RegisterClient(object metadata)
    {
        using var response = await client.PostAsJsonAsync("/oauth/register", metadata);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }
    private Task<HttpResponseMessage> DynamicExchange(string clientId, string code, string redirect = WabiCallback, string verifier = Verifier) =>
        client.PostAsync("/oauth/token", new FormUrlEncodedContent(new Dictionary<string, string> { { "client_id", clientId }, { "grant_type", "authorization_code" }, { "code", code }, { "redirect_uri", redirect }, { "code_verifier", verifier }, { "resource", Issuer + "/mcp" } }));
    private Task<HttpResponseMessage> DynamicRefresh(string clientId, string token) =>
        client.PostAsync("/oauth/token", new FormUrlEncodedContent(new Dictionary<string, string> { { "client_id", clientId }, { "grant_type", "refresh_token" }, { "refresh_token", token }, { "resource", Issuer + "/mcp" } }));

    [Fact]
    public async Task Dynamic_registration_enables_pkce_flow_for_a_new_client()
    {
        var metadata = await client.GetFromJsonAsync<JsonElement>("/.well-known/oauth-authorization-server");
        Assert.Equal(Issuer + "/oauth/register", metadata.GetProperty("registration_endpoint").GetString());
        client.DefaultRequestHeaders.Authorization = null;
        var registered = await RegisterClient(new {
            client_name = "Wabi", redirect_uris = new[] { WabiCallback },
            grant_types = new[] { "authorization_code", "refresh_token" }, response_types = new[] { "code" },
            token_endpoint_auth_method = "none", scope = "vault:read vault:write"
        });
        var dynamicId = registered.GetProperty("client_id").GetString()!;
        Assert.StartsWith("mscc_", dynamicId);
        Assert.Equal("Wabi", registered.GetProperty("client_name").GetString());
        Assert.Equal(WabiCallback, registered.GetProperty("redirect_uris")[0].GetString());

        var vault = await Vault("alice");
        var request = new AuthorizationRequest(dynamicId, WabiCallback, "code", OAuthService.Challenge(Verifier), "S256", "vault:read vault:write", "wabi-state", Issuer + "/mcp");
        using var approval = await client.PostAsJsonAsync("/api/oauth/authorize", new { request, vaultIds = new[] { vault.id } });
        approval.EnsureSuccessStatusCode();
        var redirect = (await approval.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("redirect").GetString()!;
        var q = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(new Uri(redirect).Query);
        Assert.Equal("wabi-state", q["state"]); Assert.Equal(Issuer, q["iss"]);
        var code = q["code"].ToString();

        using var wrongRedirectExchange = await DynamicExchange(dynamicId, code, Callback);
        Assert.Equal(HttpStatusCode.BadRequest, wrongRedirectExchange.StatusCode);

        using var exchange = await DynamicExchange(dynamicId, code);
        Assert.Equal(HttpStatusCode.OK, exchange.StatusCode);
        var tokens = await exchange.Content.ReadFromJsonAsync<JsonElement>();
        var token = tokens.GetProperty("access_token").GetString()!;
        Assert.Equal("vault:read vault:write", tokens.GetProperty("scope").GetString());

        var profile = await Mcp(token, "get_profile");
        Assert.False(Error(profile));
        Assert.Equal("alice", profile.GetProperty("result").GetProperty("structuredContent").GetProperty("id").GetString());
        Assert.False(Error(await Mcp(token, "list_vaults")));

        using var refreshResponse = await DynamicRefresh(dynamicId, tokens.GetProperty("refresh_token").GetString()!);
        Assert.Equal(HttpStatusCode.OK, refreshResponse.StatusCode);

        var requestInfo = await client.GetFromJsonAsync<JsonElement>("/oauth/request?client_id=" + Uri.EscapeDataString(dynamicId) + "&redirect_uri=" + Uri.EscapeDataString(WabiCallback) + "&response_type=code&code_challenge=" + OAuthService.Challenge(Verifier) + "&code_challenge_method=S256&scope=vault%3Aread&state=x&resource=" + Uri.EscapeDataString(Issuer + "/mcp"));
        Assert.Equal("Wabi", requestInfo.GetProperty("clientName").GetString());
    }

    [Fact]
    public async Task Dynamic_registration_rejects_unsafe_metadata_and_unregistered_clients()
    {
        client.DefaultRequestHeaders.Authorization = null;
        using var http = await client.PostAsJsonAsync("/oauth/register", new { redirect_uris = new[] { "http://wabi.example.test/callback" } });
        Assert.Equal(HttpStatusCode.BadRequest, http.StatusCode);
        Assert.Equal("invalid_client_metadata", (await http.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        using var fragment = await client.PostAsJsonAsync("/oauth/register", new { redirect_uris = new[] { "https://wabi.example.test/callback#frag" } });
        Assert.Equal(HttpStatusCode.BadRequest, fragment.StatusCode);
        using var badScope = await client.PostAsJsonAsync("/oauth/register", new { redirect_uris = new[] { WabiCallback }, scope = "vault:admin" });
        Assert.Equal(HttpStatusCode.BadRequest, badScope.StatusCode);
        using var badAuth = await client.PostAsJsonAsync("/oauth/register", new { redirect_uris = new[] { WabiCallback }, token_endpoint_auth_method = "client_secret_basic" });
        Assert.Equal(HttpStatusCode.BadRequest, badAuth.StatusCode);
        using var badGrants = await client.PostAsJsonAsync("/oauth/register", new { redirect_uris = new[] { WabiCallback }, grant_types = new[] { "implicit" } });
        Assert.Equal(HttpStatusCode.BadRequest, badGrants.StatusCode);
        using var missing = await client.PostAsJsonAsync("/oauth/register", new { client_name = "No redirects" });
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);

        User("alice");
        var unknown = new AuthorizationRequest("not-registered", WabiCallback, "code", OAuthService.Challenge(Verifier), "S256", "vault:read", "x", Issuer + "/mcp");
        using var denied = await client.PostAsJsonAsync("/api/oauth/authorize", new { request = unknown, vaultIds = Array.Empty<Guid>() });
        Assert.Equal(HttpStatusCode.BadRequest, denied.StatusCode);
        Assert.Equal("invalid_client", (await denied.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());

        var readOnly = await RegisterClient(new { client_name = "Reader", redirect_uris = new[] { WabiCallback }, scope = "vault:read" });
        var vault = await Vault("alice");
        var readOnlyId = readOnly.GetProperty("client_id").GetString()!;
        var escalating = new AuthorizationRequest(readOnlyId, WabiCallback, "code", OAuthService.Challenge(Verifier), "S256", "vault:read vault:write", "x", Issuer + "/mcp");
        using var escalation = await client.PostAsJsonAsync("/api/oauth/authorize", new { request = escalating, vaultIds = new[] { vault.id } });
        Assert.Equal(HttpStatusCode.BadRequest, escalation.StatusCode);
        Assert.Equal("invalid_scope", (await escalation.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());

        var wrongRedirect = new AuthorizationRequest(readOnlyId, Callback, "code", OAuthService.Challenge(Verifier), "S256", "vault:read", "x", Issuer + "/mcp");
        using var wrong = await client.PostAsJsonAsync("/api/oauth/authorize", new { request = wrongRedirect, vaultIds = new[] { vault.id } });
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
    }

    public async Task DisposeAsync() { client.Dispose(); await factory.DisposeAsync(); var databaseFile=connection.DataSource;await connection.DisposeAsync();System.IO.File.Delete(databaseFile); }
    private sealed class Identity : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) { var raw = request.Headers.Authorization?.Parameter ?? ""; var subject = raw.Contains("bob") ? "bob" : "alice"; return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { subject, email = subject + "@example.test", name = subject, expiresAt = DateTimeOffset.UtcNow.AddHours(1) }) }); }
    }
}
