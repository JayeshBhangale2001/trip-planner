using Microsoft.EntityFrameworkCore;

namespace TripPlanner.Infrastructure.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<PersonalAccessToken> PersonalAccessTokens => Set<PersonalAccessToken>();
    public DbSet<Vault> Vaults => Set<Vault>();
    public DbSet<VaultFile> VaultFiles => Set<VaultFile>();
    public DbSet<VaultChange> VaultChanges => Set<VaultChange>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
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

        modelBuilder.Entity<VaultFile>(entity =>
        {
            entity.HasOne(file => file.Vault).WithMany(vault => vault.Files).HasForeignKey(file => file.VaultId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(file => new { file.VaultId, file.Path }).IsUnique();
            entity.Property(file => file.Path).HasMaxLength(1000);
            entity.Property(file => file.ContentType).HasMaxLength(160);
        });

        modelBuilder.Entity<VaultChange>(entity =>
        {
            entity.Property(change => change.Id).ValueGeneratedOnAdd();
            entity.Property(change => change.Path).HasMaxLength(1000);
            entity.HasIndex(change => new { change.VaultId, change.Id });
        });
    }
}
