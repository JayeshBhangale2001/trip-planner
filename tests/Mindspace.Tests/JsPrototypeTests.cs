using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class JsPrototypeTests
{
    [Fact]
    public async Task Fixed_fixtures_stop_without_writing_or_accepting_author_source()
    {
        await using var t = await TestVault.Open();
        var file = await t.Vault.WriteTextAsync(null, "Notes/A.md", "Stay", null, null, true, default);
        var report = await new JsPrototypeTools(t.Vault).Inspect();
        Assert.False(report.AuthorSource);
        Assert.True(report.Contained, string.Join("; ", report.Fixtures.Select(item => item.Name + ":" + item.Kind + ":" + item.Value)));
        Assert.Equal("2", report.Fixtures.Single(item => item.Name == "increment").Value);
        Assert.Contains(report.Fixtures.Single(item => item.Name == "loop").Kind, new[] { "timeout", "statements" });
        Assert.Contains(report.Fixtures.Single(item => item.Name == "recursion").Kind, new[] { "recursion", "statements", "timeout" });
        Assert.Contains(report.Fixtures.Single(item => item.Name == "allocation").Kind, new[] { "memory", "statements", "timeout" });
        Assert.Equal("undefined", report.Fixtures.Single(item => item.Name == "isolation").Value);
        Assert.Equal("undefined,undefined,undefined,undefined", report.Fixtures.Single(item => item.Name == "forbidden").Value);
        var after = await t.Vault.ReadAsync(null, file.Path, default);
        Assert.Equal(file.Revision, after.Revision);
        Assert.Equal("Stay", after.Text);
    }
}
