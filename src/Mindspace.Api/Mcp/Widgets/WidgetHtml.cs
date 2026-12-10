using System.Reflection;
using System.Text;
using Microsoft.Extensions.Configuration;

namespace Mindspace.Api.Mcp;

public static class WidgetHtml
{
    public const string SkybridgeMime = "text/html+skybridge";
    public const string McpAppMime = "text/html;profile=mcp-app";
    public const string DefaultOrigin = "https://mindspace-vault.onrender.com";

    public static readonly string[] Kinds =
    [
        "log-food", "search", "day", "goals", "weight", "water", "exercise",
        "undo", "init", "diary-update", "diary-delete", "custom-food", "recipe", "generic"
    ];

    public static string Document(string kind, string? origin = null)
    {
        if (!Kinds.Contains(kind)) throw new ArgumentException("Unknown widget.", nameof(kind));
        var safeOrigin = string.IsNullOrWhiteSpace(origin) ? DefaultOrigin : origin.Trim().TrimEnd('/');
        if (safeOrigin.IndexOfAny(['"', '\'', '<', '>', '\\', ' ']) >= 0) safeOrigin = DefaultOrigin;
        var script = Script.Replace("__KIND__", kind, StringComparison.Ordinal)
            .Replace("__ORIGIN__", safeOrigin, StringComparison.Ordinal);
        return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Mindspace</title><style>"
            + Css + "</style></head><body><main id=\"card\" class=\"card\"></main><script>" + script + "</script></body></html>";
    }

    public static string? Origin(IConfiguration? configuration)
    {
        var configured = configuration?["Mcp:OAuth:PublicUrl"];
        return string.IsNullOrWhiteSpace(configured) ? DefaultOrigin : configured.Trim().TrimEnd('/');
    }

    private static string Script { get; } = LoadScript();

    private static string LoadScript()
    {
        var assembly = typeof(WidgetHtml).Assembly;
        var name = assembly.GetManifestResourceNames().Single(resource => resource.EndsWith("widget.js", StringComparison.Ordinal));
        using var stream = assembly.GetManifestResourceStream(name)!;
        using var reader = new StreamReader(stream, Encoding.UTF8);
        return reader.ReadToEnd();
    }

    private const string Css = """
        :root{color-scheme:light;--bg:#f3f6fb;--card:#fff;--ink:#0f172a;--muted:#64748b;--line:#e6edf5;--blue:#2563eb;--teal:#0f9d8a;--amber:#f59e0b;--soft:#eff6ff}
        :root[data-theme="dark"]{color-scheme:dark;--bg:#0b1220;--card:#152033;--ink:#e8eef7;--muted:#93a4bd;--line:#243044;--blue:#60a5fa;--teal:#2dd4bf;--amber:#fbbf24;--soft:#1e3a5f}
        *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.35 system-ui,sans-serif}
        .card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;box-shadow:0 8px 24px rgba(15,23,42,.06);max-width:420px}
        h1{margin:0 0 4px;font-size:28px;letter-spacing:-.03em}.kicker{margin:0;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em}
        .muted,.empty{color:var(--muted);margin:0 0 8px}.split{display:flex;justify-content:space-between;gap:12px;align-items:center}
        .ring{position:relative;width:108px;height:108px;flex:none}.ring svg{width:108px;height:108px}.track{stroke:var(--line)}.arc{stroke:var(--blue)}
        .ring-label{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:11px;color:var(--muted)}
        .ring-label strong{color:var(--ink);font-size:22px}
        .macro{display:grid;grid-template-columns:64px 1fr auto;gap:8px;align-items:center;margin:8px 0;font-size:13px}
        .bar{height:8px;background:var(--line);border-radius:99px;overflow:hidden}.bar i{display:block;height:100%;border-radius:99px}
        .teal{background:var(--teal)}.blue{background:var(--blue)}.amber{background:var(--amber)}
        .food{display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid var(--line)}
        .meal{margin-top:8px}.meal-head{display:flex;justify-content:space-between}
        button,.choice{display:flex;width:100%;justify-content:space-between;align-items:center;margin-top:8px;border:0;border-radius:12px;padding:12px 14px;background:var(--blue);color:#fff;font:600 14px system-ui,sans-serif}
        button.ghost{background:transparent;color:var(--blue);border:1px solid var(--blue)}
        .choice{background:var(--soft);color:var(--ink)}.choice small{color:var(--muted)}
        .open{display:inline-block;margin-top:10px;color:var(--blue);font-weight:600;text-decoration:none}
        .glasses{display:flex;gap:6px;margin:8px 0}.glass{width:18px;height:24px;border:2px solid var(--blue);border-radius:0 0 6px 6px;opacity:.35}.glass.on{background:var(--blue);opacity:1}
        .spark{width:100%;height:72px}.spark-line{stroke:var(--blue)}
        .note{min-height:1em;color:var(--muted);font-size:12px}
        @media(max-width:380px){h1{font-size:24px}.ring,.ring svg{width:92px;height:92px}}
        """;
}
