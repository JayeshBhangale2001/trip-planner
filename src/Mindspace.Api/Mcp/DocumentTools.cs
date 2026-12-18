using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class DocumentTools(VaultService vaults)
{
    [McpServerTool(Name = "get_document_capabilities", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Discover connected-document schemas, blocks, actions and components. Files end in .mindpage.json. Existing formats remain supported. HTML uses data-ms-property, data-ms-input and data-ms-action. Components use restricted JSX; arbitrary JavaScript is not executed.")]
    public object Capabilities() => new { version = 1, promotion = new{sourceLimit=200000,sourcePreserved=true,createOnly=true,tools=new[]{"preview_markdown_promotion","promote_markdown_page","read_document_original_source","export_document_bundle"},unsupported="HTML/diagrams remain recoverable source; portable outputs include a manifest and native JSON."}, inlineNodes = new[]{"inlineFormula: attrs.id/expression", "inlineButton: attrs.id/action/label"}, formulaTools = new[]{"inspect_formula","inspect_document_dependencies","inspect_database_dependencies"}, formulaClock="Native calculations refresh on UTC minute boundaries without writes; static inspection flags dynamic references.", extension = ".mindpage.json", blocks = new[] { "paragraph", "heading", "bullet", "task", "toggle", "callout", "divider", "image", "link", "database", "formula", "control", "button", "form", "html", "component", "map", "chart", "columns" }, operations = new[] { "set-property", "append-block", "update-block", "trash-block", "restore-block", "create-row", "update-row", "trash-row", "restore-row" }, controlRules = new[]{"required","min","max","step","minDate","maxDate","visibleWhen","disabledWhen","validate","validationMessage","recordLabel"},viewBindings="Database/map/chart block filter formulas reference page controls and Row.column-ID; viewId selects a saved source view.", controls = new[] { "text", "number", "checkbox", "date", "select", "multi-select", "range", "record", "records" }, componentTags = new[] { "Card", "Heading", "Text", "Badge", "Button", "Image", "Stack", "Columns", "Value", "Divider", "Link", "CardHeader", "CardTitle", "CardDescription", "CardContent", "Alert", "Skeleton", "List", "ListItem", "Table", "TableRow", "TableCell", "TableHeaderCell" }, limits = new { blocks = 2000, operations = 100, receipts = 100 }, actionTarget = "One document or one explicitly bound database per atomic action. Revision checks required.", layout = "view.layout supports widths (100–600), wrap, density, rowHeights (32–1200), pinned and order; use update_database_item." };

    [McpServerTool(Name = "read_document", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read a native connected page with properties, nested blocks, bindings, actions, versioned components, recoverable trash and calculated values. Returns the file revision.")]
    public async Task<object> Read(string path, string? vault = null, CancellationToken cancellationToken = default) { var f = await vaults.ReadAsync(vault, Path(path), cancellationToken); var d = DataEngine.Run("documentValidate", new { source = f.Text ?? "" }); return new { f.Path, f.Revision, document = d, calculations = DataEngine.Run("documentEvaluate", new { source = f.Text ?? "", databases = await Bindings(d, vault, cancellationToken) }) }; }

    [McpServerTool(Name = "create_document", Destructive = false, UseStructuredContent = true)]
    [Description("Create an empty native React document. Never overwrites a file. Configure properties/blocks/bindings/actions/components with write_document or edit_document_blocks.")]
    public Task<object> Create(string path, string title, string? vault = null, CancellationToken cancellationToken = default) => Write(path, JsonSerializer.Serialize(new { version = 1, kind = "mindspace-document", id = Guid.NewGuid().ToString(), title, properties = new { }, blocks = Array.Empty<object>(), bindings = new { }, actions = Array.Empty<object>(), components = Array.Empty<object>() }), null, vault, cancellationToken);

    [McpServerTool(Name = "write_document", Destructive = true, UseStructuredContent = true)]
    [Description("Create/replace a connected document after shared validation. document_json includes version=1, kind=mindspace-document, id, title, properties, blocks, bindings, actions, components. Read first; pass expected_revision for updates. Defining buttons never executes them. Components contain id/version/name/source/fallback and restricted JSX.")]
    public async Task<object> Write(string path, string document_json, long? expected_revision = null, string? vault = null, CancellationToken cancellationToken = default) { var data = DataEngine.Run("documentValidate", new { source = document_json }); foreach (var c in data.GetProperty("components").EnumerateArray()) DataEngine.Run("componentValidate", new { source = c.GetProperty("source").GetString() }); var f = await vaults.WriteTextAsync(vault, Path(path), data.GetRawText(), null, expected_revision, expected_revision is null, cancellationToken); return new { f.Path, f.Revision }; }

    [McpServerTool(Name = "edit_document_blocks", Destructive = true, UseStructuredContent = true)]
    [Description("Atomically edit a document: operations_json array of set-property, append-block, update-block, trash-block or restore-block. Blocks retain stable IDs. Trash is recoverable. Expected revision is mandatory; a failed operation writes nothing. Action execution is separate.")]
    public async Task<object> Edit(string path, long expected_revision, string operations_json, string? vault = null, CancellationToken cancellationToken = default) { var f = await vaults.ReadAsync(vault, Path(path), cancellationToken); if (f.Revision != expected_revision) throw new McpException("Document changed; read it again."); var data = DataEngine.Run("documentEdit", new { source = f.Text ?? "", operations = JsonSerializer.Deserialize<JsonElement>(operations_json) }); return await Write(path, data.GetRawText(), expected_revision, vault, cancellationToken); }

    [McpServerTool(Name = "run_document_action", Destructive = true, UseStructuredContent = true)]
    [Description("Explicitly execute a defined button/action. Supply document expected_revision and a stable idempotency_key for retries; database actions also need target_expected_revision. Only the document or one declared bound database is changed atomically. Trash needs confirm_trash=true and remains recoverable. inputs_json supplies form fields or rowId. Defining a button never runs it.")]
    public async Task<object> Run(string path, string action_id, long expected_revision, string idempotency_key, string inputs_json = "{}", long? target_expected_revision = null, bool confirm_trash = false, string? form_id = null, string? vault = null, CancellationToken cancellationToken = default)
    {
        path = Path(path); var file = await vaults.ReadAsync(vault, path, cancellationToken);
        var d = DataEngine.Run("documentValidate", new { source = file.Text ?? "" }); var action = d.GetProperty("actions").EnumerateArray().FirstOrDefault(a => a.GetProperty("id").GetString() == action_id); if (action.ValueKind == JsonValueKind.Undefined) throw new McpException("Action not found.");
        if (!confirm_trash && action.GetProperty("operations").EnumerateArray().Any(o => o.GetProperty("kind").GetString()!.StartsWith("trash-", StringComparison.Ordinal))) throw new McpException("Confirm moving items to recoverable trash.");
        var target = action.TryGetProperty("target", out var t) ? t.GetString()! : path; var targetFile = target == path ? file : await vaults.ReadAsync(vault, target, cancellationToken); var revision = target == path ? expected_revision : target_expected_revision ?? throw new McpException("target_expected_revision is required for a database action.");
        var current = JsonDocument.Parse(targetFile.Text ?? "{}").RootElement; var receipts = target == path ? "receipts" : "actionReceipts"; if (current.TryGetProperty(receipts, out var keys) && keys.ValueKind == JsonValueKind.Array && keys.EnumerateArray().Any(k => k.GetString() == idempotency_key)) return new { targetFile.Path, targetFile.Revision, replayed = true };
        if (file.Revision != expected_revision) throw new McpException("Document changed; read it again before running its action.");
        if (targetFile.Revision != revision) throw new McpException("Action target changed; read it again.");
        var next = DataEngine.Run("documentAction", new { source = file.Text ?? "", action = action_id, form = form_id, target = targetFile.Text ?? "", input = JsonSerializer.Deserialize<JsonElement>(inputs_json), key = idempotency_key, now = DateTimeOffset.UtcNow.ToString("O"), databases = await Bindings(d, vault, cancellationToken) }).GetString()!;
        var saved = await vaults.WriteTextAsync(vault, target, next, null, revision, false, cancellationToken); return new { saved.Path, saved.Revision, replayed = false };
    }

    [McpServerTool(Name = "export_document_markdown", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Export connected-page text and formulas as portable Markdown. Interactive blocks become labelled placeholders; preserve authoritative JSON/full vault export for actions, controls and components. Does not modify the document.")]
    public async Task<object> Export(string path, string? vault = null, CancellationToken cancellationToken = default) { var f = await vaults.ReadAsync(vault, Path(path), cancellationToken); return new { f.Path, markdown = DataEngine.Run("documentExport", new { source = f.Text ?? "" }).GetString(), interactive_features = "Use JSON/full vault export to preserve interactive blocks." }; }
    [McpServerTool(Name="validate_document_form",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Validate a native form's typed inputs without writing. Returns visible/enabled sanitized inputs and field errors using UI rules: required/bounds/options/record IDs/conditions/custom formulas. Hidden fields retain client drafts but are excluded from submission. Use form_id with run_document_action; an action bound through action.form always enforces its form.")]
    public async Task<object> ValidateForm(string path,string form_id,string inputs_json="{}",string? vault=null,CancellationToken cancellationToken=default){var file=await vaults.ReadAsync(vault,Path(path),cancellationToken);var d=DataEngine.Run("documentValidate",new{source=file.Text??""});return new{file.Path,file.Revision,result=DataEngine.Run("documentForm",new{source=file.Text??"",form=form_id,input=JsonSerializer.Deserialize<JsonElement>(inputs_json),databases=await Bindings(d,vault,cancellationToken)})};}

    [McpServerTool(Name="query_document_view",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Query a connected database/map/chart block with its saved view and page/control row-filter formula. Uses stable Row.column-ID or display names, page controls and calculated values, with the same UI semantics. Does not change the database or saved view. Returns bounded paginated rows, total and inline filter errors.")]
    public async Task<object> QueryView(string path,string block_id,int offset=0,int limit=100,string? vault=null,CancellationToken cancellationToken=default){var file=await vaults.ReadAsync(vault,Path(path),cancellationToken);var d=DataEngine.Run("documentValidate",new{source=file.Text??""});return new{file.Path,file.Revision,result=DataEngine.Run("documentView",new{source=file.Text??"",block=block_id,offset=Math.Max(0,offset),limit=Math.Clamp(limit,1,200),databases=await Bindings(d,vault,cancellationToken)})};}

    [McpServerTool(Name="inspect_formula",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Preview a bounded formula without writing or executing JavaScript. Returns static property references from every branch, syntax character position, unknown functions, dynamic-reference and clock flags, and actual typed evaluation or error. values_json is a property-name to primitive/list map.")]
    public object InspectFormula(string expression,string values_json="{}") => DataEngine.Run("formulaInspect",new {expression,values=JsonSerializer.Deserialize<JsonElement>(values_json)});

    [McpServerTool(Name="inspect_document_dependencies",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Inspect page formulas, controls, form rules, action expressions and bound database formulas/rollups without writing. Returns stable graph nodes, references, missing fields, complete branch dependencies, cycles and typed previews. Dynamic references are flagged, not guessed; database previews use the first row. Clock previews use a UTC minute snapshot.")]
    public async Task<object> InspectDependencies(string path,string? vault=null,CancellationToken cancellationToken=default) {var file=await vaults.ReadAsync(vault,Path(path),cancellationToken);var d=DataEngine.Run("documentValidate",new{source=file.Text??""});return new {file.Path,file.Revision,report=DataEngine.Run("documentInspect",new{source=file.Text??"",databases=await Bindings(d,vault,cancellationToken)})};}

    [McpServerTool(Name="preview_markdown_promotion",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Preview a Markdown note as a native page with a loss-aware conversion report. Original bytes and source revision are retained in provenance; unsupported HTML/diagrams stay recoverable as source. Does not write. Use the returned document.id as identity when explicitly promoting.")]
    public Task<object> PreviewPromotion(string path,string? vault=null,CancellationToken cancellationToken=default)=>new DocumentPromotionService(vaults).Preview(path,vault,cancellationToken);
    [McpServerTool(Name="promote_markdown_page",Destructive=false,UseStructuredContent=true)]
    [Description("Explicitly create a new native page from a previewed Markdown source. Requires its expected_source_revision and preview identity. Destination is create-only: existing files and the original note are never overwritten. Source provenance retains a recoverable Markdown snapshot; stale sources must be previewed again.")]
    public Task<object> Promote(string path,string destination,long expected_source_revision,string identity,string? vault=null,CancellationToken cancellationToken=default)=>new DocumentPromotionService(vaults).Promote(path,destination,expected_source_revision,identity,vault,cancellationToken);
    [McpServerTool(Name="read_document_original_source",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Read the original Markdown snapshot retained in a promoted native page. This is recovery/download data, not a write or automatic overwrite of the original note.")]
    public async Task<object> OriginalSource(string path,string? vault=null,CancellationToken cancellationToken=default){var file=await vaults.ReadAsync(vault,Path(path),cancellationToken);var d=DataEngine.Run("documentValidate",new{source=file.Text??""});if(!d.TryGetProperty("provenance",out var provenance))throw new McpException("This page has no original source snapshot.");return new {file.Path,file.Revision,provenance};}

    [McpServerTool(Name="export_document_bundle",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
    [Description("Export portable Markdown and safe standalone HTML plus lossless native JSON and a manifest listing interactive placeholders, properties, attachment references and resolved component manifests/source for the versions each block uses. Rich marks, lists and tables are retained; actions never execute and portable text never runs components. Attachments are referenced, not embedded: use full vault export for their bytes. Original promoted source remains in native provenance.")]
    public async Task<object> ExportBundle(string path,string? vault=null,CancellationToken cancellationToken=default){var file=await vaults.ReadAsync(vault,Path(path),cancellationToken);var d=DataEngine.Run("documentValidate",new{source=file.Text??""});return new{file.Path,file.Revision,bundle=DataEngine.Run("documentBundle",new{source=file.Text??"",databases=await Bindings(d,vault,cancellationToken),files=await ComponentFiles(d,vault,cancellationToken)})};}

    // Vault files the portable component collection needs: every definition in
    // the library (bounded like ComponentLibraryService.List) plus the exact
    // instance files referenced by live blocks (bounded like Bindings). A
    // missing instance file is skipped so the export records a per-block
    // notice instead of failing; definitions over the bound refuse the export.
    private async Task<Dictionary<string, string>> ComponentFiles(JsonElement document, string? vault, CancellationToken ct)
    {
        var result = new Dictionary<string, string>();
        var instancePaths = new HashSet<string>(StringComparer.Ordinal);
        void Walk(JsonElement el)
        {
            if (el.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in el.EnumerateObject())
                {
                    if (prop.Name == "instancePath" && prop.Value.ValueKind == JsonValueKind.String) instancePaths.Add(prop.Value.GetString()!);
                    else Walk(prop.Value);
                }
            }
            else if (el.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in el.EnumerateArray()) Walk(item);
            }
        }
        if (document.TryGetProperty("blocks", out var blocks)) Walk(blocks);
        var tree = await vaults.TreeAsync(vault, ct);
        var definitions = tree.Where(f => f.Kind == "file" && f.Path.EndsWith(".component.json", StringComparison.OrdinalIgnoreCase)).ToList();
        if (definitions.Count > 100 || definitions.Sum(f => f.Size) > 4_000_000) throw new McpException("Component library exceeds 100 definitions or 4 MB.");
        foreach (var def in definitions) result[def.Path] = (await vaults.ReadAsync(vault, def.Path, ct)).Text ?? "";
        var size = 0;
        foreach (var instancePath in instancePaths.OrderBy(p => p, StringComparer.Ordinal))
        {
            if (result.ContainsKey(instancePath)) continue;
            string text;
            try { text = (await vaults.ReadAsync(vault, instancePath, ct)).Text ?? ""; }
            catch (VaultException) { continue; }
            size += text.Length; if (size > 4_000_000) throw new McpException("Referenced component instance files exceed 4 MB.");
            result[instancePath] = text;
        }
        return result;
    }

    private async Task<Dictionary<string, string>> Bindings(JsonElement document, string? vault, CancellationToken ct)
    {
        var result = new Dictionary<string, string>(); var size = 0;
        foreach (var path in document.GetProperty("bindings").EnumerateObject().Select(b => b.Value.GetString()!).Distinct())
        {
            var file = await vaults.ReadAsync(vault, path, ct); size += file.Text?.Length ?? 0; if (size > 4_000_000) throw new McpException("Connected database inputs exceed 4 MB."); result[path] = file.Text ?? "";
        }
        return result;
    }
    private static string Path(string path) { if (!path.EndsWith(".mindpage.json", StringComparison.OrdinalIgnoreCase)) throw new McpException("Native page paths end in .mindpage.json."); return path; }
}
