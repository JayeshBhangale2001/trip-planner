using System.Text.Json;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol;

namespace Mindspace.Api.Mcp;

public sealed record ComponentFileResult(string Path, long Revision, string Source);
public sealed class ComponentLibraryService(VaultService vaults)
{
    private static bool Definition(string path) => path.EndsWith(".component.json", StringComparison.OrdinalIgnoreCase);
    private static void CheckPath(string path) {
        if (string.IsNullOrEmpty(path) || !(Definition(path) || path.EndsWith(".component-instance.json", StringComparison.OrdinalIgnoreCase)))
            throw new VaultException("Choose a .component.json or .component-instance.json path.");
    }
    private static JsonElement Run(string op, object payload) {
        try { return DataEngine.Run(op,payload); } catch (McpException e) { throw new VaultException(e.Message); }
    }
    public async Task<JsonElement> List(string? vault = null, CancellationToken ct = default)
    {
        var paths = (await vaults.TreeAsync(vault,ct)).Where(f=>f.Kind=="file" && Definition(f.Path)).ToList();
        if(paths.Count>100 || paths.Sum(f=>f.Size)>4_000_000) throw new VaultException("Component library exceeds 100 definitions or 4 MB.");
        var files = new Dictionary<string,string>();
        foreach(var path in paths) files[path.Path]=(await vaults.ReadAsync(vault,path.Path,ct)).Text??"";
        return Run("componentRegistry",new{files});
    }
    public async Task<ComponentFileResult> Read(string path,string? vault=null,CancellationToken ct=default) {
        CheckPath(path); var f=await vaults.ReadAsync(vault,path,ct); Run("componentFileValidate",new{source=f.Text??""});
        return new(f.Path,f.Revision,f.Text??"");
    }
    public async Task<object> Action(string path,string actionId,long expectedRevision,string key,string inputsJson,long? targetRevision,string? vault,CancellationToken ct) {
        try { return await new DocumentTools(vaults).Run(path,actionId,expectedRevision,key,inputsJson,targetRevision,false,null,vault,ct); }
        catch(McpException e) { throw new VaultException(e.Message); }
    }
    public async Task<ComponentFileResult> Write(string path,string source,long? expectedRevision=null,string? vault=null,CancellationToken ct=default)
    {
        CheckPath(path);
        var incoming=Run("componentFileValidate",new{source});
        var isDefinition=incoming.GetProperty("kind").GetString()=="mindspace-component";
        if(isDefinition!=Definition(path)) throw new VaultException("The component kind does not match its file extension.");
        if(expectedRevision is not null) {
            var old=await vaults.ReadAsync(vault,path,ct);
            if(old.Revision!=expectedRevision) throw new VaultConflictException(old.Path,old.Revision,old.Text);
            var current=Run("componentFileValidate",new{source=old.Text??""});
            if(current.GetProperty("kind").GetString()!=incoming.GetProperty("kind").GetString() || current.GetProperty("id").GetString()!=incoming.GetProperty("id").GetString()) throw new VaultException("A component file keeps its identity and kind. Create a new file for a copy.");
            if(isDefinition) incoming=Run("componentPublish",new{current,draft=incoming});
        } else if(isDefinition && (incoming.GetProperty("version").GetInt32()!=1 || incoming.GetProperty("previous").GetArrayLength()!=0)) throw new VaultException("New definitions start at version 1 without history.");
        var registry=await List(vault,ct);
        if(isDefinition) {
            var id=incoming.GetProperty("id").GetString()!;
            if(registry.GetProperty("definitions").TryGetProperty(id,out var existing) && existing.GetProperty("path").GetString()!=VaultService.Normalize(path)) throw new VaultException("That component identity already exists. Create a new identity for a copy.");
        } else if(!incoming.GetProperty("disabled").GetBoolean()) {
            var id=incoming.GetProperty("definition").GetString()!;
            if(!registry.GetProperty("definitions").TryGetProperty(id,out var found)) throw new VaultException("The definition is missing or has a duplicate identity.");
            JsonElement context=JsonSerializer.SerializeToElement(new{});
            if(incoming.TryGetProperty("context",out var contextPath)) {
                var page=await vaults.ReadAsync(vault,contextPath.GetString()!,ct);
                var document=Run("documentValidate",new{source=page.Text});
                var bindings=document.GetProperty("bindings").EnumerateObject().Select(p=>p.Value.GetString()!).Distinct().ToList();
                if(bindings.Count>50) throw new VaultException("Page context exceeds 50 database bindings.");
                var databases=new Dictionary<string,string>(); long size=0;
                foreach(var binding in bindings) {var db=await vaults.ReadAsync(vault,binding,ct);size+=db.Size;if(size>4_000_000)throw new VaultException("Page context exceeds 4 MB.");databases[binding]=db.Text??"";}
                context=Run("componentContext",new{source=page.Text,databases});
            }
            Run("componentInstanceValidate",new{definition=found.GetProperty("definition"),instance=incoming,context});
        }
        var saved=await vaults.WriteTextAsync(vault,path,incoming.GetRawText(),null,expectedRevision,expectedRevision is null,ct);
        return new(saved.Path,saved.Revision,saved.Text??"");
    }
}
