namespace TripPlanner.Domain;

/// <summary>
/// Who is writing. REST calls are humans. MCP calls are agents tied to the token that authorized them.
/// </summary>
public sealed record ActorPrincipal(Guid Id, string Name, string Kind, bool IsAdmin, string Scopes)
{
    public bool IsHuman => string.Equals(Kind, "user", StringComparison.OrdinalIgnoreCase);

    public bool HasScope(string scope)
    {
        if (IsAdmin)
        {
            return true;
        }

        return Scopes.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Contains(scope, StringComparer.Ordinal);
    }

    public static readonly Guid AdminId = Guid.Parse("00000000-0000-7000-8000-000000000001");

    public static ActorPrincipal Seed { get; } = new(
        Guid.Parse("00000000-0000-7000-8000-0000000000a1"),
        "Seed",
        "system",
        false,
        "trips:read,trips:write");
}
