using System.ComponentModel;
using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class FitnessPalTools(VaultService vaults, CommandService commands)
{
    private static readonly string[] AllPaths =
    [
        "Fitness/Foods.database.json",
        "Fitness/Servings.database.json",
        "Fitness/Diary.database.json",
        "Fitness/Goals.database.json",
        "Fitness/Weight.database.json",
        "Fitness/Water.database.json",
        "Fitness/Exercise.database.json",
        "Fitness/Recipes.database.json",
        "Fitness/Recipe items.database.json",
        "Fitness/Recents.database.json",
        "Fitness/Favorites.database.json",
    ];

    [McpServerTool(Name = "init_fitness_pal", Destructive = false, UseStructuredContent = true)]
    [Description("Initialize missing Fitness Pal native database files and seed staples. Always pass vault: Fitness unless targeting another vault. Never overwrites existing files.")]
    public async Task<JsonElement> Init(string idempotency_key, string? vault = null, CancellationToken cancellationToken = default)
    {
        var reqJson = JsonSerializer.Serialize(new { op = "init_fitness_pal", vault = vault ?? "" });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var tree = await vaults.TreeAsync(vault, cancellationToken);
                var existing = tree.Where(f => f.Kind == "file").Select(f => f.Path).ToArray();
                var starter = DataEngine.Run("fitnessPalStarter", new { existing });
                var ops = starter.GetProperty("operations").Deserialize<List<CommandOperation>>(McpJson.Serializer) ?? [];
                var created = ops.Select(o => o.Path).ToArray();
                var payload = JsonSerializer.Serialize(new { status = ops.Count == 0 ? "already_initialized" : "initialized", created });
                return (ops, payload);
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        node["idempotency_key"] = idempotency_key;
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString());
    }

    [McpServerTool(Name = "search_foods", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Search the Fitness Pal food catalog and household servings without writing (whole-word matching). Pass vault: Fitness.")]
    public async Task<JsonElement> SearchFoods(string query, int limit = 20, string? vault = null, CancellationToken cancellationToken = default)
    {
        var (files, _, _) = await ReadFilesAsync(vault, ["Fitness/Foods.database.json", "Fitness/Servings.database.json"], cancellationToken);
        return DataEngine.Run("fitnessSearchFoods", new
        {
            foods = files.GetValueOrDefault("Fitness/Foods.database.json"),
            servings = files.GetValueOrDefault("Fitness/Servings.database.json"),
            query,
            limit = Math.Clamp(limit, 1, 20),
        });
    }

    [McpServerTool(Name = "get_day_summary", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read one YYYY-MM-DD Fitness Pal summary for the user's local date (Asia/Kolkata): entries by meal, snapshot totals, effective goal, remaining calories when a goal exists, water ml, weight, and exercise rows. Date is required. Pass vault: Fitness.")]
    public async Task<JsonElement> GetDaySummary(string date, string? vault = null, CancellationToken cancellationToken = default)
    {
        RequireDate(date);
        var (files, _, _) = await ReadFilesAsync(vault, AllPaths, cancellationToken);
        return DataEngine.Run("fitnessDaySummary", new
        {
            files = ToPayloadFiles(files),
            date,
        });
    }

    [McpServerTool(Name = "log_food", Destructive = true, UseStructuredContent = true)]
    [Description("Log one or more foods in a single atomic, idempotent call and initialize vault: Fitness on first use. date is required and must be the user's local date (Asia/Kolkata) as YYYY-MM-DD. items_json is an array of {text?, food_id?, quantity, unit ('g'|'ml'|'piece'|'cup'), meal? ('breakfast'|'lunch'|'dinner'|'snacks'), estimate?, calories?, protein?, carbs?, fat?, note?}. Writes nothing if any item is ambiguous or unresolved. Pass vault: Fitness.")]
    public async Task<JsonElement> LogFood(string idempotency_key, string date, string items_json, string? vault = null, CancellationToken cancellationToken = default)
    {
        RequireDate(date);
        var items = JsonSerializer.Deserialize<JsonElement>(items_json);
        var reqJson = JsonSerializer.Serialize(new { op = "log_food", vault = vault ?? "", date, items });

        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, existingPaths) = await ReadFilesAsync(vault,
                [
                    "Fitness/Foods.database.json",
                    "Fitness/Servings.database.json",
                    "Fitness/Diary.database.json",
                    "Fitness/Recents.database.json",
                ], cancellationToken);

                var res = DataEngine.Run("fitnessLogFood", new
                {
                    files = ToPayloadFiles(files),
                    revisions = new
                    {
                        diary = revisions.GetValueOrDefault("Fitness/Diary.database.json"),
                        recents = revisions.GetValueOrDefault("Fitness/Recents.database.json"),
                    },
                    input = new { date, items },
                    now = DateTimeOffset.UtcNow.ToString("O"),
                    options = new
                    {
                        allowCustomServingLabel = false,
                        createMissingStarter = true,
                        existingPaths,
                    },
                });

                var ops = res.GetProperty("operations").Deserialize<List<CommandOperation>>(McpJson.Serializer) ?? [];
                var copy = JsonNode.Parse(res.GetRawText())!.AsObject();
                copy.Remove("operations");
                copy["idempotency_key"] = idempotency_key;
                return (ops, copy.ToJsonString());
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        if (node["status"]?.GetValue<string>() == "logged")
            node["today"] = JsonNode.Parse((await GetDaySummary(date, vault, cancellationToken)).GetRawText());
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString())!;
    }

    [McpServerTool(Name = "update_diary_entry", Destructive = true, UseStructuredContent = true)]
    [Description("Update an existing diary row by id (meal, quantity, unit, food_id, note, or estimate nutrients). Recomputes or rescales nutrient snapshots when quantity, unit, or food changes. Pass vault: Fitness.")]
    public async Task<JsonElement> UpdateDiaryEntry(string idempotency_key, string id, string patch_json, string? vault = null, CancellationToken cancellationToken = default)
    {
        var patch = JsonNode.Parse(patch_json)?.AsObject() ?? throw new VaultException("patch_json must be a JSON object.");
        patch["id"] = id;
        var reqJson = JsonSerializer.Serialize(new { op = "update_diary_entry", vault = vault ?? "", id, patch });

        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault,
                [
                    "Fitness/Foods.database.json",
                    "Fitness/Servings.database.json",
                    "Fitness/Diary.database.json",
                ], cancellationToken);
                var op = DataEngine.Run("fitnessUpdateDiary", new
                {
                    files = ToPayloadFiles(files),
                    revision = revisions.GetValueOrDefault("Fitness/Diary.database.json"),
                    patch = JsonSerializer.Deserialize<JsonElement>(patch.ToJsonString()),
                    now = DateTimeOffset.UtcNow.ToString("O"),
                    options = new { allowCustomServingLabel = false },
                }).Deserialize<CommandOperation>(McpJson.Serializer)!;
                return ([op], JsonSerializer.Serialize(new { status = "updated", id, idempotency_key }));
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString());
    }

    [McpServerTool(Name = "delete_diary_entry", Destructive = true, UseStructuredContent = true)]
    [Description("Delete a diary row by id using an idempotency_key. Pass vault: Fitness.")]
    public async Task<JsonElement> DeleteDiaryEntry(string idempotency_key, string id, string? vault = null, CancellationToken cancellationToken = default)
    {
        var reqJson = JsonSerializer.Serialize(new { op = "delete_diary_entry", vault = vault ?? "", id });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault, ["Fitness/Diary.database.json"], cancellationToken);
                var op = DataEngine.Run("fitnessDeleteDiary", new
                {
                    files = ToPayloadFiles(files),
                    revision = revisions.GetValueOrDefault("Fitness/Diary.database.json"),
                    id,
                }).Deserialize<CommandOperation>(McpJson.Serializer)!;
                return ([op], JsonSerializer.Serialize(new { status = "deleted", id, idempotency_key }));
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString());
    }

    [McpServerTool(Name = "set_goals", Destructive = true, UseStructuredContent = true)]
    [Description("Set explicit daily nutrition targets (calories, protein, carbs, fat) effective from the required YYYY-MM-DD user's local date (Asia/Kolkata). Pass vault: Fitness.")]
    public async Task<JsonElement> SetGoals(string idempotency_key, string date, double calories, double protein, double carbs, double fat, string? vault = null, CancellationToken cancellationToken = default)
    {
        RequireDate(date);
        var reqJson = JsonSerializer.Serialize(new { op = "set_goals", vault = vault ?? "", date, calories, protein, carbs, fat });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault, ["Fitness/Goals.database.json"], cancellationToken);
                var op = DataEngine.Run("fitnessSetGoals", new
                {
                    files = ToPayloadFiles(files),
                    revision = revisions.GetValueOrDefault("Fitness/Goals.database.json"),
                    input = new { date, calories, protein, carbs, fat },
                    now = DateTimeOffset.UtcNow.ToString("O"),
                }).Deserialize<CommandOperation>(McpJson.Serializer)!;
                return ([op], JsonSerializer.Serialize(new { status = "saved", date, calories, protein, carbs, fat, idempotency_key }));
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString());
    }

    [McpServerTool(Name = "log_weight", Destructive = true, UseStructuredContent = true)]
    [Description("Log body weight in kg for the required YYYY-MM-DD user's local date (Asia/Kolkata). Pass vault: Fitness.")]
    public async Task<JsonElement> LogWeight(string idempotency_key, string date, double kg, string? vault = null, CancellationToken cancellationToken = default)
    {
        RequireDate(date);
        var reqJson = JsonSerializer.Serialize(new { op = "log_weight", vault = vault ?? "", date, kg });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault, ["Fitness/Weight.database.json"], cancellationToken);
                var op = DataEngine.Run("fitnessLogWeight", new
                {
                    files = ToPayloadFiles(files),
                    revision = revisions.GetValueOrDefault("Fitness/Weight.database.json"),
                    input = new { date, kg },
                    now = DateTimeOffset.UtcNow.ToString("O"),
                }).Deserialize<CommandOperation>(McpJson.Serializer)!;
                return ([op], JsonSerializer.Serialize(new { status = "logged", date, kg, idempotency_key }));
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        node["points"] = await WeightPoints(vault, cancellationToken);
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString())!;
    }

    [McpServerTool(Name = "log_water", Destructive = true, UseStructuredContent = true)]
    [Description("Append water intake in ml for the required YYYY-MM-DD user's local date (Asia/Kolkata). Pass vault: Fitness.")]
    public async Task<JsonElement> LogWater(string idempotency_key, string date, double ml, string? vault = null, CancellationToken cancellationToken = default)
    {
        RequireDate(date);
        var reqJson = JsonSerializer.Serialize(new { op = "log_water", vault = vault ?? "", date, ml });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault, ["Fitness/Water.database.json"], cancellationToken);
                var op = DataEngine.Run("fitnessLogWater", new
                {
                    files = ToPayloadFiles(files),
                    revision = revisions.GetValueOrDefault("Fitness/Water.database.json"),
                    input = new { date, ml },
                    now = DateTimeOffset.UtcNow.ToString("O"),
                }).Deserialize<CommandOperation>(McpJson.Serializer)!;
                return ([op], JsonSerializer.Serialize(new { status = "logged", date, ml, idempotency_key }));
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        var day = await GetDaySummary(date, vault, cancellationToken);
        node["waterMl"] = day.TryGetProperty("waterMl", out var waterMl) ? waterMl.GetDouble() : node["ml"]?.GetValue<double>() ?? 0d;
        node["waterGoalMl"] = 2000;
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString())!;
    }

    [McpServerTool(Name = "log_exercise", Destructive = true, UseStructuredContent = true)]
    [Description("Log an exercise row (name, minutes, optional calories) for the required YYYY-MM-DD user's local date (Asia/Kolkata). Exercise calories are not added back to the food budget. Pass vault: Fitness.")]
    public async Task<JsonElement> LogExercise(string idempotency_key, string date, string name, double minutes, double? calories = null, string? vault = null, CancellationToken cancellationToken = default)
    {
        RequireDate(date);
        var reqJson = JsonSerializer.Serialize(new { op = "log_exercise", vault = vault ?? "", date, name, minutes, calories });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault, ["Fitness/Exercise.database.json"], cancellationToken);
                var op = DataEngine.Run("fitnessLogExercise", new
                {
                    files = ToPayloadFiles(files),
                    revision = revisions.GetValueOrDefault("Fitness/Exercise.database.json"),
                    input = new { date, name, minutes, calories },
                    now = DateTimeOffset.UtcNow.ToString("O"),
                }).Deserialize<CommandOperation>(McpJson.Serializer)!;
                return ([op], JsonSerializer.Serialize(new { status = "logged", date, name, minutes, calories, idempotency_key }));
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        var day = await GetDaySummary(date, vault, cancellationToken);
        if (day.TryGetProperty("exercise", out var exercise)) node["exercise"] = JsonNode.Parse(exercise.GetRawText());
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString())!;
    }

    [McpServerTool(Name = "create_custom_food", Destructive = true, UseStructuredContent = true)]
    [Description("Create a custom food (per 100 g/ml nutrients) and one serving in the Fitness Pal catalog. Pass vault: Fitness.")]
    public async Task<JsonElement> CreateCustomFood(string idempotency_key, string name, double calories, double protein, double carbs, double fat, string serving_label, double serving_grams, string? brand = null, string basis = "per_100_g", string? vault = null, CancellationToken cancellationToken = default)
    {
        var reqJson = JsonSerializer.Serialize(new { op = "create_custom_food", vault = vault ?? "", name, brand = brand ?? "", basis, calories, protein, carbs, fat, serving_label, serving_grams });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault, ["Fitness/Foods.database.json", "Fitness/Servings.database.json"], cancellationToken);
                var ops = DataEngine.Run("fitnessCreateCustomFood", new
                {
                    files = ToPayloadFiles(files),
                    revisions = new
                    {
                        foods = revisions.GetValueOrDefault("Fitness/Foods.database.json"),
                        servings = revisions.GetValueOrDefault("Fitness/Servings.database.json"),
                    },
                    input = new { name, brand, basis, calories, protein, carbs, fat, servingLabel = serving_label, servingGrams = serving_grams },
                    now = DateTimeOffset.UtcNow.ToString("O"),
                }).Deserialize<List<CommandOperation>>(McpJson.Serializer) ?? [];
                return (ops, JsonSerializer.Serialize(new { status = "created", name, idempotency_key }));
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString());
    }

    [McpServerTool(Name = "import_external_foods", Destructive = true, UseStructuredContent = true)]
    [Description("Import a batch of external foods (USDA FoodData Central or Open Food Facts) into the Fitness Pal catalog, preserving each row's source and sourceId (the USDA FDC id or the Open Food Facts barcode) instead of forcing source=custom like create_custom_food. foods_json is an array of up to 200 items: {name, brand?, source ('usda'|'off'), sourceId, calories, protein, carbs, fat (per 100 g/ml), basis? ('per_100_g'|'per_100_ml'), aliases? (comma-separated), incomplete?, serving_label?, serving_grams?}. Every row is validated before anything is written; rows already present by (source, sourceId) are skipped and reported as existing, so re-imports are safe. Each new food gets a 100 g/ml serving. Initialize the vault first with init_fitness_pal. Pass vault: Fitness.")]
    public async Task<JsonElement> ImportExternalFoods(string idempotency_key, string foods_json, string? vault = null, CancellationToken cancellationToken = default)
    {
        var foods = JsonSerializer.Deserialize<JsonElement>(foods_json);
        if (foods.ValueKind != JsonValueKind.Array) throw new VaultException("foods_json must be a JSON array.");
        var reqJson = JsonSerializer.Serialize(new { op = "import_external_foods", vault = vault ?? "", foods });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault, ["Fitness/Foods.database.json", "Fitness/Servings.database.json"], cancellationToken);
                var res = DataEngine.Run("fitnessImportExternalFoods", new
                {
                    files = ToPayloadFiles(files),
                    revisions = new
                    {
                        foods = revisions.GetValueOrDefault("Fitness/Foods.database.json"),
                        servings = revisions.GetValueOrDefault("Fitness/Servings.database.json"),
                    },
                    input = new { foods },
                    now = DateTimeOffset.UtcNow.ToString("O"),
                });
                var ops = res.GetProperty("operations").Deserialize<List<CommandOperation>>(McpJson.Serializer) ?? [];
                var copy = JsonNode.Parse(res.GetRawText())!.AsObject();
                copy.Remove("operations");
                copy["idempotency_key"] = idempotency_key;
                return (ops, copy.ToJsonString());
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString())!;
    }

    [McpServerTool(Name = "log_recipe", Destructive = true, UseStructuredContent = true)]
    [Description("Expand a saved Fitness Pal recipe into diary entries for the required YYYY-MM-DD user's local date (Asia/Kolkata) and meal. Pass vault: Fitness.")]
    public async Task<JsonElement> LogRecipe(string idempotency_key, string recipe_id, string date, string meal = "lunch", double servings_multiplier = 1, string? vault = null, CancellationToken cancellationToken = default)
    {
        RequireDate(date);
        var reqJson = JsonSerializer.Serialize(new { op = "log_recipe", vault = vault ?? "", recipe_id, date, meal, servings_multiplier });
        var (replayed, payloadJson, _) = await commands.SubmitWithRequest(
            vault,
            idempotency_key,
            reqJson,
            async () =>
            {
                var (files, revisions, _) = await ReadFilesAsync(vault, AllPaths, cancellationToken);
                var res = DataEngine.Run("fitnessLogRecipe", new
                {
                    files = ToPayloadFiles(files),
                    revisions = new
                    {
                        diary = revisions.GetValueOrDefault("Fitness/Diary.database.json"),
                        recents = revisions.GetValueOrDefault("Fitness/Recents.database.json"),
                    },
                    input = new { recipeId = recipe_id, date, meal, servingsMultiplier = servings_multiplier },
                    now = DateTimeOffset.UtcNow.ToString("O"),
                });
                var ops = res.GetProperty("operations").Deserialize<List<CommandOperation>>(McpJson.Serializer) ?? [];
                var copy = JsonNode.Parse(res.GetRawText())!.AsObject();
                copy.Remove("operations");
                copy["idempotency_key"] = idempotency_key;
                return (ops, copy.ToJsonString());
            },
            cancellationToken);

        var node = JsonNode.Parse(payloadJson)!.AsObject();
        node["replayed"] = replayed;
        if (node["status"]?.GetValue<string>() == "logged")
            node["today"] = JsonNode.Parse((await GetDaySummary(date, vault, cancellationToken)).GetRawText());
        return JsonSerializer.Deserialize<JsonElement>(node.ToJsonString())!;
    }

    [McpServerTool(Name = "undo_last_fitness_write", Destructive = true, UseStructuredContent = true)]
    [Description("Undo a previous Fitness Pal write using its idempotency_key. Blocked if a newer edit modified the target file. Pass vault: Fitness.")]
    public Task<CommandResult> UndoLastWrite(string idempotency_key, string? vault = null, CancellationToken cancellationToken = default)
        => commands.Undo(vault, idempotency_key, cancellationToken);

    private async Task<JsonArray> WeightPoints(string? vault, CancellationToken cancellationToken)
    {
        var (files, _, _) = await ReadFilesAsync(vault, ["Fitness/Weight.database.json"], cancellationToken);
        var points = new JsonArray();
        var text = files.GetValueOrDefault("Fitness/Weight.database.json");
        if (string.IsNullOrWhiteSpace(text)) return points;
        foreach (var row in JsonNode.Parse(text)?["rows"]?.AsArray() ?? [])
        {
            var values = row?["values"];
            points.Add(new JsonObject
            {
                ["date"] = values?["date"]?.GetValue<string>(),
                ["kg"] = values?["kg"]?.GetValue<double>() ?? 0
            });
        }
        return points;
    }

    private static void RequireDate(string date)
    {
        if (string.IsNullOrWhiteSpace(date))
        {
            throw new VaultException("date is required (user's local date Asia/Kolkata as YYYY-MM-DD).");
        }
    }

    private async Task<(Dictionary<string, string?> Files, Dictionary<string, long> Revisions, string[] ExistingPaths)> ReadFilesAsync(
        string? vault,
        IEnumerable<string> paths,
        CancellationToken ct)
    {
        var tree = (await vaults.TreeAsync(vault, ct))
            .Where(f => f.Kind == "file")
            .Select(f => f.Path)
            .ToHashSet(StringComparer.Ordinal);

        var files = new Dictionary<string, string?>(StringComparer.Ordinal);
        var revisions = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var path in paths)
        {
            if (!tree.Contains(path))
            {
                files[path] = null;
                continue;
            }
            var file = await vaults.ReadAsync(vault, path, ct);
            files[path] = file.Text;
            revisions[path] = file.Revision;
        }
        return (files, revisions, tree.ToArray());
    }

    private static object ToPayloadFiles(Dictionary<string, string?> files) => new
    {
        foods = files.GetValueOrDefault("Fitness/Foods.database.json"),
        servings = files.GetValueOrDefault("Fitness/Servings.database.json"),
        diary = files.GetValueOrDefault("Fitness/Diary.database.json"),
        goals = files.GetValueOrDefault("Fitness/Goals.database.json"),
        weight = files.GetValueOrDefault("Fitness/Weight.database.json"),
        water = files.GetValueOrDefault("Fitness/Water.database.json"),
        exercise = files.GetValueOrDefault("Fitness/Exercise.database.json"),
        recipes = files.GetValueOrDefault("Fitness/Recipes.database.json"),
        recipeItems = files.GetValueOrDefault("Fitness/Recipe items.database.json"),
        recents = files.GetValueOrDefault("Fitness/Recents.database.json"),
        favorites = files.GetValueOrDefault("Fitness/Favorites.database.json"),
    };
}
