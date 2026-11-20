namespace Mindspace.Infrastructure.Data;
// Id is the authenticated subject; no user-selectable identity or SQL Users table.
public sealed class AiPreference { public string Id { get; set; } = ""; public bool Enabled { get; set; } public string? EncryptedKey { get; set; } }
public sealed class AiUsage { public string Id { get; set; } = ""; public int Attempts { get; set; } }
