using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Jint;
using Jint.Native;
using Jint.Runtime;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Mcp;

public static class CalculationRuntime
{
    public const string RuntimeId = "mindspace-js-1";
    public const int MaxSource = 4_000;
    private static readonly SemaphoreSlim Slot = new(1, 1);
    private static readonly Dictionary<string, CalculationPreview> Cache = new();

    public static CalculationPreview Preview(string source, string inputsJson, string? clock, int seed, IReadOnlyList<string> declared)
    {
        if (seed is < 0 or > 1_000_000) throw new VaultException("Seed must be from 0 to 1000000.");
        var names = NormalizeNames(declared);
        var values = ParseInputs(inputsJson, names);
        var minute = NormalizeClock(clock);
        var body = NormalizeSource(source);
        var fingerprint = Fingerprint(body, values, minute, seed);
        lock (Cache)
        {
            if (Cache.TryGetValue(fingerprint, out var cached)) return cached with { Cached = true };
        }
        if (!Slot.Wait(TimeSpan.FromSeconds(2)))
            return new CalculationPreview(false, "busy", null, "A calculation is already running.", fingerprint, RuntimeId, minute, seed, false);
        try
        {
            var preview = Execute(body, values, minute, seed, fingerprint);
            lock (Cache)
            {
                Cache[fingerprint] = preview;
                if (Cache.Count > 32) Cache.Clear();
            }
            return preview;
        }
        finally { Slot.Release(); }
    }

    public static CalculationDefinition ParseDefinition(string json)
    {
        JsonNode? node;
        try { node = JsonNode.Parse(json); }
        catch (JsonException ex) { throw new VaultException("Calculation definition is not valid JSON. " + ex.Message); }
        if (node is not JsonObject root) throw new VaultException("A calculation definition is a JSON object.");
        if (root["version"]?.GetValue<int>() != 1) throw new VaultException("Calculation version must be 1.");
        if (root["kind"]?.GetValue<string>() != "mindspace-calculation") throw new VaultException("Calculation kind must be mindspace-calculation.");
        var id = Required(root, "id");
        var name = Required(root, "name");
        if (id.Length is < 1 or > 64 || name.Length is < 1 or > 80) throw new VaultException("Calculation id and name are too long.");
        if (root["runtime"]?.GetValue<string>() != RuntimeId) throw new VaultException("This runtime is mindspace-js-1. Formulas remain the default calculation language.");
        if (root["inputs"] is not JsonArray inputs) throw new VaultException("Calculation inputs must be an array of names.");
        var names = inputs.Select(item => item?.GetValue<string>() ?? "").ToArray();
        var source = root["source"]?.GetValue<string>() ?? "";
        NormalizeNames(names);
        NormalizeSource(source);
        return new CalculationDefinition(id, name, names, source);
    }

    private static CalculationPreview Execute(string source, JsonObject values, string clock, int seed, string fingerprint)
    {
        try
        {
            using var engine = new Engine(options => options.LimitMemory(8_000_000).MaxStatements(100_000).TimeoutInterval(TimeSpan.FromMilliseconds(400)).LimitRecursion(32));
            engine.SetValue("inputJson", values.ToJsonString());
            engine.SetValue("clock", clock);
            engine.SetValue("clockMillis", DateTimeOffset.Parse(clock, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind).ToUnixTimeMilliseconds());
            var state = (uint)seed;
            engine.SetValue("random", new Func<double>(() =>
            {
                state = state * 1664525u + 1013904223u;
                return (state >> 8) / 16777216d;
            }));
            engine.Execute("""
                var input = JSON.parse(inputJson);
                Date.now = function () { return clockMillis; };
                Math.random = random;
                """);
            var value = engine.Evaluate($"(() => {{ {source} }})()");
            return new CalculationPreview(true, "ok", Text(value), null, fingerprint, RuntimeId, clock, seed, false);
        }
        catch (Exception ex) when (ex is TimeoutException or ExecutionCanceledException or StatementsCountOverflowException or MemoryLimitExceededException or RecursionDepthOverflowException or JavaScriptException or InvalidOperationException or VaultException)
        {
            var kind = ex switch
            {
                TimeoutException or ExecutionCanceledException => "timeout",
                StatementsCountOverflowException => "statements",
                MemoryLimitExceededException => "memory",
                RecursionDepthOverflowException => "recursion",
                _ => "error"
            };
            return new CalculationPreview(false, kind, null, ex is VaultException ? ex.Message : ex.GetType().Name, fingerprint, RuntimeId, clock, seed, false);
        }
    }

