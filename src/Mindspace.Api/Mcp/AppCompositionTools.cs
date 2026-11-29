using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;
public sealed record AppCompositionSource(string Path,long Revision,string Source);
public sealed record AppCompositionQuery(string Path,long AppRevision,long DataRevision,JsonElement Result);
public sealed class AppCompositionService(VaultService vaults)
{
 private static JsonElement Run(string op,object value){try{return DataEngine.Run(op,value);}catch(McpException e){throw new VaultException(e.Message);}}
 private static bool UsesLibrary(JsonElement app){
  bool Node(JsonElement n){if(n.GetProperty("component").GetString()!.StartsWith("library:",StringComparison.Ordinal))return true;if(n.TryGetProperty("slots",out var slots))foreach(var slot in slots.EnumerateObject())foreach(var child in slot.Value.EnumerateArray())if(Node(child))return true;return false;}
  return app.GetProperty("variants").EnumerateObject().Any(v=>v.Value.GetProperty("base").GetString()!.StartsWith("library:",StringComparison.Ordinal))||app.GetProperty("screens").EnumerateArray().Any(s=>Node(s.GetProperty("root")));
 }
 internal async Task<Dictionary<string,string>> Sources(JsonElement app,string? vault,CancellationToken ct){var paths=app.GetProperty("queries").EnumerateObject().Select(p=>p.Value.GetProperty("path").GetString()!).Distinct().ToList();var library=UsesLibrary(app);var definitions=(library ? await vaults.TreeAsync(vault,ct) : Array.Empty<VaultFileInfo>()).Where(f=>f.Kind=="file"&&f.Path.EndsWith(".component.json",StringComparison.OrdinalIgnoreCase)).ToList();if(definitions.Count>100)throw new VaultException("Component library exceeds 100 definitions.");paths.AddRange(definitions.Select(f=>f.Path));var files=new Dictionary<string,string>();long bytes=0;foreach(var path in paths.Distinct()){var f=await vaults.ReadAsync(vault,path,ct);bytes+=System.Text.Encoding.UTF8.GetByteCount(f.Text??"");if(bytes>4_000_000)throw new VaultException("App data and library sources exceed 4 MB.");files[path]=f.Text??"";}return files;}
 public async Task<AppCompositionSource> Read(string? vault=null,CancellationToken ct=default){var f=await vaults.ReadAsync(vault,"Mindspace.app.json",ct);var app=Run("appCompositionParse",new{source=f.Text});var files=await Sources(app,vault,ct);Run("appCompositionValidate",new{source=f.Text,files});return new(f.Path,f.Revision,f.Text??"");}
 public async Task<AppCompositionQuery> Query(string query,string stateJson="{}",string? recordId=null,string? vault=null,CancellationToken ct=default) {
  if(string.IsNullOrWhiteSpace(query))throw new VaultException("Choose a declared app query.");
  var root=await vaults.ReadAsync(vault,"Mindspace.app.json",ct);var app=Run("appCompositionParse",new{source=root.Text});
  if(!app.GetProperty("queries").TryGetProperty(query,out var definition))throw new VaultException("Unknown app query.");
  var files=await Sources(app,vault,ct);var path=definition.GetProperty("path").GetString()!;var data=await vaults.ReadAsync(vault,path,ct);files[path]=data.Text??"";
  if(files.Sum(f=>System.Text.Encoding.UTF8.GetByteCount(f.Value))>4_000_000)throw new VaultException("App data and library sources exceed 4 MB.");
  JsonElement state;try{state=JsonSerializer.Deserialize<JsonElement>(stateJson);}catch(JsonException){throw new VaultException("State must be a JSON object.");}
  var result=Run("appCompositionQuery",new{source=root.Text,files,query,state,recordId});return new(path,root.Revision,data.Revision,result);
 }
 public async Task<AppCompositionQuery> RelationOptions(string actionId,string property,string stateJson="{}",string search="",int page=0,string? vault=null,CancellationToken ct=default) {
  if(string.IsNullOrWhiteSpace(actionId)||string.IsNullOrWhiteSpace(property))throw new VaultException("Choose a configured relation field.");
  var root=await vaults.ReadAsync(vault,"Mindspace.app.json",ct);var app=Run("appCompositionParse",new{source=root.Text});
  if(!app.GetProperty("actions").TryGetProperty(actionId,out var action)||action.GetProperty("kind").GetString()!="save-record")throw new VaultException("Choose a save-record action.");
  var field=action.GetProperty("fields").EnumerateArray().FirstOrDefault(f=>f.GetProperty("property").GetString()==property);
  if(field.ValueKind!=JsonValueKind.Object || !field.TryGetProperty("query",out var query))throw new VaultException("Choose a configured relation field.");
  var path=app.GetProperty("queries").GetProperty(query.GetString()!).GetProperty("path").GetString()!;
  var files=await Sources(app,vault,ct);var data=await vaults.ReadAsync(vault,path,ct);files[path]=data.Text??"";
  if(files.Sum(f=>System.Text.Encoding.UTF8.GetByteCount(f.Value))>4_000_000)throw new VaultException("App data and library sources exceed 4 MB.");
  JsonElement state;try{state=JsonSerializer.Deserialize<JsonElement>(stateJson);}catch(JsonException){throw new VaultException("State must be a JSON object.");}
  var result=Run("appRelationOptions",new{source=root.Text,files,state,action=actionId,property,search,page});return new(path,root.Revision,data.Revision,result);
 }
 public async Task<CommandOperation> PrepareRecord(JsonElement change,long appRevision,long dataRevision,string? vault=null,CancellationToken ct=default){
  var root=await vaults.ReadAsync(vault,"Mindspace.app.json",ct);if(root.Revision!=appRevision)throw new VaultConflictException(root.Path,root.Revision,root.Text);
  var app=Run("appCompositionParse",new{source=root.Text});if(change.ValueKind!=JsonValueKind.Object||!change.TryGetProperty("action",out var id)||id.ValueKind!=JsonValueKind.String||!app.GetProperty("actions").TryGetProperty(id.GetString()!,out var action)||!action.TryGetProperty("query",out var query))throw new VaultException("Choose a declared record action.");
  var path=app.GetProperty("queries").GetProperty(query.GetString()!).GetProperty("path").GetString()!;var data=await vaults.ReadAsync(vault,path,ct);if(data.Revision!=dataRevision)throw new VaultConflictException(path,data.Revision,data.Text);var files=await Sources(app,vault,ct);var selected=new HashSet<string>();
  if(action.TryGetProperty("fields",out var fields) && change.TryGetProperty("values",out var values) && values.ValueKind==JsonValueKind.Object)foreach(var field in fields.EnumerateArray())if(field.TryGetProperty("folder",out _) && values.TryGetProperty(field.GetProperty("property").GetString()!,out var paths) && paths.ValueKind==JsonValueKind.Array)foreach(var item in paths.EnumerateArray())if(item.ValueKind==JsonValueKind.String)selected.Add(item.GetString()!);
  var assets=selected.Count==0?Array.Empty<object>():(await vaults.TreeAsync(vault,ct)).Where(f=>f.Kind=="file" && selected.Contains(f.Path)).Select(f=>(object)new{path=f.Path,size=f.Size,contentType=f.ContentType,revision=f.Revision}).ToArray();
  var op=Run("appRecordPrepare",new{source=root.Text,files,assets,revision=data.Revision,change,now=DateTimeOffset.UtcNow.ToString("O")});return op.Deserialize<CommandOperation>(McpJson.Serializer)!;
 }
 public async Task<CommandOperation> Prepare(string source,long expectedRevision,string? vault=null,CancellationToken ct=default){var f=await vaults.ReadAsync(vault,"Mindspace.app.json",ct);if(f.Revision!=expectedRevision)throw new VaultConflictException(f.Path,f.Revision,f.Text);var app=Run("appCompositionParse",new{source});var files=await Sources(app,vault,ct);var validated=Run("appCompositionValidate",new{source,files});return new("update",f.Path,validated.GetRawText(),f.Revision);}
}
[McpServerToolType]
public sealed class AppCompositionTools(AppCompositionService apps)
{
 [McpServerTool(Name="get_app_component_catalog",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Discover the generic app composition component registry: typed defaults, named slots and recordLayout contracts for native forms/lists/tables/details (columns, sections and property slots). Put recordLayout on the node or variant, outside props. Forms must include every action field exactly once; views can choose a native property subset. Version-2 app documents use variants, per-instance properties/bindings and optional local declarative JSX. Library definitions use library:stable-id; full JavaScript/hooks/imports are not enabled.")]
 public JsonElement Catalog()=>DataEngine.Run("appCompositionCatalog",new{});
 [McpServerTool(Name="get_app_composition_starter",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Get an empty app template: template=hub (default) or expenses. Both use shared components and native databases. No writes. Install returned files with create-only submit_vault_command operations; existing app/data paths must not be overwritten. This does not convert a v1 fitness app.")]
 public JsonElement Starter(string template="hub")=>DataEngine.Run("appCompositionStarter",new{template});
 [McpServerTool(Name="get_app_relation_options",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Search/page the eligible native records for a save-record relation field. action and property identify its declared query, which must target the native relation database. state_json supplies typed app filter state, search is a case-insensitive title substring (up to 200 characters), page is zero-based (0–9999). Returns bounded options with native IDs/readable titles, count, effective paging, required/maxItems, and app/target revisions. No writes or persisted state. prepare_app_record_action revalidates selected IDs and query scope before returning the normal source-revision-checked command. Relations are native ID arrays, not foreign-key locks or cascading writes.")]
 public Task<AppCompositionQuery> Relations(string action,string property,string state_json="{}",string search="",int page=0,string? vault=null,CancellationToken cancellationToken=default)=>apps.RelationOptions(action,property,state_json,search,page,vault,cancellationToken);
 [McpServerTool(Name="query_app_records",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Query a declared version-2 app data source using the same filters, calculated values, sorting and pagination as the UI. state_json contains declared typed state overrides; set the query's pageState to a zero-based page index (0–9999). Results include full matching count/sum and bounded rows, effective page/pageCount/offset/limit, plus app/data revisions. Out-of-range pages clamp; filters should reset their pageState to zero. Optional record_id projects only that matching record regardless of the displayed page, preserving query scope. No writes or app state persistence; current vault permissions apply. These are live bounded file queries, not indexed or snapshot-isolated history.")]
 public Task<AppCompositionQuery> Query(string query,string state_json="{}",string? record_id=null,string? vault=null,CancellationToken cancellationToken=default)=>apps.Query(query,state_json,record_id,vault,cancellationToken);
 [McpServerTool(Name="prepare_app_record_action",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Validate an explicit v2-app record action and prepare one revision-checked native database operation without writing. change_json is {action,id,mode:'create'|'update'|'delete',values:{propertyId:value},state:{stateId:value}}. app_revision and data_revision must be current. Only action-declared editable fields are accepted; query scope, required fields, numeric bounds, dates and options are validated. Submit the exact operation through submit_vault_command with a stable key, retry that payload/key and undo through undo_vault_command. Relation fields accept unique ID arrays within their declared target query and maxItems. Configured files fields accept native vault path arrays within folder/extension/size limits; get_app_file_options and upload_app_file expose selection/upload. Text properties with contentFormat=markdown accept exact Markdown strings up to 10,000 characters; formatting-only required values are rejected. query_app_records returns the format metadata and original strings. Visual editors cover basic Markdown; advanced syntax remains in Source. Computed fields are not writable.")]
 public Task<CommandOperation> Record(string change_json,long app_revision,long data_revision,string? vault=null,CancellationToken cancellationToken=default)=>apps.PrepareRecord(JsonSerializer.Deserialize<JsonElement>(change_json),app_revision,data_revision,vault,cancellationToken);
 [McpServerTool(Name="read_app_composition",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Read/validate the approved vault's version-2 Mindspace.app.json and current revision, including component inheritance, structured state/query bindings, library dependencies and JSX. Use read_file for recovery of malformed files or v1 fitness recipes.")]
 public Task<AppCompositionSource> Read(string? vault=null,CancellationToken cancellationToken=default)=>apps.Read(vault,cancellationToken);
 [McpServerTool(Name="prepare_app_composition",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Validate edited version-2 app source and prepare a revision-checked publication operation without writing. Use the current expected_revision from read_app_composition. Submit the exact returned operation through submit_vault_command with a stable key; retry that same payload/key; undo through undo_vault_command. recordLayout on native record nodes/variants configures 1-3 columns, named sections and native property slots with optional label/help/span. Forms include every declared action field exactly once; table fields and recordLayout are mutually exclusive. Layouts do not change action validation, stored values or permissions. Rendering and validation never execute actions.")]
 public Task<CommandOperation> Prepare(string source,long expected_revision,string? vault=null,CancellationToken cancellationToken=default)=>apps.Prepare(source,expected_revision,vault,cancellationToken);
}
