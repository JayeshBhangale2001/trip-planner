using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed record AutomationInput(string Name, string TriggerKind = "schedule", string Path = "",
    string LocalDateTime = "1970-01-01T00:00", string TimeZone = "UTC", string Repeat = "none",
    int OffsetMinutes = 0, string MissedPolicy = "latest", string ActionKind = "set-property",
    string ActionPath = "", string ActionRowId = "", string ActionPropertyId = "", string ActionValueJson = "null");
public sealed record AutomationView(AutomationRule Rule, DateTimeOffset[] NextOccurrences, string? Warning);

// Durable automations on top of the reminder schedule rules.
// Hosting topology: there is deliberately no background worker and no paid service. A sweep runs only when the
// signed-in owner calls run-due (UI button or MCP), exactly like reminder delivery, which is performed by the
// owner's devices, not a sleeping web server. Cursors and run history persist in the database, so restarts and
// delayed sweeps recover predictably: missed occurrences follow the rule's missed-run policy on the next sweep.
// Actions are internal vault writes through CommandService (M5) only; automations never send email/messages or
// touch external systems (M10 owns authorized external effects through its outbox).
public sealed class AutomationService(AppDbContext db, VaultService vaults, VaultAccessContext access, CommandService commands)
{
    public const int MaxRulesPerVault = 50;
    public const int MaxAttempts = 5;
    private const int MaxExecutionsPerSweep = 100;
    private const int MaxAllExecutionsPerRule = 32;
    private static readonly int[] BackoffMinutes = [1, 5, 25, 125, 625];
    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    public async Task<IReadOnlyList<AutomationView>> ListAsync(string vault, CancellationToken ct)
    {
        var subject = Subject;
        var opened = await vaults.OpenAsync(vault, ct);
        // DateTimeOffset ordering is done in memory: SQLite cannot translate ORDER BY on it (Postgres can,
        // but the test suite runs on SQLite), and rules per vault are capped at 50.
        var rules = (await db.AutomationRules.AsNoTracking()
            .Where(r => r.Subject == subject && r.VaultId == opened.Id)
            .ToListAsync(ct)).OrderBy(r => r.CreatedAt).ToList();
        var result = new List<AutomationView>();
        foreach (var rule in rules)
        {
            string? warning = null;
            DateTimeOffset[] next = [];
            try
            {
                if (rule.TriggerKind == "schedule")
                {
                    var from = rule.LastProcessedThrough ?? DateTimeOffset.MinValue;
                    next = ReminderSchedule.Between(rule.LocalDateTime, rule.TimeZone, rule.Repeat,
                        rule.OffsetMinutes, from, DateTimeOffset.UtcNow.AddYears(5), 5);
                }
                // The scoped and target files must still exist for the rule to be able to run.
                var paths = new[] { rule.Path, rule.ActionPath }.Distinct().ToArray();
                var present = await db.VaultFiles.AsNoTracking()
                    .Where(f => f.VaultId == opened.Id && paths.Contains(f.Path) && !f.IsFolder)
                    .Select(f => f.Path).ToListAsync(ct);
                if (present.Count < paths.Length)
                    warning = "The rule's page/database no longer exists. Restore it or delete the rule.";
            }
            catch (Exception ex) when (ex is VaultException or FormatException or JsonException or ArgumentException or InvalidOperationException)
            {
                warning = "The rule's schedule is invalid. Edit or delete the rule.";
            }
            result.Add(new(rule, next, warning));
        }
        return result;
    }

