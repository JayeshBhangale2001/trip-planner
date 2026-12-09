using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed record CommandOperation(string Kind, string Path, string? Text, long? ExpectedRevision);

public sealed record CommandFile(string Path, long Revision, string? PublicId);

public sealed record CommandTrashItem(string Path, string OriginalPath, long Revision, string? PublicId);

public sealed record CommandResult(string Key, bool Replayed, IReadOnlyList<CommandFile> Files, IReadOnlyList<CommandTrashItem> Trash);

public sealed class CommandService(AppDbContext db, VaultAccessContext? access = null)
{
    public const int MaxOperations = 20;
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private static readonly Regex KeyPattern = new("^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$", RegexOptions.CultureInvariant);

    public async Task<CommandResult> Submit(string? vaultName, string key, IReadOnlyList<CommandOperation> operations, CancellationToken ct)
        => await Apply(vaultName, key, operations, allowDelete: false, ct);

    public async Task<(bool Replayed, string PayloadJson, CommandResult? Result)> SubmitWithRequest(
        string? vaultName,
        string key,
        string canonicalRequest,
        Func<Task<(IReadOnlyList<CommandOperation> Operations, string PayloadJson)>> build,
        CancellationToken ct)
    {
        key ??= "";
        if (!KeyPattern.IsMatch(key)) throw new VaultException("Use an idempotency key of 8 to 64 letters, numbers, dots, colons, or dashes.");
        if (key.StartsWith("undo-", StringComparison.Ordinal)) throw new VaultException("Keys starting with undo- are reserved for command undo.");
        var vault = await Writer(vaultName, ct);
        var actor = Actor();
        var reqHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonicalRequest))).ToLowerInvariant();
        var existing = await db.VaultCommands.AsNoTracking().FirstOrDefaultAsync(row => row.VaultId == vault.Id && row.Actor == actor && row.Key == key, ct);
        if (existing is not null)
        {
            var prev = ReadStored(existing.Result);
            if (!string.Equals(prev.RequestHash, reqHash, StringComparison.Ordinal))
                throw new VaultException("That idempotency key was already used with different input.");
            return (true, prev.PayloadJson ?? "{}", ToResult(prev, replayed: true));
        }

        var (operations, payloadJson) = await build();
        if (operations.Count == 0)
        {
            return (false, payloadJson, null);
        }

        var result = await Apply(vaultName, key, operations, allowDelete: false, ct, reqHash, payloadJson);
        return (result.Replayed, payloadJson, result);
    }

    public async Task<IReadOnlyList<CommandResult>> List(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenForRead(vaultName, ct);
        var rows = (await db.VaultCommands.AsNoTracking()
            .Where(row => row.VaultId == vault.Id && row.Actor == Actor())
            .ToListAsync(ct))
            .OrderByDescending(row => row.CreatedAt)
            .Take(20)
            .ToList();
        return rows.Select(row => ToResult(ReadStored(row.Result), replayed: false)).ToList();
    }

    public async Task<IReadOnlyList<CommandTrashItem>> Trash(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenForRead(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking()
            .Where(file => file.VaultId == vault.Id && !file.IsFolder && file.Path.StartsWith(".trash/"))
            .OrderBy(file => file.Path)
            .ToListAsync(ct);
        return files.Select(file => new CommandTrashItem(file.Path, Original(file.Path), file.Revision, file.PublicId)).ToList();
    }

    public async Task<CommandResult> Undo(string? vaultName, string key, CancellationToken ct)
    {
        var vault = await Writer(vaultName, ct);
        var row = await db.VaultCommands.AsNoTracking().FirstOrDefaultAsync(item => item.VaultId == vault.Id && item.Actor == Actor() && item.Key == key, ct)
            ?? throw new VaultException("That command has no receipt to undo.");
        var stored = ReadStored(row.Result);
        var inverse = new List<CommandOperation>();
        for (var i = stored.Effects.Count - 1; i >= 0; i--)
        {
            var effect = stored.Effects[i];
            inverse.Add(effect.Kind switch
            {
                "create" => new CommandOperation("delete", effect.Path, null, effect.Revision),
                "update" or "append" => new CommandOperation("update", effect.Path, effect.BeforeText ?? "", effect.Revision),
                "trash" => new CommandOperation("restore", effect.From ?? "", null, effect.Revision),
                "restore" => new CommandOperation("trash", effect.To ?? "", null, effect.Revision),
                _ => throw new VaultException("That receipt cannot be undone.")
            });
        }
        return await Apply(vaultName, "undo-" + key, inverse, allowDelete: true, ct);
    }

    private async Task<CommandResult> Apply(string? vaultName, string key, IReadOnlyList<CommandOperation> operations, bool allowDelete, CancellationToken ct, string? requestHash = null, string? payloadJson = null)
    {
        key ??= "";
        if (!KeyPattern.IsMatch(key)) throw new VaultException("Use an idempotency key of 8 to 64 letters, numbers, dots, colons, or dashes.");
        if (!allowDelete && key.StartsWith("undo-", StringComparison.Ordinal)) throw new VaultException("Keys starting with undo- are reserved for command undo.");
        if (operations is null || operations.Count is < 1 or > MaxOperations) throw new VaultException($"A command needs 1 to {MaxOperations} operations.");
        var vault = await Writer(vaultName, ct);
        var actor = Actor();
        var fingerprint = Fingerprint(operations);
        var existing = await db.VaultCommands.AsNoTracking().FirstOrDefaultAsync(row => row.VaultId == vault.Id && row.Actor == actor && row.Key == key, ct);
        if (existing is not null)
        {
            if (existing.Fingerprint != fingerprint || (requestHash is not null && !string.Equals(ReadStored(existing.Result).RequestHash, requestHash, StringComparison.Ordinal)))
                throw new VaultException("That idempotency key was already used with different input.");
            return ToResult(ReadStored(existing.Result), replayed: true);
        }

        var planned = await Plan(vault, operations, allowDelete, ct);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        try
        {
            var now = DateTimeOffset.UtcNow;
            foreach (var folder in planned.Folders)
            {
                db.VaultFiles.Add(New(vault.Id, folder, null, null, true, now));
            }
            foreach (var change in planned.Changes)
            {
                if (change.Remove && change.File is not null)
                {
                    db.VaultFiles.Remove(change.File);
                    continue;
                }
                var file = change.File;
                if (file is null)
                {
                    file = New(vault.Id, change.Path, change.Text, change.ContentType, false, now);
                    db.VaultFiles.Add(file);
                    change.PublicId = file.PublicId;
                    change.Revision = file.Revision;
                }
                else
                {
                    file.Path = change.Path;
                    file.Text = change.Text;
                    file.ContentType = change.ContentType;
                    file.Size = Encoding.UTF8.GetByteCount(change.Text ?? "");
                    file.Revision += 1;
                    file.UpdatedAt = now;
                    change.PublicId = file.PublicId;
                    change.Revision = file.Revision;
                }
            }
            vault.Revision += 1;
            foreach (var change in planned.Changes)
            {
                if (change.PreviousPath is not null && change.PreviousPath != change.Path)
                    db.VaultChanges.Add(new VaultChange { VaultId = vault.Id, Path = change.PreviousPath, Deleted = true, FileRevision = change.Revision, At = now });
                db.VaultChanges.Add(new VaultChange { VaultId = vault.Id, Path = change.Path, Deleted = change.Remove, FileRevision = change.Revision, At = now });
                var effect = planned.Effects.FirstOrDefault(item => item.Path == change.Path && item.PublicId is null);
                if (effect is not null) effect.PublicId = change.PublicId;
            }
            var stored = new StoredCommand(key, fingerprint, planned.Effects, planned.Trash, requestHash, payloadJson);
            db.VaultCommands.Add(new VaultCommand
            {
                Id = Guid.NewGuid(),
                VaultId = vault.Id,
                Actor = actor,
                Key = key,
                Fingerprint = fingerprint,
                Result = JsonSerializer.Serialize(stored, Json),
                CreatedAt = now
            });
            await db.SaveChangesAsync(ct);
            var cutoff = now.AddDays(-30);
            var mine = await db.VaultCommands.Where(row => row.VaultId == vault.Id && row.Actor == actor).ToListAsync(ct);
            var remove = mine.Where(row => row.CreatedAt < cutoff).ToList();
            remove.AddRange(mine.Where(row => row.CreatedAt >= cutoff).OrderByDescending(row => row.CreatedAt).Skip(100));
            db.VaultCommands.RemoveRange(remove);
            if (remove.Count > 0) await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return ToResult(stored, replayed: false);
        }
        catch (DbUpdateConcurrencyException)
        {
            await tx.RollbackAsync(ct);
            db.ChangeTracker.Clear();
            var raced = await db.VaultCommands.AsNoTracking().FirstOrDefaultAsync(row => row.VaultId == vault.Id && row.Actor == actor && row.Key == key, ct);
            if (raced is not null && raced.Fingerprint == fingerprint) return ToResult(ReadStored(raced.Result), replayed: true);
            throw new VaultException("A file changed while saving. Nothing was written. Preview again.");
        }
        catch (DbUpdateException)
        {
            await tx.RollbackAsync(ct);
            var raced = await db.VaultCommands.AsNoTracking().FirstOrDefaultAsync(row => row.VaultId == vault.Id && row.Actor == actor && row.Key == key, ct);
            if (raced is not null && raced.Fingerprint == fingerprint) return ToResult(ReadStored(raced.Result), replayed: true);
            throw new VaultException("That idempotency key was already used with different input.");
        }
    }

    private async Task<CommandPlan> Plan(Data.Vault vault, IReadOnlyList<CommandOperation> operations, bool allowDelete, CancellationToken ct)
    {
        var files = await db.VaultFiles.Where(file => file.VaultId == vault.Id).ToListAsync(ct);
        var byPath = files.ToDictionary(file => file.Path, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var plan = new CommandPlan();
        long bytes = 0;
        foreach (var operation in operations)
        {
            var kind = operation.Kind?.Trim().ToLowerInvariant() ?? "";
            if (kind == "delete" && !allowDelete) throw new VaultException("Delete is not a command. Trash the file so it can be restored.");
            if (kind is not ("create" or "update" or "append" or "trash" or "restore" or "delete")) throw new VaultException("Command operations are create, update, append, trash, or restore.");
            var path = VaultService.Normalize(operation.Path ?? "");
            if (path.Split('/').Contains("..")) throw new VaultException("Choose a path inside the vault.");
            if (!seen.Add(path)) throw new VaultException($"\"{path}\" is listed more than once. Split it into another command.");
            if (kind != "restore" && path.StartsWith(".trash/", StringComparison.Ordinal)) throw new VaultException("Write the vault file, then trash it. Do not edit the trash copy directly.");
            byPath.TryGetValue(path, out var current);
            switch (kind)
            {
                case "create":
                    if (current is not null) throw new VaultException($"\"{path}\" already exists.");
                    var created = PrepareText(path, operation.Text ?? "");
                    bytes += created.Bytes;
                    AddFolderChain(plan, byPath, Parent(path));
                    plan.Changes.Add(new Planned(path, created.Text, created.Type, null, false, 1, null));
                    plan.Effects.Add(new StoredEffect("create", path, null, null, 1, null, null));
                    plan.Touched.Add(path);
                    break;
                case "update":
                case "append":
                    if (current is null || current.IsFolder || current.Text is null) throw new VaultException($"\"{path}\" is not a text file.");
                    if (current.Revision != operation.ExpectedRevision) throw new VaultException($"\"{path}\" changed. Nothing was written.");
                    var nextText = kind == "append" ? Append(current.Text, operation.Text ?? "") : operation.Text ?? "";
                    var updated = PrepareText(path, nextText);
                    bytes += updated.Bytes;
                    plan.Changes.Add(new Planned(path, updated.Text, updated.Type, current, false, current.Revision + 1, path));
                    plan.Effects.Add(new StoredEffect(kind, path, null, null, current.Revision + 1, current.PublicId, current.Text));
                    plan.Touched.Add(path);
                    break;
                case "trash":
                    if (current is null || current.IsFolder) throw new VaultException($"\"{path}\" is not a file that can be trashed.");
                    if (current.Revision != operation.ExpectedRevision) throw new VaultException($"\"{path}\" changed. Nothing was written.");
                    var trashPath = TrashPath(current);
                    if (byPath.ContainsKey(trashPath)) throw new VaultException($"\"{path}\" already has a trash copy.");
                    plan.Changes.Add(new Planned(trashPath, current.Text, current.ContentType, current, false, current.Revision + 1, path));
                    plan.Effects.Add(new StoredEffect("trash", trashPath, path, trashPath, current.Revision + 1, current.PublicId, current.Text));
                    plan.Trash.Add(new CommandTrashItem(trashPath, path, current.Revision + 1, current.PublicId));
                    plan.Touched.Add(path);
                    plan.Touched.Add(trashPath);
                    byPath.Remove(path);
                    byPath[trashPath] = current;
                    break;
                case "restore":
                    var matches = files.Where(file => TryOriginal(file.Path, out var original) && (current == file || original == path)).ToList();
                    if (matches.Count > 1) throw new VaultException($"\"{path}\" has more than one trash copy.");
                    var trashed = matches.SingleOrDefault() ?? throw new VaultException($"\"{path}\" is not in trash.");
                    if (trashed.Revision != operation.ExpectedRevision) throw new VaultException($"\"{path}\" changed. Nothing was written.");
                    var destination = Original(trashed.Path);
                    if (byPath.TryGetValue(destination, out var occupied) && occupied != trashed) throw new VaultException($"\"{destination}\" is occupied. Restore was not written.");
                    plan.Changes.Add(new Planned(destination, trashed.Text, trashed.ContentType, trashed, false, trashed.Revision + 1, trashed.Path));
                    plan.Effects.Add(new StoredEffect("restore", destination, trashed.Path, destination, trashed.Revision + 1, trashed.PublicId, trashed.Text));
                    plan.Touched.Add(trashed.Path);
                    plan.Touched.Add(destination);
                    break;
                case "delete":
                    if (current is null || current.IsFolder) throw new VaultException($"\"{path}\" is not a file created by this command.");
                    if (current.Revision != operation.ExpectedRevision) throw new VaultException($"\"{path}\" changed. Nothing was written.");
                    plan.Changes.Add(new Planned(path, null, null, current, true, current.Revision, path));
                    plan.Effects.Add(new StoredEffect("delete", path, null, null, current.Revision, current.PublicId, null));
                    plan.Touched.Add(path);
                    break;
            }
        }
        if (bytes > VaultService.MaxTextBytes) throw new VaultException("That command is larger than 1.5 MB.");
        return plan;
    }

    private static (string Text, string Type, int Bytes) PrepareText(string path, string text)
    {
        if (path.EndsWith(".canvas", StringComparison.OrdinalIgnoreCase)) text = CanvasDocument.Normalize(text);
        var size = Encoding.UTF8.GetByteCount(text);
        if (size > VaultService.MaxTextBytes) throw new VaultException("That note is larger than 1.5 MB.");
        var type = path.EndsWith(".md", StringComparison.OrdinalIgnoreCase) ? "text/markdown"
            : path.EndsWith(".json", StringComparison.OrdinalIgnoreCase) || path.EndsWith(".canvas", StringComparison.OrdinalIgnoreCase) ? "application/json"
            : "text/plain";
        return (text, type, size);
    }

    private static void AddFolderChain(CommandPlan plan, Dictionary<string, VaultFile> byPath, string folder)
    {
        var current = "";
        foreach (var part in folder.Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            current = current.Length == 0 ? part : current + "/" + part;
            if (byPath.ContainsKey(current) || plan.Folders.Contains(current)) continue;
            plan.Folders.Add(current);
        }
    }

    private async Task<Data.Vault> Writer(string? name, CancellationToken ct)
    {
        access?.RequireScope("vault:write");
        var vault = await new VaultService(db, access).OpenAsync(name, ct);
        if (access?.Subject is { } subject && vault.OwnerSubject != subject)
        {
            var member = await db.VaultMembers.AsNoTracking().FirstOrDefaultAsync(item => item.VaultId == vault.Id && item.Subject == subject, ct);
            if (member is null || member.Role == "viewer") throw new VaultAccessDeniedException();
        }
        return vault;
    }

    private async Task<Data.Vault> OpenForRead(string? name, CancellationToken ct)
    {
        access?.RequireScope("vault:read");
        return await new VaultService(db, access).OpenAsync(name, ct);
    }

    private string Actor() => access?.Subject ?? "";

    private static string Fingerprint(IReadOnlyList<CommandOperation> operations)
    {
        var canonical = JsonSerializer.Serialize(operations.Select(operation => new { operation.Kind, operation.Path, operation.Text, operation.ExpectedRevision }), Json);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant();
    }

    private static StoredCommand ReadStored(string json) => JsonSerializer.Deserialize<StoredCommand>(json, Json) ?? throw new VaultException("The command receipt is unreadable.");

    private static CommandResult ToResult(StoredCommand stored, bool replayed)
        => new(stored.Key, replayed, stored.Effects.Where(effect => effect.Kind != "delete").Select(effect => new CommandFile(effect.Path, effect.Revision, effect.PublicId)).ToList(), stored.Trash);

    private static string TrashPath(VaultFile file) => $".trash/{file.PublicId}/{file.Path}";

    private static bool TryOriginal(string path, out string original)
    {
        original = "";
        var parts = path.Split('/');
        if (parts.Length < 3 || parts[0] != ".trash" || !ReferenceAdapter.IsPublicId(parts[1])) return false;
        original = string.Join('/', parts.Skip(2));
        return true;
    }

    private static string Original(string trashPath)
        => TryOriginal(trashPath, out var original) ? original : throw new VaultException("That trash path is not a Mindspace file.");

    private static string Append(string prior, string content)
    {
        var separator = prior.Length == 0 || prior.EndsWith('\n') ? "" : "\n";
        return prior + separator + content;
    }

    private static string Parent(string path)
    {
        var slash = path.LastIndexOf('/');
        return slash < 0 ? "" : path[..slash];
    }

    private static VaultFile New(Guid vaultId, string path, string? text, string? contentType, bool folder, DateTimeOffset now) => new()
    {
        Id = Guid.NewGuid(),
        PublicId = ReferenceAdapter.NewPublicId(),
        VaultId = vaultId,
        Path = path,
        Text = text,
        ContentType = contentType,
        IsFolder = folder,
        Size = text is null ? 0 : Encoding.UTF8.GetByteCount(text),
        Revision = 1,
        UpdatedAt = now
    };

    private sealed class CommandPlan
    {
        public List<string> Folders { get; } = [];
        public List<Planned> Changes { get; } = [];
        public List<StoredEffect> Effects { get; } = [];
        public List<CommandTrashItem> Trash { get; } = [];
        public List<string> Touched { get; } = [];
    }

    private sealed class Planned(string path, string? text, string? contentType, VaultFile? file, bool remove, long revision, string? previousPath)
    {
        public string Path { get; } = path;
        public string? PreviousPath { get; } = previousPath;
        public string? Text { get; } = text;
        public string? ContentType { get; } = contentType;
        public VaultFile? File { get; } = file;
        public bool Remove { get; } = remove;
        public long Revision { get; set; } = revision;
        public string? PublicId { get; set; } = file?.PublicId;
    }

    private sealed class StoredEffect(string kind, string path, string? from, string? to, long revision, string? publicId, string? beforeText)
    {
        public string Kind { get; set; } = kind;
        public string Path { get; set; } = path;
        public string? From { get; set; } = from;
        public string? To { get; set; } = to;
        public long Revision { get; set; } = revision;
        public string? PublicId { get; set; } = publicId;
        public string? BeforeText { get; set; } = beforeText;
    }

    private sealed record StoredCommand(string Key, string Fingerprint, List<StoredEffect> Effects, List<CommandTrashItem> Trash, string? RequestHash = null, string? PayloadJson = null);
}
