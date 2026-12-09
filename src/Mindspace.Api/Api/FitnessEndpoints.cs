using System.Text.Json;

namespace Mindspace.Api.Api;

public static class FitnessEndpoints
{
    public static void MapFitnessEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/fitness");

        group.MapGet("/barcode/{code}", async (string code, IHttpClientFactory factory, CancellationToken ct) =>
        {
            var trimmed = (code ?? "").Trim();
            if (trimmed.Length is < 4 or > 32 || !trimmed.All(char.IsDigit))
            {
                return Results.BadRequest(new { title = "Enter a valid numeric barcode (4-32 digits)." });
            }

            try
            {
                var client = factory.CreateClient("fitness-nutrition");
                using var req = new HttpRequestMessage(
                    HttpMethod.Get,
                    $"https://world.openfoodfacts.org/api/v2/product/{trimmed}.json?fields=product_name,brands,nutriments,serving_size,serving_quantity,product_quantity_unit");
                req.Headers.TryAddWithoutValidation("User-Agent", "Mindspace-FitnessPal/1.0");
                using var resp = await client.SendAsync(req, ct);
                if (!resp.IsSuccessStatusCode)
                {
                    return Results.Ok(new { found = false, barcode = trimmed });
                }

                using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
                var root = doc.RootElement;
                if (!root.TryGetProperty("status", out var statusEl) || statusEl.GetInt32() != 1 ||
                    !root.TryGetProperty("product", out var prod))
                {
                    return Results.Ok(new { found = false, barcode = trimmed });
                }

                var name = prod.TryGetProperty("product_name", out var nEl) ? nEl.GetString() ?? "" : "";
                if (string.IsNullOrWhiteSpace(name))
                {
                    return Results.Ok(new { found = false, barcode = trimmed });
                }

                var brand = prod.TryGetProperty("brands", out var bEl) ? bEl.GetString() ?? "" : "";
                var unit = prod.TryGetProperty("product_quantity_unit", out var uEl) ? uEl.GetString() ?? "g" : "g";
                var basis = string.Equals(unit, "ml", StringComparison.OrdinalIgnoreCase) ? "per_100_ml" : "per_100_g";

                double ReadNutrient(string key)
                {
                    if (prod.TryGetProperty("nutriments", out var nuts) &&
                        nuts.TryGetProperty(key, out var v) &&
                        v.ValueKind == JsonValueKind.Number &&
                        v.TryGetDouble(out var d) &&
                        double.IsFinite(d) &&
                        d >= 0)
                    {
                        return Math.Round(d, 1);
                    }
                    return 0;
                }

                var servingLabel = prod.TryGetProperty("serving_size", out var ssEl) ? ssEl.GetString() : null;
                double? servingGrams = prod.TryGetProperty("serving_quantity", out var sqEl) &&
                                       sqEl.ValueKind == JsonValueKind.Number &&
                                       sqEl.TryGetDouble(out var sq) &&
                                       sq > 0
                    ? Math.Round(sq, 1)
                    : null;

                return Results.Ok(new
                {
                    found = true,
                    barcode = trimmed,
                    attribution = "Open Food Facts (ODbL)",
                    product = new
                    {
                        name = name.Trim(),
                        brand = brand.Trim(),
                        source = "off",
                        sourceId = trimmed,
                        basis,
                        calories = Math.Round(ReadNutrient("energy-kcal_100g")),
                        protein = ReadNutrient("proteins_100g"),
                        carbs = ReadNutrient("carbohydrates_100g"),
                        fat = ReadNutrient("fat_100g"),
                        servingLabel = string.IsNullOrWhiteSpace(servingLabel) ? null : servingLabel.Trim(),
                        servingGrams,
                    }
                });
            }
            catch (Exception) when (!ct.IsCancellationRequested)
            {
                return Results.Ok(new { found = false, barcode = trimmed });
            }
        });

        group.MapGet("/usda/search", async (string? query, IHttpClientFactory factory, CancellationToken ct) =>
        {
            var q = (query ?? "").Trim();
            var apiKey = Environment.GetEnvironmentVariable("USDA_FDC_API_KEY");
            if (string.IsNullOrWhiteSpace(apiKey) || q.Length < 2)
            {
                return Results.Ok(new { available = !string.IsNullOrWhiteSpace(apiKey), results = Array.Empty<object>() });
            }

            try
            {
                var client = factory.CreateClient("fitness-nutrition");
                var url = $"https://api.nal.usda.gov/fdc/v1/foods/search?api_key={Uri.EscapeDataString(apiKey)}&query={Uri.EscapeDataString(q)}&pageSize=10";
                using var resp = await client.GetAsync(url, ct);
                if (!resp.IsSuccessStatusCode)
                {
                    return Results.Ok(new { available = true, results = Array.Empty<object>() });
                }

                using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
                var items = new List<object>();
                if (doc.RootElement.TryGetProperty("foods", out var foods) && foods.ValueKind == JsonValueKind.Array)
                {
                    foreach (var food in foods.EnumerateArray())
                    {
                        var fdcId = food.TryGetProperty("fdcId", out var idEl) ? idEl.ToString() : "";
                        var desc = food.TryGetProperty("description", out var dEl) ? dEl.GetString() ?? "" : "";
                        if (string.IsNullOrWhiteSpace(fdcId) || string.IsNullOrWhiteSpace(desc)) continue;
                        var brand = food.TryGetProperty("brandOwner", out var bEl) ? bEl.GetString() ?? "" : "";
                        double cal = 0, pro = 0, carb = 0, fat = 0;
                        if (food.TryGetProperty("foodNutrients", out var nuts) && nuts.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var n in nuts.EnumerateArray())
                            {
                                var nid = n.TryGetProperty("nutrientId", out var nidEl) && nidEl.TryGetInt32(out var idVal) ? idVal : 0;
                                var val = n.TryGetProperty("value", out var vEl) && vEl.TryGetDouble(out var vVal) && double.IsFinite(vVal) && vVal >= 0 ? vVal : 0;
                                if (nid == 1008) cal = Math.Round(val);
                                else if (nid == 1003) pro = Math.Round(val, 1);
                                else if (nid == 1005) carb = Math.Round(val, 1);
                                else if (nid == 1004) fat = Math.Round(val, 1);
                            }
                        }
                        items.Add(new
                        {
                            name = desc.Trim(),
                            brand = brand.Trim(),
                            source = "usda",
                            sourceId = fdcId,
                            basis = "per_100_g",
                            calories = cal,
                            protein = pro,
                            carbs = carb,
                            fat,
                        });
                    }
                }
                return Results.Ok(new { available = true, results = items });
            }
            catch (Exception) when (!ct.IsCancellationRequested)
            {
                return Results.Ok(new { available = true, results = Array.Empty<object>() });
            }
        });
    }
}
