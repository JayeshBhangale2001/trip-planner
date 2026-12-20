using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Mindspace.Api.Api;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class FitnessPalTests
{
    [Fact]
    public async Task First_use_log_food_auto_initializes_vault_and_supports_replay_and_undo()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var tools = new FitnessPalTools(t.Vault, commands);

        // First-use log_food without calling init_fitness_pal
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
    public async Task Whole_word_matching_returns_choices_for_milk_cheese_and_tea_and_writes_nothing()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var tools = new FitnessPalTools(t.Vault, commands);
        await tools.Init("fp-init-002");

        foreach (var query in new[] { "milk", "cheese", "tea", "protein bar" })
        {
            var res = await tools.LogFood(
                $"chat-2026-12-06-{query.Replace(' ', '-')}",
                "2026-12-06",
                $$"""[{ "text": "{{query}}", "quantity": 1, "unit": "cup", "meal": "snacks" }]""");

            Assert.Equal("needs_input", res.GetProperty("status").GetString());
            Assert.False(res.GetProperty("wrote").GetBoolean());
            Assert.Equal("ambiguous", res.GetProperty("items")[0].GetProperty("status").GetString());
            Assert.True(res.GetProperty("items")[0].GetProperty("candidates").GetArrayLength() >= 2);
        }

        var teaHits = await tools.SearchFoods("tea");
        foreach (var hit in teaHits.GetProperty("results").EnumerateArray())
        {
            Assert.DoesNotContain("rice", hit.GetProperty("name").GetString()!, StringComparison.OrdinalIgnoreCase);
        }

        var summary = await tools.GetDaySummary("2026-12-06");
        Assert.Equal(0, summary.GetProperty("entries").GetArrayLength());
    }

    [Fact]
    public async Task Estimates_are_respected_rescaled_on_quantity_update_and_require_all_four_nutrients()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var tools = new FitnessPalTools(t.Vault, commands);
        await tools.Init("fp-init-003");

        var incompleteEstimate = await tools.LogFood(
            "fp-est-bad-01",
            "2026-12-06",
            """[{ "text": "Homemade soup", "quantity": 1, "unit": "cup", "estimate": true, "calories": 250 }]""");
        Assert.Equal("needs_input", incompleteEstimate.GetProperty("status").GetString());
        Assert.False(incompleteEstimate.GetProperty("wrote").GetBoolean());

        var est = await tools.LogFood(
            "fp-est-good-01",
            "2026-12-06",
            """
            [{
              "text": "Homemade cheese dish",
              "quantity": 1,
              "unit": "cup",
              "meal": "dinner",
              "estimate": true,
              "calories": 300,
              "protein": 15,
              "carbs": 20,
              "fat": 18
            }]
            """);
        Assert.Equal("logged", est.GetProperty("status").GetString());
        var entryId = est.GetProperty("entries")[0].GetProperty("id").GetString()!;

        await tools.UpdateDiaryEntry("fp-est-upd-01", entryId, """{ "quantity": 2 }""");
        var summary = await tools.GetDaySummary("2026-12-06");
        Assert.Equal(600, summary.GetProperty("totals").GetProperty("calories").GetDouble());
        Assert.Equal(30, summary.GetProperty("totals").GetProperty("protein").GetDouble());
        Assert.True(summary.GetProperty("entries")[0].GetProperty("estimate").GetBoolean());

        await tools.DeleteDiaryEntry("fp-est-del-01", entryId);
        Assert.Equal(0, (await tools.GetDaySummary("2026-12-06")).GetProperty("entries").GetArrayLength());
    }

    [Fact]
    public async Task Goals_water_weight_custom_food_and_required_date_validation_work()
    {
        await using var t = await TestVault.Open();
        var commands = new CommandService(t.Db);
        var tools = new FitnessPalTools(t.Vault, commands);
        await tools.Init("fp-init-004");

        await Assert.ThrowsAsync<VaultException>(() => tools.GetDaySummary(""));
        await Assert.ThrowsAsync<VaultException>(() => tools.LogWater("fp-water-bad", "", 250));

        await tools.SetGoals("fp-goal-01", "2026-12-06", 2000, 120, 250, 60);
        await tools.LogWeight("fp-wt-01", "2026-12-06", 72.4);
        await tools.LogWater("fp-water-01", "2026-12-06", 250);
        await tools.CreateCustomFood("fp-cf-01", "Sample Millet Bowl", 150, 5, 28, 2, "bowl", 150);

        var summary = await tools.GetDaySummary("2026-12-06");
        Assert.Equal(2000, summary.GetProperty("goal").GetProperty("calories").GetDouble());
        Assert.Equal(72.4, summary.GetProperty("weightKg").GetDouble());
        Assert.Equal(250, summary.GetProperty("waterMl").GetDouble());
        Assert.Single(
            (await tools.SearchFoods("Millet")).GetProperty("results").EnumerateArray());
    }

    [Fact]
    public async Task Barcode_endpoint_converts_kJ_flags_incomplete_sets_UserAgent_and_caches()
    {
        Environment.SetEnvironmentVariable("ADMIN_TOKEN", "test-admin-token");
        Environment.SetEnvironmentVariable("DATABASE_URL", "Host=127.0.0.1;Port=1;Database=unused;Username=mindspace;Password=mindspace");
        await using var connection = new SqliteConnection($"Data Source={System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"mindspace-fp-{Guid.NewGuid():N}.db")};Pooling=False");
        await connection.OpenAsync();

        var handler = new StubNutritionHandler();
        using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("Testing");
            b.UseSetting("ADMIN_TOKEN", "test-admin-token");
            b.ConfigureServices(services =>
            {
                foreach (var d in services.Where(d => d.ServiceType == typeof(AppDbContext) || d.ServiceType == typeof(DbContextOptions<AppDbContext>) || (d.ServiceType.IsGenericType && d.ServiceType.GetGenericTypeDefinition().Name.Contains("IDbContextOptionsConfiguration"))).ToList())
                {
                    services.Remove(d);
                }
                services.AddDbContext<AppDbContext>(o => o.UseSqlite(connection.ConnectionString));
                services.AddHttpClient("fitness-nutrition").ConfigurePrimaryHttpMessageHandler(() => handler);
            });
        });

        using (var scope = factory.Services.CreateScope())
        {
            await VaultSchema.EnsureAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>());
        }

        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "test-admin-token");

        var first = await client.GetFromJsonAsync<JsonElement>("/api/fitness/barcode/0000000000123");
        Assert.True(first.GetProperty("found").GetBoolean());
        var prod = first.GetProperty("product");
        Assert.Equal("Demo Grain Bar", prod.GetProperty("name").GetString());
        Assert.Equal(200, prod.GetProperty("calories").GetDouble()); // 837 kJ / 4.184 = 200 kcal
        Assert.True(prod.GetProperty("incomplete").GetBoolean()); // missing fat_100g
        Assert.Contains("fat", prod.GetProperty("missingNutrients").EnumerateArray().Select(x => x.GetString()));
        Assert.Equal(FitnessEndpoints.OpenFoodFactsUserAgent, handler.LastUserAgent);

        // Second call should hit IMemoryCache without hitting HTTP handler again
        var second = await client.GetFromJsonAsync<JsonElement>("/api/fitness/barcode/0000000000123");
        Assert.True(second.GetProperty("found").GetBoolean());
        Assert.Equal(1, handler.CallCount);

        Environment.SetEnvironmentVariable("USDA_FDC_API_KEY", null);
        var usda = await client.GetFromJsonAsync<JsonElement>("/api/fitness/usda/search?query=paneer");
        Assert.False(usda.GetProperty("available").GetBoolean());

        Environment.SetEnvironmentVariable("USDA_FDC_API_KEY", "test-usda-key");
        try
        {
            var usdaWithKey = await client.GetFromJsonAsync<JsonElement>("/api/fitness/usda/search?query=paneer");
            Assert.True(usdaWithKey.GetProperty("available").GetBoolean());
            Assert.Equal("test-usda-key", handler.LastUsdaApiKey);
            Assert.DoesNotContain("api_key", handler.LastRequestUri ?? "", StringComparison.OrdinalIgnoreCase);
        }
        finally
        {
            Environment.SetEnvironmentVariable("USDA_FDC_API_KEY", null);
        }
    }

    [Fact]
    public async Task Exercise_log_is_separate_from_the_food_budget()
    {
        await using var t = await TestVault.Open();
        var tools = new FitnessPalTools(t.Vault, new CommandService(t.Db));
        await tools.Init("fp-ex-init");
        var logged = await tools.LogExercise("fp-ex-walk", "2026-12-07", "Walk", 30, 120);
        Assert.Equal("logged", logged.GetProperty("status").GetString());
        Assert.Equal("Walk", logged.GetProperty("name").GetString());
        var summary = await tools.GetDaySummary("2026-12-07");
        Assert.Equal(120, summary.GetProperty("exerciseCalories").GetDouble());
        Assert.Equal(0, summary.GetProperty("totals").GetProperty("calories").GetDouble());
    }

    [Fact]
    public async Task Import_external_foods_preserves_source_identity_dedupes_and_replays()
    {
        await using var t = await TestVault.Open();
        var tools = new FitnessPalTools(t.Vault, new CommandService(t.Db));
        await tools.Init("fp-imp-init");

        const string batch = """
            [
              { "name": "Idli, steamed", "source": "usda", "sourceId": "2701234", "calories": 128, "protein": 3.5, "carbs": 26, "fat": 0.4, "aliases": "idli,steamed rice cake", "serving_label": "100 g", "serving_grams": 100 },
              { "name": "Amul Malai Paneer", "brand": "Amul", "source": "off", "sourceId": "8906005010116", "calories": 265, "protein": 18, "carbs": 3.6, "fat": 20, "aliases": "amul paneer" },
              { "name": "Idli duplicate", "source": "usda", "sourceId": "2701234", "calories": 128, "protein": 3.5, "carbs": 26, "fat": 0.4 }
            ]
            """;

        var imported = await tools.ImportExternalFoods("fp-imp-01", batch);
        Assert.Equal("imported", imported.GetProperty("status").GetString());
        Assert.Equal(2, imported.GetProperty("created").GetInt32());
        Assert.Equal(1, imported.GetProperty("existing").GetInt32());
        Assert.False(imported.GetProperty("replayed").GetBoolean());

        var foodsFile = await t.Vault.ReadAsync(null, "Fitness/Foods.database.json", default);
        var rows = JsonDocument.Parse(foodsFile.Text!).RootElement.GetProperty("rows").EnumerateArray().ToArray();
        var idli = Assert.Single(rows, r => r.GetProperty("values").GetProperty("sourceId").GetString() == "2701234");
        Assert.Equal("usda", idli.GetProperty("values").GetProperty("source").GetString());
        Assert.Equal("idli,steamed rice cake", idli.GetProperty("values").GetProperty("aliases").GetString());
        var paneer = Assert.Single(rows, r => r.GetProperty("values").GetProperty("sourceId").GetString() == "8906005010116");
        Assert.Equal("off", paneer.GetProperty("values").GetProperty("source").GetString());
        Assert.Equal("Amul", paneer.GetProperty("values").GetProperty("brand").GetString());

        var servingsFile = await t.Vault.ReadAsync(null, "Fitness/Servings.database.json", default);
        var servings = JsonDocument.Parse(servingsFile.Text!).RootElement.GetProperty("rows").EnumerateArray().ToArray();
        Assert.Single(servings, r => r.GetProperty("values").GetProperty("food").EnumerateArray().Any(f => f.GetString() == idli.GetProperty("id").GetString()));
        Assert.Single(servings, r => r.GetProperty("values").GetProperty("food").EnumerateArray().Any(f => f.GetString() == paneer.GetProperty("id").GetString()));

        var hits = (await tools.SearchFoods("idli")).GetProperty("results");
        var hit = Assert.Single(hits.EnumerateArray());
        Assert.Equal("usda", hit.GetProperty("source").GetString());

        var replay = await tools.ImportExternalFoods("fp-imp-01", batch);
        Assert.True(replay.GetProperty("replayed").GetBoolean());
        var again = await tools.ImportExternalFoods("fp-imp-02", batch);
        Assert.Equal(0, again.GetProperty("created").GetInt32());
        Assert.Equal(3, again.GetProperty("existing").GetInt32());

        var badError = await Assert.ThrowsAnyAsync<Exception>(() => tools.ImportExternalFoods("fp-imp-bad",
            """[{ "name": "Fine", "source": "usda", "sourceId": "999", "calories": 100, "protein": 1, "carbs": 1, "fat": 1 }, { "name": "Bad", "source": "custom", "sourceId": "1", "calories": 100, "protein": 1, "carbs": 1, "fat": 1 }]"""));
        Assert.Contains("source must be", badError.Message);
        Assert.Empty((await tools.SearchFoods("Fine")).GetProperty("results").EnumerateArray());
    }

    private sealed class StubNutritionHandler : HttpMessageHandler
    {
        public int CallCount { get; private set; }
        public string? LastUserAgent { get; private set; }
        public string? LastRequestUri { get; private set; }
        public string? LastUsdaApiKey { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            CallCount++;
            LastUserAgent = request.Headers.UserAgent.ToString();
            LastRequestUri = request.RequestUri?.ToString();
            LastUsdaApiKey = request.Headers.TryGetValues("X-Api-Key", out var vals) ? vals.FirstOrDefault() : null;
            var payload = (LastRequestUri?.Contains("api.nal.usda.gov", StringComparison.OrdinalIgnoreCase) ?? false)
                ? """{ "foods": [] }"""
                : """
            {
              "status": 1,
              "product": {
                "product_name": "Demo Grain Bar",
                "brands": "DemoFoods",
                "product_quantity_unit": "g",
                "serving_size": "1 bar",
                "serving_quantity": 40,
                "nutriments": {
                  "energy-kj_100g": 837,
                  "proteins_100g": 8.0,
                  "carbohydrates_100g": 32.0
                }
              }
            }
            """;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(payload, System.Text.Encoding.UTF8, "application/json")
            });
        }
    }
}
