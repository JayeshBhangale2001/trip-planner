namespace Mindspace.Infrastructure.Auth;

public sealed record Actor(Guid Id, string Name, bool IsAdmin, string? Subject = null, string? Email = null, Guid? GrantId = null, string? Scope = null, Guid[]? VaultIds = null);
