using Microsoft.EntityFrameworkCore;
using TripPlanner.Domain;

namespace TripPlanner.Infrastructure.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Trip> Trips => Set<Trip>();
    public DbSet<Day> Days => Set<Day>();
    public DbSet<Stop> Stops => Set<Stop>();
    public DbSet<Place> Places => Set<Place>();
    public DbSet<RouteOption> RouteOptions => Set<RouteOption>();
    public DbSet<PackageQuote> PackageQuotes => Set<PackageQuote>();
    public DbSet<Link> Links => Set<Link>();
    public DbSet<Note> Notes => Set<Note>();
    public DbSet<Suggestion> Suggestions => Set<Suggestion>();
    public DbSet<Source> Sources => Set<Source>();
    public DbSet<ChangeLog> ChangeLogs => Set<ChangeLog>();
    public DbSet<IdempotencyRecord> IdempotencyRecords => Set<IdempotencyRecord>();
    public DbSet<PersonalAccessToken> PersonalAccessTokens => Set<PersonalAccessToken>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        foreach (var entity in modelBuilder.Model.GetEntityTypes())
        {
            if (typeof(EntityBase).IsAssignableFrom(entity.ClrType))
            {
                modelBuilder.Entity(entity.ClrType).Property(nameof(EntityBase.FieldMetaJson)).HasColumnType("text");
            }
        }

        modelBuilder.Entity<Trip>(entity =>
        {
            entity.HasIndex(trip => trip.SeedKey).IsUnique();
            entity.Property(trip => trip.Title).HasMaxLength(200);
            entity.Property(trip => trip.Status).HasMaxLength(32);
            entity.Property(trip => trip.Currency).HasMaxLength(3);
            entity.HasQueryFilter(trip => trip.DeletedAt == null);
        });

        modelBuilder.Entity<Day>(entity =>
        {
            entity.HasOne(day => day.Trip).WithMany(trip => trip.Days).HasForeignKey(day => day.TripId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(day => new { day.TripId, day.DayNumber }).IsUnique();
            entity.Property(day => day.Title).HasMaxLength(200);
            entity.HasQueryFilter(day => day.DeletedAt == null);
        });

        modelBuilder.Entity<Stop>(entity =>
        {
            entity.HasOne(stop => stop.Day).WithMany(day => day.Stops).HasForeignKey(stop => stop.DayId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(stop => new { stop.DayId, stop.Seq });
            entity.HasIndex(stop => stop.TripId);
            entity.Property(stop => stop.Name).HasMaxLength(200);
            entity.HasQueryFilter(stop => stop.DeletedAt == null);
        });

        modelBuilder.Entity<Place>(entity =>
        {
            entity.HasIndex(place => place.TripId);
            entity.Property(place => place.Name).HasMaxLength(200);
            entity.HasQueryFilter(place => place.DeletedAt == null);
        });

        modelBuilder.Entity<RouteOption>(entity =>
        {
            entity.HasIndex(route => new { route.TripId, route.Code });
            entity.Property(route => route.Code).HasMaxLength(16);
            entity.Property(route => route.Name).HasMaxLength(200);
            entity.HasQueryFilter(route => route.DeletedAt == null);
        });

        modelBuilder.Entity<PackageQuote>(entity =>
        {
            entity.HasIndex(quote => quote.TripId);
            entity.Property(quote => quote.OperatorName).HasMaxLength(200);
            entity.Property(quote => quote.PackageName).HasMaxLength(200);
            entity.Property(quote => quote.PricePerPerson).HasPrecision(12, 2);
            entity.Property(quote => quote.PriceTotal).HasPrecision(12, 2);
            entity.Property(quote => quote.GstPct).HasPrecision(5, 2);
            entity.HasQueryFilter(quote => quote.DeletedAt == null);
        });

        modelBuilder.Entity<Link>(entity =>
        {
            entity.HasIndex(link => link.TripId);
            entity.Property(link => link.Label).HasMaxLength(300);
            entity.HasQueryFilter(link => link.DeletedAt == null);
        });

        modelBuilder.Entity<Note>(entity =>
        {
            entity.HasIndex(note => note.TripId);
            entity.Property(note => note.Title).HasMaxLength(200);
            entity.HasQueryFilter(note => note.DeletedAt == null);
        });

        modelBuilder.Entity<Suggestion>(entity =>
        {
            entity.HasOne(suggestion => suggestion.Trip).WithMany(trip => trip.Suggestions).HasForeignKey(suggestion => suggestion.TripId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(suggestion => new { suggestion.TripId, suggestion.Status });
            entity.Property(suggestion => suggestion.FieldPath).HasMaxLength(80);
            entity.Property(suggestion => suggestion.Status).HasMaxLength(32);
        });

        modelBuilder.Entity<ChangeLog>(entity =>
        {
            entity.HasIndex(log => new { log.TripId, log.At });
        });

        modelBuilder.Entity<IdempotencyRecord>(entity =>
        {
            entity.HasIndex(record => new { record.ActorId, record.ToolName, record.Key }).IsUnique();
            entity.Property(record => record.Key).HasMaxLength(100);
            entity.Property(record => record.ToolName).HasMaxLength(80);
            entity.Property(record => record.RequestHash).HasMaxLength(64);
        });

        modelBuilder.Entity<PersonalAccessToken>(entity =>
        {
            entity.HasIndex(token => token.TokenHash).IsUnique();
            entity.Property(token => token.Name).HasMaxLength(80);
            entity.Property(token => token.TokenHash).HasMaxLength(64);
            entity.Property(token => token.TokenPrefix).HasMaxLength(16);
        });

        modelBuilder.Entity<Day>().Property(day => day.DriveKmEst).HasPrecision(8, 1);
        modelBuilder.Entity<Day>().Property(day => day.DriveHrsEst).HasPrecision(6, 1);
    }
}
