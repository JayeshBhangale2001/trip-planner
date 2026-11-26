using Microsoft.EntityFrameworkCore;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Infrastructure.Data;

public static class VaultSchema
{
    public static async Task EnsureAsync(AppDbContext db, CancellationToken ct = default)
    {
        if (db.Database.ProviderName?.Contains("Sqlite", StringComparison.OrdinalIgnoreCase) == true)
        {
            await db.Database.EnsureCreatedAsync(ct);
        }
        else
        {
            foreach (var statement in PostgresStatements)
            {
                await db.Database.ExecuteSqlRawAsync(statement, ct);
            }
        }

        await RenameLegacyVaultAsync(db, ct);
        await BackfillPublicIdsAsync(db, ct);
    }

    public static async Task BackfillPublicIdsAsync(AppDbContext db, CancellationToken ct = default)
    {
        var missing = await db.VaultFiles.Where(file => file.PublicId == null || file.PublicId == "").ToListAsync(ct);
        if (missing.Count == 0) return;
        foreach (var file in missing) file.PublicId = ReferenceAdapter.NewPublicId();
        await db.SaveChangesAsync(ct);
    }

    public static async Task RenameLegacyVaultAsync(AppDbContext db, CancellationToken ct = default)
    {
        // The previous product stored its default vault under this name. Rename the row so the notes stay.
        const string previousName = "Mosaic";
        var legacy = await db.Vaults.FirstOrDefaultAsync(vault => vault.Name == previousName, ct);
        if (legacy is null) return;
        var preferred = VaultService.DefaultName;
        var taken = await db.Vaults.AnyAsync(vault => vault.Name == preferred && vault.Id != legacy.Id, ct);
        legacy.Name = taken ? await FreeNameAsync(db, "Mindspace notes", ct) : preferred;
        await db.SaveChangesAsync(ct);
    }

    private static async Task<string> FreeNameAsync(AppDbContext db, string stem, CancellationToken ct)
    {
        if (!await db.Vaults.AnyAsync(vault => vault.Name == stem, ct)) return stem;
        for (var n = 2; n < 1000; n++)
        {
            var candidate = $"{stem} {n}";
            if (!await db.Vaults.AnyAsync(vault => vault.Name == candidate, ct)) return candidate;
        }

        throw new InvalidOperationException("Could not choose a free name for the existing vault.");
    }

    private static readonly string[] PostgresStatements =
    [
        """CREATE TABLE IF NOT EXISTS "AiPreferences" ("Id" text PRIMARY KEY, "Enabled" boolean NOT NULL, "EncryptedKey" text NULL);""",
        """CREATE TABLE IF NOT EXISTS "AiUsage" ("Id" text PRIMARY KEY, "Attempts" integer NOT NULL);""",
        """CREATE TABLE IF NOT EXISTS "OAuthGrants" ("Id" uuid PRIMARY KEY, "Subject" text NOT NULL, "Email" text NOT NULL, "Name" text NOT NULL, "ClientId" text NOT NULL, "RedirectUri" text NOT NULL, "Resource" text NOT NULL, "Scope" text NOT NULL, "VaultIdsJson" text NOT NULL, "CodeHash" text NOT NULL UNIQUE, "Challenge" text NOT NULL, "CodeExpiresAt" timestamp with time zone NOT NULL, "CodeUsed" boolean NOT NULL, "AccessHash" text NOT NULL, "AccessExpiresAt" timestamp with time zone NOT NULL, "RefreshHash" text NOT NULL, "RefreshExpiresAt" timestamp with time zone NOT NULL, "CreatedAt" timestamp with time zone NOT NULL, "RevokedAt" timestamp with time zone NULL);""",
        """CREATE INDEX IF NOT EXISTS "IX_OAuthGrants_AccessHash" ON "OAuthGrants" ("AccessHash");""",
        """CREATE INDEX IF NOT EXISTS "IX_OAuthGrants_RefreshHash" ON "OAuthGrants" ("RefreshHash");""",
        """CREATE INDEX IF NOT EXISTS "IX_OAuthGrants_Subject" ON "OAuthGrants" ("Subject");""",
        """
        CREATE TABLE IF NOT EXISTS "PersonalAccessTokens" (
            "Id" uuid NOT NULL,
            "Name" character varying(80) NOT NULL,
            "TokenHash" character varying(64) NOT NULL,
            "TokenPrefix" character varying(16) NOT NULL,
            "Scopes" text NOT NULL,
            "CreatedAt" timestamp with time zone NOT NULL,
            "ExpiresAt" timestamp with time zone NULL,
            "RevokedAt" timestamp with time zone NULL,
            "LastUsedAt" timestamp with time zone NULL,
            CONSTRAINT "PK_PersonalAccessTokens" PRIMARY KEY ("Id")
        );
        """,
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_PersonalAccessTokens_TokenHash" ON "PersonalAccessTokens" ("TokenHash");""",
        """
        CREATE TABLE IF NOT EXISTS "Vaults" (
            "Id" uuid NOT NULL,
            "Name" character varying(120) NOT NULL,
            "Revision" bigint NOT NULL,
            "CreatedAt" timestamp with time zone NOT NULL,
            CONSTRAINT "PK_Vaults" PRIMARY KEY ("Id")
        );
        """,
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_Vaults_Name" ON "Vaults" ("Name");""",
        """ALTER TABLE "Vaults" ADD COLUMN IF NOT EXISTS "OwnerSubject" text NULL;""",
        """ALTER TABLE "Vaults" ADD COLUMN IF NOT EXISTS "DisplayName" text NULL;""",
        """CREATE TABLE IF NOT EXISTS "Reminders" ("Id" uuid PRIMARY KEY, "VaultId" uuid NOT NULL REFERENCES "Vaults" ("Id") ON DELETE CASCADE, "Subject" text NOT NULL, "Path" text NOT NULL, "Title" text NOT NULL, "LocalDateTime" text NOT NULL, "TimeZone" text NOT NULL, "Repeat" text NOT NULL, "Property" text NULL, "RowId" text NULL, "OffsetMinutes" integer NOT NULL, "DismissedThrough" timestamp with time zone NULL, "Revision" bigint NOT NULL);""",
        """CREATE INDEX IF NOT EXISTS "IX_Reminders_Subject_VaultId" ON "Reminders" ("Subject", "VaultId");""",
        """ALTER TABLE "Reminders" ADD COLUMN IF NOT EXISTS "Enabled" boolean NOT NULL DEFAULT true;""",
        """CREATE TABLE IF NOT EXISTS "ReminderRuns" ("Id" uuid PRIMARY KEY, "ReminderId" uuid NOT NULL REFERENCES "Reminders" ("Id") ON DELETE CASCADE, "VaultId" uuid NOT NULL, "Subject" text NOT NULL, "Occurrence" character varying(40) NOT NULL, "Outcome" character varying(20) NOT NULL, "CreatedAt" timestamp with time zone NOT NULL);""",
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_ReminderRuns_ReminderId_Occurrence_Outcome" ON "ReminderRuns" ("ReminderId", "Occurrence", "Outcome");""",
