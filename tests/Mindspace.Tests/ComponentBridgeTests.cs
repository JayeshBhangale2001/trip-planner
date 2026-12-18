using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class ComponentBridgeTests
{
    private static ComponentBridgeReadRequest Request(
        string kind = "read",
        string? pageId = null,
        string? tableId = null,
        string? rowId = null,
        string type = ComponentBridgeService.BridgeType,
        int version = 1,
        string sessionId = "session-123",
        string id = "req-1",
        string? query = null,
        string? actionId = null,
        string? idempotencyKey = null,
        IReadOnlyList<string>? assetRefs = null,
        JsonElement? payload = null)
        => new(type, version, sessionId, id, kind,
            new ComponentBridgeCapabilityRequest(pageId, tableId, rowId),
            ActionId: actionId,
            IdempotencyKey: idempotencyKey,
            Query: query,
            AssetRefs: assetRefs,
            Payload: payload);

    [Fact]
    public async Task Page_read_resolves_note_path_and_echoes_the_envelope()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        var written = await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "# Welcome\nHello bridge.", null, null, true, default);

        var result = await service.ReadAsync(Request(pageId: "Notes/Welcome"));

        Assert.Equal("req-1", result.Id);
        Assert.Equal("session-123", result.SessionId);
        Assert.Equal("read", result.Kind);
        Assert.Equal("Notes/Welcome.md", result.Path);
        Assert.Equal("# Welcome\nHello bridge.", result.Text);
        Assert.Equal(written.Revision, result.Revision);
        Assert.False(string.IsNullOrWhiteSpace(result.ContentType));
    }

    [Fact]
    public async Task Table_read_uses_the_exact_table_path()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Data/People.json", "{\"rows\":[]}", null, null, true, default);

        var result = await service.ReadAsync(Request(tableId: "Data/People.json"));

        Assert.Equal("Data/People.json", result.Path);
        Assert.Equal("{\"rows\":[]}", result.Text);
    }

    [Fact]
    public async Task Stable_public_id_resolves_to_the_file_path()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        var written = await t.Vault.WriteTextAsync(null, "Notes/ById.md", "by id", null, null, true, default);
        Assert.False(string.IsNullOrWhiteSpace(written.PublicId));

        var result = await service.ReadAsync(Request(pageId: written.PublicId));

        Assert.Equal("Notes/ById.md", result.Path);
        Assert.Equal("by id", result.Text);
    }

    [Fact]
    public async Task Page_wins_when_both_page_and_table_are_present()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Page.md", "page text", null, null, true, default);
        await t.Vault.WriteTextAsync(null, "Data/Table.json", "table text", null, null, true, default);

        var result = await service.ReadAsync(Request(pageId: "Notes/Page", tableId: "Data/Table.json"));

        Assert.Equal("Notes/Page.md", result.Path);
        Assert.Equal("page text", result.Text);
    }

    [Theory]
    [InlineData("../secret.md")]
    [InlineData("/absolute.md")]
    [InlineData("https://example.com/secret.md")]
    [InlineData("Notes/../secret.md")]
    [InlineData("Notes/./secret.md")]
    [InlineData("Notes//Welcome.md")]
    public async Task Unsafe_capability_refs_are_rejected(string pageId)
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "secret.md", "secret", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: pageId)));
    }

    [Fact]
    public async Task Wrong_envelope_values_are_rejected()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", type: "other-bridge")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", version: 2)));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", sessionId: "short")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", id: "bad id!")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", kind: "teleport")));
    }

    [Theory]
    [InlineData("query")]
    [InlineData("subscribe")]
    [InlineData("action")]
    public async Task Non_read_kinds_are_rejected_by_the_read_endpoint(string kind)
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(kind: kind, pageId: "Notes/Welcome")));
    }

    [Fact]
    public async Task Missing_capability_row_scoped_reads_and_extra_read_fields_are_rejected()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request()));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", rowId: "row-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", query: "anything")));
    }

    [Fact]
    public async Task Binary_files_and_missing_files_are_rejected()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteBytesAsync(null, "Files/pic.png", [0x89, 0x50, 0x4E, 0x47], "image/png", null, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Files/pic.png")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Missing")));
    }

    private static string DocumentJson() => """{"version":1,"kind":"mindspace-document","id":"page","title":"Workout","properties":{"Count":1},"blocks":[{"id":"total","type":"formula","property":"Total","expression":"prop(\"Count\") * 2"}],"bindings":{},"actions":[{"id":"log","label":"Log set","operations":[{"kind":"set-property","property":"Count","expression":"prop(\"Count\") + 1"}]}],"components":[]}""";

    [Fact]
    public async Task Page_action_executes_stored_action_and_replays_by_idempotency_key()
    {
        await using var t = await TestVault.Open();
        await new DocumentTools(t.Vault).Write("Workout.mindpage.json", DocumentJson());
        var service = new ComponentBridgeService(t.Vault);

        var result = await service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1"));

        Assert.Equal("req-1", result.Id);
        Assert.Equal("session-123", result.SessionId);
        Assert.Equal("action", result.Kind);
        Assert.Equal("Workout.mindpage.json", result.Path);
        Assert.Equal("log", result.ActionId);
        Assert.Equal("action-1", result.IdempotencyKey);
        Assert.False(result.Replayed);
        var after = await t.Vault.ReadAsync(null, "Workout.mindpage.json", default);
        Assert.Equal(2, JsonNode.Parse(after.Text!)!["properties"]!["Count"]!.GetValue<int>());
        Assert.Equal(after.Revision, result.Revision);

        var replay = await service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1", id: "req-2"));

        Assert.True(replay.Replayed);
        Assert.Equal(after.Revision, replay.Revision);
        Assert.Equal(2, JsonNode.Parse((await t.Vault.ReadAsync(null, "Workout.mindpage.json", default)).Text!)!["properties"]!["Count"]!.GetValue<int>());

        var again = await service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-2", id: "req-3"));
        Assert.False(again.Replayed);
        Assert.Equal(3, JsonNode.Parse((await t.Vault.ReadAsync(null, "Workout.mindpage.json", default)).Text!)!["properties"]!["Count"]!.GetValue<int>());
    }

    [Fact]
    public async Task Trash_action_is_rejected_without_page_confirmation_and_leaves_the_page_unchanged()
    {
        await using var t = await TestVault.Open();
        var d = JsonNode.Parse(DocumentJson())!;
        d["actions"]!.AsArray().Add(JsonNode.Parse("""{"id":"trash","label":"Trash","operations":[{"kind":"trash-block","id":"total"}]}"""));
        await new DocumentTools(t.Vault).Write("Workout.mindpage.json", d.ToJsonString());
        var before = await t.Vault.ReadAsync(null, "Workout.mindpage.json", default);
        var service = new ComponentBridgeService(t.Vault);

        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "trash", idempotencyKey: "trash-1")));

        var after = await t.Vault.ReadAsync(null, "Workout.mindpage.json", default);
        Assert.Equal(before.Revision, after.Revision);
        Assert.Equal(before.Text, after.Text);
        Assert.Single(JsonNode.Parse(after.Text!)!["blocks"]!.AsArray());
    }

    [Fact]
    public async Task Actions_are_bound_to_the_capability_page()
    {
        await using var t = await TestVault.Open();
        var tools = new DocumentTools(t.Vault);
        await tools.Write("Workout.mindpage.json", DocumentJson());
        var other = JsonNode.Parse(DocumentJson())!;
        other["id"] = "other";
        other["title"] = "Other";
        other["actions"] = new JsonArray();
        await tools.Write("Other.mindpage.json", other.ToJsonString());
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);
        var service = new ComponentBridgeService(t.Vault);

        // The log action exists on Workout, not on Other.
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Other.mindpage.json", actionId: "log", idempotencyKey: "action-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "nope", idempotencyKey: "action-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", tableId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Notes/Welcome", actionId: "log", idempotencyKey: "action-1")));
        Assert.Equal(1, JsonNode.Parse((await t.Vault.ReadAsync(null, "Workout.mindpage.json", default)).Text!)!["properties"]!["Count"]!.GetValue<int>());
    }

    [Fact]
    public async Task Action_envelope_guards_reject_incomplete_or_unsafe_requests()
    {
        await using var t = await TestVault.Open();
        await new DocumentTools(t.Vault).Write("Workout.mindpage.json", DocumentJson());
        var service = new ComponentBridgeService(t.Vault);

        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log")));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", idempotencyKey: "action-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1", query: "anything")));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", rowId: "row-1", actionId: "log", idempotencyKey: "action-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1", assetRefs: ["Attachments/a.jpg"])));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1", payload: JsonSerializer.SerializeToElement(new Dictionary<string, string> { ["token"] = "secret" }))));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1", payload: JsonSerializer.SerializeToElement(new Dictionary<string, object> { ["nested"] = new Dictionary<string, object> { ["localStorage"] = new Dictionary<string, string>() } }))));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1", payload: JsonSerializer.SerializeToElement(new[] { 1, 2 }))));
        await Assert.ThrowsAsync<VaultException>(() => service.ActionAsync(Request(kind: "read", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-1")));
        Assert.Equal(1, JsonNode.Parse((await t.Vault.ReadAsync(null, "Workout.mindpage.json", default)).Text!)!["properties"]!["Count"]!.GetValue<int>());

        var ok = await service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "log", idempotencyKey: "action-ok", payload: JsonSerializer.SerializeToElement(new Dictionary<string, string> { ["note"] = "hello" })));
        Assert.False(ok.Replayed);
        Assert.Equal(2, JsonNode.Parse((await t.Vault.ReadAsync(null, "Workout.mindpage.json", default)).Text!)!["properties"]!["Count"]!.GetValue<int>());
    }

    [Fact]
    public async Task Action_on_a_bound_database_target_executes_and_replays_without_duplicating_rows()
    {
        await using var t = await TestVault.Open();
        var dbTools = new DatabaseTools(t.Vault);
        await dbTools.Create("Sets.database.json", "Sets");
        var db = await t.Vault.ReadAsync(null, "Sets.database.json", default);
        var title = JsonNode.Parse(db.Text!)!["properties"]![0]!["id"]!.GetValue<string>();
        var d = JsonNode.Parse(DocumentJson())!;
        d["bindings"]!["sets"] = "Sets.database.json";
        d["actions"]!.AsArray().Add(JsonSerializer.SerializeToNode(new { id = "add", label = "Add", target = "Sets.database.json", operations = new[] { new { kind = "create-row", values = new Dictionary<string, string> { { title, "Bench press" } } } } }));
        await new DocumentTools(t.Vault).Write("Workout.mindpage.json", d.ToJsonString());
        var service = new ComponentBridgeService(t.Vault);

        var result = await service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "add", idempotencyKey: "add-1"));

        Assert.Equal("Sets.database.json", result.Path);
        Assert.False(result.Replayed);
        Assert.Single(JsonNode.Parse((await t.Vault.ReadAsync(null, "Sets.database.json", default)).Text!)!["rows"]!.AsArray());

        var replay = await service.ActionAsync(Request(kind: "action", pageId: "Workout.mindpage.json", actionId: "add", idempotencyKey: "add-1", id: "req-2"));
        Assert.True(replay.Replayed);
        Assert.Single(JsonNode.Parse((await t.Vault.ReadAsync(null, "Sets.database.json", default)).Text!)!["rows"]!.AsArray());
    }

    private static object TripDefinition() => new
    {
        version = 1,
        name = "Trip",
        properties = new object[]
        {
            new { id = "title", name = "Name", type = "title" },
            new { id = "price", name = "Price", type = "number" },
            new { id = "total", name = "Total", type = "formula", formula = "prop(\"Price\") * 2" },
        },
        rows = new[]
        {
            new { id = "r1", values = new { title = "Hotel", price = 120 }, created = "2026-11-19", updated = "2026-11-19" },
            new { id = "r2", values = new { title = "Mountain hut", price = 40 }, created = "2026-11-19", updated = "2026-11-19" },
            new { id = "r3", values = new { title = "Lake house", price = 80 }, created = "2026-11-19", updated = "2026-11-19" },
        },
        views = new[] { new { id = "view", name = "Table", type = "table", filters = Array.Empty<object>(), sorts = Array.Empty<object>(), filterMode = "and" } },
        templates = Array.Empty<object>(),
    };

    [Fact]
    public async Task Table_query_matches_evaluated_rows_case_insensitively()
    {
        await using var t = await TestVault.Open();
        var written = await t.Vault.WriteTextAsync(null, "Trip.database.json", JsonSerializer.Serialize(TripDefinition()), null, null, true, default);
        var service = new ComponentBridgeService(t.Vault);

        var result = await service.QueryAsync(Request(kind: "query", tableId: "Trip.database.json", query: "mountain"));

        Assert.Equal("req-1", result.Id);
        Assert.Equal("session-123", result.SessionId);
        Assert.Equal("query", result.Kind);
        Assert.Equal("Trip.database.json", result.Path);
        Assert.Equal(written.Revision, result.Revision);
        Assert.Equal("mountain", result.Query);
        Assert.Equal("view", result.ViewId);
        Assert.Equal(1, result.Total);
        var row = Assert.Single(result.Rows);
        Assert.Equal("r2", row.GetProperty("id").GetString());
        Assert.Equal("Mountain hut", row.GetProperty("cells").GetProperty("title").GetProperty("value").GetString());
        Assert.Equal(80, row.GetProperty("cells").GetProperty("total").GetProperty("value").GetInt32());

        var all = await service.QueryAsync(Request(kind: "query", tableId: "Trip.database.json", query: "", id: "req-2"));
        Assert.Equal(3, all.Total);
        Assert.Equal(3, all.Rows.Count);

        Assert.False(string.IsNullOrWhiteSpace(written.PublicId));
        var byId = await service.QueryAsync(Request(kind: "query", tableId: written.PublicId, query: "lake", id: "req-3"));
        Assert.Equal("Trip.database.json", byId.Path);
        Assert.Equal(1, byId.Total);
        Assert.Equal("r3", byId.Rows[0].GetProperty("id").GetString());
    }

    [Fact]
    public async Task Table_query_rejects_unsafe_or_unbound_requests()
    {
        await using var t = await TestVault.Open();
        await t.Vault.WriteTextAsync(null, "Trip.database.json", JsonSerializer.Serialize(TripDefinition()), null, null, true, default);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);
        var service = new ComponentBridgeService(t.Vault);

        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "query", tableId: "Trip.database.json")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "query", tableId: "Trip.database.json", query: "https://example.com")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "query", tableId: "Trip.database.json", query: "//example.com")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "query", tableId: "Trip.database.json", query: new string('x', 501))));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "query", pageId: "Trip.database.json", query: "mountain")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "query", tableId: "Trip.database.json", rowId: "r1", query: "mountain")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "query", tableId: "Trip.database.json", query: "mountain", actionId: "log", idempotencyKey: "action-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "query", tableId: "Notes/Welcome.md", query: "hello")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "read", tableId: "Trip.database.json", query: "mountain")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "subscribe", tableId: "Trip.database.json", query: "mountain")));
        await Assert.ThrowsAsync<VaultException>(() => service.QueryAsync(Request(kind: "action", tableId: "Trip.database.json", query: "mountain", actionId: "log", idempotencyKey: "action-1")));
    }

    [Fact]
    public async Task Page_subscription_returns_revision_identity_and_tracks_updates()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        var written = await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        var result = await service.SubscribeAsync(Request(kind: "subscribe", pageId: "Notes/Welcome"));

        Assert.Equal("req-1", result.Id);
        Assert.Equal("session-123", result.SessionId);
        Assert.Equal("subscribe", result.Kind);
        Assert.Equal("Notes/Welcome.md", result.Path);
        Assert.Equal(written.Revision, result.Revision);
        Assert.Equal("sub:session-123:Notes/Welcome.md:*", result.SubscriptionId);
        Assert.Null(result.RowId);

        var updated = await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "changed", null, written.Revision, false, default);
        var again = await service.SubscribeAsync(Request(kind: "subscribe", pageId: "Notes/Welcome", id: "req-2"));

        Assert.Equal(result.SubscriptionId, again.SubscriptionId);
        Assert.Equal(updated.Revision, again.Revision);
        Assert.NotEqual(result.Revision, again.Revision);
    }

    [Fact]
    public async Task Table_subscription_resolves_by_path_and_public_id()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        var written = await t.Vault.WriteTextAsync(null, "Trip.database.json", JsonSerializer.Serialize(TripDefinition()), null, null, true, default);

        var byPath = await service.SubscribeAsync(Request(kind: "subscribe", tableId: "Trip.database.json"));

        Assert.Equal("Trip.database.json", byPath.Path);
        Assert.Equal(written.Revision, byPath.Revision);
        Assert.False(string.IsNullOrWhiteSpace(written.PublicId));

        var byId = await service.SubscribeAsync(Request(kind: "subscribe", tableId: written.PublicId, id: "req-2"));

        Assert.Equal("Trip.database.json", byId.Path);
        Assert.Equal(byPath.SubscriptionId, byId.SubscriptionId);
    }

    [Fact]
    public async Task Row_subscription_requires_an_existing_table_row()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Trip.database.json", JsonSerializer.Serialize(TripDefinition()), null, null, true, default);
        await t.Vault.WriteTextAsync(null, "Data/People.json", "{\"rows\":[]}", null, null, true, default);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        var ok = await service.SubscribeAsync(Request(kind: "subscribe", tableId: "Trip.database.json", rowId: "r2"));

        Assert.Equal("r2", ok.RowId);
        Assert.Equal("sub:session-123:Trip.database.json:r2", ok.SubscriptionId);
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", tableId: "Trip.database.json", rowId: "missing")));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", pageId: "Notes/Welcome", tableId: "Trip.database.json", rowId: "r2")));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", tableId: "Data/People.json", rowId: "r1")));
    }

    [Fact]
    public async Task Subscription_rejects_wrong_kinds_extra_fields_and_unsafe_refs()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "read", pageId: "Notes/Welcome")));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "query", pageId: "Notes/Welcome", query: "mountain")));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "action", pageId: "Notes/Welcome", actionId: "log", idempotencyKey: "action-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", pageId: "Notes/Welcome", query: "mountain")));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", pageId: "Notes/Welcome", actionId: "log", idempotencyKey: "action-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", pageId: "Notes/Welcome", assetRefs: new[] { "Notes/Welcome.md" })));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", pageId: "Notes/Welcome", payload: JsonSerializer.SerializeToElement(new { text = "hi" }))));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", pageId: "../secret.md")));
        await Assert.ThrowsAsync<VaultException>(() => service.SubscribeAsync(Request(kind: "subscribe", tableId: "https://example.com/Trip.database.json")));
    }
}
