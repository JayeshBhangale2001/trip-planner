using System.Text.RegularExpressions;

namespace Mindspace.Infrastructure.Vault;

public static partial class LinkRewriter
{
    public static string Rewrite(string text, string from, string to, IReadOnlyCollection<string> universe)
    {
        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var path in universe)
        {
            if (path == from) map[path] = to;
            else if (path.StartsWith(from + "/", StringComparison.Ordinal)) map[path] = to + path[from.Length..];
        }

        if (map.Count == 0) return text;
        var masked = MaskCode(text);
        var updated = Wiki().Replace(masked.Text, match =>
        {
            var bang = match.Groups[1].Value;
            var inner = match.Groups[2].Value;
            if (!TryParse(inner, bang.Length > 0, out var target, out var heading, out var block, out var display, out var width, out var height))
            {
                return match.Value;
            }

            var resolved = Resolve(target, universe);
            if (resolved is null || !map.TryGetValue(resolved, out var next)) return match.Value;
            var replacement = ReplacementTarget(target, next);
            var suffix = "";
            if (!string.IsNullOrEmpty(heading)) suffix += "#" + heading;
            if (!string.IsNullOrEmpty(block)) suffix += (string.IsNullOrEmpty(heading) ? "#" : "") + "^" + block;
            if (!string.IsNullOrEmpty(display)) suffix += "|" + display;
            else if (width is not null) suffix += "|" + width + (height is not null ? "x" + height : "");
            return $"{bang}[[{replacement}{suffix}]]";
        });
        updated = Unmask(updated, masked.Blocks);
        if (updated.Contains("\"file\"", StringComparison.Ordinal) && updated.Contains("\"nodes\"", StringComparison.Ordinal))
        {
            updated = FileField().Replace(updated, match =>
            {
                var file = match.Groups[1].Value.Replace("\\\"", "\"", StringComparison.Ordinal);
                var resolved = Resolve(file, universe) ?? (universe.Contains(file) ? file : null);
                if (resolved is null || !map.TryGetValue(resolved, out var next)) return match.Value;
                return "\"file\": " + System.Text.Json.JsonSerializer.Serialize(next);
            });
        }

