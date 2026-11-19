namespace Mindspace.Infrastructure.Data;

public sealed class OAuthGrant
{
    public Guid Id { get; set; }
    public string Subject { get; set; } = "";
    public string Email { get; set; } = "";
    public string Name { get; set; } = "";
    public string ClientId { get; set; } = "";
    public string RedirectUri { get; set; } = "";
    public string Resource { get; set; } = "";
    public string Scope { get; set; } = "";
    public string VaultIdsJson { get; set; } = "[]";
    public string CodeHash { get; set; } = "";
    public string Challenge { get; set; } = "";
    public DateTimeOffset CodeExpiresAt { get; set; }
    public bool CodeUsed { get; set; }
    public string AccessHash { get; set; } = "";
    public DateTimeOffset AccessExpiresAt { get; set; }
    public string RefreshHash { get; set; } = "";
    public DateTimeOffset RefreshExpiresAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
}
