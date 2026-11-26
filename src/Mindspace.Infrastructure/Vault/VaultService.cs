using System.Security.Cryptography;
using Mindspace.Infrastructure.Auth;
using System.IO.Compression;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed record VaultSummary(Guid Id, string Name, long Revision, int Files, DateTimeOffset CreatedAt, string? DisplayName = null, string Role = "owner");

public sealed record IncomingFile(string Path, string? Text, byte[]? Bytes, long? ExpectedRevision = null);

public sealed record ImportFileResult(string Path, string Status, string? Note);

public sealed record ImportBatchResult(int Imported, int Skipped, int Renamed, int Failed, IReadOnlyList<ImportFileResult> Files);

public sealed record VaultFileInfo(string Path, string Kind, long Revision, DateTimeOffset UpdatedAt, long Size, string? ContentType, string? Text, string? Base64, bool Deleted = false);

public sealed record VaultSnapshot(Guid Id, string Name, long Revision, IReadOnlyList<VaultFileInfo> Files, string? DisplayName = null, string Role = "owner");

public sealed record VaultDelta(long Revision, bool Reset, IReadOnlyList<VaultFileInfo> Files);

public sealed record SearchHit(string Path, int Line, string Snippet);

public sealed record TagHit(string Tag, IReadOnlyList<string> Paths);

public sealed record BacklinkHit(string Path, int Line, string Snippet);
public sealed record IdentityImportResult(int Imported, IReadOnlyList<string> Repairs);
public sealed record IdentityEntry(string PublicId, string Path, string Sha256);
public sealed record IdentitySource(string VaultId, string PublicId, string Path, long Revision, string? Text, byte[]? Bytes, bool Folder);

public sealed class VaultService(AppDbContext db, VaultAccessContext? access = null)
{
    public const string DefaultName = "Mindspace";
    public const int MaxTextBytes = 1_500_000;
    public const int MaxBinaryBytes = 4_000_000;
    public const int MaxBulkFiles = 80;
    public const int MaxBulkBytes = 8_000_000;
    public const int MaxZipBytes = 32_000_000;

    public async Task<Data.Vault> OpenAsync(string? name, CancellationToken ct)
    {
        var vaultName = CleanName(name);
        if (vaultName == DefaultName)
        {
            if (access?.Subject is { } subject) {
                var personal = await PersonalVaultAsync(subject, ct);
                if (access.VaultIds is not null && !access.VaultIds.Contains(personal.Id)) throw new VaultAccessDeniedException();
                return personal;
            }
            var legacy = await VisibleVaults().FirstOrDefaultAsync(vault => vault.Name == vaultName, ct);
            return legacy ?? await InsertAsync(vaultName, ct);
        }
        return await VisibleVaults().FirstOrDefaultAsync(vault => vault.Name == vaultName, ct)
            ?? throw new VaultNotFoundException(vaultName);
    }

    public async Task<Data.Vault> RequireOwnerAsync(string? name, CancellationToken ct)
    {
        access?.RequireScope("vault:manage");
        var vault = await OpenAsync(name, ct);
        if (Role(vault) != "owner") throw new VaultAccessDeniedException();
        return vault;
    }

    private async Task<Data.Vault> RequireWriterAsync(string? name, CancellationToken ct)
    {
        access?.RequireScope("vault:write");
        var vault = await OpenAsync(name, ct);
        if (Role(vault) == "viewer") throw new VaultAccessDeniedException();
        return vault;
    }

    private IQueryable<Data.Vault> VisibleVaults()
    {
        var subject = access?.Subject;
        var allowed = access?.VaultIds;
        var visible = subject is null
            ? db.Vaults.Where(vault => vault.OwnerSubject == null)
            : db.Vaults.Where(vault => vault.OwnerSubject == subject || vault.Members.Any(member => member.Subject == subject))
                .Include(vault => vault.Members.Where(member => member.Subject == subject));
        return allowed is null ? visible : visible.Where(vault => allowed.Contains(vault.Id));
    }

    private string Role(Data.Vault vault)
        => vault.OwnerSubject == access?.Subject ? "owner"
            : vault.Members.Single(member => member.Subject == access?.Subject).Role;

    private async Task<Data.Vault> PersonalVaultAsync(string subject, CancellationToken ct)
    {
        var key = "personal-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(subject))).ToLowerInvariant();
        var current = await VisibleVaults().FirstOrDefaultAsync(vault => vault.Name == key, ct);
        if (current is not null) return current;
        if (access?.GrantId is not null) throw new VaultAccessDeniedException();
        try
        {
            return await InsertAsync(key, ct, "Personal");
        }
        catch (DbUpdateException)
        {
            var pending = db.ChangeTracker.Entries<Data.Vault>().SingleOrDefault(row => row.Entity.Name == key && row.State == EntityState.Added);
            if (pending is not null) pending.State = EntityState.Detached;
            var existing = await VisibleVaults().FirstOrDefaultAsync(vault => vault.Name == key, ct);
            if (existing is null) throw;
            return existing;
        }
    }

    public async Task<IReadOnlyList<VaultSummary>> ListVaultsAsync(CancellationToken ct)
    {
        if (access?.Subject is { } subject && access.GrantId is null) await PersonalVaultAsync(subject, ct);
        var vaults = await VisibleVaults().AsNoTracking().OrderBy(vault => vault.DisplayName ?? vault.Name).ToListAsync(ct);
        var counts = await db.VaultFiles.AsNoTracking()
            .Where(file => !file.IsFolder && VisibleVaults().Select(vault => vault.Id).Contains(file.VaultId))
            .GroupBy(file => file.VaultId)
            .Select(group => new { Id = group.Key, Count = group.Count() })
            .ToListAsync(ct);
        var map = counts.ToDictionary(row => row.Id, row => row.Count);
        return vaults.Select(vault => new VaultSummary(vault.Id, vault.Name, vault.Revision, map.GetValueOrDefault(vault.Id), vault.CreatedAt, vault.DisplayName, Role(vault))).ToList();
    }

