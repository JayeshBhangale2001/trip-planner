using System.Text.Json;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class FitnessPalTests
{
    [Fact]
    public async Task Init_seeds_missing_files_only_and_logs_paneer_pb_roti_idempotently()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var tools = new FitnessPalTools(t.Vault, commands);

        var init = await tools.Init("fp-init-001");
        Assert.Equal("initialized", init.GetProperty("status").GetString());

        var log = await tools.LogFood(
            "chat-2026-12-06-paneer",
            "2026-12-06",
            """
            [
              { "text": "paneer", "quantity": 100, "unit": "g", "meal": "lunch" },
              { "text": "peanut butter", "quantity": 20, "unit": "g", "meal": "lunch" },
              { "text": "roti", "quantity": 2, "unit": "piece", "meal": "lunch" }
            ]
            """);

        Assert.Equal("logged", log.GetProperty("status").GetString());
        Assert.True(log.GetProperty("wrote").GetBoolean());
        Assert.Equal(3, log.GetProperty("entries").GetArrayLength());
        Assert.Equal(208, log.GetProperty("entries")[2].GetProperty("calories").GetDouble());

        var replay = await tools.LogFood(
            "chat-2026-12-06-paneer",
            "2026-12-06",
            """
            [
              { "text": "paneer", "quantity": 100, "unit": "g", "meal": "lunch" },
              { "text": "peanut butter", "quantity": 20, "unit": "g", "meal": "lunch" },
              { "text": "roti", "quantity": 2, "unit": "piece", "meal": "lunch" }
            ]
            """);
        Assert.True(replay.GetProperty("replayed").GetBoolean());

        var summary = await tools.GetDaySummary("2026-12-06");
        Assert.Equal(3, summary.GetProperty("entries").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, summary.GetProperty("goal").ValueKind);

        await tools.UndoLastWrite("chat-2026-12-06-paneer");
        var afterUndo = await tools.GetDaySummary("2026-12-06");
        Assert.Equal(0, afterUndo.GetProperty("entries").GetArrayLength());
    }

    [Fact]
    public async Task Ambiguous_item_writes_nothing_and_returns_candidates()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var tools = new FitnessPalTools(t.Vault, commands);
        await tools.Init("fp-init-002");

        var res = await tools.LogFood(
            "chat-2026-12-06-bar",
            "2026-12-06",
            """
            [
              { "text": "paneer", "quantity": 100, "unit": "g", "meal": "lunch" },
              { "text": "protein bar", "quantity": 1, "unit": "piece", "meal": "snacks" }
            ]
            """);

        Assert.Equal("needs_input", res.GetProperty("status").GetString());
        Assert.False(res.GetProperty("wrote").GetBoolean());
        Assert.Equal("ambiguous", res.GetProperty("items")[1].GetProperty("status").GetString());
        Assert.True(res.GetProperty("items")[1].GetProperty("candidates").GetArrayLength() >= 2);

        var summary = await tools.GetDaySummary("2026-12-06");
        Assert.Equal(0, summary.GetProperty("entries").GetArrayLength());
    }
}
