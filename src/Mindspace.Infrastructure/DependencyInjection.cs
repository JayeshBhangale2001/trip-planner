using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Connectors;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;
using Mindspace.Infrastructure.Sms;

namespace Mindspace.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddMindspace(this IServiceCollection services, IConfiguration configuration)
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
        services.AddScoped<TokenService>();
        services.AddScoped<VaultAccessContext>();
        services.AddScoped<VaultSharingService>();
        services.AddScoped<VaultService>();
        services.AddScoped<ReminderService>();
        services.AddScoped<AutomationService>();
        services.AddScoped<ConnectorService>(sp => new ConnectorService(
            sp.GetRequiredService<AppDbContext>(),
            sp.GetRequiredService<VaultAccessContext>(),
            sp.GetRequiredService<IDataProtectionProvider>(),
            sp.GetService<WalletBudgetbakersClient>(),
            sp));
        services.AddScoped<SmsParser>();
        services.AddScoped<SmsIngestService>();
        services.AddScoped<WalletSmsSyncService>();
        services.AddScoped<WalletSmsLearningService>();
        services.AddScoped<WalletSmsImportService>();
        services.AddScoped<WalletSmsCloudSuggestService>();
        services.AddScoped<WelcomeSeeder>();
        return services;
    }
}
