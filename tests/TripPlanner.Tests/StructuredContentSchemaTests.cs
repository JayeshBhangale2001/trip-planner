using System.Collections;
using System.Reflection;
using System.Text.Json;
using Json.Schema;
using Microsoft.Extensions.DependencyInjection;
using ModelContextProtocol.Server;
using TripPlanner.Api.Mcp;

namespace TripPlanner.Tests;

public class StructuredContentSchemaTests
{
    [Fact]
    public void Each_tool_structured_content_matches_its_output_schema()
    {
        var services = new EmptyServices();
        var failures = new List<string>();
        foreach (var method in typeof(TripTools).GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly))
        {
            if (method.GetCustomAttribute<McpServerToolAttribute>() is null)
            {
                continue;
            }

            var tool = McpServerTool.Create(method, new TripTools(null!, null!, null!), McpJson.ToolOptions(services));
            Assert.True(tool.ProtocolTool.OutputSchema.HasValue, method.Name);
            var schemaText = tool.ProtocolTool.OutputSchema!.Value.GetRawText();
            var schema = JsonSchema.FromText(schemaText);
            var sample = Sample(Unwrap(method.ReturnType), method.Name);
            var json = JsonSerializer.Serialize(sample, McpJson.Serializer.GetTypeInfo(typeof(object)));
            using var document = JsonDocument.Parse(json);
            var evaluation = schema.Evaluate(document.RootElement, new EvaluationOptions
            {
                OutputFormat = OutputFormat.List
            });
            if (!evaluation.IsValid)
            {
                failures.Add($"{tool.ProtocolTool.Name}: {json}\n{evaluation}");
            }
        }

        Assert.True(failures.Count == 0, string.Join("\n\n", failures));
    }

    [Fact]
    public void Server_exposes_every_tool()
    {
        var services = new ServiceCollection();
        services.AddMcpServer().WithHttpTransport(options => options.Stateless = true).AddTripPlannerTools();
        using var provider = services.BuildServiceProvider();
        var names = provider.GetServices<McpServerTool>().Select(tool => tool.ProtocolTool.Name).OrderBy(name => name).ToArray();
        Assert.Equal(
            ["add_day", "add_link", "add_note", "add_package_quote", "add_place", "add_route_option", "add_stop", "build_map_links", "create_trip", "delete_link", "delete_note", "delete_place", "delete_stop", "get_trip", "list_suggestions", "list_trips", "reorder_stops", "resolve_suggestion", "search", "update_day", "update_link", "update_stop", "update_trip"],
            names);
    }

    [Fact]
    public void Input_schemas_do_not_publish_null_defaults()
    {
        var services = new EmptyServices();
        var method = typeof(TripTools).GetMethod(nameof(TripTools.AddDay))!;
        var tool = McpServerTool.Create(method, new TripTools(null!, null!, null!), McpJson.ToolOptions(services));
        var schema = tool.ProtocolTool.InputSchema.GetRawText();
        Assert.DoesNotContain("\"default\":null", schema.Replace(" ", ""));
        Assert.Contains("\"date\"", schema);
        Assert.Contains("\"start_date\"", McpServerTool.Create(
            typeof(TripTools).GetMethod(nameof(TripTools.UpdateTrip))!,
            new TripTools(null!, null!, null!),
            McpJson.ToolOptions(services)).ProtocolTool.InputSchema.GetRawText());
    }

    private static Type Unwrap(Type type)
    {
        if (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(Task<>))
        {
            return type.GetGenericArguments()[0];
        }

        return type;
    }

    private static object Sample(Type type, string path)
    {
        if (type == typeof(string))
        {
            return "value";
        }

        if (type.IsPointer || type.IsByRef)
        {
            throw new InvalidOperationException($"Pointer type at {path}: {type}");
        }

        if (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(IReadOnlyList<>))
        {
            var itemType = type.GetGenericArguments()[0];
            var list = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(itemType))!;
            list.Add(Sample(itemType, path + "[]"));
            return list;
        }

        var constructor = type.GetConstructors()
            .Where(candidate => candidate.GetParameters().All(parameter => !parameter.ParameterType.IsPointer && !parameter.ParameterType.IsByRef))
            .OrderByDescending(candidate => candidate.GetParameters().Length)
            .FirstOrDefault()
            ?? throw new InvalidOperationException($"No public constructor for {path} ({type.FullName})");
        var arguments = constructor.GetParameters().Select(parameter => Argument(parameter, path + "." + parameter.Name)).ToArray();
        return constructor.Invoke(arguments);
    }

    private static object? Argument(ParameterInfo parameter, string path)
    {
        var nullable = new NullabilityInfoContext().Create(parameter).ReadState == NullabilityState.Nullable;
        var type = Nullable.GetUnderlyingType(parameter.ParameterType) ?? parameter.ParameterType;
        if (nullable)
        {
            return null;
        }

        if (type == typeof(string))
        {
            return "value";
        }

        if (type == typeof(Guid))
        {
            return Guid.CreateVersion7();
        }

        if (type == typeof(DateTimeOffset))
        {
            return DateTimeOffset.Parse("2027-04-20T00:00:00Z");
        }

        if (type == typeof(DateOnly))
        {
            return new DateOnly(2027, 4, 20);
        }

        if (type == typeof(long))
        {
            return 1L;
        }

        if (type == typeof(int))
        {
            return 1;
        }

        if (type == typeof(bool))
        {
            return true;
        }

        if (type == typeof(decimal))
        {
            return 1.5m;
        }

        if (type == typeof(double))
        {
            return 1.5d;
        }

        if (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(IReadOnlyDictionary<,>))
        {
            return Activator.CreateInstance(typeof(Dictionary<,>).MakeGenericType(type.GetGenericArguments()))!;
        }

        if (type.IsGenericType && (type.GetGenericTypeDefinition() == typeof(IReadOnlyList<>) || type.GetGenericTypeDefinition() == typeof(List<>)))
        {
            return Sample(type, path);
        }

        if (type.IsClass)
        {
            return Sample(type, path);
        }

        return Activator.CreateInstance(type);
    }

    private sealed class EmptyServices : IServiceProvider
    {
        public object? GetService(Type serviceType) => null;
    }
}