    public async Task<Data.Vault> CreateAsync(string name, CancellationToken ct)
    {
        access?.RequireScope("vault:manage");
        var vaultName = ExplicitName(name);
        if (access?.Subject is not null) {
            var created = await InsertAsync($"vault-{Guid.CreateVersion7():N}", ct, vaultName);
            if (access.GrantId is Guid grantId) {
                var grant = await db.OAuthGrants.SingleAsync(g => g.Id == grantId, ct);
                var ids = (access.VaultIds ?? []).Append(created.Id).ToArray();
                grant.VaultIdsJson = System.Text.Json.JsonSerializer.Serialize(ids);
                await db.SaveChangesAsync(ct);
                access.SetActor(new Actor(Guid.Empty, "", false, access.Subject, access.Email, grantId, access.Scope, ids));
            }
            return created;
        }
        RejectReservedKey(vaultName);
        if (await db.Vaults.AnyAsync(item => item.Name == vaultName, ct)) throw new VaultExistsException(vaultName);
        return await InsertAsync(vaultName, ct);
    }

    public async Task<Data.Vault> RenameVaultAsync(string from, string to, CancellationToken ct)
    {
        var sourceName = ExplicitName(from);
        var targetName = ExplicitName(to);
        var vault = await RequireOwnerAsync(sourceName, ct);
        if (vault.OwnerSubject is not null)
        {
            vault.DisplayName = targetName;
            await db.SaveChangesAsync(ct);
            return vault;
        }
        if (sourceName == targetName) return vault;
        RejectReservedKey(targetName);
        if (await db.Vaults.AnyAsync(item => item.Name == targetName, ct)) throw new VaultExistsException(targetName);
        vault.Name = targetName;
        await db.SaveChangesAsync(ct);
        return vault;
    }

    public async Task DeleteVaultAsync(string name, bool confirm, CancellationToken ct)
    {
        if (!confirm) throw new VaultException("Set confirm to true to delete a vault. This removes its notes.");
        var vaultName = ExplicitName(name);
        var vault = await RequireOwnerAsync(vaultName, ct);
        var changes = await db.VaultChanges.Where(change => change.VaultId == vault.Id).ToListAsync(ct);
        if (changes.Count > 0) db.VaultChanges.RemoveRange(changes);
        db.Vaults.Remove(vault);
        await db.SaveChangesAsync(ct);
    }

    private static void RejectReservedKey(string name)
    {
        if (name.StartsWith("personal-", StringComparison.OrdinalIgnoreCase) || name.StartsWith("vault-", StringComparison.OrdinalIgnoreCase))
            throw new VaultException("That vault name is reserved.");
    }

    private async Task<Data.Vault> InsertAsync(string vaultName, CancellationToken ct, string? displayName = null)
    {
        var vault = new Data.Vault
        {
            Id = Guid.CreateVersion7(),
            Name = vaultName,
            OwnerSubject = access?.Subject,
            DisplayName = displayName,
            Revision = 0,
            CreatedAt = DateTimeOffset.UtcNow
        };
        db.Vaults.Add(vault);
        await db.SaveChangesAsync(ct);
        return vault;
    }

    public async Task<VaultSnapshot> SnapshotAsync(string? name, CancellationToken ct)
    {
        var vault = await OpenAsync(name, ct);
        // Capture before reading files: concurrent changes may be replayed, never skipped.
        var cursor = await ChangeCursorAsync(vault.Id, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id).OrderBy(file => file.Path).ToListAsync(ct);
        return new VaultSnapshot(vault.Id, vault.Name, cursor, files.Select(ToInfo).ToList(), vault.DisplayName, Role(vault));
    }

    public async Task<VaultDelta> ChangesAsync(string? name, long since, CancellationToken ct)
    {
        var vault = await OpenAsync(name, ct);
        var cursor = await ChangeCursorAsync(vault.Id, ct);
        if (since != 0)
        {
            var oldest = await db.VaultChanges.Where(change => change.VaultId == vault.Id).OrderBy(change => change.Id).Select(change => (long?)change.Id).FirstOrDefaultAsync(ct);
            if (since < 0 || since > cursor || oldest is null || since < oldest.Value - 1)
            {
                var snapshot = await SnapshotAsync(name, ct);
                return new VaultDelta(snapshot.Revision, true, snapshot.Files);
            }
        }

        var changes = await db.VaultChanges.AsNoTracking()
            .Where(change => change.VaultId == vault.Id && change.Id > since && change.Id <= cursor)
            .OrderBy(change => change.Id)
            .ToListAsync(ct);
        var latest = new Dictionary<string, VaultChange>(StringComparer.Ordinal);
        foreach (var change in changes) latest[change.Path] = change;
        var infos = new List<VaultFileInfo>();
        foreach (var change in latest.Values)
        {
            if (change.Deleted)
            {
                infos.Add(new VaultFileInfo(change.Path, "file", change.FileRevision, change.At, 0, null, null, null, true));
                continue;
            }

            var file = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(item => item.VaultId == vault.Id && item.Path == change.Path, ct);
            if (file is not null) infos.Add(ToInfo(file));
        }

        return new VaultDelta(cursor, false, infos);
    }

