namespace Mindspace.Infrastructure.Data;

/// <summary>
/// A per-device ingest credential. Only the SHA-256 hash of the raw token is
/// stored; the raw token exists once, in the response that minted it, and on
/// the phone that received it. Scoped to one owner subject and one vault, and
/// revocable independently of every other device.
/// </summary>
public sealed class SmsDevice
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Subject { get; set; } = "";
    public string VaultName { get; set; } = "";
    public string Label { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public string TokenPrefix { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? LastUsedAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
}
