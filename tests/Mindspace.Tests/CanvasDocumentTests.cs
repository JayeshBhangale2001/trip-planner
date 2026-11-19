using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class CanvasDocumentTests
{
    [Theory]
    [InlineData("\"\"")]
    [InlineData("\"   \"")]
    [InlineData("\"Trip board\"")]
    public void Text_cards_accept_blank_and_nonblank_strings(string text)
    {
        var raw = Node("text", "text", text);
        var normalized = CanvasDocument.Normalize(raw);
        Assert.Equal(text, System.Text.Json.JsonDocument.Parse(normalized).RootElement.GetProperty("nodes")[0].GetProperty("text").GetRawText());
    }

    [Theory]
    [InlineData("null")]
    [InlineData("42")]
    [InlineData("true")]
    [InlineData("{}")]
    [InlineData("[]")]
    public void Nonstring_card_content_is_rejected(string value)
    {
        foreach (var (type, key) in new[] { ("text", "text"), ("file", "file"), ("link", "url") })
            Assert.Throws<VaultException>(() => CanvasDocument.Normalize(Node(type, key, value)));
    }

    private static string Node(string type, string key, string value)
        => $$"""{"nodes":[{"id":"a","type":"{{type}}","x":0,"y":0,"width":200,"height":100,"{{key}}":{{value}}}],"edges":[]}""";
}
