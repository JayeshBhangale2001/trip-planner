using System.Text.Json;

namespace TripPlanner.Domain;

public enum FieldDecisionKind
{
    Unchanged,
    Applied,
    Suggested
}

public sealed record FieldDecision(FieldDecisionKind Kind, string? Value);

public sealed class FieldOwnership
{
    public string Owner { get; set; } = "agent";
    public string? Actor { get; set; }
    public DateTimeOffset At { get; set; }
}

/// <summary>
/// Per-field ownership. A human edit pins the field. An agent write to a pinned field
/// with a different value becomes a suggestion instead of an overwrite.
/// </summary>
public sealed class FieldMetaDocument
{
    public Dictionary<string, FieldOwnership> Fields { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public static FieldMetaDocument Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return new FieldMetaDocument();
        }

        try
        {
            using var document = JsonDocument.Parse(json);
            var result = new FieldMetaDocument();
            if (!document.RootElement.TryGetProperty("fields", out var fields) || fields.ValueKind != JsonValueKind.Object)
            {
                return result;
            }

            foreach (var property in fields.EnumerateObject())
            {
                var ownership = property.Value.Deserialize<FieldOwnership>(TripJson.Options);
                if (ownership is not null)
                {
                    result.Fields[property.Name] = ownership;
                }
            }

            return result;
        }
        catch (JsonException)
        {
            return new FieldMetaDocument();
        }
    }

    public string ToJson() => JsonSerializer.Serialize(this, TripJson.Options);

    public FieldDecision Decide(string field, string? current, string? incoming, bool human, string actorName, DateTimeOffset now)
    {
        if (incoming is null)
        {
            return new FieldDecision(FieldDecisionKind.Unchanged, null);
        }

        var same = string.Equals(current ?? "", incoming, StringComparison.Ordinal);
        Fields.TryGetValue(field, out var owned);
        var owner = owned?.Owner;

        if (!human && string.Equals(owner, "user", StringComparison.OrdinalIgnoreCase) && !same)
        {
            return new FieldDecision(FieldDecisionKind.Suggested, incoming);
        }

        if (same && (!human || string.Equals(owner, "user", StringComparison.OrdinalIgnoreCase)))
        {
            return new FieldDecision(FieldDecisionKind.Unchanged, null);
        }

        Fields[field] = new FieldOwnership
        {
            Owner = human ? "user" : "agent",
            Actor = actorName,
            At = now
        };
        return new FieldDecision(FieldDecisionKind.Applied, incoming);
    }

    public IReadOnlyList<string> UserOwnedFields() =>
        Fields.Where(pair => string.Equals(pair.Value.Owner, "user", StringComparison.OrdinalIgnoreCase))
            .Select(pair => pair.Key)
            .OrderBy(name => name, StringComparer.Ordinal)
            .ToList();
}

public static class TripJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    };

    public static List<string> ReadList(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<string>>(json, Options) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    public static string WriteList(IEnumerable<string>? items) =>
        JsonSerializer.Serialize(items?.Where(item => !string.IsNullOrWhiteSpace(item)).Select(item => item.Trim()).ToList() ?? [], Options);
}
