using System.ComponentModel;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;
public sealed record AppFileOptionsResult(long AppRevision,JsonElement Result);
public sealed record AppFileUpload(string Path,long Revision,long Size,string ContentType,bool Replayed);
public sealed class AppFileService(VaultService vaults,AppCompositionService apps)
{
    private static JsonElement Run(string op,object input){try{return DataEngine.Run(op,input);}catch(McpException e){throw new VaultException(e.Message);}}
    private async Task<(long Revision,string Source,Dictionary<string,string> Files)> Context(string? vault,string? appPath,CancellationToken ct)
    {
        var root=await apps.AppFile(vault,appPath,ct);var app=Run("appCompositionParse",new{source=root.Text});
        return(root.Revision,root.Text!,await apps.Sources(app,vault,ct));
    }
    private async Task<object[]> Assets(string? vault,CancellationToken ct)
    {
        var entries=(await vaults.TreeAsync(vault,ct)).Where(f=>f.Kind=="file").ToArray();
        if(entries.Length>10000)throw new VaultException("File selection supports up to 10,000 vault files.");
        return entries.Select(f=>(object)new{path=f.Path,size=f.Size,contentType=f.ContentType,revision=f.Revision}).ToArray();
    }
    public async Task<AppFileOptionsResult> Options(string action,string property,string search="",int page=0,string? vault=null,string? appPath=null,CancellationToken ct=default)
    {
        var context=await Context(vault,appPath,ct);var assets=await Assets(vault,ct);
        return new(context.Revision,Run("appFileOptions",new{source=context.Source,files=context.Files,assets,action,property,search,page}));
    }
    public async Task<AppFileUpload> Upload(string action,string property,long appRevision,string name,string base64,string? vault=null,string? appPath=null,CancellationToken ct=default)
    {
        await vaults.RequireWriterAsync(vault,ct);
        if(string.IsNullOrWhiteSpace(name)||name.Length>120||name.Contains('/')||name.Contains('\\')||name.Any(char.IsControl))throw new VaultException("Use a file name up to 120 characters without path separators.");
        if(base64 is null||base64.Length>VaultService.MaxBinaryBytes*4L/3+8)throw new VaultException("Files are limited to 4 MB.");
        byte[] bytes;try{bytes=Convert.FromBase64String(base64);}catch(FormatException){throw new VaultException("Invalid base64 file.");}
        if(bytes.Length>VaultService.MaxBinaryBytes)throw new VaultException("Files are limited to 4 MB.");
        var context=await Context(vault,appPath,ct);if(context.Revision!=appRevision)throw new VaultConflictException(appPath??"Mindspace.app.json",context.Revision,context.Source);
        var rule=Run("appFileRule",new{source=context.Source,files=context.Files,action,property});
        var clean=Regex.Replace(name.Normalize(NormalizationForm.FormC),@"[^\p{L}\p{N}._ -]","_").Trim(' ','.');
        if(clean.Length==0)clean="file.bin";if(!clean.Contains('.'))clean+=".bin";
        var hash=Convert.ToHexStringLower(SHA256.HashData(bytes));var path=rule.GetProperty("folder").GetString()+"/"+hash+"-"+clean;
        if(!Run("appFileCheck",new{rule,file=new{path,size=bytes.Length}}).GetBoolean())throw new VaultException("File is outside the configured folder/type/size limits.");
        if(VaultService.IsTextPath(path)){try{var strict=new UTF8Encoding(false,true);strict.GetString(bytes);}catch(DecoderFallbackException){throw new VaultException("Text files must contain valid UTF-8.");}if(bytes.Length>VaultService.MaxTextBytes)throw new VaultException("Text files are limited to 1.5 MB.");}
        var entries=await vaults.TreeAsync(vault,ct);
        async Task<AppFileUpload> Existing(){var file=await vaults.ReadAsync(vault,path,ct);var stored=file.Bytes??Encoding.UTF8.GetBytes(file.Text??"");if(!stored.AsSpan().SequenceEqual(bytes))throw new VaultConflictException(path,file.Revision,file.Text);return new(file.Path,file.Revision,file.Size,file.ContentType??VaultService.ContentType(path),true);}
        if(entries.Any(f=>f.Path==path&&f.Kind=="file"))return await Existing();
        if(entries.Count(f=>f.Kind=="file")>=10000)throw new VaultException("File selection supports up to 10,000 vault files.");
        try{var file=await vaults.WriteBytesAsync(vault,path,bytes,null,0,ct);return new(file.Path,file.Revision,file.Size,file.ContentType??VaultService.ContentType(path),false);}
        catch(VaultConflictException){return await Existing();}
    }
}
[McpServerToolType]
public sealed class AppFileTools(AppFileService files)
{
    [McpServerTool(Name="get_app_file_options",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Search/page existing vault files eligible for a version-2 save-record files field. Its field config declares folder, optional extensions/maxBytes and maxItems. Returns native paths, sizes, file revisions, selection rules and app revision. Search is a case-insensitive filename/path substring up to 200 characters; page is zero-based 0–9999. No file bytes are loaded and nothing is written; vault read permissions apply.")]
    public Task<AppFileOptionsResult> Options(string action,string property,string search="",int page=0,string? vault=null,string? app_path=null,CancellationToken cancellationToken=default)=>files.Options(action,property,search,page,vault,app_path,cancellationToken);
    [McpServerTool(Name="upload_app_file",ReadOnly=false,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Explicitly upload one file for a configured v2 app files field. Supply action/property, current app_revision, original file name and base64 bytes. Writer permissions and folder/extension/size rules apply (at most 4 MB; UTF-8 text at most 1.5 MB). The server derives a content-hash path; retries with the same bytes/name reuse that file without overwriting. This writes the file immediately but does not change a record. Attach the returned native path through prepare_app_record_action and submit_vault_command. Cancel/undo of the record does not delete uploads; explicit native file cleanup is separate.")]
    public Task<AppFileUpload> Upload(string action,string property,long app_revision,string name,string base64,string? vault=null,string? app_path=null,CancellationToken cancellationToken=default)=>files.Upload(action,property,app_revision,name,base64,vault,app_path,cancellationToken);
}
