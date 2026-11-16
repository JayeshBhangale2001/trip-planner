namespace Mindspace.Api;

/// <summary>
/// Origins the installed app and a local WebView use. Token checks stay on every API call.
/// </summary>
public static class CapacitorCors
{
    public static bool IsAllowed(string? origin)
    {
        if (string.IsNullOrWhiteSpace(origin)) return false;
        if (origin.Equals("capacitor://localhost", StringComparison.OrdinalIgnoreCase)) return true;
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri)) return false;
        if (uri.Scheme is not ("http" or "https" or "capacitor")) return false;
        return uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase)
            || uri.Host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase);
    }
}
