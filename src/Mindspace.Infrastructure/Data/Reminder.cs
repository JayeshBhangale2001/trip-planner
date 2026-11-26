namespace Mindspace.Infrastructure.Data;

public sealed class Reminder
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid VaultId { get; set; }
    public string Subject { get; set; } = "";
    public string Path { get; set; } = "";
    public string Title { get; set; } = "";
    public string LocalDateTime { get; set; } = "";
    public string TimeZone { get; set; } = "UTC";
    public string Repeat { get; set; } = "none";
    public string? Property { get; set; }
    public string? RowId { get; set; }
    public int OffsetMinutes { get; set; }
    public DateTimeOffset? DismissedThrough { get; set; }
    public bool Enabled { get; set; } = true;
    public long Revision { get; set; } = 1;
}

public sealed class ReminderRun
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ReminderId { get; set; }
    public Guid VaultId { get; set; }
    public string Subject { get; set; } = "";
    public string Occurrence { get; set; } = "";
    public string Outcome { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
