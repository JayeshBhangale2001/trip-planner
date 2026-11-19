using System.ComponentModel;
using ModelContextProtocol.Server;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Api.Mcp;
[McpServerToolType]
public sealed class ReminderTools(ReminderService reminders)
{
    [McpServerTool(Name="list_reminders", ReadOnly=true, Idempotent=true, Destructive=false, UseStructuredContent=true)]
    [Description("List this account's personal reminders, due/upcoming occurrences and broken date-source warnings in an approved vault.")]
    public Task<IReadOnlyList<ReminderView>> List(string vault, CancellationToken cancellationToken=default) => reminders.ListAsync(vault, cancellationToken);
    [McpServerTool(Name="save_reminder", Destructive=false, UseStructuredContent=true)]
    [Description("Create or edit a personal reminder. localDateTime is local yyyy-MM-ddTHH:mm, timeZone is an IANA zone, repeat is none/daily/weekly/monthly/yearly. Optional property binds a Markdown date property or, with rowId, a database date property ID. Positive offsetMinutes means before the date. Editing requires id and current revision. Account sign-in and write scope required; does not edit page content.")]
    public Task<Mindspace.Infrastructure.Data.Reminder> Save(string vault, ReminderInput input, Guid? id=null, long? revision=null, CancellationToken cancellationToken=default) => reminders.SaveAsync(vault, input, id, revision, cancellationToken);
    [McpServerTool(Name="dismiss_reminder", Idempotent=true, Destructive=false, UseStructuredContent=true)]
    [Description("Mark occurrences through a due UTC instant as read for this account, across devices. Future occurrences remain scheduled.")]
    public async Task<object> Dismiss(string vault, Guid id, DateTimeOffset through, CancellationToken cancellationToken=default) { await reminders.DismissAsync(vault,id,through,cancellationToken); return new { dismissed=true }; }
    [McpServerTool(Name="delete_reminder", Idempotent=true, Destructive=true, UseStructuredContent=true)]
    [Description("Delete this account's reminder in an approved vault. Leaves its page and date unchanged.")]
    public async Task<object> Delete(string vault, Guid id, CancellationToken cancellationToken=default) { await reminders.DeleteAsync(vault,id,cancellationToken); return new { deleted=true }; }
}
