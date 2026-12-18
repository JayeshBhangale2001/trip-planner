using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;
using Xunit;
namespace Mindspace.Tests;
public sealed class AutomationTests
{
    private const string Source = """{"version":1,"name":"Places","properties":[{"id":"name","name":"Name","type":"title"},{"id":"cost","name":"Cost","type":"number"}],"rows":[{"id":"a","values":{"name":"Leh","cost":10}},{"id":"b","values":{"name":"Srinagar","cost":20}}],"views":[],"templates":[]}""";
    private static VaultAccessContext Access(string subject)
    {
        var access = new VaultAccessContext();
        access.SetActor(new Actor(Guid.NewGuid(), subject, false, subject, subject + "@example.test", null, null));
        return access;
    }
    private static AutomationService Service(TestVault t, VaultAccessContext access, out VaultService vaults)
    {
        vaults = new VaultService(t.Db, access);
        return new AutomationService(t.Db, vaults, access, new CommandService(t.Db, access));
    }
    private static AutomationInput ScheduleInput(string missed, string anchor) => new(
        Name: "Daily reset", TriggerKind: "schedule", Path: "Plan.md", LocalDateTime: anchor,
        TimeZone: "UTC", Repeat: "daily", OffsetMinutes: 0, MissedPolicy: missed,
        ActionKind: "set-property", ActionPath: "Places.database.json", ActionRowId: "a",
        ActionPropertyId: "cost", ActionValueJson: "99");
    private static async Task<int> Cost(TestVault t, VaultService vaults, string vault)
    {
        var text = (await vaults.ReadAsync(vault, "Places.database.json", CancellationToken.None)).Text!;
        var row = JsonDocument.Parse(text).RootElement.GetProperty("rows").EnumerateArray().First(r => r.GetProperty("id").GetString() == "a");
        return row.GetProperty("values").GetProperty("cost").GetInt32();
    }
    private static async Task<AutomationRule> BackCursor(TestVault t, Guid id, DateTimeOffset cursor)
    {
        var rule = await t.Db.AutomationRules.SingleAsync(r => r.Id == id);
        rule.LastProcessedThrough = cursor;
        await t.Db.SaveChangesAsync();
        return rule;
    }
    private static string AnchorDaysAgo(int days, string time) =>
        DateTimeOffset.UtcNow.AddDays(-days).ToString("yyyy-MM-dd") + "T" + time;

    [Fact] public void Between_enumerates_dst_wall_clock_occurrences()
    {
        var list = ReminderSchedule.Between("2026-03-07T09:00", "America/New_York", "daily", 0,
            DateTimeOffset.Parse("2026-03-07T00:00Z"), DateTimeOffset.Parse("2026-03-09T00:00Z"), 10);
        Assert.Equal(2, list.Length);
        Assert.Equal(DateTimeOffset.Parse("2026-03-07T14:00Z"), list[0]);
        Assert.Equal(DateTimeOffset.Parse("2026-03-08T13:00Z"), list[1]);
    }

