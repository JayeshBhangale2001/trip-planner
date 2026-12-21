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
        """CREATE TABLE IF NOT EXISTS "OAuthClients" ("Id" uuid PRIMARY KEY, "ClientId" text NOT NULL, "ClientName" text NOT NULL, "RedirectUrisJson" text NOT NULL, "Scope" text NOT NULL, "GrantTypesJson" text NOT NULL, "ResponseTypesJson" text NOT NULL, "TokenEndpointAuthMethod" text NOT NULL, "CreatedAt" timestamp with time zone NOT NULL);""",
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_OAuthClients_ClientId" ON "OAuthClients" ("ClientId");""",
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
        """CREATE TABLE IF NOT EXISTS "AutomationRules" ("Id" uuid PRIMARY KEY, "VaultId" uuid NOT NULL REFERENCES "Vaults" ("Id") ON DELETE CASCADE, "Subject" text NOT NULL, "Name" character varying(120) NOT NULL, "Enabled" boolean NOT NULL, "Revision" bigint NOT NULL, "TriggerKind" character varying(20) NOT NULL, "Path" character varying(1000) NOT NULL, "LocalDateTime" character varying(40) NOT NULL, "TimeZone" character varying(120) NOT NULL, "Repeat" character varying(20) NOT NULL, "OffsetMinutes" integer NOT NULL, "MissedPolicy" character varying(20) NOT NULL, "ActionKind" character varying(40) NOT NULL, "ActionPath" character varying(1000) NOT NULL, "ActionRowId" character varying(200) NOT NULL, "ActionPropertyId" character varying(200) NOT NULL, "ActionValueJson" character varying(2000) NOT NULL, "LastProcessedThrough" timestamp with time zone NULL, "LastSeenRevision" bigint NOT NULL, "LastAutomationRevision" bigint NOT NULL, "CreatedAt" timestamp with time zone NOT NULL, "UpdatedAt" timestamp with time zone NOT NULL);""",
        """CREATE INDEX IF NOT EXISTS "IX_AutomationRules_Subject_VaultId" ON "AutomationRules" ("Subject", "VaultId");""",
        """CREATE TABLE IF NOT EXISTS "AutomationRuns" ("Id" uuid PRIMARY KEY, "RuleId" uuid NOT NULL REFERENCES "AutomationRules" ("Id") ON DELETE CASCADE, "VaultId" uuid NOT NULL, "Subject" text NOT NULL, "Occurrence" character varying(60) NOT NULL, "Status" character varying(20) NOT NULL, "Attempts" integer NOT NULL, "NextRetryAt" timestamp with time zone NULL, "LastError" character varying(500) NULL, "CommandKey" character varying(80) NULL, "CreatedAt" timestamp with time zone NOT NULL, "UpdatedAt" timestamp with time zone NOT NULL);""",
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_AutomationRuns_RuleId_Occurrence" ON "AutomationRuns" ("RuleId", "Occurrence");""",
        """CREATE INDEX IF NOT EXISTS "IX_AutomationRuns_Subject_VaultId" ON "AutomationRuns" ("Subject", "VaultId");""",
        """CREATE TABLE IF NOT EXISTS "ConnectorCredentials" ("Id" uuid PRIMARY KEY, "Subject" character varying(200) NOT NULL, "Connector" character varying(40) NOT NULL, "Ciphertext" text NOT NULL, "UpdatedAt" timestamp with time zone NOT NULL);""",
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_ConnectorCredentials_Subject_Connector" ON "ConnectorCredentials" ("Subject", "Connector");""",
        """CREATE TABLE IF NOT EXISTS "ConnectorGrants" ("Id" uuid PRIMARY KEY, "Subject" character varying(200) NOT NULL, "Connector" character varying(40) NOT NULL, "Action" character varying(80) NOT NULL, "GrantedAt" timestamp with time zone NOT NULL);""",
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_ConnectorGrants_Subject_Connector_Action" ON "ConnectorGrants" ("Subject", "Connector", "Action");""",
        """CREATE TABLE IF NOT EXISTS "SmsDevices" ("Id" uuid PRIMARY KEY, "Subject" character varying(200) NOT NULL, "VaultName" character varying(120) NOT NULL, "Label" character varying(80) NOT NULL, "TokenHash" character varying(64) NOT NULL, "TokenPrefix" character varying(16) NOT NULL, "CreatedAt" timestamp with time zone NOT NULL, "LastUsedAt" timestamp with time zone NULL, "RevokedAt" timestamp with time zone NULL);""",
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_SmsDevices_TokenHash" ON "SmsDevices" ("TokenHash");""",
        """CREATE INDEX IF NOT EXISTS "IX_SmsDevices_Subject_VaultName" ON "SmsDevices" ("Subject", "VaultName");""",
        """ALTER TABLE "Reminders" ADD COLUMN IF NOT EXISTS "Enabled" boolean NOT NULL DEFAULT true;""",
        """CREATE TABLE IF NOT EXISTS "ReminderRuns" ("Id" uuid PRIMARY KEY, "ReminderId" uuid NOT NULL REFERENCES "Reminders" ("Id") ON DELETE CASCADE, "VaultId" uuid NOT NULL, "Subject" text NOT NULL, "Occurrence" character varying(40) NOT NULL, "Outcome" character varying(20) NOT NULL, "CreatedAt" timestamp with time zone NOT NULL);""",
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_ReminderRuns_ReminderId_Occurrence_Outcome" ON "ReminderRuns" ("ReminderId", "Occurrence", "Outcome");""",
        """
        CREATE TABLE IF NOT EXISTS "VaultMembers" (
            "VaultId" uuid NOT NULL REFERENCES "Vaults" ("Id") ON DELETE CASCADE,
            "Subject" text NOT NULL,
            "Email" text NOT NULL,
            "Role" text NOT NULL,
            PRIMARY KEY ("VaultId", "Subject")
        );
        """,
        """CREATE INDEX IF NOT EXISTS "IX_VaultMembers_Subject" ON "VaultMembers" ("Subject");""",
        """
        CREATE TABLE IF NOT EXISTS "VaultInvitations" (
            "Id" uuid PRIMARY KEY,
            "VaultId" uuid NOT NULL REFERENCES "Vaults" ("Id") ON DELETE CASCADE,
            "Email" text NOT NULL,
            "Role" text NOT NULL,
            "CodeHash" text NOT NULL,
            "ExpiresAt" timestamp with time zone NOT NULL,
            "AcceptedBy" text NULL
        );
        """,
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_VaultInvitations_CodeHash" ON "VaultInvitations" ("CodeHash");""",
        """
        CREATE TABLE IF NOT EXISTS "VaultFiles" (
            "Id" uuid NOT NULL,
            "VaultId" uuid NOT NULL,
            "Path" character varying(1000) NOT NULL,
            "Text" text NULL,
            "Bytes" bytea NULL,
            "ContentType" character varying(160) NULL,
            "IsFolder" boolean NOT NULL,
            "Size" bigint NOT NULL,
            "Revision" bigint NOT NULL,
            "UpdatedAt" timestamp with time zone NOT NULL,
            CONSTRAINT "PK_VaultFiles" PRIMARY KEY ("Id"),
            CONSTRAINT "FK_VaultFiles_Vaults_VaultId" FOREIGN KEY ("VaultId") REFERENCES "Vaults" ("Id") ON DELETE CASCADE
        );
        """,
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_VaultFiles_VaultId_Path" ON "VaultFiles" ("VaultId", "Path");""",
        """ALTER TABLE "VaultFiles" ADD COLUMN IF NOT EXISTS "PublicId" character varying(40) NULL;""",
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_VaultFiles_VaultId_PublicId" ON "VaultFiles" ("VaultId", "PublicId");""",
        """
        CREATE TABLE IF NOT EXISTS "VaultChanges" (
            "Id" bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
            "VaultId" uuid NOT NULL,
            "Path" character varying(1000) NOT NULL,
            "Deleted" boolean NOT NULL,
            "FileRevision" bigint NOT NULL,
            "At" timestamp with time zone NOT NULL,
            CONSTRAINT "PK_VaultChanges" PRIMARY KEY ("Id")
        );
        """,
        """CREATE INDEX IF NOT EXISTS "IX_VaultChanges_VaultId_Id" ON "VaultChanges" ("VaultId", "Id");""",
        """
        CREATE TABLE IF NOT EXISTS "VaultCommands" (
            "Id" uuid PRIMARY KEY,
            "VaultId" uuid NOT NULL REFERENCES "Vaults" ("Id") ON DELETE CASCADE,
            "Actor" character varying(200) NOT NULL,
            "Key" character varying(80) NOT NULL,
            "Fingerprint" character varying(64) NOT NULL,
            "Result" text NOT NULL,
            "CreatedAt" timestamp with time zone NOT NULL
        );
        """,
        """CREATE UNIQUE INDEX IF NOT EXISTS "IX_VaultCommands_VaultId_Actor_Key" ON "VaultCommands" ("VaultId", "Actor", "Key");""",
        """DROP TABLE IF EXISTS "Stops" CASCADE;""",
        """DROP TABLE IF EXISTS "Days" CASCADE;""",
        """DROP TABLE IF EXISTS "Suggestions" CASCADE;""",
        """DROP TABLE IF EXISTS "Links" CASCADE;""",
        """DROP TABLE IF EXISTS "Notes" CASCADE;""",
        """DROP TABLE IF EXISTS "PackageQuotes" CASCADE;""",
        """DROP TABLE IF EXISTS "Places" CASCADE;""",
        """DROP TABLE IF EXISTS "RouteOptions" CASCADE;""",
        """DROP TABLE IF EXISTS "ChangeLogs" CASCADE;""",
        """DROP TABLE IF EXISTS "IdempotencyRecords" CASCADE;""",
        """DROP TABLE IF EXISTS "Sources" CASCADE;""",
        """DROP TABLE IF EXISTS "Trips" CASCADE;"""
    ];
}
