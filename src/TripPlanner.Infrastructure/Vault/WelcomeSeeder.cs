using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using TripPlanner.Infrastructure.Data;

namespace TripPlanner.Infrastructure.Vault;

public sealed class WelcomeSeeder(AppDbContext db, IHostEnvironment environment)
{
    public async Task SeedAsync(CancellationToken ct)
    {
        var directory = Locate();
        if (directory is null) return;
        await SeedDirectoryAsync(db, directory, ct);
    }

    public static async Task SeedDirectoryAsync(AppDbContext db, string directory, CancellationToken ct)
    {
        var vault = await db.Vaults.FirstOrDefaultAsync(item => item.Name == VaultService.DefaultName, ct);
        if (vault is null)
        {
            vault = new Data.Vault
            {
                Id = Guid.CreateVersion7(),
                Name = VaultService.DefaultName,
                Revision = 0,
                CreatedAt = DateTimeOffset.UtcNow
            };
            db.Vaults.Add(vault);
            await db.SaveChangesAsync(ct);
        }

        if (await db.VaultFiles.AnyAsync(file => file.VaultId == vault.Id && !file.IsFolder, ct)) return;
        var service = new VaultService(db);
        foreach (var file in Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories))
        {
            var relative = Path.GetRelativePath(directory, file).Replace('\\', '/');
            if (relative.Split('/').Contains(".git")) continue;
            var bytes = await File.ReadAllBytesAsync(file, ct);
            await service.WriteBytesAsync(VaultService.DefaultName, relative, bytes, VaultService.ContentType(relative), null, ct);
        }
    }

    private string? Locate()
    {
        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "seed", "welcome-vault"),
            Path.Combine(environment.ContentRootPath, "seed", "welcome-vault"),
            Path.GetFullPath(Path.Combine(environment.ContentRootPath, "..", "..", "samples", "welcome-vault")),
            Path.GetFullPath(Path.Combine(environment.ContentRootPath, "..", "..", "..", "samples", "welcome-vault"))
        };
        return candidates.FirstOrDefault(Directory.Exists);
    }
}
