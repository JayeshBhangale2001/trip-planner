using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TripPlanner.Infrastructure.Auth;
using TripPlanner.Infrastructure.Data;
using TripPlanner.Infrastructure.Seed;
using TripPlanner.Infrastructure.Trips;

namespace TripPlanner.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddTripPlanner(this IServiceCollection services, IConfiguration configuration)
    {
        var raw = configuration["DATABASE_URL"]
            ?? configuration.GetConnectionString("Database")
            ?? Environment.GetEnvironmentVariable("DATABASE_URL");
        if (string.IsNullOrWhiteSpace(raw))
        {
            throw new InvalidOperationException("DATABASE_URL is required. Use a postgres:// URL or an Npgsql connection string.");
        }

        var connectionString = PostgresConnection.Normalize(raw);
        services.AddDbContext<AppDbContext>(options => options.UseNpgsql(connectionString));
        services.AddScoped<TripWriteService>();
        services.AddScoped<TripQueryService>();
        services.AddScoped<TokenService>();
        services.AddScoped<HimachalSeeder>();
        services.AddSingleton<ITripChangeNotifier, NoopTripChangeNotifier>();
        return services;
    }
}
