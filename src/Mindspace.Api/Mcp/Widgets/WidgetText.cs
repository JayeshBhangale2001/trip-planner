using System.Globalization;
using System.Text.Json;

namespace Mindspace.Api.Mcp;

public static class WidgetText
{
    public static string Summarize(string tool, JsonElement? content)
    {
        if (content is not { } element || element.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
            return Title(tool) + " finished";
        var payload = Unwrap(element);
        var line = tool switch
        {
            "log_food" or "log_recipe" => FoodLine(tool, payload),
            "search_foods" => SearchLine(payload),
            "get_day_summary" => DayLine(payload),
            "set_goals" => GoalLine(payload),
            "log_weight" => "Weight " + Num(payload, "kg", 1) + " kg on " + Text(payload, "date"),
            "log_water" => WaterLine(payload),
            "log_exercise" => "Logged " + Text(payload, "name") + " " + Num(payload, "minutes", 0) + " min",
            "undo_last_fitness_write" => (Bool(payload, "replayed") ? "Undo already applied for " : "Undid ") + (Text(payload, "key") is { Length: > 0 } key ? key : Text(payload, "idempotency_key")),
            "init_fitness_pal" => Text(payload, "status") == "already_initialized" ? "Fitness Pal is already ready" : "Fitness Pal is ready",
            "update_diary_entry" => "Updated diary entry " + Text(payload, "id"),
            "delete_diary_entry" => "Removed diary entry " + Text(payload, "id"),
            "create_custom_food" => "Saved custom food " + Text(payload, "name"),
            "import_external_foods" => "Imported " + Num(payload, "created", 0) + " foods (" + Num(payload, "existing", 0) + " already present)",
            _ => Generic(tool, payload)
        };
        return OneLine(line);
    }

    public static string KindFor(string tool) => tool switch
    {
        "log_food" => "log-food",
        "search_foods" => "search",
        "get_day_summary" => "day",
        "set_goals" => "goals",
        "log_weight" => "weight",
        "log_water" => "water",
        "log_exercise" => "exercise",
        "undo_last_fitness_write" => "undo",
        "init_fitness_pal" => "init",
        "update_diary_entry" => "diary-update",
        "delete_diary_entry" => "diary-delete",
        "create_custom_food" => "custom-food",
        "log_recipe" => "recipe",
        _ => "generic"
    };

    public static string SkybridgeUriForKind(string kind) => kind == "generic"
        ? "ui://mindspace/result.html"
        : "ui://mindspace/fitness/" + kind + ".html";

    public static string McpAppUriForKind(string kind) => kind == "generic"
        ? "ui://mindspace/v2/result.mcp-app.html"
        : "ui://mindspace/v2/fitness/" + kind + ".mcp-app.html";

    public static string SkybridgeUri(string tool) => SkybridgeUriForKind(KindFor(tool));

    public static string McpAppUri(string tool) => McpAppUriForKind(KindFor(tool));

    private static string FoodLine(string tool, JsonElement payload)
    {
        var status = Text(payload, "status");
        if (status is "needs_input" or "ambiguous")
        {
            var count = payload.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array
                ? items.EnumerateArray().Count(item => Text(item, "status") == "ambiguous")
                : 0;
            var choices = count == 1 ? " (1 food)" : count > 1 ? " (" + count + " foods)" : "";
            return "Need a choice before logging" + choices + ". Nothing was saved";
        }
        if (!payload.TryGetProperty("entries", out var entries) || entries.ValueKind != JsonValueKind.Array || entries.GetArrayLength() == 0)
            return tool == "log_recipe" ? "Logged a recipe" : "Logged food";
        var list = entries.EnumerateArray().ToArray();
        var kcal = list.Sum(entry => Number(entry, "calories") ?? 0);
        string item = list.Length == 1
            ? Text(list[0], "label") + " " + Trim(Number(list[0], "quantity")) + " " + Text(list[0], "unit") + ", " + N0(kcal) + " kcal"
            : list.Length + " foods, " + N0(kcal) + " kcal";
        var today = payload.TryGetProperty("today", out var day) ? day : default;
        var remaining = today.ValueKind == JsonValueKind.Object ? Number(today, "remaining") : null;
        var goal = today.ValueKind == JsonValueKind.Object && today.TryGetProperty("goal", out var goalNode) ? Number(goalNode, "calories") : null;
        var tail = remaining is not null && goal is not null ? ", " + N0(remaining.Value) + " of " + N0(goal.Value) + " left today" : "";
        return (tool == "log_recipe" ? "Logged recipe " : "Logged ") + item + tail;
    }

    private static string SearchLine(JsonElement payload)
    {
        var count = payload.TryGetProperty("results", out var results) && results.ValueKind == JsonValueKind.Array ? results.GetArrayLength() : 0;
        var query = Text(payload, "query");
        return "Found " + count + " foods" + (query.Length > 0 ? " for " + query : "");
    }

    private static string DayLine(JsonElement payload)
    {
        var eaten = payload.TryGetProperty("totals", out var totals) ? Number(totals, "calories") : null;
        var goal = payload.TryGetProperty("goal", out var goalNode) && goalNode.ValueKind == JsonValueKind.Object ? Number(goalNode, "calories") : null;
        var remaining = Number(payload, "remaining");
        if (eaten is null) return "Day summary " + Text(payload, "date");
        return goal is null || remaining is null
            ? "Today " + N0(eaten.Value) + " kcal eaten"
            : "Today " + N0(eaten.Value) + " kcal eaten, " + N0(remaining.Value) + " of " + N0(goal.Value) + " left";
    }

    private static string GoalLine(JsonElement payload) =>
        "Goals set: " + N0(Number(payload, "calories") ?? 0) + " kcal, " + N0(Number(payload, "protein") ?? 0) + " g protein, "
        + N0(Number(payload, "carbs") ?? 0) + " g carbs, " + N0(Number(payload, "fat") ?? 0) + " g fat";

    private static string WaterLine(JsonElement payload)
    {
        var added = Number(payload, "ml");
        var total = Number(payload, "waterMl");
        var goal = Number(payload, "waterGoalMl") ?? 2000;
        return "Logged " + N0(added ?? 0) + " ml water" + (total is null ? "" : ", " + N0(total.Value) + " of " + N0(goal) + " ml today");
    }

    private static string Generic(string tool, JsonElement payload)
    {
        if (tool == "get_profile" && Text(payload, "id") is { Length: > 0 } profile) return "Profile: " + profile;
        if (payload.ValueKind == JsonValueKind.Array) return Title(tool) + ": " + payload.GetArrayLength() + " items";
        var status = Text(payload, "status");
        if (status.Length > 0) return Title(tool) + ": " + status;
        var path = Text(payload, "path");
        if (path.Length > 0) return Title(tool) + ": " + path;
        var name = Text(payload, "name");
        if (name.Length > 0) return Title(tool) + ": " + name;
        return Title(tool) + " finished";
    }

    private static JsonElement Unwrap(JsonElement element)
    {
        if (element.ValueKind == JsonValueKind.Object && element.TryGetProperty("result", out var inner) && element.EnumerateObject().Count() == 1)
            return inner;
        return element;
    }

    private static string Title(string tool) =>
        string.Join(' ', tool.Split('_', StringSplitOptions.RemoveEmptyEntries).Select(part => char.ToUpperInvariant(part[0]) + part[1..]));

    private static string Text(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString() ?? ""
            : "";

    private static double? Number(JsonElement element, string name)
    {
        if (element.ValueKind != JsonValueKind.Object || !element.TryGetProperty(name, out var value)) return null;
        return value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number) ? number : null;
    }

    private static bool Bool(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.True;

    private static string Num(JsonElement element, string name, int digits)
    {
        var number = Number(element, name);
        return number is null ? "" : (digits == 0 ? N0(number.Value) : number.Value.ToString("0.#", CultureInfo.InvariantCulture));
    }

    private static string Trim(double? number) => number is null ? "" : number.Value.ToString("0.##", CultureInfo.InvariantCulture);
    private static string N0(double number) => Math.Round(number).ToString("N0", CultureInfo.InvariantCulture);
    private static string OneLine(string line)
    {
        var compact = string.Join(' ', line.Split((char[])['\r', '\n', '\t'], StringSplitOptions.RemoveEmptyEntries)).Trim();
        return compact.Length <= 240 ? compact : compact[..237] + "...";
    }
}
