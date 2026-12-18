using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed record ReminderInput(string Path, string Title, string LocalDateTime, string TimeZone,
    string Repeat = "none", string? Property = null, string? RowId = null, int OffsetMinutes = 0);
public sealed record ReminderView(Reminder Reminder, DateTimeOffset[] Occurrences, string? Warning);

// Schedules are durable; delivery is performed by the user's devices, not a sleeping web server.
public sealed class ReminderService(AppDbContext db, VaultService vaults, VaultAccessContext access)
{
    private string Subject => access.Subject ?? throw new VaultAccessDeniedException();

    public async Task<IReadOnlyList<ReminderView>> ListAsync(string vault, CancellationToken ct)
    {
        var subject = Subject;
        var opened = await vaults.OpenAsync(vault, ct);
        var reminders = await db.Reminders.AsNoTracking().Where(r => r.Subject == subject && r.VaultId == opened.Id).ToListAsync(ct);
        var result = new List<ReminderView>();
        // Bound source-text memory while avoiding one access/lookup round trip per reminder.
        foreach (var batch in reminders.Chunk(8))
        {
            var paths = batch.Select(r => r.Path).Distinct().ToArray();
            var sources = await db.VaultFiles.AsNoTracking().Where(f => f.VaultId == opened.Id && paths.Contains(f.Path))
                .Select(f => new { f.Path, f.Text }).ToDictionaryAsync(f => f.Path, f => f.Text, ct);
            foreach (var reminder in batch)
            {
                try
                {
                    if (!sources.TryGetValue(reminder.Path, out var text)) throw new VaultNotFoundException(reminder.Path);
                    var anchor = SafeAnchor(reminder, text ?? "");
                    var occurrences = reminder.Enabled
                        ? ReminderSchedule.Occurrences(anchor, reminder.TimeZone, reminder.Repeat, reminder.OffsetMinutes, reminder.DismissedThrough, DateTimeOffset.UtcNow)
                        : [];
                    result.Add(new(reminder, occurrences, null));
                }
                catch (Exception ex) when (ex is VaultException or FormatException or JsonException or ArgumentException or KeyNotFoundException or InvalidOperationException)
                {
                    result.Add(new(reminder, [], "The linked page or date is unavailable. Update the reminder or restore the date."));
                }
            }
        }
        return result;
    }