        return updated;
    }

    public static string? Resolve(string target, IReadOnlyCollection<string> files)
    {
        var cleaned = target.Trim().Replace('\\', '/').TrimStart('.', '/');
        if (cleaned.StartsWith("./", StringComparison.Ordinal)) cleaned = cleaned[2..];
        cleaned = cleaned.Trim();
        if (cleaned.Length == 0) return null;
        var wanted = cleaned.ToLowerInvariant();
        var hasExt = Extension(cleaned).Length > 0;
        if (cleaned.Contains('/'))
        {
            var suffix = files.Where(file => IsSuffix(file.ToLowerInvariant(), wanted, hasExt)).ToList();
            if (suffix.Count > 0) return Pick(suffix, cleaned);
            var baseName = BaseName(cleaned);
            if (baseName.Length == 0 || baseName == cleaned) return null;
            return Resolve(baseName, files);
        }

        var matches = files.Where(file => Matches(file, wanted, hasExt)).ToList();
        return matches.Count == 0 ? null : Pick(matches, cleaned);
    }

    public static IEnumerable<(string Target, bool Embed)> Links(string markdown)
    {
        var masked = MaskCode(markdown);
        foreach (Match match in Wiki().Matches(masked.Text))
        {
            if (!TryParse(match.Groups[2].Value, match.Groups[1].Value.Length > 0, out var target, out _, out _, out _, out _, out _)) continue;
            if (target.Length == 0) continue;
            yield return (target, match.Groups[1].Value.Length > 0);
        }
    }

    private static string ReplacementTarget(string original, string to)
    {
        if (original.Contains('/')) return Extension(original).Length > 0 ? to : RemoveExtension(to);
        return Extension(original).Length > 0 ? BaseName(to) : RemoveExtension(BaseName(to));
    }

    private static string Pick(List<string> paths, string target)
    {
        var wanted = BaseName(target);
        return paths.OrderBy(path => path.Count(ch => ch == '/'))
            .ThenBy(path => BaseName(path).Equals(wanted, StringComparison.Ordinal) || BaseName(path).Equals(wanted + ".md", StringComparison.Ordinal) ? 0 : 1)
            .ThenBy(path => path.Length)
            .ThenBy(path => path, StringComparer.Ordinal)
            .First();
    }

    private static bool Matches(string file, string wantedLower, bool hasExt)
    {
        var lower = file.ToLowerInvariant();
        if (hasExt) return lower == wantedLower || lower.EndsWith("/" + wantedLower, StringComparison.Ordinal);
        if (lower == wantedLower || lower.EndsWith("/" + wantedLower, StringComparison.Ordinal)) return true;
        return NoteExtensions.Any(ext => lower == wantedLower + ext || lower.EndsWith("/" + wantedLower + ext, StringComparison.Ordinal));
    }

    private static bool IsSuffix(string fileLower, string wantedLower, bool hasExt)
    {
        if (fileLower == wantedLower || fileLower.EndsWith("/" + wantedLower, StringComparison.Ordinal)) return true;
        if (hasExt) return false;
        return NoteExtensions.Any(ext => fileLower == wantedLower + ext || fileLower.EndsWith("/" + wantedLower + ext, StringComparison.Ordinal));
    }

    private static bool TryParse(string inner, bool embed, out string target, out string? heading, out string? block, out string? display, out int? width, out int? height)
    {
        target = "";
        heading = null;
        block = null;
        display = null;
        width = null;
        height = null;
        var pipe = inner.IndexOf('|');
        var main = inner.Trim();
        if (pipe >= 0)
        {
            main = inner[..pipe].Trim();
            display = inner[(pipe + 1)..].Trim();
        }

        if (embed && display is not null && Size().IsMatch(display))
        {
            var parts = display.Split('x');
            width = int.Parse(parts[0]);
            height = parts.Length > 1 ? int.Parse(parts[1]) : null;
            display = null;
        }

        var hash = main.IndexOf('#');
        if (hash >= 0)
        {
            target = main[..hash].Trim();
            var rest = main[(hash + 1)..].Trim();
            if (rest.StartsWith('^')) block = rest[1..];
            else
            {
                var blockAt = rest.IndexOf("#^", StringComparison.Ordinal);
                if (blockAt >= 0)
                {
                    heading = rest[..blockAt];
                    block = rest[(blockAt + 2)..];
                }
                else heading = rest;
            }
        }
        else target = main;

        return target.Length > 0 || !string.IsNullOrEmpty(heading) || !string.IsNullOrEmpty(block);
    }

    private static (string Text, List<string> Blocks) MaskCode(string markdown)
    {
        var blocks = new List<string>();
        var text = Code().Replace(markdown, match =>
        {
            blocks.Add(match.Value);
            return $"\u0000C{blocks.Count - 1}\u0000";
        });
        return (text, blocks);
    }

    private static string Unmask(string text, List<string> blocks) =>
        UnmaskPattern().Replace(text, match => blocks[int.Parse(match.Groups[1].Value)]);

    public static string BaseName(string path)
    {
        var slash = path.LastIndexOf('/');
        return slash >= 0 ? path[(slash + 1)..] : path;
    }

    public static string Extension(string path)
    {
        var baseName = BaseName(path);
        var dot = baseName.LastIndexOf('.');
        return dot > 0 ? baseName[dot..].ToLowerInvariant() : "";
    }

    private static string RemoveExtension(string path)
    {
        var ext = Extension(path);
        return ext.Length == 0 ? path : path[..^ext.Length];
    }

    private static readonly string[] NoteExtensions = [".md", ".canvas", ".txt"];

    [GeneratedRegex(@"(!?)\[\[([^\[\]\n]+?)\]\]")]
    private static partial Regex Wiki();

    [GeneratedRegex("""```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`""")]
    private static partial Regex Code();

    [GeneratedRegex(@"\u0000C(\d+)\u0000")]
    private static partial Regex UnmaskPattern();

    [GeneratedRegex("\"file\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"")]
    private static partial Regex FileField();

    [GeneratedRegex(@"^\d+(?:x\d+)?$")]
    private static partial Regex Size();
}
