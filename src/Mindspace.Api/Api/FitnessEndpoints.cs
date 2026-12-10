using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;

namespace Mindspace.Api.Api;

public static class FitnessEndpoints
{
    public const string OpenFoodFactsUserAgent = "Mindspace-FitnessPal/1.0 (https://github.com/JayeshBhangale2001/trip-planner)";

    public static void MapFitnessEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/fitness").RequireRateLimiting("fitness-external");

        group.MapGet("/barcode/{code}", async (string code, IHttpClientFactory factory, IMemoryCache cache, CancellationToken ct) =>
        {
            var trimmed = (code ?? "").Trim();
            if (trimmed.Length is < 4 or > 32 || !trimmed.All(char.IsDigit))
            {
                return Results.BadRequest(new { title = "Enter a valid numeric barcode (4-32 digits)." });
            }

            var cacheKey = $"fitness:barcode:{trimmed}";
            if (cache.TryGetValue<object>(cacheKey, out var cached) && cached is not null)
            {
                return Results.Ok(cached);
            }

            try
            {
                var client = factory.CreateClient("fitness-nutrition");
                using var req = new HttpRequestMessage(
                    HttpMethod.Get,
                    $"https://world.openfoodfacts.org/api/v2/product/{trimmed}.json?fields=product_name,brands,nutriments,serving_size,serving_quantity,product_quantity_unit");
                req.Headers.TryAddWithoutValidation("User-Agent", OpenFoodFactsUserAgent);
                using var resp = await client.SendAsync(req, ct);
                if (!resp.IsSuccessStatusCode)
                {
                    var miss = new { found = false, barcode = trimmed };
                    cache.Set(cacheKey, miss, TimeSpan.FromMinutes(2));
                    return Results.Ok(miss);
                }

                using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
                var root = doc.RootElement;
                if (!root.TryGetProperty("status", out var statusEl) || statusEl.GetInt32() != 1 ||
                    !root.TryGetProperty("product", out var prod))
                {
                    var miss = new { found = false, barcode = trimmed };
                    cache.Set(cacheKey, miss, TimeSpan.FromMinutes(5));
                    return Results.Ok(miss);
                }

                var name = prod.TryGetProperty("product_name", out var nEl) ? nEl.GetString() ?? "" : "";
                if (string.IsNullOrWhiteSpace(name))
                {
                    var miss = new { found = false, barcode = trimmed };
                    cache.Set(cacheKey, miss, TimeSpan.FromMinutes(5));
                    return Results.Ok(miss);
                }

                var brand = prod.TryGetProperty("brands", out var bEl) ? bEl.GetString() ?? "" : "";
                var unit = prod.TryGetProperty("product_quantity_unit", out var uEl) ? uEl.GetString() ?? "g" : "g";
                var basis = string.Equals(unit, "ml", StringComparison.OrdinalIgnoreCase) ? "per_100_ml" : "per_100_g";

                var hasNutrients = prod.TryGetProperty("nutriments", out var nuts) && nuts.ValueKind == JsonValueKind.Object;

                bool TryReadNutrient(string key, out double val)
                {
                    val = 0;
                    if (hasNutrients &&
                        nuts.TryGetProperty(key, out var v) &&
                        v.ValueKind == JsonValueKind.Number &&
                        v.TryGetDouble(out var d) &&
                        double.IsFinite(d) &&
                        d >= 0)
                    {
                        val = d;
                        return true;
                    }
                    return false;
                }

                var missingNutrients = new List<string>();
                double calories = 0;
                if (TryReadNutrient("energy-kcal_100g", out var kcal))
                {
                    calories = Math.Round(kcal);
                }
                else if (TryReadNutrient("energy-kj_100g", out var kj))
                {
                    calories = Math.Round(kj / 4.184);
                }
                else if (TryReadNutrient("energy_100g", out var energyVal))
                {
                    var energyUnit = hasNutrients && nuts.TryGetProperty("energy_unit", out var eu) ? eu.GetString() : null;
                    calories = string.Equals(energyUnit, "kcal", StringComparison.OrdinalIgnoreCase)
                        ? Math.Round(energyVal)
                        : Math.Round(energyVal / 4.184);
                }
                else
                {
                    missingNutrients.Add("calories");
                }

                if (!TryReadNutrient("proteins_100g", out var protein)) missingNutrients.Add("protein");
                if (!TryReadNutrient("carbohydrates_100g", out var carbs)) missingNutrients.Add("carbs");
                if (!TryReadNutrient("fat_100g", out var fat)) missingNutrients.Add("fat");

                var servingLabel = prod.TryGetProperty("serving_size", out var ssEl) ? ssEl.GetString() : null;
                double? servingGrams = prod.TryGetProperty("serving_quantity", out var sqEl) &&
                                       sqEl.ValueKind == JsonValueKind.Number &&
                                       sqEl.TryGetDouble(out var sq) &&
                                       sq > 0
                    ? Math.Round(sq, 1)
                    : null;

                var result = new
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
                        incomplete = missingNutrients.Count > 0,
                        missingNutrients,
                        basis,
                        calories,
                        protein = Math.Round(protein, 1),
                        carbs = Math.Round(carbs, 1),
                        fat = Math.Round(fat, 1),
                        servingLabel = string.IsNullOrWhiteSpace(servingLabel) ? null : servingLabel.Trim(),
                        servingGrams,
                    }
                };
                cache.Set(cacheKey, result, TimeSpan.FromHours(12));
                return Results.Ok(result);
            }
            catch (Exception) when (!ct.IsCancellationRequested)
            {
                return Results.Ok(new { found = false, barcode = trimmed });
            }
        });

        group.MapGet("/usda/search", async (string? query, IHttpClientFactory factory, IMemoryCache cache, CancellationToken ct) =>
        {
            var q = (query ?? "").Trim();
            var apiKey = Environment.GetEnvironmentVariable("USDA_FDC_API_KEY");
            if (string.IsNullOrWhiteSpace(apiKey) || q.Length < 2)
            {
                return Results.Ok(new { available = !string.IsNullOrWhiteSpace(apiKey), results = Array.Empty<object>() });
            }

            var cacheKey = $"fitness:usda:{q.ToLowerInvariant()}";
            if (cache.TryGetValue<object>(cacheKey, out var cached) && cached is not null)
            {
                return Results.Ok(cached);
            }

            try
            {
                var client = factory.CreateClient("fitness-nutrition");
                var url = $"https://api.nal.usda.gov/fdc/v1/foods/search?query={Uri.EscapeDataString(q)}&pageSize=10";
                using var req = new HttpRequestMessage(HttpMethod.Get, url);
                req.Headers.TryAddWithoutValidation("X-Api-Key", apiKey);
                using var resp = await client.SendAsync(req, ct);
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
                var payload = new { available = true, results = items };
                cache.Set(cacheKey, payload, TimeSpan.FromMinutes(30));
                return Results.Ok(payload);
            }
            catch (Exception) when (!ct.IsCancellationRequested)
            {
                return Results.Ok(new { available = true, results = Array.Empty<object>() });
            }
        });
    }
}
