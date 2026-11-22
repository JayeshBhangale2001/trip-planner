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
    [Description("List the built-in component tags, roles, and prop schemas. Custom JSX is not accepted. Rendering a button does not run its action. This catalog does not read or write a vault.")]
    public object Inspect() => new { customJsx = false, capabilityBridge = "closed", tags = Catalog };

    private static object Entry(string tag, string role, string notes, params object[] props) => new { tag, role, notes, props };
    private static object Prop(string name, string kind, bool required) => new { name, kind, required };
}
