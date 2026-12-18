using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Tests;

public sealed class ComponentBridgeTests
{
    private static ComponentBridgeReadRequest Request(
        string kind = "read",
        string? pageId = null,
        string? tableId = null,
        string? rowId = null,
        string type = ComponentBridgeService.BridgeType,
        int version = 1,
        string sessionId = "session-123",
        string id = "req-1",
        string? query = null)
        => new(type, version, sessionId, id, kind,
            new ComponentBridgeCapabilityRequest(pageId, tableId, rowId),
            Query: query);

    [Fact]
    public async Task Page_read_resolves_note_path_and_echoes_the_envelope()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        var written = await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "# Welcome\nHello bridge.", null, null, true, default);

        var result = await service.ReadAsync(Request(pageId: "Notes/Welcome"));

        Assert.Equal("req-1", result.Id);
        Assert.Equal("session-123", result.SessionId);
        Assert.Equal("read", result.Kind);
        Assert.Equal("Notes/Welcome.md", result.Path);
        Assert.Equal("# Welcome\nHello bridge.", result.Text);
        Assert.Equal(written.Revision, result.Revision);
        Assert.False(string.IsNullOrWhiteSpace(result.ContentType));
    }

    [Fact]
    public async Task Table_read_uses_the_exact_table_path()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Data/People.json", "{\"rows\":[]}", null, null, true, default);

        var result = await service.ReadAsync(Request(tableId: "Data/People.json"));

        Assert.Equal("Data/People.json", result.Path);
        Assert.Equal("{\"rows\":[]}", result.Text);
    }

    [Fact]
    public async Task Stable_public_id_resolves_to_the_file_path()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        var written = await t.Vault.WriteTextAsync(null, "Notes/ById.md", "by id", null, null, true, default);
        Assert.False(string.IsNullOrWhiteSpace(written.PublicId));

        var result = await service.ReadAsync(Request(pageId: written.PublicId));

        Assert.Equal("Notes/ById.md", result.Path);
        Assert.Equal("by id", result.Text);
    }

    [Fact]
    public async Task Page_wins_when_both_page_and_table_are_present()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Page.md", "page text", null, null, true, default);
        await t.Vault.WriteTextAsync(null, "Data/Table.json", "table text", null, null, true, default);

        var result = await service.ReadAsync(Request(pageId: "Notes/Page", tableId: "Data/Table.json"));

        Assert.Equal("Notes/Page.md", result.Path);
        Assert.Equal("page text", result.Text);
    }

    [Theory]
    [InlineData("../secret.md")]
    [InlineData("/absolute.md")]
    [InlineData("https://example.com/secret.md")]
    [InlineData("Notes/../secret.md")]
    [InlineData("Notes/./secret.md")]
    [InlineData("Notes//Welcome.md")]
    public async Task Unsafe_capability_refs_are_rejected(string pageId)
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "secret.md", "secret", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: pageId)));
    }

    [Fact]
    public async Task Wrong_envelope_values_are_rejected()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", type: "other-bridge")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", version: 2)));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", sessionId: "short")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", id: "bad id!")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", kind: "teleport")));
    }

    [Theory]
    [InlineData("query")]
    [InlineData("subscribe")]
    [InlineData("action")]
    public async Task Unwired_kinds_are_rejected(string kind)
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(kind: kind, pageId: "Notes/Welcome")));
    }

    [Fact]
    public async Task Missing_capability_row_scoped_reads_and_extra_read_fields_are_rejected()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteTextAsync(null, "Notes/Welcome.md", "hello", null, null, true, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request()));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", rowId: "row-1")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Welcome", query: "anything")));
    }

    [Fact]
    public async Task Binary_files_and_missing_files_are_rejected()
    {
        await using var t = await TestVault.Open();
        var service = new ComponentBridgeService(t.Vault);
        await t.Vault.WriteBytesAsync(null, "Files/pic.png", [0x89, 0x50, 0x4E, 0x47], "image/png", null, default);

        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Files/pic.png")));
        await Assert.ThrowsAsync<VaultException>(() => service.ReadAsync(Request(pageId: "Notes/Missing")));
    }
}
