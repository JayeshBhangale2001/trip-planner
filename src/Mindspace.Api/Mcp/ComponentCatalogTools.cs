using System.ComponentModel;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class ComponentCatalogTools
{
    public static readonly object[] Catalog =
    [
        Entry("Card", "group", "Groups children. No event handlers."),
        Entry("Heading", "heading", "Level is 1, 2, or 3. Text is the accessible name.", Prop("level", "text", false)),
        Entry("Text", "text", "Plain text or a formula expression. Expressions do not run JavaScript."),
        Entry("Badge", "status", "Tone is neutral, good, warn, or bad.", Prop("tone", "text", false)),
        Entry("Button", "button", "The action id is stored. Rendering the button does not run it.", Prop("action", "action", true), Prop("label", "text", false)),
        Entry("Image", "img", "src must be an https or vault path. javascript: URLs are dropped.", Prop("src", "url", true), Prop("alt", "text", true)),
        Entry("Stack", "group", "Vertical layout of children."),
        Entry("Columns", "group", "Horizontal layout of children. It wraps on a narrow screen."),
        Entry("Value", "text", "Reads one declared page property. It does not write.", Prop("property", "property", true)),
        Entry("Divider", "separator", "Visual separator with no text."),
        Entry("Link", "link", "href must be https or a vault path.", Prop("href", "url", true), Prop("label", "text", false))
    ];

    [McpServerTool(Name = "inspect_component_catalog", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List the built-in component tags, roles, and prop schemas. Reusable files support the declarative JSX subset. Arbitrary React JavaScript is a later runtime. Rendering a button does not run its action. This catalog does not read or write a vault.")]
    public object Inspect() => new { customJsx = false, capabilityBridge = "closed", tags = Catalog, library = new { runtime="declarative-react-1", declarativeAuthoring=true, fullReactJavaScript=false, definitions=".component.json",instances=".component-instance.json", starters=new[]{"metric","notice","action"}, tools=new[]{"list_component_library","read_component_file","write_component_file"}, example=DataEngine.Run("componentStarter",new{id="replace-with-unique-id",name="My card",starter="metric"}) } };

    private static object Entry(string tag, string role, string notes, params object[] props) => new { tag, role, notes, props };
    private static object Prop(string name, string kind, bool required) => new { name, kind, required };
}
