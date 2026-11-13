using Npgsql;

namespace TripPlanner.Infrastructure.Data;

public static class PostgresConnection
{
    public static string Normalize(string raw)
    {
        var trimmed = raw.Trim();
        if (!trimmed.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) &&
            !trimmed.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
        {
            return trimmed;
        }

        var uri = new Uri(trimmed);
        var userInfo = Uri.UnescapeDataString(uri.UserInfo);
        var split = userInfo.Split(':', 2);
        var username = split[0];
        var password = split.Length > 1 ? split[1] : "";
        var database = uri.AbsolutePath.Trim('/');
        if (database.Length == 0)
        {
            throw new InvalidOperationException("Postgres URL is missing a database name.");
        }

        string? sslMode = null;
        var query = uri.Query.TrimStart('?');
        if (query.Length > 0)
        {
            foreach (var part in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
            {
                var kv = part.Split('=', 2);
                if (kv.Length == 2 && kv[0].Equals("sslmode", StringComparison.OrdinalIgnoreCase))
                {
                    sslMode = Uri.UnescapeDataString(kv[1]);
                }
            }
        }

        sslMode ??= uri.Host.Contains('.') ? "Require" : "Disable";

        var builder = new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.Port > 0 ? uri.Port : 5432,
            Username = username,
            Password = password,
            Database = database,
            SslMode = Enum.Parse<SslMode>(sslMode, ignoreCase: true)
        };
        return builder.ConnectionString;
    }
}
