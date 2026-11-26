using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Vault;
using Xunit;
namespace Mindspace.Tests;
public sealed class ReminderTests
{
    private static DateTimeOffset Utc(string at) => DateTimeOffset.Parse(at);
    [Theory]
    [InlineData("none", "2026-01-31T09:00:00Z")]
    [InlineData("daily", "2026-02-01T09:00:00Z")]
    [InlineData("weekly", "2026-02-07T09:00:00Z")]
    [InlineData("monthly", "2026-02-28T09:00:00Z")]
    [InlineData("yearly", "2027-01-31T09:00:00Z")]
    public void Recurrence_and_one_time(string repeat, string expected)
    {
        var now = Utc("2026-01-31T10:00Z");
        var list = ReminderSchedule.Occurrences("2026-01-31T09:00", "UTC", repeat, 0, null, now);
        Assert.Equal(Utc("2026-01-31T09:00Z"), list[0]);
        Assert.Equal(Utc(expected), list[repeat == "none" ? 0 : 1]);
    }
    [Fact] public void Month_end_does_not_drift_and_leap_year_recovers()
    {
        var list = ReminderSchedule.Occurrences("2026-01-31T09:00", "UTC", "monthly", 0, null, Utc("2026-02-01Z"));
        Assert.Contains(Utc("2026-03-31T09:00Z"), list);
        list = ReminderSchedule.Occurrences("2024-02-29T09:00", "UTC", "yearly", 0, null, Utc("2026-01-01Z"));
        Assert.Contains(Utc("2028-02-29T09:00Z"), list);
    }
    [Fact] public void Dst_and_offsets_use_wall_clock_and_fire_once()
    {
        var list = ReminderSchedule.Occurrences("2026-03-07T09:00", "America/New_York", "daily", 60, null, Utc("2026-03-07T00:00Z"));
        Assert.Equal(Utc("2026-03-07T13:00Z"), list[0]);
        Assert.Equal(Utc("2026-03-08T12:00Z"), list[1]);
        list = ReminderSchedule.Occurrences("2026-11-01T01:30", "America/New_York", "none", 0, null, Utc("2026-11-01T00:00Z"));
        Assert.Single(list); Assert.Equal(Utc("2026-11-01T06:30Z"), list[0]);
        list = ReminderSchedule.Occurrences("2026-03-08T02:30", "America/New_York", "none", 0, null, Utc("2026-03-08T00:00Z"));
        Assert.Equal(Utc("2026-03-08T07:00Z"), list[0]);
    }
    [Fact] public void Old_schedules_are_bounded_and_coalesce_missed_occurrences()
    {
        var list = ReminderSchedule.Occurrences("1900-01-01T09:00", "UTC", "daily", 0, Utc("1900-01-01T09:00Z"), Utc("2026-11-19T10:00Z"));
        Assert.Equal(Utc("2026-11-19T09:00Z"), list[0]); Assert.InRange(list.Length, 2, 33);
        Assert.Empty(ReminderSchedule.Occurrences("2026-01-01T09:00", "UTC", "none", 0, Utc("2026-01-01T09:00Z"), Utc("2026-01-02Z")));
    }
    [Theory]
    [InlineData("bad", "UTC", "none")]
    [InlineData("2026-02-30T09:00", "UTC", "none")]
    [InlineData("2026-01-01T09:00", "Invalid/Zone", "none")]
    [InlineData("2026-01-01T09:00", "UTC", "hourly")]
    public void Invalid_schedules_are_rejected(string local, string zone, string repeat) =>
        Assert.Throws<VaultException>(() => ReminderSchedule.Occurrences(local, zone, repeat, 0, null, DateTimeOffset.UtcNow));
    private static VaultAccessContext Access(string subject, string? scope = null)
    {
        var access = new VaultAccessContext(); access.SetActor(new Actor(Guid.NewGuid(), subject, false, subject, subject+"@example.test", scope is null ? null : Guid.NewGuid(), scope)); return access;
    }
    [Fact] public async Task Personal_reminders_do_not_leak_and_sources_follow_dates()
    {
        await using var t = await TestVault.Open(); var ct = CancellationToken.None;
        var alice = Access("alice"); var vaults = new VaultService(t.Db, alice); var vault = await vaults.OpenAsync(null, ct);
        await vaults.WriteTextAsync(vault.Name, "Plan.md", "---\ndue: 2027-01-02\n---\nTrip", null,null,false,ct);
        var service = new ReminderService(t.Db,vaults,alice);
        var reminder = await service.SaveAsync(vault.Name,new("Plan.md","Trip","2026-01-01T09:00","UTC","none","due"),null,null,ct);
        Assert.Equal(Utc("2027-01-02T09:00Z"), Assert.Single(await service.ListAsync(vault.Name,ct)).Occurrences[0]);
        await vaults.WriteTextAsync(vault.Name,"Plan.md","---\ndue: 2027-02-03\n---",null,null,false,ct);
        Assert.Equal(Utc("2027-02-03T09:00Z"), Assert.Single(await service.ListAsync(vault.Name,ct)).Occurrences[0]);
        var bob = Access("bob"); var bobVaults = new VaultService(t.Db,bob);
        await Assert.ThrowsAsync<VaultNotFoundException>(() => new ReminderService(t.Db,bobVaults,bob).ListAsync(vault.Name,ct));
        await vaults.MoveAsync(vault.Name,"Plan.md","Projects/Trip.md",ct);
        Assert.Equal("Projects/Trip.md", Assert.Single(await service.ListAsync(vault.Name,ct)).Reminder.Path);
        await vaults.DeleteAsync(vault.Name,"Projects/Trip.md",ct);
        var broken = Assert.Single(await service.ListAsync(vault.Name,ct)); Assert.NotNull(broken.Warning); Assert.Empty(broken.Occurrences);
        await service.DeleteAsync(vault.Name,reminder.Id,ct); Assert.Empty(await service.ListAsync(vault.Name,ct));
    }
    [Fact] public async Task Database_date_changes_missing_sources_and_revision_conflicts()
    {
        await using var t=await TestVault.Open(); var a=Access("alice"); var v=new VaultService(t.Db,a); var ct=CancellationToken.None;
        var vault=await v.OpenAsync(null,ct);
        const string data = """{"properties":[{"id":"due","type":"date"}],"rows":[{"id":"r1","values":{"due":"2027-06-10"}}]}""";
        await v.WriteTextAsync(vault.Name,"Tasks.database.json",data,null,null,false,ct);
        var service=new ReminderService(t.Db,v,a);
        var input=new ReminderInput("Tasks.database.json","Task","2026-01-01T10:00","Asia/Kolkata","weekly","due","r1",60);
        var reminder=await service.SaveAsync(vault.Name,input,null,null,ct);
        var item=Assert.Single(await service.ListAsync(vault.Name,ct));
        Assert.Equal(Utc("2027-06-10T03:30Z"),item.Occurrences[0]);
        await Assert.ThrowsAsync<VaultException>(() => service.SaveAsync(vault.Name,input,reminder.Id,0,ct));
        await v.WriteTextAsync(vault.Name,"Tasks.database.json",data.Replace("2027-06-10","2027-07-11"),null,null,false,ct);
        Assert.Equal(Utc("2027-07-11T03:30Z"),Assert.Single(await service.ListAsync(vault.Name,ct)).Occurrences[0]);
        await v.WriteTextAsync(vault.Name,"Tasks.database.json",data.Replace("2027-06-10","2027-06-10T23:00:00-08:00"),null,null,false,ct);
        Assert.Equal(Utc("2027-06-10T03:30Z"),Assert.Single(await service.ListAsync(vault.Name,ct)).Occurrences[0]);
        await v.WriteTextAsync(vault.Name,"Tasks.database.json",data.Replace("2027-06-10","2027-06-10nonsense"),null,null,false,ct);
        Assert.NotNull(Assert.Single(await service.ListAsync(vault.Name,ct)).Warning);
        await v.WriteTextAsync(vault.Name,"Tasks.database.json","{}",null,null,false,ct);
        Assert.NotNull(Assert.Single(await service.ListAsync(vault.Name,ct)).Warning);
        await Assert.ThrowsAsync<VaultException>(() => service.SaveAsync(vault.Name,input,null,null,ct));
    }
    [Fact] public async Task Dismiss_is_monotonic_and_private_even_in_shared_vaults()
    {
        await using var t=await TestVault.Open(); var a=Access("alice"); var v=new VaultService(t.Db,a); var ct=CancellationToken.None;
        var vault=await v.OpenAsync(null,ct); await v.WriteTextAsync(vault.Name,"Page.md","",null,null,false,ct);
        var service=new ReminderService(t.Db,v,a);
        var reminder=await service.SaveAsync(vault.Name,new("Page.md","Past","2026-01-01T09:00","UTC"),null,null,ct);
        var b=Access("bob");var bv=new VaultService(t.Db,b);
        t.Db.VaultMembers.Add(new() {VaultId=vault.Id,Subject="bob",Email="bob@example.test",Role="viewer"}); await t.Db.SaveChangesAsync(ct);
        var bob=new ReminderService(t.Db,bv,b);
        Assert.Empty(await bob.ListAsync(vault.Name,ct));
        await bob.DeleteAsync(vault.Name,reminder.Id,ct); Assert.Single(await service.ListAsync(vault.Name,ct));
        await service.DismissAsync(vault.Name,reminder.Id,Utc("2026-01-02Z"),ct);
        await service.DismissAsync(vault.Name,reminder.Id,Utc("2026-01-01Z"),ct);
        Assert.Empty(Assert.Single(await service.ListAsync(vault.Name,ct)).Occurrences);
        await Assert.ThrowsAsync<VaultException>(() => service.DismissAsync(vault.Name,reminder.Id,DateTimeOffset.UtcNow.AddDays(1),ct));
    }
    [Fact] public async Task Anonymous_and_readonly_delegations_cannot_create_reminders()
    {
        await using var t=await TestVault.Open(); var access=Access("alice"); var vaults=new VaultService(t.Db,access); var ct=CancellationToken.None;
        var vault=await vaults.OpenAsync(null,ct); await vaults.WriteTextAsync(vault.Name,"Page.md","",null,null,false,ct);
        var input = new ReminderInput("Page.md","Test","2027-01-01T09:00","UTC");
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => new ReminderService(t.Db,t.Vault,new()).SaveAsync(vault.Name,input,null,null,ct));
        var read=Access("alice","vault:read");
        await Assert.ThrowsAsync<VaultAccessDeniedException>(() => new ReminderService(t.Db,new(t.Db,read),read).SaveAsync(vault.Name,input,null,null,ct));
    }
    [Fact]
    public async Task Paused_reminders_do_not_occur_and_dismissals_are_recorded_once()
    {
        await using var t = await TestVault.Open();
        var alice = Access("alice");
        var vaults = new VaultService(t.Db, alice);
        var ct = CancellationToken.None;
        var vault = await vaults.OpenAsync(null, ct);
        await vaults.WriteTextAsync(vault.Name, "Page.md", "Stay", null, null, false, ct);
        var service = new ReminderService(t.Db, vaults, alice);
        var reminder = await service.SaveAsync(vault.Name, new("Page.md", "Trip", "2026-01-01T09:00", "UTC", "daily"), null, null, ct);
        var paused = await service.SetEnabledAsync(vault.Name, reminder.Id, false, reminder.Revision, ct);
        var listed = Assert.Single(await service.ListAsync(vault.Name, ct));
        Assert.False(listed.Reminder.Enabled);
        Assert.Empty(listed.Occurrences);
        Assert.Equal("Stay", (await vaults.ReadAsync(vault.Name, "Page.md", ct)).Text);
        var resumed = await service.SetEnabledAsync(vault.Name, reminder.Id, true, paused.Revision, ct);
        Assert.NotEmpty(Assert.Single(await service.ListAsync(vault.Name, ct)).Occurrences);
        await service.DismissAsync(vault.Name, reminder.Id, Utc("2026-01-02T00:00:00Z"), ct);
        await service.DismissAsync(vault.Name, reminder.Id, Utc("2026-01-02T00:00:00Z"), ct);
        var runs = await service.RunsAsync(vault.Name, ct);
        var run = Assert.Single(runs);
        Assert.Equal("dismissed", run.Outcome);
        Assert.Equal("2026-01-02T00:00:00Z", run.Occurrence);
        t.Db.VaultMembers.Add(new() { VaultId = vault.Id, Subject = "bob", Email = "bob@example.test", Role = "viewer" });
        await t.Db.SaveChangesAsync(ct);
        var bob = Access("bob");
        Assert.Empty(await new ReminderService(t.Db, new VaultService(t.Db, bob), bob).RunsAsync(vault.Name, ct));
        await Assert.ThrowsAsync<VaultException>(() => service.SetEnabledAsync(vault.Name, reminder.Id, false, resumed.Revision, ct));
    }
}
