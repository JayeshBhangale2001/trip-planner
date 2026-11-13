using Microsoft.AspNetCore.SignalR;
using TripPlanner.Infrastructure.Trips;

namespace TripPlanner.Api.Realtime;

public sealed class TripHub : Hub
{
    public Task JoinTrip(Guid tripId) => Groups.AddToGroupAsync(Context.ConnectionId, tripId.ToString());

    public Task LeaveTrip(Guid tripId) => Groups.RemoveFromGroupAsync(Context.ConnectionId, tripId.ToString());
}

public sealed class SignalRTripChangeNotifier(IHubContext<TripHub> hub) : ITripChangeNotifier
{
    public Task NotifyAsync(TripChange change, CancellationToken cancellationToken) =>
        hub.Clients.Group(change.TripId.ToString()).SendAsync("entityChanged", change, cancellationToken);
}
