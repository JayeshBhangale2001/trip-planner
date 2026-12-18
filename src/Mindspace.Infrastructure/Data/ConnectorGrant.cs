namespace Mindspace.Infrastructure.Data;

/// <summary>One subject's explicit authorization for one external-effect connector action.</summary>
public sealed class ConnectorGrant
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Subject { get; set; } = "";
    public string Connector { get; set; } = "";
    public string Action { get; set; } = "";
    public DateTimeOffset GrantedAt { get; set; } = DateTimeOffset.UtcNow;
}
