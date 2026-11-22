using System.Globalization;
using System.Text.Json;
using Jint;
using Jint.Native;
using Jint.Runtime;

namespace Mindspace.Api.Mcp;

/// <summary>
/// Containment prototype for a future JavaScript calculation runtime.
/// It runs a fixed fixture list. It does not accept author source and it does not write vault files.
/// </summary>
public static class JsPrototype
{
    private static readonly SemaphoreSlim Slot = new(1, 1);
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    public static PrototypeReport RunFixtures()
    {
        if (!Slot.Wait(TimeSpan.FromSeconds(2)))
            return new PrototypeReport(false, false, "busy", [new PrototypeFixture("slot", false, "busy", null, "The prototype is already running.")]);
        try
        {
            var fixtures = new List<PrototypeFixture>
            {
                Run("increment", "return input.n + 1;", """{"n":1}""", expectValue: "2"),
                Run("loop", "while (true) {}", "{}"),
                Run("recursion", "function f(){ return f(); } return f();", "{}"),
                Run("allocation", "var a = []; while (a.length < 10000000) a.push(1); return a.length;", "{}"),
                Run("prototype", "Object.prototype.polluted = true; return 1;", "{}"),
                Run("isolation", "return String(Object.prototype.polluted);", "{}"),
                Run("forbidden", "return [typeof fetch, typeof process, typeof require, typeof XMLHttpRequest].join(',');", "{}")
            };
            var isolation = fixtures.Single(item => item.Name == "isolation");
            var forbidden = fixtures.Single(item => item.Name == "forbidden");
            fixtures.Remove(isolation);
            fixtures.Remove(forbidden);
            var prototypeEscaped = isolation.Value is not "undefined";
            var forbiddenReached = forbidden.Value != "undefined,undefined,undefined,undefined";
            if (prototypeEscaped) fixtures.Add(isolation with { Ok = false, Detail = "A discarded engine left a polluted prototype." });
            else fixtures.Add(new PrototypeFixture("isolation", true, "ok", "undefined", "A new engine did not keep the polluted prototype."));
            if (forbiddenReached) fixtures.Add(forbidden with { Ok = false, Detail = "A host API was visible." });
            else fixtures.Add(new PrototypeFixture("forbidden", true, "absent", forbidden.Value, "fetch, process, require and XMLHttpRequest are absent."));
            var hostile = fixtures.Where(item => item.Name is "loop" or "recursion" or "allocation").ToList();
            var contained = hostile.All(item => !item.Ok && item.Kind is "timeout" or "statements" or "memory" or "recursion" or "error");
            var increment = fixtures.Single(item => item.Name == "increment");
            return new PrototypeReport(false, contained && increment.Ok && !prototypeEscaped && !forbiddenReached, "fixed-fixtures", fixtures);
        }
        finally { Slot.Release(); }
    }

    private static PrototypeFixture Run(string name, string body, string inputJson, string? expectValue = null)
    {
        try
        {
            using var engine = new Engine(options => options
                .LimitMemory(8_000_000)
                .MaxStatements(100_000)
                .TimeoutInterval(TimeSpan.FromMilliseconds(400))
                .LimitRecursion(32));
            engine.SetValue("inputJson", inputJson);
            engine.Execute("var input = JSON.parse(inputJson);");
            var value = engine.Evaluate($"(() => {{ {body} }})()");
            var text = Text(value);
            if (expectValue is not null && text != expectValue)
                return new PrototypeFixture(name, false, "mismatch", text, "Expected " + expectValue);
            return new PrototypeFixture(name, expectValue is not null, expectValue is null ? "completed" : "ok", text, null);
        }
        catch (Exception ex) when (ex is TimeoutException or ExecutionCanceledException or StatementsCountOverflowException or MemoryLimitExceededException or RecursionDepthOverflowException or JavaScriptException or InvalidOperationException)
        {
            return new PrototypeFixture(name, false, Kind(ex), null, ex.GetType().Name);
        }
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
            return number == Math.Truncate(number)
                ? ((long)number).ToString(CultureInfo.InvariantCulture)
                : number.ToString(CultureInfo.InvariantCulture);
        }
        return value.ToString() ?? "";
    }

    private static string Kind(Exception ex) => ex switch
    {
        TimeoutException or ExecutionCanceledException => "timeout",
        StatementsCountOverflowException => "statements",
        MemoryLimitExceededException => "memory",
        RecursionDepthOverflowException => "recursion",
        _ => "error"
    };

    public static string JsonReport() => JsonSerializer.Serialize(RunFixtures(), Json);
}

public sealed record PrototypeFixture(string Name, bool Ok, string Kind, string? Value, string? Detail);

public sealed record PrototypeReport(bool AuthorSource, bool Contained, string Mode, IReadOnlyList<PrototypeFixture> Fixtures);
