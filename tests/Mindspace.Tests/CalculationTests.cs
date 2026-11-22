using System.Globalization;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class CalculationTests
{
    [Fact]
    public async Task Preview_is_deterministic_and_does_not_write()
    {
        await using var t = await TestVault.Open();
        var file = await t.Vault.WriteTextAsync(null, "Notes/A.md", "Stay", null, null, true, default);
        var tools = new CalculationTools(t.Vault);
        var first = await tools.Preview("return input.nights + 1;", """{"nights":3}""", "nights", "2026-01-01T00:00:00.000Z", 7);
        var second = await tools.Preview("return input.nights + 1;", """{"nights":3}""", "nights", "2026-01-01T00:00:00.000Z", 7);
        Assert.Equal("4", first.Value);
        Assert.Equal(first.Fingerprint, second.Fingerprint);
        Assert.True(second.Cached);
        Assert.Equal(CalculationRuntime.RuntimeId, first.Runtime);
        var clock = await tools.Preview("return String(Date.now());", "{}", "", "2026-01-01T00:00:00.000Z", 1);
        var expected = DateTimeOffset.Parse("2026-01-01T00:00:00.000Z", CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind).ToUnixTimeMilliseconds().ToString(CultureInfo.InvariantCulture);
        Assert.Equal(expected, clock.Value);
        var roll = await tools.Preview("return String(random()) + ',' + String(random());", "{}", "", null, 7);
        var again = await tools.Preview("return String(random()) + ',' + String(random());", "{}", "", null, 7);
        Assert.Equal(roll.Value, again.Value);
        Assert.Contains(',', roll.Value);
        var hostile = await tools.Preview("while (true) {}", "{}", "", null, 1);
        Assert.False(hostile.Ok);
        Assert.Contains(hostile.Kind, new[] { "timeout", "statements" });
        var after = await t.Vault.ReadAsync(null, file.Path, default);
        Assert.Equal("Stay", after.Text);
        Assert.Equal(file.Revision, after.Revision);
    }

    [Fact]
    public async Task Undeclared_inputs_and_bad_definitions_do_not_run_or_overwrite()
    {
        await using var t = await TestVault.Open();
        var tools = new CalculationTools(t.Vault);
        var extra = await Assert.ThrowsAsync<VaultException>(() => tools.Preview("return input.nights;", """{"nights":1,"extra":true}""", "nights"));
        Assert.Contains("Undeclared", extra.Message);
        var missing = await Assert.ThrowsAsync<VaultException>(() => tools.Preview("return input.nights;", "{}", "nights"));
        Assert.Contains("Missing", missing.Message);
        var saved = await tools.Write("Trip/Length.calculation.json", Definition("return input.nights + 1;"));
        var path = saved.GetType().GetProperty("Path")!.GetValue(saved)!.ToString();
        var preview = await tools.Preview("", """{"nights":2}""", "", path: path);
        Assert.Equal("3", preview.Value);
        var before = await t.Vault.ReadAsync(null, path, default);
        await Assert.ThrowsAsync<VaultException>(() => tools.Write(path!, Definition("return input.nights + 2;").Replace("mindspace-js-1", "other"), before.Revision));
        Assert.Equal(before.Text, (await t.Vault.ReadAsync(null, path!, default)).Text);
    }

    private static string Definition(string source) => $$"""
        {"version":1,"kind":"mindspace-calculation","id":"length","name":"Trip length","runtime":"mindspace-js-1","inputs":["nights"],"source":{{System.Text.Json.JsonSerializer.Serialize(source)}}}
        """;
}
