using System.Text.Json;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
public sealed class AppTemplateTests
{
    [Fact]
    public async Task Gym_install_preserves_food_logs_and_reads_scaled_totals()
    {
        await using var t = await TestVault.Open();
        var apps = new AppCompositionService(t.Vault);
        var plan = await apps.PlanGym();
        var ops = plan.EnumerateArray().Select(op => new CommandOperation(op.GetProperty("kind").GetString()!, op.GetProperty("path").GetString()!, op.GetProperty("text").GetString(), op.TryGetProperty("expectedRevision", out var revision) ? revision.GetInt64() : null)).ToList();
        var commands = new CommandService(t.Db);
        await commands.Submit(null, "install-gym", ops, default);
        var food = await t.Vault.ReadAsync(null, "Fitness/Food diary.database.json", default);
        var db = JsonNode(food.Text!);
        db["rows"] = JsonSerializer.SerializeToNode(new[] { new { id = "oats", created = "2026-11-30", updated = "2026-11-30", values = new { food = "Oats", date = "2026-11-30", meal = "Breakfast", serving = "bowl", quantity = 2, calories = 100, protein = 10, carbs = 20, fat = 5 } } });
        await t.Vault.WriteTextAsync(null, food.Path, db.ToJsonString(), null, food.Revision, false, default);
        var kept = (await t.Vault.ReadAsync(null, food.Path, default)).Text;
        await Assert.ThrowsAsync<VaultException>(() => apps.PlanGym());
        Assert.Equal(kept, (await t.Vault.ReadAsync(null, food.Path, default)).Text);
        var query = await apps.Query("foods", """{"date":"2026-11-30","page":0,"goalPage":0}""", null, null, "Apps/Gym.app.json");
        Assert.Equal(200, query.Result.GetProperty("sum").GetInt32());
        Assert.Equal("Apps/Gym.app.json", (await apps.Read(null, "Apps/Gym.app.json")).Path);
    }

    private static System.Text.Json.Nodes.JsonNode JsonNode(string json) => System.Text.Json.Nodes.JsonNode.Parse(json)!;
}
