namespace TripPlanner.Infrastructure.Trips;

public sealed record TripChange(Guid TripId, string EntityType, Guid EntityId, string Action, string ActorName, string Summary);

public interface ITripChangeNotifier
{
    Task NotifyAsync(TripChange change, CancellationToken cancellationToken);
}

public sealed class NoopTripChangeNotifier : ITripChangeNotifier
{
    public Task NotifyAsync(TripChange change, CancellationToken cancellationToken) => Task.CompletedTask;
}