    public async Task<AutomationRule> SaveAsync(string vault, AutomationInput input, Guid? id, long? revision, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Trim().Length > 120)
            throw new VaultException("Give the automation a name up to 120 characters.");
        var trigger = (input.TriggerKind ?? "").Trim().ToLowerInvariant();
        if (trigger is not ("schedule" or "record-change"))
            throw new VaultException("Use a schedule or record-change trigger.");
        var missed = (input.MissedPolicy ?? "latest").Trim().ToLowerInvariant();
        if (missed is not ("latest" or "skip" or "all"))
            throw new VaultException("Choose a missed-run policy: latest, skip or all.");
        if ((input.ActionKind ?? "").Trim().ToLowerInvariant() != "set-property")
            throw new VaultException("The only automation action is set-property. External effects are not run by automations.");
        if (input.OffsetMinutes is < -525600 or > 525600)
            throw new VaultException("Use an offset within one year.");
        if ((input.ActionValueJson ?? "").Length > 2000)
            throw new VaultException("The automation value is too large.");
        var path = VaultService.Normalize(input.Path);
        // The scoped file must exist so the rule's scope is real at save time.
        var scoped = await vaults.ReadAsync(vault, path, ct);
        string local = input.LocalDateTime, zone = input.TimeZone, repeat = input.Repeat;
        if (trigger == "schedule")
        {
            if (string.IsNullOrWhiteSpace(zone) || zone.Length > 120) throw new VaultException("Choose a valid IANA time zone.");
            // Dry-run the wall-clock rules now; invalid schedules never persist.
            ReminderSchedule.Occurrences(local, zone, repeat, input.OffsetMinutes, null, DateTimeOffset.UtcNow);
        }
        else
        {
            local = "1970-01-01T00:00"; zone = "UTC"; repeat = "none";
        }
        // Validate (and re-validate at execution time) that the action targets a writable record property.
        var actionPath = VaultService.Normalize(input.ActionPath);
        var target = await vaults.ReadAsync(vault, actionPath, ct);
        var value = ParseActionValue(input.ActionValueJson);
        ValidateTarget(target.Text ?? "", input.ActionRowId, input.ActionPropertyId, value);

