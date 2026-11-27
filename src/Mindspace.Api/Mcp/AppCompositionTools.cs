using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;
public sealed record AppCompositionSource(string Path,long Revision,string Source);
public sealed class AppCompositionService(VaultService vaults)
{
 private static JsonElement Run(string op,object value){try{return DataEngine.Run(op,value);}catch(McpException e){throw new VaultException(e.Message);}}
 private static bool UsesLibrary(JsonElement app){
  bool Node(JsonElement n){if(n.GetProperty("component").GetString()!.StartsWith("library:",StringComparison.Ordinal))return true;if(n.TryGetProperty("slots",out var slots))foreach(var slot in slots.EnumerateObject())foreach(var child in slot.Value.EnumerateArray())if(Node(child))return true;return false;}
  return app.GetProperty("variants").EnumerateObject().Any(v=>v.Value.GetProperty("base").GetString()!.StartsWith("library:",StringComparison.Ordinal))||app.GetProperty("screens").EnumerateArray().Any(s=>Node(s.GetProperty("root")));
 }
 private async Task<Dictionary<string,string>> Sources(JsonElement app,string? vault,CancellationToken ct){var paths=app.GetProperty("queries").EnumerateObject().Select(p=>p.Value.GetProperty("path").GetString()!).Distinct().ToList();var library=UsesLibrary(app);var definitions=(library ? await vaults.TreeAsync(vault,ct) : Array.Empty<VaultFileInfo>()).Where(f=>f.Kind=="file"&&f.Path.EndsWith(".component.json",StringComparison.OrdinalIgnoreCase)).ToList();if(definitions.Count>100)throw new VaultException("Component library exceeds 100 definitions.");paths.AddRange(definitions.Select(f=>f.Path));var files=new Dictionary<string,string>();long bytes=0;foreach(var path in paths.Distinct()){var f=await vaults.ReadAsync(vault,path,ct);bytes+=System.Text.Encoding.UTF8.GetByteCount(f.Text??"");if(bytes>4_000_000)throw new VaultException("App data and library sources exceed 4 MB.");files[path]=f.Text??"";}return files;}
 public async Task<AppCompositionSource> Read(string? vault=null,CancellationToken ct=default){var f=await vaults.ReadAsync(vault,"Mindspace.app.json",ct);var app=Run("appCompositionParse",new{source=f.Text});var files=await Sources(app,vault,ct);Run("appCompositionValidate",new{source=f.Text,files});return new(f.Path,f.Revision,f.Text??"");}
 public async Task<CommandOperation> Prepare(string source,long expectedRevision,string? vault=null,CancellationToken ct=default){var f=await vaults.ReadAsync(vault,"Mindspace.app.json",ct);if(f.Revision!=expectedRevision)throw new VaultConflictException(f.Path,f.Revision,f.Text);var app=Run("appCompositionParse",new{source});var files=await Sources(app,vault,ct);var validated=Run("appCompositionValidate",new{source,files});return new("update",f.Path,validated.GetRawText(),f.Revision);}
}
[McpServerToolType]
public sealed class AppCompositionTools(AppCompositionService apps)
{
 [McpServerTool(Name="get_app_component_catalog",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Discover the generic app composition component registry: typed defaults and named slots. Version-2 app documents use variants, per-instance properties/bindings and optional local declarative JSX. Library definitions use library:stable-id; full JavaScript/hooks/imports are not enabled.")]
 public JsonElement Catalog()=>DataEngine.Run("appCompositionCatalog",new{});
 [McpServerTool(Name="get_app_composition_starter",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Get a domain-independent Personal hub composition and an empty native records database. No writes. Install returned files with create-only submit_vault_command operations; existing app/data paths must not be overwritten. This does not convert a v1 fitness app.")]
 public JsonElement Starter()=>DataEngine.Run("appCompositionStarter",new{});
 [McpServerTool(Name="read_app_composition",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Read/validate the approved vault's version-2 Mindspace.app.json and current revision, including component inheritance, structured state/query bindings, library dependencies and JSX. Use read_file for recovery of malformed files or v1 fitness recipes.")]
 public Task<AppCompositionSource> Read(string? vault=null,CancellationToken cancellationToken=default)=>apps.Read(vault,cancellationToken);
 [McpServerTool(Name="prepare_app_composition",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Validate edited version-2 app source and prepare a revision-checked publication operation without writing. Use the current expected_revision from read_app_composition. Submit the exact returned operation through submit_vault_command with a stable key; retry that same payload/key; undo through undo_vault_command. Rendering and validation never execute actions.")]
 public Task<CommandOperation> Prepare(string source,long expected_revision,string? vault=null,CancellationToken cancellationToken=default)=>apps.Prepare(source,expected_revision,vault,cancellationToken);
}
