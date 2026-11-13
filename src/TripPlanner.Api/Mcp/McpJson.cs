using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DependencyInjection;
using ModelContextProtocol;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace TripPlanner.Api.Mcp;

/// <summary>
/// Serializer and schema options shared by every MCP tool.
/// The default MCP serializer omits nulls, but the generated output schema marks those
/// properties required (type string|null). Emitting nulls keeps structuredContent valid.
/// Input schemas also drop <c>default: null</c>, which some clients apply over a value the model set.
/// </summary>
public static class McpJson
{
    public static JsonSerializerOptions Serializer { get; } = CreateSerializer();

    public static AIJsonSchemaCreateOptions Schema { get; } = new()
    {
        TransformOptions = new AIJsonSchemaTransformOptions
        {
            MoveDefaultKeywordToDescription = true
        }
    };

    public static McpServerToolCreateOptions ToolOptions(IServiceProvider services) => new()
    {
        Services = services,
        SerializerOptions = Serializer,
        SchemaCreateOptions = Schema
    };

    public static IMcpServerBuilder AddTripPlannerTools(this IMcpServerBuilder builder)
    {
        foreach (var method in typeof(TripTools).GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly))
        {
            if (method.GetCustomAttribute<McpServerToolAttribute>() is null)
            {
                continue;
            }

            var captured = method;
            builder.Services.AddSingleton<McpServerTool>(services =>
                McpServerTool.Create(
                    captured,
                    static (RequestContext<CallToolRequestParams> context) =>
                        ActivatorUtilities.CreateInstance<TripTools>(context.Services!),
                    ToolOptions(services)));
        }

        return builder;
    }

    private static JsonSerializerOptions CreateSerializer()
    {
        var options = new JsonSerializerOptions(McpJsonUtilities.DefaultOptions)
        {
            DefaultIgnoreCondition = JsonIgnoreCondition.Never
        };
        return options;
    }
}
