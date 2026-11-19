namespace Mindspace.Infrastructure.Auth;

public sealed class VaultAccessContext
{
    public string? Subject { get; private set; }
    public string? Email { get; private set; }

    public Guid? GrantId { get; private set; }
    public string? Scope { get; private set; }
    public Guid[]? VaultIds { get; private set; }
    public void RequireScope(string scope)
    {
        if (GrantId is not null && !(Scope ?? "").Split(' ').Contains(scope)) throw new Mindspace.Infrastructure.Vault.VaultAccessDeniedException();
    }

    public void SetActor(Actor actor)
    {
        GrantId = actor.GrantId; Scope = actor.Scope; VaultIds = actor.VaultIds;
        Subject = actor.Subject;
        Email = actor.Email;
    }
}
