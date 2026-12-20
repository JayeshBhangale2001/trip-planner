namespace Mindspace.Infrastructure.Data;

/// <summary>
/// A dynamically registered (RFC 7591) public OAuth client, such as an MCP
/// host that registers itself instead of using a pre-configured client ID.
/// Registration stores public metadata only (no client secret); PKCE and the
/// signed-in user's consent screen still gate every grant.
/// </summary>
public sealed class OAuthClient
{
    public Guid Id { get; set; }
    public string ClientId { get; set; } = "";
    public string ClientName { get; set; } = "";
    public string RedirectUrisJson { get; set; } = "[]";
    public string Scope { get; set; } = "";
    public string GrantTypesJson { get; set; } = "[]";
    public string ResponseTypesJson { get; set; } = "[]";
    public string TokenEndpointAuthMethod { get; set; } = "none";
    public DateTimeOffset CreatedAt { get; set; }
}
