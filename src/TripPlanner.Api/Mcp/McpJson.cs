using System.Reflection;
using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.AI;
using ModelContextProtocol;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace TripPlanner.Api.Mcp;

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

    public static IMcpServerBuilder AddVaultTools(this IMcpServerBuilder builder)
    {
        foreach (var method in typeof(VaultTools).GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly))
        {
            if (method.GetCustomAttribute<McpServerToolAttribute>() is null) continue;
            var captured = method;
            builder.Services.AddSingleton<McpServerTool>(services =>
                McpServerTool.Create(
                    captured,
                    static (RequestContext<CallToolRequestParams> context) =>
                        ActivatorUtilities.CreateInstance<VaultTools>(context.Services!),
                    ToolOptions(services)));
        }

        return builder;
    }

    private static JsonSerializerOptions CreateSerializer()
    {
        return new JsonSerializerOptions(McpJsonUtilities.DefaultOptions)
        {
            DefaultIgnoreCondition = JsonIgnoreCondition.Never
        };
    }
}
