using TripPlanner.Domain;

namespace TripPlanner.Api.Auth;

public static class HttpActor
{
    public static ActorPrincipal GetActor(this HttpContext context) =>
        context.Items["actor"] as ActorPrincipal ?? throw new InvalidOperationException("Request is not authenticated.");

    public static ActorPrincipal AsHuman(this ActorPrincipal actor) =>
        actor with { Kind = "user", Name = actor.IsAdmin ? "You" : actor.Name };

    public static ActorPrincipal AsAgent(this ActorPrincipal actor, string? clientName) =>
        actor with { Kind = "agent", Name = string.IsNullOrWhiteSpace(clientName) ? actor.Name : clientName.Trim() };

    public static string BaseUrl(this HttpContext context) => $"{context.Request.Scheme}://{context.Request.Host}";
}
