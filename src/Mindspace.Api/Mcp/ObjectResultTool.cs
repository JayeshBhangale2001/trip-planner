using System.Text.Json;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

/// <summary>Keep the established object/result contract stable across legacy and July 2026 clients.</summary>
public sealed class ObjectResultTool : DelegatingMcpServerTool
{
    private readonly Tool descriptor;
    private readonly bool envelope;

    public ObjectResultTool(McpServerTool inner) : base(inner)
    {
        descriptor = JsonSerializer.Deserialize<Tool>(JsonSerializer.Serialize(inner.ProtocolTool, McpJson.Serializer), McpJson.Serializer)!;
        if (descriptor.OutputSchema is not { } schema) return;
        envelope = schema.ValueKind != JsonValueKind.Object ||
            !schema.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String || type.GetString() != "object";
        if (!envelope) return;
        // Older SDK wire output already put arrays, scalars and untyped results under result.
        // Publish that same contract even when a client negotiates natural output schemas.
        var valueSchema = schema.ValueKind == JsonValueKind.True ? JsonSerializer.Deserialize<JsonElement>("{}") : schema;
        descriptor.OutputSchema = JsonSerializer.SerializeToElement(new {
            type = "object", properties = new { result = valueSchema }, required = new[] { "result" }
        });
    }

    public override Tool ProtocolTool => descriptor;

    public override async ValueTask<CallToolResult> InvokeAsync(RequestContext<CallToolRequestParams> request, CancellationToken cancellationToken = default)
    {
        var result = await base.InvokeAsync(request, cancellationToken);
        // The SDK already wraps on legacy transports. Wrap natural results exactly once.
        if (envelope && result.IsError != true &&
            string.CompareOrdinal(request.Server.NegotiatedProtocolVersion, "2026-07-28") >= 0)
        {
            result.StructuredContent = JsonSerializer.SerializeToElement(new { result = result.StructuredContent }, McpJson.Serializer);
        }
        if (result.IsError != true)
        {
            result.Content = [new TextContentBlock { Text = WidgetText.Summarize(descriptor.Name, result.StructuredContent) }];
        }
        return result;
    }
}
