using System.Text.Json.Nodes;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

public static class McpAppResources
{
    public static void Add(IMcpServerBuilder builder)
    {
        foreach (var kind in WidgetHtml.Kinds)
        {
            Register(builder, kind, WidgetHtml.SkybridgeMime, SkybridgeUri(kind));
            Register(builder, kind, WidgetHtml.McpAppMime, McpAppUri(kind));
        }
    }

    private static void Register(IMcpServerBuilder builder, string kind, string mime, string uri)
    {
        var captured = kind;
        builder.Services.AddSingleton<McpServerResource>(services =>
        {
            var origin = WidgetHtml.Origin(services.GetService<IConfiguration>());
            return McpServerResource.Create(
                () => WidgetHtml.Document(captured, origin),
                new McpServerResourceCreateOptions
                {
                    Services = services,
                    UriTemplate = uri,
                    Name = "mindspace-" + captured + (mime == WidgetHtml.McpAppMime ? "-mcp-app" : ""),
                    Title = "Mindspace " + captured,
                    Description = "Interactive Mindspace card. Synthetic samples are only for ?sample=1 previews.",
                    MimeType = mime,
                    Meta = new JsonObject
                    {
                        ["ui"] = new JsonObject { ["prefersBorder"] = true }
                    }
                });
        });
    }

    private static string SkybridgeUri(string kind) => kind == "generic"
        ? "ui://mindspace/result.html"
        : "ui://mindspace/fitness/" + kind + ".html";

    private static string McpAppUri(string kind) => kind == "generic"
        ? "ui://mindspace/result.mcp-app.html"
        : "ui://mindspace/fitness/" + kind + ".mcp-app.html";
}

/// <summary>Advertise the MCP Apps extension so Claude and Gemini Enterprise can request the cards.</summary>
public sealed class McpUiServerCapability : IPostConfigureOptions<McpServerOptions>
{
    public void PostConfigure(string? name, McpServerOptions options)
    {
        options.Capabilities ??= new ServerCapabilities();
        options.Capabilities.Extensions ??= new Dictionary<string, object>();
        if (!options.Capabilities.Extensions.ContainsKey("io.modelcontextprotocol/ui"))
            options.Capabilities.Extensions["io.modelcontextprotocol/ui"] = new JsonObject();
    }
}
