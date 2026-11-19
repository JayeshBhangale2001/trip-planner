using System.Reflection;
using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.AI;
using ModelContextProtocol;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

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
        foreach (var method in new[] { typeof(VaultTools), typeof(AccountTools), typeof(FileTools), typeof(DatabaseTools), typeof(ReminderTools) }.SelectMany(type => type.GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly)))
        {
            if (method.GetCustomAttribute<McpServerToolAttribute>() is null) continue;
            var captured = method;
            builder.Services.AddSingleton<McpServerTool>(services =>
            {
                var options = ToolOptions(services);
                var attribute = captured.GetCustomAttribute<McpServerToolAttribute>()!;
                var management = new[] { "create_vault", "rename_vault", "delete_vault", "list_vault_sharing", "invite_vault_member", "accept_vault_invitation", "revoke_vault_invitation", "remove_vault_member", "disconnect_connection" }.Contains(attribute.Name);
                var scope = management ? "vault:manage" : attribute.ReadOnly || attribute.Name == "disconnect_current_connection" ? "vault:read" : "vault:write";
                options.Meta = new System.Text.Json.Nodes.JsonObject
                {
                    ["securitySchemes"] = new System.Text.Json.Nodes.JsonArray(new System.Text.Json.Nodes.JsonObject
                    {
                        ["type"] = "oauth2",
                        ["scopes"] = scope == "vault:read" ? new System.Text.Json.Nodes.JsonArray("vault:read") : new System.Text.Json.Nodes.JsonArray("vault:read", scope)
                    })
                };
                if (captured.Name == "GetProfile") options.Meta["openai/profile"] = true;
                return McpServerTool.Create(
                    captured,
                    (RequestContext<CallToolRequestParams> context) =>
                        ActivatorUtilities.CreateInstance(context.Services!, captured.DeclaringType!),
                    options);
            });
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