    public async Task<Reminder> SaveAsync(string vault, ReminderInput input, Guid? id, long? revision, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        var path = VaultService.Normalize(input.Path);
        if (string.IsNullOrWhiteSpace(input.TimeZone) || input.TimeZone.Length > 120) throw new VaultException("Choose a valid IANA time zone.");
        if (string.IsNullOrWhiteSpace(input.Title) || input.Title.Length > 200 || input.OffsetMinutes is < -525600 or > 525600)
            throw new VaultException("Use a title up to 200 characters and an offset within one year.");
        if (input.Property?.Length > 120 || input.RowId?.Length > 120 || input.RowId is not null && input.Property is null)
            throw new VaultException("A record reminder requires its date property.");
        var file = await vaults.ReadAsync(vault, path, ct);
        var reminder = id is null ? new Reminder { VaultId = opened.Id, Subject = subject } :
            await db.Reminders.SingleOrDefaultAsync(r => r.Id == id && r.VaultId == opened.Id && r.Subject == subject, ct)
                ?? throw new VaultNotFoundException("Reminder not found.");
        if (id is not null && revision != reminder.Revision) throw new VaultException("Reminder changed. Reload before editing.");
        reminder.Path = path; reminder.Title = input.Title.Trim(); reminder.LocalDateTime = input.LocalDateTime;
        reminder.TimeZone = input.TimeZone; reminder.Repeat = input.Repeat; reminder.Property = input.Property;
        reminder.RowId = input.RowId; reminder.OffsetMinutes = input.OffsetMinutes;
        var anchor = SafeAnchor(reminder, file.Text ?? "");
        ReminderSchedule.Occurrences(anchor, input.TimeZone, input.Repeat, input.OffsetMinutes, null, DateTimeOffset.UtcNow);
        reminder.DismissedThrough = null;
        if (id is null)
        {
            if (await db.Reminders.CountAsync(r => r.Subject == subject && r.VaultId == opened.Id, ct) >= 200)
                throw new VaultException("A vault supports up to 200 personal reminders.");
            db.Reminders.Add(reminder);
        }
        else reminder.Revision++;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw new VaultException("Reminder changed. Reload before editing."); }
        return reminder;
    }

    public async Task DismissAsync(string vault, Guid id, DateTimeOffset through, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        if (through > DateTimeOffset.UtcNow.AddMinutes(1)) throw new VaultException("Only due reminders can be dismissed.");
        // Compare-and-swap keeps the cursor monotonic across simultaneous devices (also on SQLite).
        for (var attempt = 0; attempt < 4; attempt++)
        {
            var current = await db.Reminders.AsNoTracking().SingleOrDefaultAsync(r => r.Id == id && r.Subject == subject && r.VaultId == opened.Id, ct);
            if (current is null || current.DismissedThrough >= through) return;
            var changed = await db.Reminders.Where(r => r.Id == id && r.Subject == subject && r.VaultId == opened.Id && r.Revision == current.Revision)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.DismissedThrough, through).SetProperty(r => r.Revision, current.Revision + 1), ct);
            if (changed == 1)
            {
                await RecordRunAsync(current, through, ct);
                return;
            }
        }
        throw new VaultException("Reminder changed. Try marking it read again.");
    }

    public async Task<Reminder> SetEnabledAsync(string vault, Guid id, bool enabled, long revision, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        var reminder = await db.Reminders.SingleOrDefaultAsync(r => r.Id == id && r.VaultId == opened.Id && r.Subject == subject, ct)
            ?? throw new VaultNotFoundException("Reminder not found.");
        if (revision != reminder.Revision) throw new VaultException("Reminder changed. Reload before editing.");
        reminder.Enabled = enabled;
        reminder.Revision++;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw new VaultException("Reminder changed. Reload before editing."); }
        return reminder;
    }

    public async Task<IReadOnlyList<ReminderRun>> RunsAsync(string vault, CancellationToken ct)
    {
        var subject = Subject;
        var opened = await vaults.OpenAsync(vault, ct);
        var runs = await db.ReminderRuns.AsNoTracking().Where(run => run.Subject == subject && run.VaultId == opened.Id).ToListAsync(ct);
        return runs.OrderByDescending(run => run.CreatedAt).Take(50).ToList();
    }

    private async Task RecordRunAsync(Reminder reminder, DateTimeOffset through, CancellationToken ct)
    {
        var occurrence = through.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss'Z'");
        if (await db.ReminderRuns.AnyAsync(run => run.ReminderId == reminder.Id && run.Occurrence == occurrence && run.Outcome == "dismissed", ct)) return;
        db.ReminderRuns.Add(new ReminderRun
        {
            ReminderId = reminder.Id,
            VaultId = reminder.VaultId,
            Subject = reminder.Subject,
            Occurrence = occurrence,
            Outcome = "dismissed",
            CreatedAt = DateTimeOffset.UtcNow
        });
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { db.ChangeTracker.Clear(); }
    }

    public async Task DeleteAsync(string vault, Guid id, CancellationToken ct)
    {
        var subject = Subject; access.RequireScope("vault:write");
        var opened = await vaults.OpenAsync(vault, ct);
        await db.Reminders.Where(r => r.Id == id && r.Subject == subject && r.VaultId == opened.Id).ExecuteDeleteAsync(ct);
    }

    private static string SafeAnchor(Reminder reminder, string text)
    {
        try { return ResolveAnchor(reminder, text); }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException or FormatException)
        { throw new VaultException("The linked date property or record is missing or invalid."); }
    }

    private static string ResolveAnchor(Reminder reminder, string text)
    {
        if (string.IsNullOrEmpty(reminder.Property)) return reminder.LocalDateTime;
        string? value;
        if (reminder.RowId is not null)
        {
            using var document = JsonDocument.Parse(text);
            var root = document.RootElement;
            if (!root.GetProperty("properties").EnumerateArray().Any(p => p.GetProperty("id").GetString() == reminder.Property && p.GetProperty("type").GetString() == "date"))
                throw new VaultException("Select a date property.");
            var row = root.GetProperty("rows").EnumerateArray().FirstOrDefault(r => r.GetProperty("id").GetString() == reminder.RowId);
            value = row.ValueKind == JsonValueKind.Undefined ? null : row.GetProperty("values").GetProperty(reminder.Property).GetString();
        }
        else
        {
            var (yaml, _) = MarkdownEdit.Split(text);
            value = yaml?.Split('\n').Select(l => l.TrimEnd('\r')).FirstOrDefault(l => l.StartsWith(reminder.Property + ":", StringComparison.Ordinal))?
                [(reminder.Property.Length + 1)..].Trim().Trim('"', '\'');
        }
        if (string.IsNullOrEmpty(value)) throw new VaultException("The date property is empty.");
        // Date properties set the calendar date; the reminder supplies the chosen local time.
        // ISO date/time values retain their written calendar date, regardless of the server's zone.
        DateTime date;
        if (value.Length >= 10 && (value.Length == 10 || DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) && DateOnly.TryParseExact(value[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var calendar))
            date = calendar.ToDateTime(TimeOnly.MinValue);
        else if (!DateTime.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.None, out date))
            throw new VaultException("Invalid date property.");
        var time = ReminderSchedule.ParseLocal(reminder.LocalDateTime).TimeOfDay;
        return date.Date.Add(time).ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture);
    }
}

