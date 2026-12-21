using Microsoft.EntityFrameworkCore;

namespace Mindspace.Infrastructure.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<AiPreference> AiPreferences => Set<AiPreference>();
    public DbSet<AiUsage> AiUsage => Set<AiUsage>();
    public DbSet<Reminder> Reminders => Set<Reminder>();
    public DbSet<ConnectorCredential> ConnectorCredentials => Set<ConnectorCredential>();
    public DbSet<ConnectorGrant> ConnectorGrants => Set<ConnectorGrant>();
    public DbSet<SmsDevice> SmsDevices => Set<SmsDevice>();
    public DbSet<ReminderRun> ReminderRuns => Set<ReminderRun>();
    public DbSet<AutomationRule> AutomationRules => Set<AutomationRule>();
    public DbSet<AutomationRun> AutomationRuns => Set<AutomationRun>();
    public DbSet<OAuthGrant> OAuthGrants => Set<OAuthGrant>();
    public DbSet<OAuthClient> OAuthClients => Set<OAuthClient>();
    public DbSet<PersonalAccessToken> PersonalAccessTokens => Set<PersonalAccessToken>();
    public DbSet<Vault> Vaults => Set<Vault>();
    public DbSet<VaultFile> VaultFiles => Set<VaultFile>();
    public DbSet<VaultChange> VaultChanges => Set<VaultChange>();
    public DbSet<VaultCommand> VaultCommands => Set<VaultCommand>();
    public DbSet<VaultMember> VaultMembers => Set<VaultMember>();
    public DbSet<VaultInvitation> VaultInvitations => Set<VaultInvitation>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Reminder>(entity =>
        {
            entity.HasIndex(r => new { r.Subject, r.VaultId });
            entity.Property(r => r.Revision).IsConcurrencyToken();
            entity.HasOne<Vault>().WithMany().HasForeignKey(r => r.VaultId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<ReminderRun>(entity =>
        {
            entity.HasIndex(run => new { run.ReminderId, run.Occurrence, run.Outcome }).IsUnique();
            entity.Property(run => run.Subject).HasMaxLength(200);
            entity.Property(run => run.Occurrence).HasMaxLength(40);
            entity.Property(run => run.Outcome).HasMaxLength(20);
            entity.HasOne<Reminder>().WithMany().HasForeignKey(run => run.ReminderId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<AutomationRule>(entity =>
        {
            entity.HasIndex(rule => new { rule.Subject, rule.VaultId });
            entity.Property(rule => rule.Name).HasMaxLength(120);
            entity.Property(rule => rule.TriggerKind).HasMaxLength(20);
            entity.Property(rule => rule.Path).HasMaxLength(1000);
            entity.Property(rule => rule.LocalDateTime).HasMaxLength(40);
            entity.Property(rule => rule.TimeZone).HasMaxLength(120);
            entity.Property(rule => rule.Repeat).HasMaxLength(20);
            entity.Property(rule => rule.MissedPolicy).HasMaxLength(20);
            entity.Property(rule => rule.ActionKind).HasMaxLength(40);
            entity.Property(rule => rule.ActionPath).HasMaxLength(1000);
            entity.Property(rule => rule.ActionRowId).HasMaxLength(200);
            entity.Property(rule => rule.ActionPropertyId).HasMaxLength(200);
            entity.Property(rule => rule.ActionValueJson).HasMaxLength(2000);
            entity.Property(rule => rule.Revision).IsConcurrencyToken();
            entity.HasOne<Vault>().WithMany().HasForeignKey(rule => rule.VaultId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<AutomationRun>(entity =>
        {
            entity.HasIndex(run => new { run.RuleId, run.Occurrence }).IsUnique();
            entity.HasIndex(run => new { run.Subject, run.VaultId });
            entity.Property(run => run.Occurrence).HasMaxLength(60);
            entity.Property(run => run.Status).HasMaxLength(20);
            entity.Property(run => run.LastError).HasMaxLength(500);
            entity.Property(run => run.CommandKey).HasMaxLength(80);
            entity.HasOne<AutomationRule>().WithMany().HasForeignKey(run => run.RuleId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<ConnectorCredential>(entity =>
        {
            entity.HasIndex(item => new { item.Subject, item.Connector }).IsUnique();
            entity.Property(item => item.Subject).HasMaxLength(200);
            entity.Property(item => item.Connector).HasMaxLength(40);
        });
        modelBuilder.Entity<ConnectorGrant>(entity =>
        {
            entity.HasIndex(item => new { item.Subject, item.Connector, item.Action }).IsUnique();
            entity.Property(item => item.Subject).HasMaxLength(200);
            entity.Property(item => item.Connector).HasMaxLength(40);
            entity.Property(item => item.Action).HasMaxLength(80);
        });
        modelBuilder.Entity<SmsDevice>(entity =>
        {
            entity.HasIndex(item => item.TokenHash).IsUnique();
            entity.HasIndex(item => new { item.Subject, item.VaultName });
            entity.Property(item => item.Subject).HasMaxLength(200);
            entity.Property(item => item.VaultName).HasMaxLength(120);
            entity.Property(item => item.Label).HasMaxLength(80);
            entity.Property(item => item.TokenHash).HasMaxLength(64);
            entity.Property(item => item.TokenPrefix).HasMaxLength(16);
        });
        modelBuilder.Entity<OAuthGrant>(entity =>
        {
            entity.HasIndex(g => g.CodeHash).IsUnique();
            entity.HasIndex(g => g.Subject);
            entity.HasIndex(g => g.AccessHash);
            entity.HasIndex(g => g.RefreshHash);
        });
        modelBuilder.Entity<OAuthClient>(entity =>
        {
            entity.HasIndex(c => c.ClientId).IsUnique();
            entity.Property(c => c.ClientId).HasMaxLength(128);
            entity.Property(c => c.ClientName).HasMaxLength(100);
            entity.Property(c => c.TokenEndpointAuthMethod).HasMaxLength(40);
        });

        modelBuilder.Entity<PersonalAccessToken>(entity =>
        {
            entity.HasIndex(token => token.TokenHash).IsUnique();
            entity.Property(token => token.Name).HasMaxLength(80);
            entity.Property(token => token.TokenHash).HasMaxLength(64);
            entity.Property(token => token.TokenPrefix).HasMaxLength(16);
        });

        modelBuilder.Entity<Vault>(entity =>
        {
            entity.HasIndex(vault => vault.Name).IsUnique();
            entity.Property(vault => vault.Name).HasMaxLength(120);
        });

        modelBuilder.Entity<VaultMember>(entity =>
        {
            entity.HasKey(member => new { member.VaultId, member.Subject });
            entity.HasIndex(member => member.Subject);
            entity.HasOne<Vault>().WithMany(vault => vault.Members).HasForeignKey(member => member.VaultId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<VaultInvitation>(entity =>
        {
            entity.HasIndex(invite => invite.CodeHash).IsUnique();
            entity.Property(invite => invite.AcceptedBy).IsConcurrencyToken();
            entity.HasOne<Vault>().WithMany().HasForeignKey(invite => invite.VaultId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<VaultFile>(entity =>
        {
            entity.HasOne(file => file.Vault).WithMany(vault => vault.Files).HasForeignKey(file => file.VaultId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(file => new { file.VaultId, file.Path }).IsUnique();
            entity.HasIndex(file => new { file.VaultId, file.PublicId }).IsUnique();
            entity.Property(file => file.Revision).IsConcurrencyToken();
            entity.Property(file => file.Path).HasMaxLength(1000);
            entity.Property(file => file.PublicId).HasMaxLength(40);
            entity.Property(file => file.ContentType).HasMaxLength(160);
        });

        modelBuilder.Entity<VaultChange>(entity =>
        {
            entity.Property(change => change.Id).ValueGeneratedOnAdd();
            entity.Property(change => change.Path).HasMaxLength(1000);
            entity.HasIndex(change => new { change.VaultId, change.Id });
        });

        modelBuilder.Entity<VaultCommand>(entity =>
        {
            entity.HasIndex(command => new { command.VaultId, command.Actor, command.Key }).IsUnique();
            entity.Property(command => command.Actor).HasMaxLength(200);
            entity.Property(command => command.Key).HasMaxLength(80);
            entity.Property(command => command.Fingerprint).HasMaxLength(64);
            entity.HasOne<Vault>().WithMany().HasForeignKey(command => command.VaultId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
