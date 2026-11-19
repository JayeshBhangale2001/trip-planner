namespace Mindspace.Infrastructure.Vault;

public class VaultException(string message) : Exception(message);

public sealed class VaultNotFoundException(string name) : VaultException($"No vault named \"{name}\".")
{
    public string Name { get; } = name;
}

public sealed class VaultExistsException(string name) : VaultException($"A vault named \"{name}\" already exists.")
{
    public string Name { get; } = name;
}

public sealed class VaultConflictException(string path, long revision, string? text) : VaultException($"\"{path}\" changed on the server (revision {revision}).")
{
    public string Path { get; } = path;
    public long Revision { get; } = revision;
    public string? Text { get; } = text;
}

public sealed class VaultAccessDeniedException() : VaultException("You do not have permission to change this vault.");
