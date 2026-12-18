using System.ComponentModel;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class ComponentCatalogTools
{
    public static System.Text.Json.JsonElement Catalog => DataEngine.Run("componentCatalog", new { });

    [McpServerTool(Name = "inspect_component_catalog", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List the built-in component tags, roles, and prop schemas. Reusable files support the declarative JSX subset. Arbitrary React JavaScript is a later runtime. Rendering a button does not run its action. This catalog does not read or write a vault.")]
    public object Inspect() => new { customJsx = false, capabilityBridge = "closed", tags = Catalog, library = new { runtime="declarative-react-1", declarativeAuthoring=true, fullReactJavaScript=false, definitions=".component.json",instances=".component-instance.json", starters=new[]{"metric","notice","action"}, tools=new[]{"list_component_library","read_component_file","write_component_file","prepare_component_template_edit"}, example=DataEngine.Run("componentStarter",new{id="replace-with-unique-id",name="My card",starter="metric"}) } };

    [McpServerTool(Name = "prepare_component_template_edit", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Prepare a local JSX property edit using the same catalogue and source-range editor as the component studio. element is the zero-based opening-tag order; property must belong to that tag. value null removes an attribute; string values and choices are validated. Returns source without saving or executing actions. Read the component first and publish the resulting definition using write_component_file with its expected revision. Fix invalid JSX source before using this visual edit.")]
    public System.Text.Json.JsonElement PrepareEdit(string source, int element, string property, string? value = null) =>
        DataEngine.Run("componentTemplateEdit", new { source, element, property, value });
}