    // Polling cursors are change-log IDs, not the per-vault content revision.
    private async Task<long> ChangeCursorAsync(Guid vaultId, CancellationToken ct) =>
        await db.VaultChanges.Where(change => change.VaultId == vaultId)
            .Select(change => (long?)change.Id).MaxAsync(ct) ?? 0;

    public async Task<VaultFile> ReadAsync(string? vaultName, string path, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var normal = Normalize(path);
        var file = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(item => item.VaultId == vault.Id && item.Path == normal, ct);
        if (file is null || file.IsFolder) throw new VaultException($"No file at \"{normal}\".");
        return file;
    }

    public async Task<IReadOnlyList<VaultFileInfo>> TreeAsync(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id).OrderBy(file => file.Path).ToListAsync(ct);
        return files.Select(file => new VaultFileInfo(file.Path, file.IsFolder ? "folder" : "file", file.Revision, file.UpdatedAt, file.Size, file.ContentType, null, null)).ToList();
    }

    public async Task<VaultFile> WriteTextAsync(string? vaultName, string path, string content, string? frontmatterJson, long? expectedRevision, bool createOnly, CancellationToken ct)
    {
        if (Encoding.UTF8.GetByteCount(content) > MaxTextBytes) throw new VaultException("That note is larger than 1.5 MB.");
        var text = MarkdownEdit.MergeFrontmatter(content, frontmatterJson);
        return await SaveAsync(vaultName, path, text, null, ContentType(path), false, expectedRevision, createOnly, ct);
    }

    public async Task<VaultFile> WriteBytesAsync(string? vaultName, string path, byte[] bytes, string? contentType, long? expectedRevision, CancellationToken ct)
    {
        if (bytes.Length > MaxBinaryBytes) throw new VaultException("That file is larger than 4 MB.");
        var type = string.IsNullOrWhiteSpace(contentType) ? ContentType(path) : contentType;
        if (IsTextType(type) || IsTextPath(path))
        {
            return await WriteTextAsync(vaultName, path, Encoding.UTF8.GetString(bytes), null, expectedRevision, false, ct);
        }

        return await SaveAsync(vaultName, path, null, bytes, type, false, expectedRevision, false, ct);
    }

    public async Task<VaultFile> AppendAsync(string? vaultName, string path, string content, CancellationToken ct)
    {
        var vault = await RequireWriterAsync(vaultName, ct);
        var normal = NotePath(path);
        var existing = await db.VaultFiles.FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == normal, ct);
        var prior = existing?.Text ?? "";
        if (existing is null) prior = "";
        var separator = prior.Length == 0 || prior.EndsWith('\n') ? "" : "\n";
        return await WriteTextAsync(vaultName, normal, prior + separator + content, null, existing?.Revision, false, ct);
    }

    public async Task<VaultFile> EditAsync(string? vaultName, string path, string? find, string? replace, bool replaceAll, string? heading, string? section, long? expectedRevision, CancellationToken ct)
    {
        var file = await ReadAsync(vaultName, path, ct);
        if (file.Text is null) throw new VaultException($"\"{file.Path}\" is not a text note.");
        string next;
        if (!string.IsNullOrWhiteSpace(heading))
        {
            next = MarkdownEdit.ReplaceSection(file.Text, heading, section ?? "");
        }
        else if (find is not null)
        {
            next = MarkdownEdit.FindReplace(file.Text, find, replace ?? "", replaceAll);
        }
        else
        {
            throw new VaultException("edit_note needs either find and replace, or a heading and the new section.");
        }

        return await WriteTextAsync(vaultName, file.Path, next, null, expectedRevision ?? file.Revision, false, ct);
    }

    public async Task MoveAsync(string? vaultName, string from, string to, CancellationToken ct)
    {
        var vault = await RequireWriterAsync(vaultName, ct);
        var source = Normalize(from);
        var dest = Normalize(to);
        if (source == dest) return;
        var files = await db.VaultFiles.Where(file => file.VaultId == vault.Id).ToListAsync(ct);
        var moving = files.Where(file => file.Path == source || file.Path.StartsWith(source + "/", StringComparison.Ordinal)).ToList();
        if (moving.Count == 0) throw new VaultException($"No file or folder at \"{source}\".");
        var universe = files.Select(file => file.Path).ToList();
        var removedPaths = moving.Select(file => file.Path).ToList();
        var pairedFrom=LinkRewriter.Extension(source)==".md"?source[..^3]+".mindmap.json":null;
        var paired=pairedFrom is null?null:files.FirstOrDefault(f=>f.Path==pairedFrom);
        if(paired is not null && dest.EndsWith(".md")) {
            var pairedTo=dest[..^3]+".mindmap.json";
            if(files.Any(f=>f.Path==pairedTo))throw new VaultException("A paired map already exists at the destination.");
            removedPaths.Add(paired.Path);
            paired.Path=pairedTo;paired.Revision++;paired.UpdatedAt=DateTimeOffset.UtcNow;moving.Add(paired);
        }
        if (dest == source || dest.StartsWith(source + "/", StringComparison.Ordinal))
        {
            throw new VaultException("Cannot move a folder into itself.");
        }

        var occupied = files.Where(file => !moving.Contains(file)).Select(file => file.Path).ToHashSet(StringComparer.Ordinal);
        foreach (var file in moving)
        {
            var next = file == paired ? file.Path : file.Path == source ? dest : dest + file.Path[source.Length..];
            if (occupied.Contains(next)) throw new VaultException($"\"{dest}\" already exists.");
        }

        var reminders = await db.Reminders.Where(r => r.VaultId == vault.Id && (r.Path == source || r.Path.StartsWith(source + "/"))).ToListAsync(ct);
        foreach (var reminder in reminders)
        {
            reminder.Path = reminder.Path == source ? dest : dest + reminder.Path[source.Length..];
            reminder.Revision++;
        }
        foreach (var file in moving)
        {
            file.Path = file == paired ? file.Path : file.Path == source ? dest : dest + file.Path[source.Length..];
            file.Revision += 1;
            file.UpdatedAt = DateTimeOffset.UtcNow;
        }

        var changed = new List<string>(moving.Select(file => file.Path));
        foreach (var file in files.Where(file => file.Text is not null && (file.Path.EndsWith(".md", StringComparison.OrdinalIgnoreCase) || file.Path.EndsWith(".canvas", StringComparison.OrdinalIgnoreCase))))
        {
            var rewritten = LinkRewriter.Rewrite(file.Text!, source, dest, universe);
            if(pairedFrom is not null && paired is not null)rewritten=LinkRewriter.Rewrite(rewritten,pairedFrom,paired.Path,universe);
            if (rewritten == file.Text) continue;
            file.Text = rewritten;
            file.Size = Encoding.UTF8.GetByteCount(rewritten);
            file.Revision += 1;
            file.UpdatedAt = DateTimeOffset.UtcNow;
            changed.Add(file.Path);
        }

        foreach(var file in files.Where(f=>f.Text is not null && f.Path.EndsWith(".mindmap.json"))) {
            try {var rewritten=ContentDocument.RewriteMap(file.Text!,source,dest);if(rewritten==file.Text)continue;file.Text=rewritten;file.Size=Encoding.UTF8.GetByteCount(rewritten);file.Revision++;file.UpdatedAt=DateTimeOffset.UtcNow;changed.Add(file.Path);}catch(Exception e) when(e is System.Text.Json.JsonException or InvalidOperationException or NullReferenceException or KeyNotFoundException){/* Preserve malformed legacy map files for recovery. */}
        }
        foreach(var file in files.Where(f=>f.Text is not null && (f.Path.EndsWith(".mindpage.json",StringComparison.OrdinalIgnoreCase)||f.Path.EndsWith(".database.json",StringComparison.OrdinalIgnoreCase)||f.Path.EndsWith(".component-instance.json",StringComparison.OrdinalIgnoreCase)||f.Path.Equals("Mindspace.app.json",StringComparison.OrdinalIgnoreCase)))) {
            try {var rewritten=ConnectedReferences.Rewrite(file.Path,file.Text!,source,dest);if(rewritten==file.Text)continue;file.Text=rewritten;file.Size=Encoding.UTF8.GetByteCount(rewritten);file.Revision++;file.UpdatedAt=DateTimeOffset.UtcNow;changed.Add(file.Path);}catch(Exception e)when(e is System.Text.Json.JsonException or InvalidOperationException){/* Preserve malformed legacy documents. */}
        }
        await TouchAsync(vault, removedPaths, true, ct);
        await TouchAsync(vault, changed, false, ct);
        await db.SaveChangesAsync(ct);
    }

    public async Task DeleteAsync(string? vaultName, string path, CancellationToken ct)
    {
        var vault = await RequireWriterAsync(vaultName, ct);
        var normal = Normalize(path);
        var prefix = normal + "/";
        var files = await db.VaultFiles.Where(file => file.VaultId == vault.Id && (file.Path == normal || file.Path.StartsWith(prefix))).ToListAsync(ct);
        if (files.Count == 0) throw new VaultException($"No file or folder at \"{normal}\".");
        db.VaultFiles.RemoveRange(files);
        await TouchAsync(vault, files.Select(file => file.Path), true, ct);
        await db.SaveChangesAsync(ct);
    }

    public async Task<VaultFile> CreateFolderAsync(string? vaultName, string path, CancellationToken ct)
    {
        var vault = await RequireWriterAsync(vaultName, ct);
        var normal = Normalize(path);
        var existing = await db.VaultFiles.FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == normal, ct);
        if (existing is not null) return existing;
        await EnsureFoldersAsync(vault, Parent(normal), ct);
        var folder = NewFile(vault.Id, normal, null, null, null, true);
        db.VaultFiles.Add(folder);
        await TouchAsync(vault, [normal], false, ct);
        await db.SaveChangesAsync(ct);
        return folder;
    }

    public async Task<IReadOnlyList<SearchHit>> SearchAsync(string? vaultName, string query, int limit, CancellationToken ct)
    {
        var needle = query.Trim();
        if (needle.Length == 0) throw new VaultException("query is required.");
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id && file.Text != null).ToListAsync(ct);
        var hits = new List<SearchHit>();
        var tagQuery = needle.TrimStart('#');
        foreach (var file in files)
        {
            if (hits.Count >= limit) break;
            var lines = (file.Text ?? "").Split('\n');
            var tagged = MarkdownEdit.Tags(file.Text ?? "").Any(tag => tag.Contains(tagQuery, StringComparison.OrdinalIgnoreCase));
            if (file.Path.Contains(needle, StringComparison.OrdinalIgnoreCase) || tagged)
            {
                hits.Add(new SearchHit(file.Path, 1, lines.FirstOrDefault()?.Trim() ?? file.Path));
            }

            for (var i = 0; i < lines.Length && hits.Count < limit; i++)
            {
                if (!lines[i].Contains(needle, StringComparison.OrdinalIgnoreCase)) continue;
                if (hits.Any(hit => hit.Path == file.Path && hit.Line == i + 1)) continue;
                hits.Add(new SearchHit(file.Path, i + 1, Clip(lines[i])));
            }
        }

        return hits.Take(limit).ToList();
    }

    public async Task<IReadOnlyList<TagHit>> ListTagsAsync(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id && file.Path.EndsWith(".md")).ToListAsync(ct);
        var map = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var file in files)
        {
            foreach (var tag in MarkdownEdit.Tags(file.Text ?? ""))
            {
                if (!map.TryGetValue(tag, out var list))
                {
                    list = [];
                    map[tag] = list;
                }

                list.Add(file.Path);
            }
        }

        return map.OrderBy(pair => pair.Key, StringComparer.OrdinalIgnoreCase).Select(pair => new TagHit(pair.Key, pair.Value)).ToList();
    }

    public async Task<IReadOnlyList<BacklinkHit>> BacklinksAsync(string? vaultName, string path, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var normal = Normalize(path);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id && file.Text != null).ToListAsync(ct);
        var universe = files.Select(file => file.Path).ToList();
        var hits = new List<BacklinkHit>();
        foreach (var file in files)
        {
            if (file.Path == normal) continue;
            var lines = (file.Text ?? "").Split('\n');
            for (var i = 0; i < lines.Length; i++)
            {
                if (!lines[i].Contains("[[", StringComparison.Ordinal)) continue;
                foreach (var (target, _) in LinkRewriter.Links(lines[i]))
                {
                    if (LinkRewriter.Resolve(target, universe) == normal)
                    {
                        hits.Add(new BacklinkHit(file.Path, i + 1, Clip(lines[i])));
                    }
                }
            }
        }

        return hits;
    }

    public async Task<VaultFile> WriteCanvasAsync(string? vaultName, string path, string canvasJson, long? expectedRevision, CancellationToken ct)
    {
        var normal = path.EndsWith(".canvas", StringComparison.OrdinalIgnoreCase) ? Normalize(path) : Normalize(path + ".canvas");
        var json = CanvasDocument.Normalize(canvasJson);
        return await WriteTextAsync(vaultName, normal, json, null, expectedRevision, false, ct);
    }

    public async Task<VaultFile> AddCanvasNodesAsync(string? vaultName, string path, string nodesJson, CancellationToken ct)
    {
        var file = await ReadAsync(vaultName, path, ct);
        var json = CanvasDocument.AddNodes(file.Text ?? """{"nodes":[],"edges":[]}""", nodesJson);
        return await WriteTextAsync(vaultName, file.Path, json, null, file.Revision, false, ct);
    }

    public async Task<VaultFile> AddCanvasEdgesAsync(string? vaultName, string path, string edgesJson, CancellationToken ct)
    {
        var file = await ReadAsync(vaultName, path, ct);
        var json = CanvasDocument.AddEdges(file.Text ?? """{"nodes":[],"edges":[]}""", edgesJson);
        return await WriteTextAsync(vaultName, file.Path, json, null, file.Revision, false, ct);
    }

    public async Task<VaultFile> DailyNoteAsync(string? vaultName, string? date, CancellationToken ct)
    {
        var day = string.IsNullOrWhiteSpace(date) ? DateTimeOffset.UtcNow.ToString("yyyy-MM-dd") : date.Trim();
        if (!DateOnly.TryParse(day, out _)) throw new VaultException("date must be yyyy-MM-dd. Omit it to use today's UTC date.");
        var path = $"Daily Notes/{day}.md";
        var vault = await OpenAsync(vaultName, ct);
        var existing = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == path, ct);
        if (existing is not null) return existing;
        var template = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == "Templates/Daily.md", ct);
        var content = template?.Text ?? $"# {day}\n\n";
        content = content.Replace("{{date}}", day, StringComparison.Ordinal).Replace("{{time}}", DateTimeOffset.UtcNow.ToString("HH:mm"), StringComparison.Ordinal).Replace("{{title}}", day, StringComparison.Ordinal);
        return await WriteTextAsync(vaultName, path, content, null, null, true, ct);
    }

    public async Task<IdentityImportResult> ImportZipAsync(string? vaultName, byte[] zip, CancellationToken ct, bool includeHidden = false, string? identityRepair = null)
    {
        if (zip.Length > MaxZipBytes) throw new VaultException("Zip imports are limited to 32 MB.");
        var repair = string.IsNullOrWhiteSpace(identityRepair) ? "preserve" : identityRepair.Trim().ToLowerInvariant();
        if (repair is not ("preserve" or "new-id")) throw new VaultException("identity repair must be preserve or new-id.");
        using var stream = new MemoryStream(zip);
        using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
        var manifest = ReadManifest(archive);
        var vault = await RequireWriterAsync(vaultName, ct);
        var existing = await db.VaultFiles.Where(file => file.VaultId == vault.Id).ToListAsync(ct);
        var conflicts = IdentityConflicts(existing, manifest);
        if (manifest.GroupBy(item => item.PublicId).Any(group => group.Count() > 1))
            throw new VaultException("Ambiguous identity manifest. Two entries use the same public id.");
        if (conflicts.Count > 0 && repair == "preserve")
            throw new VaultException("Identity conflict. Import again with identity repair new-id. " + string.Join(" ", conflicts.Take(5)));
        var conflictIds = conflicts.Select(item => item.PublicId).ToHashSet(StringComparer.Ordinal);
        var count = 0;
        foreach (var entry in archive.Entries)
        {
            if (entry.FullName.EndsWith('/') || string.Equals(entry.FullName, ReferenceAdapter.ManifestName, StringComparison.Ordinal)) continue;
            if (ShouldSkipUpload(entry.FullName, includeHidden)) continue;
            var path = Normalize(entry.FullName);
            var identity = manifest.FirstOrDefault(item => item.Path == path);
            if (identity is not null && conflictIds.Contains(identity.PublicId)) continue;
            await using var entryStream = entry.Open();
            using var buffer = new MemoryStream();
            await entryStream.CopyToAsync(buffer, ct);
            var bytes = buffer.ToArray();
            if (bytes.Length > MaxBinaryBytes) continue;
            await WriteBytesAsync(vaultName, path, bytes, ContentType(path), null, ct);
            count++;
            if (identity is null) continue;
            var row = await db.VaultFiles.FirstAsync(file => file.VaultId == vault.Id && file.Path == path, ct);
            if (row.PublicId == identity.PublicId) continue;
            var taken = await db.VaultFiles.AnyAsync(file => file.VaultId == vault.Id && file.PublicId == identity.PublicId && file.Path != path, ct);
            if (taken) continue;
            row.PublicId = identity.PublicId;
            await db.SaveChangesAsync(ct);
        }
        return new IdentityImportResult(count, conflicts.Select(item => item.PublicId + " kept its current identity.").ToList());
    }

    private static List<IdentityEntry> ReadManifest(ZipArchive archive)
    {
        var entry = archive.GetEntry(ReferenceAdapter.ManifestName);
        if (entry is null) return [];
        using var reader = new StreamReader(entry.Open());
        var root = System.Text.Json.JsonDocument.Parse(reader.ReadToEnd()).RootElement;
        if (!root.TryGetProperty("files", out var files) || files.ValueKind != System.Text.Json.JsonValueKind.Array) return [];
        var list = new List<IdentityEntry>();
        foreach (var file in files.EnumerateArray())
        {
            var id = file.TryGetProperty("publicId", out var publicId) ? publicId.GetString() : null;
            var path = file.TryGetProperty("path", out var pathValue) ? pathValue.GetString() : null;
            var hash = file.TryGetProperty("sha256", out var sha) ? sha.GetString() : null;
            if (!ReferenceAdapter.IsPublicId(id) || string.IsNullOrWhiteSpace(path) || string.IsNullOrWhiteSpace(hash))
                throw new VaultException("The identity manifest has an entry that cannot be read.");
            list.Add(new IdentityEntry(id!, path!, hash!));
        }
        return list;
    }

    private static List<IdentityEntry> IdentityConflicts(IReadOnlyList<VaultFile> existing, IReadOnlyList<IdentityEntry> manifest)
    {
        var conflicts = new List<IdentityEntry>();
        foreach (var entry in manifest)
        {
            var row = existing.FirstOrDefault(file => file.PublicId == entry.PublicId);
            if (row is null) continue;
            var samePath = string.Equals(row.Path, entry.Path, StringComparison.Ordinal);
            var sameHash = string.Equals(ReferenceAdapter.Hash(row.Text, row.Bytes), entry.Sha256, StringComparison.OrdinalIgnoreCase);
            if (!samePath || !sameHash) conflicts.Add(entry);
        }
        return conflicts;
    }

    public async Task<IReadOnlyList<IdentitySource>> IdentitySourcesAsync(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id).OrderBy(file => file.Path).ToListAsync(ct);
        return files.Select(file => new IdentitySource(vault.Id.ToString("N"), file.PublicId ?? "", file.Path, file.Revision, file.Text, file.Bytes, file.IsFolder)).ToList();
    }

    public async Task<ImportBatchResult> ImportFilesAsync(string? vaultName, string? folder, IReadOnlyList<IncomingFile> files, string? conflict, bool includeHidden, CancellationToken ct)
    {
        var mode = string.IsNullOrWhiteSpace(conflict) ? "skip" : conflict.Trim().ToLowerInvariant();
        if (mode is not ("skip" or "overwrite" or "keep")) throw new VaultException("conflict must be skip, overwrite, or keep.");
        if (files.Count > MaxBulkFiles) throw new VaultException($"Upload at most {MaxBulkFiles} files at a time.");
        long total = 0;
        foreach (var file in files)
        {
            total += file.Text is not null ? Encoding.UTF8.GetByteCount(file.Text) : file.Bytes?.LongLength ?? 0;
        }

        if (total > MaxBulkBytes) throw new VaultException("That upload is larger than 8 MB. Send a smaller batch.");
        var vault = await RequireWriterAsync(vaultName, ct);
        var existing = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id).Select(file => file.Path).ToListAsync(ct);
        var occupied = existing.ToHashSet(StringComparer.Ordinal);
        var prefix = string.IsNullOrWhiteSpace(folder) ? "" : Normalize(folder);
        var results = new List<ImportFileResult>();
        var imported = 0;
        var skipped = 0;
        var renamed = 0;
        var failed = 0;
        foreach (var file in files)
        {
            string path;
            try
            {
                var raw = string.IsNullOrWhiteSpace(file.Path) ? "" : file.Path;
                path = raw.Length == 0 ? "" : Normalize(prefix.Length == 0 ? raw : prefix + "/" + raw);
            }
            catch (VaultException ex)
            {
                failed++;
                results.Add(new ImportFileResult(file.Path ?? "", "failed", ex.Message));
                continue;
            }

            if (path.Length == 0 || ShouldSkipUpload(path, includeHidden))
            {
                skipped++;
                results.Add(new ImportFileResult(path, "skipped", null));
                continue;
            }

            if (file.Text is null && file.Bytes is null)
            {
                failed++;
                results.Add(new ImportFileResult(path, "failed", "File has no content."));
                continue;
            }

            var size = file.Text is not null ? Encoding.UTF8.GetByteCount(file.Text) : file.Bytes?.LongLength ?? 0;
            var textFile = file.Text is not null || IsTextPath(path);
            if (size > (textFile ? MaxTextBytes : MaxBinaryBytes))
            {
                failed++;
                results.Add(new ImportFileResult(path, "failed", textFile ? "That note is larger than 1.5 MB." : "That file is larger than 4 MB."));
                continue;
            }

            var status = "imported";
            if (occupied.Contains(path))
            {
                if (mode == "skip")
                {
                    skipped++;
                    results.Add(new ImportFileResult(path, "skipped", "Already exists."));
                    continue;
                }

                if (mode == "keep")
                {
                    path = NextFreePath(path, occupied);
                    status = "renamed";
                }
                else
                {
                    status = "overwritten";
                }
            }

            try
            {
                if (textFile)
                {
                    var body = file.Text ?? Encoding.UTF8.GetString(file.Bytes ?? []);
                    await WriteTextAsync(vaultName, path, body, null, status == "renamed" ? 0 : file.ExpectedRevision, false, ct);
                }
                else
                {
                    await WriteBytesAsync(vaultName, path, file.Bytes ?? [], ContentType(path), status == "renamed" ? 0 : file.ExpectedRevision, ct);
                }

                occupied.Add(path);
                if (status == "renamed") renamed++;
                imported++;
                results.Add(new ImportFileResult(path, status, null));
            }
            catch (VaultException ex)
            {
                failed++;
                results.Add(new ImportFileResult(path, "failed", ex.Message));
            }
        }

        return new ImportBatchResult(imported, skipped, renamed, failed, results);
    }

    public static bool ShouldSkipUpload(string path, bool includeHidden)
    {
        var parts = path.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Any(part => part is ".git" or "node_modules" or "__MACOSX" or ".DS_Store")) return true;
        if (includeHidden) return false;
        return parts.Any(part => part is ".obsidian" or ".trash");
    }

    public static string NextFreePath(string path, ISet<string> occupied)
    {
        var ext = LinkRewriter.Extension(path);
        var stem = ext.Length == 0 ? path : path[..^ext.Length];
        for (var i = 1; i < 1000; i++)
        {
            var candidate = $"{stem} {i}{ext}";
            if (!occupied.Contains(candidate)) return candidate;
        }

        throw new VaultException($"Too many copies of \"{path}\".");
    }

    public static string CleanName(string? name)
    {
        var vaultName = string.IsNullOrWhiteSpace(name) ? DefaultName : name.Trim();
        ValidateName(vaultName);
        return vaultName;
    }

    public static string ExplicitName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new VaultException("Vault name is required.");
        var vaultName = name.Trim();
        ValidateName(vaultName);
        return vaultName;
    }

    public static void ValidateName(string vaultName)
    {
        if (vaultName.Length is < 1 or > 120) throw new VaultException("Vault name must be 1–120 characters.");
        if (vaultName.Contains('/') || vaultName.Contains('\\') || vaultName.Any(char.IsControl))
        {
            throw new VaultException("Vault names cannot contain slashes or control characters.");
        }
    }

    public async Task<byte[]> ExportZipAsync(string? vaultName, CancellationToken ct)
    {
        var vault = await OpenAsync(vaultName, ct);
        var files = await db.VaultFiles.AsNoTracking().Where(file => file.VaultId == vault.Id && !file.IsFolder).ToListAsync(ct);
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, true))
        {
            foreach (var file in files)
            {
                var entry = archive.CreateEntry(file.Path, CompressionLevel.Fastest);
                await using var entryStream = entry.Open();
                var bytes = file.Text is not null ? Encoding.UTF8.GetBytes(file.Text) : file.Bytes ?? [];
                await entryStream.WriteAsync(bytes, ct);
            }
            var manifest = archive.CreateEntry(ReferenceAdapter.ManifestName, CompressionLevel.Fastest);
            await using var manifestStream = manifest.Open();
            var body = System.Text.Json.JsonSerializer.Serialize(new
            {
                version = 1,
                kind = "mindspace-identity",
                files = files.Select(file => new
                {
                    publicId = file.PublicId,
                    path = file.Path,
                    revision = file.Revision,
                    sha256 = ReferenceAdapter.Hash(file.Text, file.Bytes)
                })
            });
            await manifestStream.WriteAsync(Encoding.UTF8.GetBytes(body), ct);
        }

        return stream.ToArray();
    }

    private async Task<VaultFile> SaveAsync(string? vaultName, string path, string? text, byte[]? bytes, string? contentType, bool folder, long? expectedRevision, bool createOnly, CancellationToken ct)
    {
        var vault = await RequireWriterAsync(vaultName, ct);
        var normal = folder ? Normalize(path) : Normalize(path);
        if (!folder && IsNotePath(normal) && LinkRewriter.Extension(normal).Length == 0) normal += ".md";
        if (text is not null && (normal.EndsWith(".mindmap.json") || normal.EndsWith(".excalidraw"))) {
            var referenced=ContentDocument.SourcePaths(normal,text);
            var sourceRows=await db.VaultFiles.AsNoTracking().Where(f=>f.VaultId==vault.Id && referenced.Contains(f.Path) && f.Text!=null && !f.IsFolder).Select(f=>new {f.Path,f.Text,f.Revision}).ToListAsync(ct);
            ContentDocument.Validate(normal,text,sourceRows.ToDictionary(f=>f.Path,f=>(f.Text!,f.Revision)));
        }
        var existing = await db.VaultFiles.FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == normal, ct);
        if (createOnly && existing is not null) throw new VaultException($"\"{normal}\" already exists. Use write_note to overwrite it.");
        if (expectedRevision is not null && existing is not null && existing.Revision != expectedRevision.Value)
        {
            throw new VaultConflictException(normal, existing.Revision, existing.Text);
        }

        if (expectedRevision is not null && existing is null && expectedRevision.Value != 0)
        {
            throw new VaultConflictException(normal, 0, null);
        }

        await EnsureFoldersAsync(vault, Parent(normal), ct);
        var now = DateTimeOffset.UtcNow;
        if (existing is null)
        {
            existing = NewFile(vault.Id, normal, text, bytes, contentType, folder);
            db.VaultFiles.Add(existing);
        }
        else
        {
            existing.Text = text;
            existing.Bytes = bytes;
            existing.ContentType = contentType;
            existing.IsFolder = folder;
            existing.Size = text is not null ? Encoding.UTF8.GetByteCount(text) : bytes?.LongLength ?? 0;
            existing.Revision += 1;
            existing.UpdatedAt = now;
        }

        await TouchAsync(vault, [normal], false, ct);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException)
        {
            db.ChangeTracker.Clear();
            var latest = await db.VaultFiles.AsNoTracking().FirstOrDefaultAsync(file => file.VaultId == vault.Id && file.Path == normal, ct);
            throw new VaultConflictException(normal, latest?.Revision ?? 0, latest?.Text);
        }
        return existing;
    }

    private async Task EnsureFoldersAsync(Data.Vault vault, string folder, CancellationToken ct)
    {
        var current = "";
        foreach (var part in folder.Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            current = current.Length == 0 ? part : current + "/" + part;
            var exists = await db.VaultFiles.AnyAsync(file => file.VaultId == vault.Id && file.Path == current, ct);
            if (exists) continue;
            var row = NewFile(vault.Id, current, null, null, null, true);
            db.VaultFiles.Add(row);
            await TouchAsync(vault, [current], false, ct);
        }
    }

    private async Task TouchAsync(Data.Vault vault, IEnumerable<string> paths, bool deleted, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        vault.Revision += 1;
        foreach (var path in paths.Distinct(StringComparer.Ordinal))
        {
            var file = await db.VaultFiles.FirstOrDefaultAsync(item => item.VaultId == vault.Id && item.Path == path, ct);
            db.VaultChanges.Add(new VaultChange
            {
                VaultId = vault.Id,
                Path = path,
                Deleted = deleted,
                FileRevision = file?.Revision ?? 0,
                At = now
            });
        }

        var overflow = await db.VaultChanges.Where(change => change.VaultId == vault.Id).OrderByDescending(change => change.Id).Skip(200).ToListAsync(ct);
        if (overflow.Count > 0) db.VaultChanges.RemoveRange(overflow);
    }

    private static VaultFile NewFile(Guid vaultId, string path, string? text, byte[]? bytes, string? contentType, bool folder) => new()
    {
        Id = Guid.CreateVersion7(),
        PublicId = ReferenceAdapter.NewPublicId(),
        VaultId = vaultId,
        Path = path,
        Text = text,
        Bytes = bytes,
        ContentType = contentType,
        IsFolder = folder,
        Size = text is not null ? Encoding.UTF8.GetByteCount(text) : bytes?.LongLength ?? 0,
        Revision = 1,
        UpdatedAt = DateTimeOffset.UtcNow
    };

    private static VaultFileInfo ToInfo(VaultFile file)
    {
        string? data = null;
        if (file.Bytes is { Length: > 0 and <= 500_000 }) data = Convert.ToBase64String(file.Bytes);
        return new VaultFileInfo(file.Path, file.IsFolder ? "folder" : "file", file.Revision, file.UpdatedAt, file.Size, file.ContentType, file.Text, data);
    }

    public static string Normalize(string path)
    {
        var parts = new List<string>();
        foreach (var part in path.Replace('\\', '/').Split('/'))
        {
            if (part.Length == 0 || part == ".") continue;
            if (part == "..")
            {
                if (parts.Count > 0) parts.RemoveAt(parts.Count - 1);
                continue;
            }

            if (part.Any(ch => char.IsControl(ch))) throw new VaultException("Paths cannot contain control characters.");
            parts.Add(part);
        }

        var normal = string.Join('/', parts);
        if (normal.Length == 0 || normal.Length > 1000) throw new VaultException("Choose a path inside the vault.");
        return normal;
    }

    public static string NotePath(string path)
    {
        var normal = Normalize(path);
        return LinkRewriter.Extension(normal).Length == 0 ? normal + ".md" : normal;
    }

    private static string Parent(string path)
    {
        var slash = path.LastIndexOf('/');
        return slash >= 0 ? path[..slash] : "";
    }

    private static bool IsNotePath(string path) => path.EndsWith(".md", StringComparison.OrdinalIgnoreCase) || LinkRewriter.Extension(path).Length == 0;

    public static bool IsTextPath(string path)
    {
        var ext = LinkRewriter.Extension(path);
        return ext is "" or ".md" or ".canvas" or ".txt" or ".json" or ".css" or ".csv" or ".svg" or ".html" or ".htm" or ".excalidraw";
    }

    private static bool IsTextType(string? type) =>
        type is not null && (type.StartsWith("text/", StringComparison.OrdinalIgnoreCase) || type.Contains("json", StringComparison.OrdinalIgnoreCase));

    public static string ContentType(string path) => LinkRewriter.Extension(path) switch
    {
        ".md" => "text/markdown",
        ".html" or ".htm" => "text/html",
        ".canvas" or ".json" or ".excalidraw" => "application/json",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".gif" => "image/gif",
        ".webp" => "image/webp",
        ".css" => "text/css",
        ".txt" or ".csv" => "text/plain",
        _ => "application/octet-stream"
    };

    private static string Clip(string line)
    {
        var clean = line.Trim();
        return clean.Length <= 180 ? clean : clean[..180];
    }
}
