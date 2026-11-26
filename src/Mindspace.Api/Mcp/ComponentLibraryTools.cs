using System.ComponentModel;
using System.Text.Json;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;
[McpServerToolType]
public sealed class ComponentLibraryTools(ComponentLibraryService library)
{
    [McpServerTool(Name="list_component_library",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("List this vault's reusable React component definitions, version history and validation errors. Definitions use .component.json; instances use .component-instance.json. Identity-based references survive definition moves. Duplicate identities are unavailable, never selected arbitrarily. Runtime is the declarative JSX subset; arbitrary JavaScript/hooks/imports are not yet supported. Bounded to 100 definitions / 4 MB.")]
    public Task<JsonElement> List(string? vault=null,CancellationToken cancellationToken=default)=>library.List(vault,cancellationToken);
    [McpServerTool(Name="read_component_file",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Read a validated component definition or instance plus its file revision. Definitions have schemaVersion=1, kind=mindspace-component, id/name/runtime=declarative-react-1/version/source/properties/fallback/disabled/previous. Instances have kind=mindspace-component-instance, id/definition/props/bindings/disabled, optional context native-page path and componentVersion pin.")]
    public Task<ComponentFileResult> Read(string path,string? vault=null,CancellationToken cancellationToken=default)=>library.Read(path,vault,cancellationToken);
    [McpServerTool(Name="write_component_file",Destructive=true,UseStructuredContent=true)]
    [Description("Create or update a reusable component definition/instance with shared UI validation. Pass component_json and expected_revision for updates; omit revision only for create-only writes. Definition updates preserve identity and automatically publish the next version, retaining five previous sources/property schemas. Properties are typed text/number/checkbox defaults; instance bindings map prop names to properties of its explicitly chosen .mindpage.json context. Actions run only on clicks via existing native-page actions, never when rendered. Embed instances as ![[path.component-instance.json]], native component blocks with instancePath, or ordinary canvas file nodes. Delete/move/trash use existing file/command tools.")]
    public Task<ComponentFileResult> Write(string path,string component_json,long? expected_revision=null,string? vault=null,CancellationToken cancellationToken=default)=>library.Write(path,component_json,expected_revision,vault,cancellationToken);
}