        var rule = id is null ? new AutomationRule { VaultId = opened.Id, Subject = subject } :
            await db.AutomationRules.SingleOrDefaultAsync(r => r.Id == id && r.VaultId == opened.Id && r.Subject == subject, ct)
                ?? throw new VaultNotFoundException("Automation not found.");
        if (id is not null && revision != rule.Revision) throw new VaultException("Automation changed. Reload before editing.");
        var triggerChanged = id is null || rule.TriggerKind != trigger || rule.LocalDateTime != local ||
            rule.TimeZone != zone || rule.Repeat != repeat || rule.OffsetMinutes != input.OffsetMinutes || rule.Path != path;
        rule.Name = input.Name.Trim(); rule.TriggerKind = trigger; rule.Path = path;
        rule.LocalDateTime = local; rule.TimeZone = zone; rule.Repeat = repeat; rule.OffsetMinutes = input.OffsetMinutes;
        rule.MissedPolicy = trigger == "schedule" ? missed : "latest";
        rule.ActionKind = "set-property"; rule.ActionPath = actionPath;
        rule.ActionRowId = input.ActionRowId; rule.ActionPropertyId = input.ActionPropertyId;
        rule.ActionValueJson = value?.ToJsonString() ?? "null";
        if (triggerChanged)
        {
            // A new trigger starts from now/current revision, so creating or re-pointing a rule never fires
            // retroactively for occurrences or revisions that predate it. Missed-run policy governs what
            // happens to occurrences missed after the cursor is set (while disabled or between sweeps).
            rule.LastProcessedThrough = trigger == "schedule" ? DateTimeOffset.UtcNow : null;
            rule.LastSeenRevision = trigger == "record-change" ? scoped.Revision : 0;
            rule.LastAutomationRevision = 0;
        }
        var now = DateTimeOffset.UtcNow;
        if (id is null)
        {
            if (await db.AutomationRules.CountAsync(r => r.Subject == subject && r.VaultId == opened.Id, ct) >= MaxRulesPerVault)
                throw new VaultException($"A vault supports up to {MaxRulesPerVault} personal automations.");
            rule.CreatedAt = now; rule.UpdatedAt = now;
            db.AutomationRules.Add(rule);
        }
        else { rule.Revision++; rule.UpdatedAt = now; }
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw new VaultException("Automation changed. Reload before editing."); }
        return rule;
    }

    public async Task<AutomationRule> SetEnabledAsync(string vault, Guid id, bool enabled, long revision, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        var rule = await db.AutomationRules.SingleOrDefaultAsync(r => r.Id == id && r.VaultId == opened.Id && r.Subject == subject, ct)
            ?? throw new VaultNotFoundException("Automation not found.");
        if (revision != rule.Revision) throw new VaultException("Automation changed. Reload before editing.");
        // Disabled rules never execute; their cursor does not advance, so on resume the missed-run policy applies.
        rule.Enabled = enabled; rule.Revision++; rule.UpdatedAt = DateTimeOffset.UtcNow;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw new VaultException("Automation changed. Reload before editing."); }
        return rule;
    }

    public async Task DeleteAsync(string vault, Guid id, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        await db.AutomationRules.Where(r => r.Id == id && r.Subject == subject && r.VaultId == opened.Id).ExecuteDeleteAsync(ct);
    }

    public async Task<IReadOnlyList<AutomationRun>> RunsAsync(string vault, CancellationToken ct)
    {
        var subject = Subject;
        var opened = await vaults.OpenAsync(vault, ct);
        var runs = await db.AutomationRuns.AsNoTracking()
            .Where(run => run.Subject == subject && run.VaultId == opened.Id).ToListAsync(ct);
        return runs.OrderByDescending(run => run.CreatedAt).Take(50).ToList();
    }

    public async Task<AutomationRun> RetryRunAsync(string vault, Guid runId, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        var run = await db.AutomationRuns.SingleOrDefaultAsync(r => r.Id == runId && r.Subject == subject && r.VaultId == opened.Id, ct)
            ?? throw new VaultNotFoundException("Automation run not found.");
        if (run.Status is not ("failed" or "cancelled"))
            throw new VaultException("Only a failed or cancelled run can be retried.");
        run.Status = "pending"; run.NextRetryAt = DateTimeOffset.UtcNow; run.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return run;
    }

    public async Task<AutomationRun> CancelRunAsync(string vault, Guid runId, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        var run = await db.AutomationRuns.SingleOrDefaultAsync(r => r.Id == runId && r.Subject == subject && r.VaultId == opened.Id, ct)
            ?? throw new VaultNotFoundException("Automation run not found.");
        if (run.Status is not ("pending" or "failed"))
            throw new VaultException("Only a pending or failed run can be cancelled.");
        run.Status = "cancelled"; run.NextRetryAt = null; run.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return run;
    }

    // One sweep: process due occurrences/fired revisions and due retries for the caller's enabled rules.
    // Returns the runs created or attempted in this sweep. Safe to call repeatedly: occurrence uniqueness
    // and per-attempt command keys deduplicate, and the set-property action itself is idempotent.
    public async Task<IReadOnlyList<AutomationRun>> RunDueAsync(string vault, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        var vaultName = opened.Name;
        var now = DateTimeOffset.UtcNow;
        var rules = (await db.AutomationRules
            .Where(r => r.Subject == subject && r.VaultId == opened.Id && r.Enabled)
            .ToListAsync(ct)).OrderBy(r => r.CreatedAt).ToList();
        var processed = new List<AutomationRun>();
        var executions = 0;
        foreach (var rule in rules)
        {
            if (executions >= MaxExecutionsPerSweep) break;
            if (rule.TriggerKind == "schedule")
            {
                var from = rule.LastProcessedThrough ?? DateTimeOffset.MinValue;
                var due = ReminderSchedule.Between(rule.LocalDateTime, rule.TimeZone, rule.Repeat,
                    rule.OffsetMinutes, from, now, 500);
                if (due.Length > 0)
                {
                    var execute = due.Where((_, i) => rule.MissedPolicy switch {
                        "skip" => false,
                        "latest" => i == due.Length - 1,
                        _ => i < MaxAllExecutionsPerRule,
                    }).ToList();
                    foreach (var occurrence in due)
                    {
                        var key = OccurrenceKey(occurrence);
                        var existing = await FindRunAsync(rule, key, ct);
                        if (existing is null)
                        {
                            var run = new AutomationRun {
                                RuleId = rule.Id, VaultId = rule.VaultId, Subject = subject,
                                Occurrence = key,
                                Status = execute.Contains(occurrence) ? "pending" : "skipped",
                                CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow,
                            };
                            db.AutomationRuns.Add(run);
                            existing = run;
                            if (run.Status == "pending") processed.Add(run);
                        }
                        else if (execute.Contains(occurrence) && existing.Status is "pending" or "failed")
                        {
                            processed.Add(existing);
                        }
                        // Advance the durable cursor in the same save as the run insert/history.
                        rule.LastProcessedThrough = occurrence; rule.UpdatedAt = DateTimeOffset.UtcNow;
                        await SaveRunAndCursorAsync(execute.Contains(occurrence) ? existing : null, ct);
                    }
                }
            }
            else
            {
                var scoped = await db.VaultFiles.AsNoTracking()
                    .FirstOrDefaultAsync(f => f.VaultId == opened.Id && f.Path == rule.Path && !f.IsFolder, ct);
                if (scoped is not null && scoped.Revision != rule.LastSeenRevision)
                {
                    if (scoped.Revision == rule.LastAutomationRevision && rule.ActionPath == rule.Path)
                    {
                        // Our own action write: advance the cursor silently so automations cannot trigger themselves.
                        rule.LastSeenRevision = scoped.Revision; rule.UpdatedAt = DateTimeOffset.UtcNow;
                        await db.SaveChangesAsync(ct);
                    }
                    else
                    {
                        var key = $"rev:{scoped.Revision}";
                        var existing = await FindRunAsync(rule, key, ct);
                        if (existing is null)
                        {
                            existing = new AutomationRun {
                                RuleId = rule.Id, VaultId = rule.VaultId, Subject = subject,
                                Occurrence = key, Status = "pending",
                                CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow,
                            };
                            db.AutomationRuns.Add(existing);
                            processed.Add(existing);
                        }
                        else if (existing.Status is "pending" or "failed") processed.Add(existing);
                        rule.LastSeenRevision = scoped.Revision; rule.UpdatedAt = DateTimeOffset.UtcNow;
                        await SaveRunAndCursorAsync(existing, ct);
                    }
                }
            }
            // Due retries (backoff elapsed or owner-retried) for this rule, oldest first.
            // Due-retry comparison stays in memory: SQLite cannot translate DateTimeOffset comparisons.
            var retries = (await db.AutomationRuns
                .Where(r => r.RuleId == rule.Id && r.Subject == subject &&
                    (r.Status == "pending" || r.Status == "failed"))
                .ToListAsync(ct))
                .Where(r => r.Status == "pending" || (r.NextRetryAt != null && r.NextRetryAt <= now))
                .OrderBy(r => r.CreatedAt).Take(32).ToList();
            foreach (var run in retries)
            {
                if (!processed.Contains(run)) processed.Add(run);
            }
        }
        foreach (var run in processed.ToList())
        {
            if (executions >= MaxExecutionsPerSweep) break;
            if (run.Status is not ("pending" or "failed")) continue;
            executions++;
            await AttemptAsync(vaultName, run, ct);
        }
        return processed;
    }

    private async Task<AutomationRun?> FindRunAsync(AutomationRule rule, string occurrence, CancellationToken ct) =>
        await db.AutomationRuns.FirstOrDefaultAsync(r => r.RuleId == rule.Id && r.Occurrence == occurrence, ct);

    private async Task SaveRunAndCursorAsync(AutomationRun? run, CancellationToken ct)
    {
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { db.ChangeTracker.Clear(); }
    }

    public static string OccurrenceKey(DateTimeOffset at) =>
        at.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss'Z'", CultureInfo.InvariantCulture);

    public static DateTimeOffset? NextRetry(DateTimeOffset now, int attempts)
    {
        if (attempts >= MaxAttempts) return null;
        var minutes = BackoffMinutes[Math.Min(attempts - 1, BackoffMinutes.Length - 1)];
        return now.AddMinutes(minutes);
    }

    private async Task AttemptAsync(string vaultName, AutomationRun run, CancellationToken ct)
    {
        var rule = await db.AutomationRules.AsNoTracking().SingleOrDefaultAsync(r => r.Id == run.RuleId, ct);
        if (rule is null || !rule.Enabled)
        {
            run.Status = "cancelled"; run.NextRetryAt = null; run.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            return;
        }
        // Permission revocation stops subsequent runs: the write goes through CommandService's writer check
        // under the caller's access context, and rules/runs are always scoped to the owning subject.
        run.Attempts++;
        var key = $"auto-{run.Id:N}-a{run.Attempts}";
        run.CommandKey = key;
        try
        {
            var target = await vaults.ReadAsync(vaultName, rule.ActionPath, ct);
            var value = ParseActionValue(rule.ActionValueJson);
            var newText = BuildTargetText(target.Text ?? "", rule.ActionRowId, rule.ActionPropertyId, value);
            var result = await commands.Submit(vaultName, key,
                [new CommandOperation("update", rule.ActionPath, newText, target.Revision)], ct);
            run.Status = "succeeded"; run.LastError = null; run.NextRetryAt = null; run.UpdatedAt = DateTimeOffset.UtcNow;
            var written = result.Files.FirstOrDefault(f => f.Path == rule.ActionPath)?.Revision ?? target.Revision + 1;
            var tracked = await db.AutomationRules.SingleOrDefaultAsync(r => r.Id == rule.Id, ct);
            if (tracked is not null) { tracked.LastAutomationRevision = written; tracked.UpdatedAt = DateTimeOffset.UtcNow; }
            await db.SaveChangesAsync(ct);
        }
        catch (Exception ex) when (ex is VaultException or JsonException or FormatException or ArgumentException or KeyNotFoundException or InvalidOperationException)
        {
            run.Status = "failed";
            run.LastError = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
            run.NextRetryAt = NextRetry(DateTimeOffset.UtcNow, run.Attempts);
            run.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
        }
    }

    private static JsonNode? ParseActionValue(string? json)
    {
        try { return JsonNode.Parse(string.IsNullOrWhiteSpace(json) ? "null" : json!); }
        catch (JsonException) { throw new VaultException("The automation value must be one JSON value (for example 42, \"Done\" or true)."); }
    }

    // The action may only write simple record properties. Calculated/formula, relation, file, rich and button
    // properties are rejected here and again at execution time, so a later schema change cannot turn a rule
    // into a formula-writing or loop-prone trigger.
    private static void ValidateTarget(string text, string rowId, string propertyId, JsonNode? value)
    {
        string type;
        JsonObject? property;
        try
        {
            var root = JsonNode.Parse(text)?.AsObject() ?? throw new VaultException("The automation target is not a database.");
            var properties = root["properties"]?.AsArray() ?? throw new VaultException("The automation target is not a database.");
            property = properties.OfType<JsonObject>().FirstOrDefault(p => p["id"]?.GetValue<string>() == propertyId);
            if (property is null) throw new VaultException("The automation property no longer exists on the target database.");
            type = property["type"]?.GetValue<string>() ?? "";
            if (type is not ("title" or "text" or "number" or "checkbox" or "date" or "select"))
                throw new VaultException("Automation actions cannot write calculated, relation, file, rich or button properties.");
            var rows = root["rows"]?.AsArray() ?? throw new VaultException("The automation target is not a database.");
            if (!rows.OfType<JsonObject>().Any(r => r["id"]?.GetValue<string>() == rowId))
                throw new VaultException("The automation record no longer exists on the target database.");
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException)
        {
            throw new VaultException("The automation target is not a database.");
        }
        if (value is null || value.GetValueKind() == JsonValueKind.Null) return;
        var valid = type switch
        {
            "number" => value is JsonValue v && v.GetValueKind() == JsonValueKind.Number && double.TryParse(v.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && double.IsFinite(d),
            "checkbox" => value is JsonValue v && v.GetValueKind() is JsonValueKind.True or JsonValueKind.False,
            "date" => value is JsonValue v && v.GetValueKind() == JsonValueKind.String && (DateOnly.TryParse(v.GetValue<string>(), CultureInfo.InvariantCulture, DateTimeStyles.None, out _) || DateTimeOffset.TryParse(v.GetValue<string>(), CultureInfo.InvariantCulture, DateTimeStyles.None, out _)),
            _ => value is JsonValue v && v.GetValueKind() == JsonValueKind.String,
        };
        if (!valid) throw new VaultException($"The automation value does not match the {type} property type.");
        if (type == "select" && property?["options"] is JsonArray options && options.Count > 0 &&
            options.All(o => o is JsonValue ov && ov.GetValueKind() == JsonValueKind.String))
        {
            var wanted = value!.GetValue<string>();
            if (!options.Any(o => o!.AsValue().GetValue<string>() == wanted))
                throw new VaultException("The automation value is not one of the select property options.");
        }
    }

    private static string BuildTargetText(string text, string rowId, string propertyId, JsonNode? value)
    {
        JsonObject root;
        try { root = JsonNode.Parse(text)?.AsObject() ?? throw new VaultException("The automation target is not a database."); }
        catch (JsonException) { throw new VaultException("The automation target is not a database."); }
        ValidateTarget(text, rowId, propertyId, value);
        var rows = root["rows"]!.AsArray();
        var row = rows.OfType<JsonObject>().First(r => r["id"]?.GetValue<string>() == rowId);
        var values = row["values"]?.AsObject();
        if (values is null) { values = new JsonObject(); row["values"] = values; }
        values[propertyId] = value?.DeepClone();
        return root.ToJsonString();
    }
}
