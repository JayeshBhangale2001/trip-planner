using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TripPlanner.Infrastructure.Vault;

public static partial class MarkdownEdit
{
    public static string MergeFrontmatter(string content, string? frontmatterJson)
    {
        if (string.IsNullOrWhiteSpace(frontmatterJson)) return content;
        Dictionary<string, JsonElement> extra;
        try
        {
            extra = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(frontmatterJson) ?? [];
        }
        catch (JsonException ex)
        {
            throw new VaultException($"frontmatter_json is not a JSON object. {ex.Message}");
        }

        if (extra.Count == 0) return content;
        var (yaml, body) = Split(content);
        var lines = string.IsNullOrEmpty(yaml) ? new List<string>() : yaml.Replace("\r\n", "\n").Split('\n').ToList();
        foreach (var (key, value) in extra)
        {
            if (!Key().IsMatch(key)) throw new VaultException($"Frontmatter key \"{key}\" must be letters, numbers, _ or -.");
            var rendered = RenderValue(value);
            var index = lines.FindIndex(line => line.StartsWith(key + ":", StringComparison.Ordinal));
            if (index >= 0) lines[index] = key + ": " + rendered;
            else lines.Add(key + ": " + rendered);
        }

        var yamlText = string.Join('\n', lines.Where(line => line.Trim().Length > 0));
        if (!body.StartsWith('\n')) body = "\n" + body;
        return $"---\n{yamlText}\n---{body}";
    }

    public static string ReplaceSection(string markdown, string heading, string section)
    {
        var target = heading.Trim().TrimStart('#').Trim();
        if (target.Length == 0) throw new VaultException("heading is required.");
        var lines = markdown.Replace("\r\n", "\n").Split('\n');
        var start = -1;
        var level = 0;
        for (var i = 0; i < lines.Length; i++)
        {
            var match = Heading().Match(lines[i]);
            if (!match.Success) continue;
            var text = match.Groups[2].Value.Trim().TrimEnd('#').Trim();
            if (!text.Equals(target, StringComparison.OrdinalIgnoreCase)) continue;
            start = i;
            level = match.Groups[1].Value.Length;
            break;
        }

        if (start < 0) throw new VaultException($"No heading \"{target}\".");
        var end = lines.Length;
        for (var i = start + 1; i < lines.Length; i++)
        {
            var match = Heading().Match(lines[i]);
            if (match.Success && match.Groups[1].Value.Length <= level)
            {
                end = i;
                break;
            }
        }

        var next = new List<string>();
        next.AddRange(lines.Take(start + 1));
        var body = section.Replace("\r\n", "\n").Trim('\n');
        if (body.Length > 0)
        {
            next.Add("");
            next.AddRange(body.Split('\n'));
        }

        if (end < lines.Length)
        {
            if (next[^1].Length > 0) next.Add("");
            next.AddRange(lines.Skip(end));
        }

        return string.Join('\n', next).TrimEnd() + "\n";
    }

    public static string FindReplace(string text, string find, string replace, bool replaceAll)
    {
        if (find.Length == 0) throw new VaultException("find must not be empty.");
        var index = text.IndexOf(find, StringComparison.Ordinal);
        if (index < 0) throw new VaultException("That text was not found in the note.");
        if (replaceAll) return text.Replace(find, replace, StringComparison.Ordinal);
        return text.Remove(index, find.Length).Insert(index, replace);
    }

    public static IReadOnlyList<string> Tags(string markdown)
    {
        var tags = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
        var (yaml, body) = Split(markdown);
        if (!string.IsNullOrEmpty(yaml))
        {
            foreach (Match match in FlowTags().Matches(yaml))
            {
                foreach (var part in match.Groups[1].Value.Split(','))
                {
                    var tag = part.Trim().Trim('"', '\'');
                    if (tag.Length > 0) tags.Add(tag.TrimStart('#'));
                }
            }
        }

        var masked = Code().Replace(body, " ");
        foreach (Match match in InlineTag().Matches(masked))
        {
            tags.Add(match.Groups[2].Value);
        }

        return tags.ToList();
    }

    public static (string? Yaml, string Body) Split(string text)
    {
        var match = Front().Match(text);
        if (!match.Success) return (null, text);
        return (match.Groups[1].Value, text[match.Length..]);
    }

    private static string RenderValue(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.String => YamlString(value.GetString() ?? ""),
        JsonValueKind.Number => value.GetRawText(),
        JsonValueKind.True => "true",
        JsonValueKind.False => "false",
        JsonValueKind.Array => "[" + string.Join(", ", value.EnumerateArray().Select(item => item.ValueKind == JsonValueKind.String ? YamlString(item.GetString() ?? "") : item.GetRawText())) + "]",
        _ => throw new VaultException("Frontmatter values must be strings, numbers, bools, or arrays of those.")
    };

    private static string YamlString(string value)
    {
        if (value.Length == 0) return "\"\"";
        if (value.Any(ch => char.IsWhiteSpace(ch) || ch is ':' or '#' or '"' or '\'' or '[' or ']' or '{' or '}' or ','))
        {
            return "\"" + value.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("\"", "\\\"", StringComparison.Ordinal) + "\"";
        }

        return value;
    }

    [GeneratedRegex(@"^[A-Za-z0-9_-]+$")]
    private static partial Regex Key();

    [GeneratedRegex(@"(?m)^(#{1,6})[ \t]+(.+?)\s*$")]
    private static partial Regex Heading();

    [GeneratedRegex(@"\A---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)")]
    private static partial Regex Front();

    [GeneratedRegex(@"(?m)^tags:[ \t]*\[([^\]]*)\]")]
    private static partial Regex FlowTags();

    [GeneratedRegex(@"(?m)(^|[\s(\[{>])#([A-Za-z][A-Za-z0-9_/-]*)")]
    private static partial Regex InlineTag();

    [GeneratedRegex("""```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`""")]
    private static partial Regex Code();
}
