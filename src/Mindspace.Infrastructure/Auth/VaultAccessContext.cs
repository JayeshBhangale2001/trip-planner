namespace Mindspace.Infrastructure.Auth;

public sealed class VaultAccessContext
{
    public string? Subject { get; private set; }
    public string? Email { get; private set; }

    public void SetActor(Actor actor)
    {
        Subject = actor.Subject;
        Email = actor.Email;
    }
}
