using System.ComponentModel;
using System.Text.Json;
using ModelContextProtocol;
using ModelContextProtocol.Server;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class VaultTools(VaultService vaults, WelcomeSeeder seeder)
{
    [McpServerTool(Name = "list_files", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List the folder tree of a Mindspace vault. Paths are vault-relative, like Welcome.md or Maps/Welcome.canvas. Folders have kind \"folder\". The default vault is Mindspace. This is an Obsidian-style vault: Markdown notes, JSON Canvas files, and attachments.")]
    public async Task<IReadOnlyList<VaultFileInfo>> ListFiles(
        [Description("Vault name. Omit for the default vault Mindspace.")] string? vault = null,
        CancellationToken cancellationToken = default)
    {
        var tree = await Guard(() => vaults.TreeAsync(vault, cancellationToken));
        return tree.Where(file => file.Deleted == false).Select(file => file with { Text = null, Base64 = null }).ToList();
    }

    [McpServerTool(Name = "read_note", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read one Markdown note. Content is Obsidian Markdown: CommonMark and GFM, YAML frontmatter, [[wikilinks]], ![[embeds]], #tags, ==highlights==, %%comments%%, callouts such as > [!note], and $math$.")]
    public async Task<NoteDocument> ReadNote(
        [Description("Vault-relative path. A missing .md extension is added.")] string path,
        string? vault = null,
        CancellationToken cancellationToken = default)
    {
        var file = await Guard(() => vaults.ReadAsync(vault, VaultService.NotePath(path), cancellationToken));
        if (file.Text is null) throw new McpException($"\"{file.Path}\" is not a text note.");
        return new NoteDocument(file.Path, file.Text, file.Revision, file.UpdatedAt);
    }

    [McpServerTool(Name = "create_note", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Create a new Markdown note. Fails if the path already exists. Optional frontmatter_json is a JSON object merged into YAML frontmatter, for example {\"tags\":[\"idea\"]}. Body is Obsidian Markdown.")]
    public Task<WriteAck> CreateNote(
        string path,
        [Description("Full Markdown contents. Omit for a heading with the file name.")] string? content = null,
        [Description("JSON object of frontmatter properties to merge.")] string? frontmatter_json = null,
        string? vault = null,
        CancellationToken cancellationToken = default)
    {
        var notePath = VaultService.NotePath(path);
        var body = content ?? $"# {LinkRewriter.BaseName(notePath).Replace(".md", "", StringComparison.OrdinalIgnoreCase)}\n\n";
        return Guard(() => WriteAckOf(vaults.WriteTextAsync(vault, notePath, body, frontmatter_json, null, true, cancellationToken)));
    }

    [McpServerTool(Name = "write_note", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Create or overwrite a Markdown note. This is last-write-wins unless expected_revision is the revision from read_note. Optional frontmatter_json merges into YAML frontmatter. Preserve [[wikilinks]] the user already has unless you mean to change them.")]
    public Task<WriteAck> WriteNote(
        string path,
        string content,
        string? frontmatter_json = null,
        [Description("Revision from read_note. If it does not match, the write is rejected and nothing changes.")] long? expected_revision = null,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => WriteAckOf(vaults.WriteTextAsync(vault, VaultService.NotePath(path), content, frontmatter_json, expected_revision, false, cancellationToken)));

    [McpServerTool(Name = "append_to_note", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Append Markdown to the end of a note, creating the note if needed. Use this for a journal line or a new section instead of rewriting the whole file.")]
    public Task<WriteAck> AppendToNote(
        string path,
        [Description("Markdown to add at the end.")] string content,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => WriteAckOf(vaults.AppendAsync(vault, path, content, cancellationToken)));

    [McpServerTool(Name = "edit_note", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Change part of a note. Either pass find and replace (literal text, optional replace_all), or pass heading and section to replace the body under that heading until the next heading of the same or higher level. Read the note first.")]
    public Task<WriteAck> EditNote(
        string path,
        string? find = null,
        string? replace = null,
        [Description("Replace every occurrence of find. Default replaces the first only.")] bool replace_all = false,
        [Description("Heading text without the hash marks, for example \"Next\".")] string? heading = null,
        [Description("New Markdown body of that heading. The heading line itself is kept.")] string? section = null,
        long? expected_revision = null,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => WriteAckOf(vaults.EditAsync(vault, path, find, replace, replace_all, heading, section, expected_revision, cancellationToken)));

    [McpServerTool(Name = "rename_note", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Rename or move a note, canvas, attachment, or folder. to is the new vault-relative path. Wikilinks and canvas file nodes that pointed at the old path are updated. Moving a folder moves everything inside it.")]
    public async Task<MoveAck> RenameNote(
        [Description("Current path.")] string from,
        [Description("New path. Include folders to move the file, for example Notes/Welcome.md.")] string to,
        string? vault = null,
        CancellationToken cancellationToken = default)
    {
        await Guard(() => vaults.MoveAsync(vault, from, to, cancellationToken));
        return new MoveAck(VaultService.Normalize(from), VaultService.Normalize(to));
    }

    [McpServerTool(Name = "delete_note", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Delete a note, canvas, attachment, or folder. Deleting a folder deletes everything inside it. This does not rewrite links that pointed here; they become unresolved.")]
    public async Task<DeleteAck> DeleteNote(
        string path,
        string? vault = null,
        CancellationToken cancellationToken = default)
    {
        var normal = VaultService.Normalize(path);
        await Guard(() => vaults.DeleteAsync(vault, normal, cancellationToken));
        return new DeleteAck(normal);
    }

    [McpServerTool(Name = "create_folder", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Create a folder and any missing parent folders. Paths use forward slashes.")]
    public Task<WriteAck> CreateFolder(
        string path,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => WriteAckOf(vaults.CreateFolderAsync(vault, path, cancellationToken)));

    [McpServerTool(Name = "search", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Full-text search of notes and canvases, including #tags and the tags frontmatter property. Returns path, line, and a short snippet.")]
    public Task<IReadOnlyList<SearchHit>> Search(
        string query,
        [Description("Maximum hits. Default 30, maximum 100.")] int? limit = null,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => vaults.SearchAsync(vault, query, Math.Clamp(limit ?? 30, 1, 100), cancellationToken));

    [McpServerTool(Name = "get_backlinks", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List notes and canvases whose [[wikilinks]] resolve to this path. Unresolved links and embeds of other notes are included when the target matches.")]
    public Task<IReadOnlyList<BacklinkHit>> GetBacklinks(
        string path,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => vaults.BacklinksAsync(vault, path, cancellationToken));

    [McpServerTool(Name = "list_tags", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List #tags used in the vault. A tag comes from inline #tag text or from a tags property in YAML frontmatter.")]
    public Task<IReadOnlyList<TagHit>> ListTags(
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => vaults.ListTagsAsync(vault, cancellationToken));

    [McpServerTool(Name = "read_canvas", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Read a JSON Canvas 1.0 file (.canvas). Nodes are text (Markdown), file (a vault path), link (a URL), or group. Edges connect node ids and may set fromSide, toSide, fromEnd, toEnd, color, and label.")]
    public async Task<NoteDocument> ReadCanvas(
        string path,
        string? vault = null,
        CancellationToken cancellationToken = default)
    {
        var normal = path.EndsWith(".canvas", StringComparison.OrdinalIgnoreCase) ? path : path + ".canvas";
        var file = await Guard(() => vaults.ReadAsync(vault, normal, cancellationToken));
        return new NoteDocument(file.Path, file.Text ?? "", file.Revision, file.UpdatedAt);
    }

    [McpServerTool(Name = "write_canvas", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Write a whole JSON Canvas 1.0 file. The JSON must be an object with a nodes array and an optional edges array. Text nodes need text. File nodes need file. Link nodes need url. Every node needs id, type, x, y, width, and height. Edges need id, fromNode, and toNode. Sides are top, right, bottom, or left. Ends are none or arrow.")]
    public Task<WriteAck> WriteCanvas(
        string path,
        [Description("The full canvas JSON object.")] string canvas_json,
        long? expected_revision = null,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => WriteAckOf(vaults.WriteCanvasAsync(vault, path, canvas_json, expected_revision, cancellationToken)));

    [McpServerTool(Name = "add_canvas_nodes", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Append JSON Canvas nodes without replacing the rest of the file. nodes_json is a JSON array of node objects. Give each node a new id.")]
    public Task<WriteAck> AddCanvasNodes(
        string path,
        string nodes_json,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => WriteAckOf(vaults.AddCanvasNodesAsync(vault, path, nodes_json, cancellationToken)));

    [McpServerTool(Name = "add_canvas_edges", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Append JSON Canvas edges. edges_json is a JSON array. Each edge needs id, fromNode, and toNode. fromNode and toNode must already exist. Optional fromSide, toSide, fromEnd, toEnd, color, and label.")]
    public Task<WriteAck> AddCanvasEdges(
        string path,
        string edges_json,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => WriteAckOf(vaults.AddCanvasEdgesAsync(vault, path, edges_json, cancellationToken)));

    [McpServerTool(Name = "list_vaults", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List server vaults. Each vault is a separate set of notes. The default vault is Mindspace.")]
    public Task<IReadOnlyList<VaultSummary>> ListVaults(CancellationToken cancellationToken = default) =>
        Guard(() => vaults.ListVaultsAsync(cancellationToken));

    [McpServerTool(Name = "create_vault", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Create an empty server vault, or one that starts from the welcome notes. template is empty or welcome. Fails if the name already exists.")]
    public Task<VaultSummary> CreateVault(
        string name,
        [Description("empty or welcome. Default is empty.")] string? template = null,
        CancellationToken cancellationToken = default) =>
        Guard(async () =>
        {
            var choice = string.IsNullOrWhiteSpace(template) ? "empty" : template.Trim().ToLowerInvariant();
            if (choice is not ("empty" or "welcome")) throw new VaultException("template must be empty or welcome.");
            var vault = await vaults.CreateAsync(name, cancellationToken);
            if (choice == "welcome") await seeder.SeedVaultAsync(vault.Name, cancellationToken);
            var files = choice == "welcome" ? (await vaults.TreeAsync(vault.Name, cancellationToken)).Count(file => file.Kind == "file") : 0;
            return new VaultSummary(vault.Id, vault.Name, vault.Revision, files, vault.CreatedAt);
        });

    [McpServerTool(Name = "rename_vault", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Rename a server vault. Notes stay in place. Fails if the new name is already used.")]
    public async Task<VaultSummary> RenameVault(
        [Description("Current vault name.")] string vault,
        [Description("New vault name.")] string name,
        CancellationToken cancellationToken = default)
    {
        var renamed = await Guard(() => vaults.RenameVaultAsync(vault, name, cancellationToken));
        return new VaultSummary(renamed.Id, renamed.Name, renamed.Revision, 0, renamed.CreatedAt);
    }

    [McpServerTool(Name = "delete_vault", Idempotent = false, Destructive = true, UseStructuredContent = true)]
    [Description("Delete a server vault and every note in it. confirm must be true or the call is rejected and nothing is deleted.")]
    public async Task<DeleteVaultAck> DeleteVault(
        string vault,
        [Description("Must be true. Anything else rejects the call.")] bool confirm = false,
        CancellationToken cancellationToken = default)
    {
        await Guard(() => vaults.DeleteVaultAsync(vault, confirm, cancellationToken));
        return new DeleteVaultAck(vault);
    }

    [McpServerTool(Name = "import_files", Idempotent = false, Destructive = false, UseStructuredContent = true)]
    [Description("Add notes and attachments to a vault. files_json is a JSON array of {path, content} for text or {path, base64} for bytes. Optional folder is a destination prefix. conflict is skip, overwrite, or keep (keep adds \" 1\" before the extension). .obsidian and .trash are skipped unless include_hidden is true. At most 80 files and 8 MB of content per call. Each file may include expected_revision for safe overwrite; use 0 to require a new path. Conflicting files fail individually without overwriting them.")]
    public Task<ImportBatchResult> ImportFiles(
        string files_json,
        string? folder = null,
        string? conflict = null,
        bool include_hidden = false,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(() => vaults.ImportFilesAsync(vault, folder, ParseIncoming(files_json), conflict, include_hidden, cancellationToken));

    [McpServerTool(Name = "get_daily_note", Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Open the daily note at Daily Notes/yyyy-MM-dd.md. Today's UTC date is used when date is omitted. The note is created from Templates/Daily.md when that template exists, with {{date}}, {{time}}, and {{title}} replaced. If the note already exists it is returned unchanged.")]
    public Task<NoteDocument> GetDailyNote(
        [Description("yyyy-MM-dd. Omit for today in UTC.")] string? date = null,
        string? vault = null,
        CancellationToken cancellationToken = default) =>
        Guard(async () =>
        {
            var file = await vaults.DailyNoteAsync(vault, date, cancellationToken);
            return new NoteDocument(file.Path, file.Text ?? "", file.Revision, file.UpdatedAt);
        });

    private static async Task<WriteAck> WriteAckOf(Task<VaultFile> write)
    {
        var file = await write;
        return new WriteAck(file.Path, file.Revision, file.UpdatedAt);
    }

    private static async Task<T> Guard<T>(Func<Task<T>> action)
    {
        try
        {
            return await action();
        }
        catch (Exception ex) when (ex is VaultException or JsonException)
        {
            throw new McpException(ex.Message);
        }
    }

    private static async Task Guard(Func<Task> action)
    {
        try
        {
            await action();
        }
        catch (Exception ex) when (ex is VaultException or JsonException)
        {
            throw new McpException(ex.Message);
        }
    }

    private static List<IncomingFile> ParseIncoming(string json)
    {
        var options = new JsonSerializerOptions(McpJson.Serializer) { PropertyNameCaseInsensitive = true };
        var rows = JsonSerializer.Deserialize<List<ImportPayload>>(json, options) ?? throw new VaultException("files_json must be a JSON array.");
        var files = new List<IncomingFile>();
        foreach (var row in rows)
        {
            byte[]? bytes = null;
            if (row.Base64 is not null)
            {
                try
                {
                    bytes = row.Base64.Length == 0 ? [] : Convert.FromBase64String(row.Base64);
                }
                catch (FormatException)
                {
                    throw new VaultException($"\"{row.Path}\" is not valid base64.");
                }
            }

            files.Add(new IncomingFile(row.Path ?? "", row.Content ?? row.Text, bytes, row.ExpectedRevision));
        }

        return files;
    }

    private sealed record ImportPayload(string? Path, string? Content, string? Text, string? Base64, [property: System.Text.Json.Serialization.JsonPropertyName("expected_revision")] long? ExpectedRevision = null);

    public sealed record NoteDocument(string Path, string Content, long Revision, DateTimeOffset UpdatedAt);
    public sealed record WriteAck(string Path, long Revision, DateTimeOffset UpdatedAt);
    public sealed record MoveAck(string From, string To);
    public sealed record DeleteAck(string Path);
    public sealed record DeleteVaultAck(string Vault);
}
