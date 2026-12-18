namespace Mindspace.Infrastructure.Data;

public sealed class AutomationRule
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid VaultId { get; set; }
    public string Subject { get; set; } = "";
    public string Name { get; set; } = "";
    public bool Enabled { get; set; } = true;
    public long Revision { get; set; } = 1;
    // "schedule" (reuses ReminderSchedule wall-clock rules) or "record-change" (scoped file revision observed).
    public string TriggerKind { get; set; } = "schedule";
    public string Path { get; set; } = "";
    public string LocalDateTime { get; set; } = "1970-01-01T00:00";
    public string TimeZone { get; set; } = "UTC";
    public string Repeat { get; set; } = "none";
    public int OffsetMinutes { get; set; }
    // "latest" (run only the newest missed occurrence), "skip" (record missed, run none), "all" (run each missed, bounded).
    public string MissedPolicy { get; set; } = "latest";
    // Only "set-property" is supported: one literal value written through CommandService (M5).
    public string ActionKind { get; set; } = "set-property";
    public string ActionPath { get; set; } = "";
    public string ActionRowId { get; set; } = "";
    public string ActionPropertyId { get; set; } = "";
    public string ActionValueJson { get; set; } = "null";
    // Durable execution cursors. Schedule uses LastProcessedThrough; record-change uses LastSeenRevision.
    public DateTimeOffset? LastProcessedThrough { get; set; }
    public long LastSeenRevision { get; set; }
    public long LastAutomationRevision { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class AutomationRun
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RuleId { get; set; }
    public Guid VaultId { get; set; }
    public string Subject { get; set; } = "";
    // Schedule occurrence as UTC ISO instant, or "rev:<n>" for record-change triggers. Unique per rule: deduplication.
    public string Occurrence { get; set; } = "";
    // pending | succeeded | failed | skipped | cancelled
    public string Status { get; set; } = "pending";
    public int Attempts { get; set; }
    public DateTimeOffset? NextRetryAt { get; set; }
    public string? LastError { get; set; }
    public string? CommandKey { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
