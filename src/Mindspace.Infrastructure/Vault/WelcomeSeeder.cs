using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Mindspace.Infrastructure.Data;

namespace Mindspace.Infrastructure.Vault;

public sealed class WelcomeSeeder(AppDbContext db, IHostEnvironment environment)
{
    public async Task SeedAsync(CancellationToken ct)
    {
        var directory = Locate();
        if (!await db.Vaults.AnyAsync(ct))
        {
            db.Vaults.Add(new Data.Vault
            {
                Id = Guid.CreateVersion7(),
                Name = VaultService.DefaultName,
                Revision = 0,
                CreatedAt = DateTimeOffset.UtcNow
            });
            await db.SaveChangesAsync(ct);
        }

        var vault = await db.Vaults.FirstOrDefaultAsync(item => item.Name == VaultService.DefaultName, ct);
        if (vault is null || directory is null) return;
        if (await db.VaultFiles.AnyAsync(file => file.VaultId == vault.Id && !file.IsFolder, ct)) return;
        await CopyDirectoryAsync(db, directory, vault.Name, ct);
    }

    public async Task SeedVaultAsync(string vaultName, CancellationToken ct)
    {
        var directory = Locate() ?? throw new VaultException("The welcome template is not available on this server.");
        await CopyDirectoryAsync(db, directory, vaultName, ct);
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
        await CopyDirectoryAsync(db, directory, vault.Name, ct);
    }

    private static async Task CopyDirectoryAsync(AppDbContext db, string directory, string vaultName, CancellationToken ct)
    {
        var service = new VaultService(db);
        foreach (var file in Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories))
        {
            var relative = Path.GetRelativePath(directory, file).Replace('\\', '/');
            if (relative.Split('/').Contains(".git")) continue;
            var bytes = await File.ReadAllBytesAsync(file, ct);
            await service.WriteBytesAsync(vaultName, relative, bytes, VaultService.ContentType(relative), null, ct);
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