    private static string NormalizeSource(string source)
    {
        var body = (source ?? "").Replace("\r\n", "\n", StringComparison.Ordinal);
        if (body.Length is < 1 or > MaxSource) throw new VaultException("Calculation source must be 1 to 4000 characters.");
        return body;
    }

    private static string[] NormalizeNames(IReadOnlyList<string> declared)
    {
        if (declared.Count > 16) throw new VaultException("A calculation declares at most 16 inputs.");
        var names = new string[declared.Count];
        var seen = new HashSet<string>(StringComparer.Ordinal);
        for (var i = 0; i < declared.Count; i++)
        {
            var name = declared[i]?.Trim() ?? "";
            if (name.Length is < 1 or > 32 || !name.All(ch => char.IsAsciiLetterOrDigit(ch) || ch == '_') || char.IsAsciiDigit(name[0]))
                throw new VaultException("Input names start with a letter and use letters, digits, or underscores.");
            if (!seen.Add(name)) throw new VaultException($"Input \"{name}\" is declared twice.");
            names[i] = name;
        }
        return names;
    }

    private static JsonObject ParseInputs(string inputsJson, IReadOnlyList<string> declared)
    {
        JsonNode? node;
        try { node = JsonNode.Parse(string.IsNullOrWhiteSpace(inputsJson) ? "{}" : inputsJson); }
        catch (JsonException ex) { throw new VaultException("Calculation inputs are not valid JSON. " + ex.Message); }
        if (node is not JsonObject values) throw new VaultException("Calculation inputs are a JSON object.");
        var supplied = values.Select(item => item.Key).ToHashSet(StringComparer.Ordinal);
        foreach (var name in declared)
        {
            if (!supplied.Contains(name)) throw new VaultException($"Missing declared input \"{name}\".");
        }
        foreach (var name in supplied)
        {
            if (!declared.Contains(name, StringComparer.Ordinal)) throw new VaultException($"Undeclared input \"{name}\".");
            if (values[name] is JsonObject or JsonArray) throw new VaultException($"Input \"{name}\" must be a string, number, boolean, or null.");
        }
        var ordered = new JsonObject();
        foreach (var name in declared.OrderBy(item => item, StringComparer.Ordinal)) ordered[name] = values[name]?.DeepClone();
        return ordered;
    }

    private static string NormalizeClock(string? clock)
    {
        var text = string.IsNullOrWhiteSpace(clock) ? "2026-01-01T00:00:00.000Z" : clock.Trim();
        if (!DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed) || parsed.Offset != TimeSpan.Zero)
            throw new VaultException("Clock must be a UTC timestamp such as 2026-01-01T00:00:00.000Z.");
        return parsed.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture);
    }

    private static string Fingerprint(string source, JsonObject values, string clock, int seed)
    {
        var canonical = RuntimeId + "\n" + clock + "\n" + seed.ToString(CultureInfo.InvariantCulture) + "\n" + source + "\n" + values.ToJsonString();
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant();
    }

    private static string Required(JsonObject root, string name)
    {
        var value = root[name]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(value)) throw new VaultException($"Calculation {name} is required.");
        return value.Trim();
    }

    private static string Text(JsValue value)
    {
        if (value.IsUndefined()) return "undefined";
        if (value.IsNull()) return "null";
        if (value.IsString()) return value.AsString();
        if (value.IsBoolean()) return value.AsBoolean() ? "true" : "false";
        if (value.IsNumber())
        {
            var number = value.AsNumber();
            return number == Math.Truncate(number) ? ((long)number).ToString(CultureInfo.InvariantCulture) : number.ToString("G17", CultureInfo.InvariantCulture);
        }
        return value.ToString() ?? "";
    }
}

public sealed record CalculationDefinition(string Id, string Name, IReadOnlyList<string> Inputs, string Source);

public sealed record CalculationPreview(bool Ok, string Kind, string? Value, string? Detail, string Fingerprint, string Runtime, string Clock, int Seed, bool Cached);