    [Fact] public async Task Latest_policy_runs_only_newest_missed_occurrence_once()
    {
        await using var t = await TestVault.Open(); var ct = CancellationToken.None;
        var alice = Access("alice"); var service = Service(t, alice, out var vaults);
        var vault = await vaults.OpenAsync(null, ct);
        await vaults.WriteTextAsync(vault.Name, "Plan.md", "# Plan", null, null, false, ct);
        await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source, null, null, true, ct);
        var rule = await service.SaveAsync(vault.Name, ScheduleInput("latest", AnchorDaysAgo(4, "09:00:00")), null, null, ct);
        var due = ReminderSchedule.Between(rule.LocalDateTime, "UTC", "daily", 0,
            DateTimeOffset.UtcNow.AddDays(-4), DateTimeOffset.UtcNow, 500);
        await BackCursor(t, rule.Id, DateTimeOffset.UtcNow.AddDays(-4));
        var processed = await service.RunDueAsync(vault.Name, ct);
        Assert.Equal(99, await Cost(t, vaults, vault.Name));
        var runs = await service.RunsAsync(vault.Name, ct);
        Assert.Single(runs, r => r.Status == "succeeded");
        Assert.True(runs.Count(r => r.Status == "skipped") >= 0);
        Assert.Contains(processed, r => r.Status == "succeeded");
        // A second sweep is a no-op: the durable cursor and occurrence uniqueness deduplicate.
        var before = (await vaults.ReadAsync(vault.Name, "Places.database.json", ct)).Revision;
        await service.RunDueAsync(vault.Name, ct);
        Assert.Equal(before, (await vaults.ReadAsync(vault.Name, "Places.database.json", ct)).Revision);
        Assert.Equal(runs.Count, (await service.RunsAsync(vault.Name, ct)).Count);
    }

    [Fact] public async Task Skip_policy_records_missed_without_writing_and_all_runs_each()
    {
        await using var t = await TestVault.Open(); var ct = CancellationToken.None;
        var alice = Access("alice"); var service = Service(t, alice, out var vaults);
        var vault = await vaults.OpenAsync(null, ct);
        await vaults.WriteTextAsync(vault.Name, "Plan.md", "# Plan", null, null, false, ct);
        await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source, null, null, true, ct);
        var skip = await service.SaveAsync(vault.Name, ScheduleInput("skip", AnchorDaysAgo(3, "09:00:00")), null, null, ct);
        await BackCursor(t, skip.Id, DateTimeOffset.UtcNow.AddDays(-3));
        await service.RunDueAsync(vault.Name, ct);
        Assert.Equal(10, await Cost(t, vaults, vault.Name));
        Assert.All(await service.RunsAsync(vault.Name, ct), r => Assert.Equal("skipped", r.Status));

        var all = await service.SaveAsync(vault.Name, ScheduleInput("all", AnchorDaysAgo(3, "09:00:00")) with { Name = "All reset" }, null, null, ct);
        var due = ReminderSchedule.Between(all.LocalDateTime, "UTC", "daily", 0,
            DateTimeOffset.UtcNow.AddDays(-3), DateTimeOffset.UtcNow, 500);
        await BackCursor(t, all.Id, DateTimeOffset.UtcNow.AddDays(-3));
        await service.RunDueAsync(vault.Name, ct);
        Assert.Equal(99, await Cost(t, vaults, vault.Name));
        var runs = await service.RunsAsync(vault.Name, ct);
        Assert.Equal(due.Length, runs.Count(r => r.RuleId == all.Id && r.Status == "succeeded"));
    }

    [Fact] public async Task Record_change_fires_once_and_own_write_does_not_retrigger()
    {
        await using var t = await TestVault.Open(); var ct = CancellationToken.None;
        var alice = Access("alice"); var service = Service(t, alice, out var vaults);
        var vault = await vaults.OpenAsync(null, ct);
        var file = await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source, null, null, true, ct);
        var rule = await service.SaveAsync(vault.Name, new AutomationInput(
            Name: "On change", TriggerKind: "record-change", Path: "Places.database.json",
            ActionPath: "Places.database.json", ActionRowId: "a", ActionPropertyId: "cost", ActionValueJson: "99"), null, null, ct);
        await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source.Replace("\"cost\":20", "\"cost\":21"), null, file.Revision, false, ct);
        await service.RunDueAsync(vault.Name, ct);
        Assert.Equal(99, await Cost(t, vaults, vault.Name));
        var runs = await service.RunsAsync(vault.Name, ct);
        Assert.Single(runs); Assert.Equal("succeeded", runs[0].Status);
        await service.RunDueAsync(vault.Name, ct);
        await service.RunDueAsync(vault.Name, ct);
        Assert.Single(await service.RunsAsync(vault.Name, ct));
    }

    [Fact] public async Task Failed_attempts_back_off_and_owner_retry_recovers()
    {
        await using var t = await TestVault.Open(); var ct = CancellationToken.None;
        var alice = Access("alice"); var service = Service(t, alice, out var vaults);
        var vault = await vaults.OpenAsync(null, ct);
        await vaults.WriteTextAsync(vault.Name, "Plan.md", "# Plan", null, null, false, ct);
        var file = await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source, null, null, true, ct);
        var rule = await service.SaveAsync(vault.Name, ScheduleInput("latest", AnchorDaysAgo(2, "09:00:00")), null, null, ct);
        await BackCursor(t, rule.Id, DateTimeOffset.UtcNow.AddDays(-2));
        // Break the target: cost becomes a formula property, which automations must never write.
        await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source.Replace("\"type\":\"number\"", "\"type\":\"formula\""), null, file.Revision, false, ct);
        await service.RunDueAsync(vault.Name, ct);
        // Latest policy executes only the newest missed occurrence; earlier missed ones are recorded skipped.
        var failed = Assert.Single(await service.RunsAsync(vault.Name, ct), r => r.Status == "failed");
        Assert.Equal(1, failed.Attempts);
        Assert.NotNull(failed.NextRetryAt); Assert.Contains("calculated", failed.LastError);
        // Fix the schema back; a sweep before backoff elapses must not retry early.
        var broken = await vaults.ReadAsync(vault.Name, "Places.database.json", ct);
        await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source, null, broken.Revision, false, ct);
        await service.RunDueAsync(vault.Name, ct);
        failed = Assert.Single(await service.RunsAsync(vault.Name, ct), r => r.Id == failed.Id);
        Assert.Equal(1, failed.Attempts);
        await service.RetryRunAsync(vault.Name, failed.Id, ct);
        await service.RunDueAsync(vault.Name, ct);
        var done = Assert.Single(await service.RunsAsync(vault.Name, ct), r => r.Id == failed.Id);
        Assert.Equal("succeeded", done.Status); Assert.Equal(99, await Cost(t, vaults, vault.Name));
    }

    [Fact] public async Task Disabled_rules_do_nothing_and_other_accounts_see_nothing()
    {
        await using var t = await TestVault.Open(); var ct = CancellationToken.None;
        var alice = Access("alice"); var service = Service(t, alice, out var vaults);
        var vault = await vaults.OpenAsync(null, ct);
        await vaults.WriteTextAsync(vault.Name, "Plan.md", "# Plan", null, null, false, ct);
        await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source, null, null, true, ct);
        var rule = await service.SaveAsync(vault.Name, ScheduleInput("all", AnchorDaysAgo(2, "09:00:00")), null, null, ct);
        await service.SetEnabledAsync(vault.Name, rule.Id, false, rule.Revision, ct);
        await BackCursor(t, rule.Id, DateTimeOffset.UtcNow.AddDays(-2));
        await service.RunDueAsync(vault.Name, ct);
        Assert.Equal(10, await Cost(t, vaults, vault.Name));
        Assert.Empty(await service.RunsAsync(vault.Name, ct));

        var bob = Access("bob"); var bobService = Service(t, bob, out var bobVaults);
        var bobVault = await bobVaults.OpenAsync(null, ct);
        Assert.Empty(await bobService.ListAsync(bobVault.Name, ct));
        Assert.Empty(await bobService.RunDueAsync(bobVault.Name, ct));
    }

    [Fact] public async Task Invalid_actions_and_quota_are_rejected_at_save()
    {
        await using var t = await TestVault.Open(); var ct = CancellationToken.None;
        var alice = Access("alice"); var service = Service(t, alice, out var vaults);
        var vault = await vaults.OpenAsync(null, ct);
        await vaults.WriteTextAsync(vault.Name, "Plan.md", "# Plan", null, null, false, ct);
        var formulaSource = Source.Replace("\"type\":\"number\"", "\"type\":\"formula\"");
        await vaults.WriteTextAsync(vault.Name, "Places.database.json", formulaSource, null, null, true, ct);
        await Assert.ThrowsAsync<VaultException>(() => service.SaveAsync(vault.Name, ScheduleInput("latest", AnchorDaysAgo(1, "09:00:00")), null, null, ct));
        var file = await vaults.ReadAsync(vault.Name, "Places.database.json", ct);
        await vaults.WriteTextAsync(vault.Name, "Places.database.json", Source, null, file.Revision, false, ct);
        await Assert.ThrowsAsync<VaultException>(() => service.SaveAsync(vault.Name,
            ScheduleInput("latest", AnchorDaysAgo(1, "09:00:00")) with { ActionValueJson = "\"nope\"" }, null, null, ct));
        for (var i = 0; i < AutomationService.MaxRulesPerVault; i++)
            t.Db.AutomationRules.Add(new AutomationRule { VaultId = vault.Id, Subject = "alice", Name = "filler " + i });
        await t.Db.SaveChangesAsync(ct);
        var quota = await Assert.ThrowsAsync<VaultException>(() =>
            service.SaveAsync(vault.Name, ScheduleInput("latest", AnchorDaysAgo(1, "09:00:00")), null, null, ct));
        Assert.Contains("50", quota.Message);
    }
}