public static class ReminderSchedule
{
    public static DateTime ParseLocal(string value) => DateTime.TryParseExact(value,
        ["yyyy-MM-ddTHH:mm", "yyyy-MM-ddTHH:mm:ss"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
            ? DateTime.SpecifyKind(date, DateTimeKind.Unspecified) : throw new VaultException("Choose a valid local date and time.");

    public static DateTimeOffset[] Occurrences(string local, string zone, string repeat, int offset,
        DateTimeOffset? dismissed, DateTimeOffset now)
    {
        if (repeat is not ("none" or "daily" or "weekly" or "monthly" or "yearly")) throw new VaultException("Unknown recurrence.");
        TimeZoneInfo tz;
        try { tz = TimeZoneInfo.FindSystemTimeZoneById(zone); }
        catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException) { throw new VaultException("Unknown time zone."); }
        var anchor = ParseLocal(local);
        var result = new List<DateTimeOffset>();
        DateTimeOffset? overdue = null;
        // Seek near the current date, bounded even for very old anchors. Preserve the original day for month-end/leap-year recurrence.
        var seek = TimeZoneInfo.ConvertTime(now.AddDays(-2), tz).DateTime.AddMinutes(offset);
        var n = repeat switch {
            "daily" => Math.Max(0, (seek.Date - anchor.Date).Days - 2),
            "weekly" => Math.Max(0, (seek.Date - anchor.Date).Days / 7 - 2),
            "monthly" => Math.Max(0, (seek.Year-anchor.Year)*12 + seek.Month-anchor.Month - 2),
            "yearly" => Math.Max(0, seek.Year-anchor.Year - 2), _ => 0
        };
        for (var count = 0; count < 500 && result.Count < 32; count++, n++)
        {
            DateTime date;
            try { date = repeat switch { "daily" => anchor.AddDays(n), "weekly" => anchor.AddDays(n*7), "monthly" => anchor.AddMonths(n), "yearly" => anchor.AddYears(n), _ => anchor }; }
            catch (ArgumentOutOfRangeException) { break; }
            // Spring-forward gaps move to the first valid minute; fall-back fires once at the later instant.
            while (tz.IsInvalidTime(date)) date = date.AddMinutes(1);
            var due = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(date, tz)).AddMinutes(-offset);
            if (dismissed is null || due > dismissed)
            {
                if (due <= now) overdue = due;
                else result.Add(due);
            }
            if (repeat == "none") break;
        }
        if (overdue is not null) result.Insert(0, overdue.Value);
        return result.ToArray();
    }
    // All occurrences in (fromExclusive, toInclusive], bounded by cap. Same wall-clock/DST rules as Occurrences.
    // Used by durable automations, which must enumerate every missed occurrence instead of coalescing to the latest.
    public static DateTimeOffset[] Between(string local, string zone, string repeat, int offset,
        DateTimeOffset fromExclusive, DateTimeOffset toInclusive, int cap)
    {
        if (repeat is not ("none" or "daily" or "weekly" or "monthly" or "yearly")) throw new VaultException("Unknown recurrence.");
        TimeZoneInfo tz;
        try { tz = TimeZoneInfo.FindSystemTimeZoneById(zone); }
        catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException) { throw new VaultException("Unknown time zone."); }
        var anchor = ParseLocal(local);
        var result = new List<DateTimeOffset>();
        if (cap <= 0) return result.ToArray();
        // Seek near the window start, bounded even for very old anchors. Preserve the original day for month-end/leap-year recurrence.
        var seek = TimeZoneInfo.ConvertTime(fromExclusive.AddDays(-2), tz).DateTime.AddMinutes(offset);
        var n = repeat switch {
            "daily" => Math.Max(0, (seek.Date - anchor.Date).Days - 2),
            "weekly" => Math.Max(0, (seek.Date - anchor.Date).Days / 7 - 2),
            "monthly" => Math.Max(0, (seek.Year-anchor.Year)*12 + seek.Month-anchor.Month - 2),
            "yearly" => Math.Max(0, seek.Year-anchor.Year - 2), _ => 0
        };
        for (var count = 0; count < 200000 && result.Count < cap; count++, n++)
        {
            DateTime date;
            try { date = repeat switch { "daily" => anchor.AddDays(n), "weekly" => anchor.AddDays(n*7), "monthly" => anchor.AddMonths(n), "yearly" => anchor.AddYears(n), _ => anchor }; }
            catch (ArgumentOutOfRangeException) { break; }
            while (tz.IsInvalidTime(date)) date = date.AddMinutes(1);
            var due = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(date, tz)).AddMinutes(-offset);
            if (due > toInclusive && date > TimeZoneInfo.ConvertTime(toInclusive, tz).DateTime.AddDays(2)) break;
            if (due > fromExclusive && due <= toInclusive) result.Add(due);
            if (repeat == "none") break;
        }
        return result.ToArray();
    }

}
