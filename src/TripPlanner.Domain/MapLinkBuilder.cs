namespace TripPlanner.Domain;

public sealed record MapLinkPart(int Part, int Of, string Label, string Url, IReadOnlyList<string> Points);

/// <summary>
/// Builds Google Maps path-style direction links. Each link holds at most
/// <c>maxPointsPerLink</c> stops (default 10). The next part starts where the previous part ended.
/// </summary>
public static class MapLinkBuilder
{
    public const string MobileNote =
        "Mobile browsers may show fewer waypoints. Open the link in the Google Maps app.";

    public static IReadOnlyList<MapLinkPart> Build(
        IReadOnlyList<string> points,
        int maxPointsPerLink = 10,
        string travelMode = "driving")
    {
        var max = Math.Clamp(maxPointsPerLink, 2, 11);
        var cleaned = new List<string>();
        foreach (var point in points)
        {
            var trimmed = point.Trim();
            if (trimmed.Length == 0)
            {
                continue;
            }

            if (cleaned.Count > 0 && string.Equals(cleaned[^1], trimmed, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            cleaned.Add(trimmed);
        }

        if (cleaned.Count < 2)
        {
            return [];
        }

        var parts = new List<MapLinkPart>();
        var index = 0;
        while (index < cleaned.Count - 1)
        {
            var take = Math.Min(max, cleaned.Count - index);
            var chunk = cleaned.GetRange(index, take);
            parts.Add(new MapLinkPart(0, 0, $"{chunk[0]} → {chunk[^1]}", BuildUrl(chunk, travelMode), chunk));
            if (index + take >= cleaned.Count)
            {
                break;
            }

            index += take - 1;
        }

        return parts.Select((part, ordinal) => part with { Part = ordinal + 1, Of = parts.Count }).ToList();
    }

    public static string BuildUrl(IReadOnlyList<string> points, string travelMode)
    {
        var path = string.Join("/", points.Select(Uri.EscapeDataString));
        var url = "https://www.google.com/maps/dir/" + path;
        if (!string.Equals(travelMode, "driving", StringComparison.OrdinalIgnoreCase))
        {
            url += "?travelmode=" + Uri.EscapeDataString(travelMode.ToLowerInvariant());
        }

        return url;
    }
}
