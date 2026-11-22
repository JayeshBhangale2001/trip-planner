using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Mindspace.Infrastructure.Vault;

/// <summary>Resolves a public file identity or a legacy path. Does not rewrite stored vault files.</summary>
public static partial class ReferenceAdapter
{
    public const string ManifestName = "mindspace-identity.json";

    public static string NewPublicId() => "mf_" + Guid.CreateVersion7().ToString("N");

    public static bool IsPublicId(string? value) => value is not null && PublicIdPattern().IsMatch(value);

    public static (string File, string? Column) Split(string reference)
    {
        var hash = reference.LastIndexOf('#');
        if (hash <= 0) return (reference, null);
        var column = reference[(hash + 1)..];
        if (column.Length == 0 || column.Contains('/')) return (reference, null);
        return (reference[..hash], column);
    }

    public static string Hash(string? text, byte[]? bytes)
    {
        var data = text is not null ? Encoding.UTF8.GetBytes(text) : bytes ?? [];
        return Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant();
    }

    [GeneratedRegex("^mf_[0-9a-f]{32}$", RegexOptions.CultureInvariant)]
    private static partial Regex PublicIdPattern();
}
