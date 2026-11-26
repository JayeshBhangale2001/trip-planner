namespace Mindspace.Infrastructure.Data;

public sealed class ConnectorCredential
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Subject { get; set; } = "";
    public string Connector { get; set; } = "";
    public string Ciphertext { get; set; } = "";
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
