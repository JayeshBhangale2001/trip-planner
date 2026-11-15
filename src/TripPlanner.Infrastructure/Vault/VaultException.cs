namespace TripPlanner.Infrastructure.Vault;

public class VaultException(string message) : Exception(message);

public sealed class VaultConflictException(string path, long revision, string? text) : VaultException($"\"{path}\" changed on the server (revision {revision}).")
{
    public string Path { get; } = path;
    public long Revision { get; } = revision;
    public string? Text { get; } = text;
}
