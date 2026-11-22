namespace Mindspace.Infrastructure.Data;

public sealed class PersonalAccessToken
{
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public string TokenPrefix { get; set; } = "";
    public string Scopes { get; set; } = "vault:read,vault:write";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
    public DateTimeOffset? LastUsedAt { get; set; }
}

public sealed class Vault
{
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string? OwnerSubject { get; set; }
    public string? DisplayName { get; set; }
    public List<VaultMember> Members { get; set; } = [];
    public long Revision { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public List<VaultFile> Files { get; set; } = [];
}

public sealed class VaultFile
{
    public Guid Id { get; set; }
    public Guid VaultId { get; set; }
    public Vault? Vault { get; set; }
    /// <summary>Stable vault-scoped identity. Distinct from the storage key in <see cref="Id"/>.</summary>
    public string? PublicId { get; set; }
    public string Path { get; set; } = "";
    public string? Text { get; set; }
    public byte[]? Bytes { get; set; }
    public string? ContentType { get; set; }
    public bool IsFolder { get; set; }
    public long Size { get; set; }
    public long Revision { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

public sealed class VaultCommand
{
    public Guid Id { get; set; }
    public Guid VaultId { get; set; }
    public string Actor { get; set; } = "";
    public string Key { get; set; } = "";
    public string Fingerprint { get; set; } = "";
    public string Result { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed class VaultChange
{
    public long Id { get; set; }
    public Guid VaultId { get; set; }
    public string Path { get; set; } = "";
    public bool Deleted { get; set; }
    public long FileRevision { get; set; }
    public DateTimeOffset At { get; set; }
}

public sealed class VaultMember
{
    public Guid VaultId { get; set; }
    public string Subject { get; set; } = "";
    public string Email { get; set; } = "";
    public string Role { get; set; } = "";
}

public sealed class VaultInvitation
{
    public Guid Id { get; set; }
    public Guid VaultId { get; set; }
    public string Email { get; set; } = "";
    public string Role { get; set; } = "";
    public string CodeHash { get; set; } = "";
    public DateTimeOffset ExpiresAt { get; set; }
    public string? AcceptedBy { get; set; }
}
