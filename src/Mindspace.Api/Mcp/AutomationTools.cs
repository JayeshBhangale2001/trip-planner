using System.ComponentModel;
using ModelContextProtocol.Server;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Api.Mcp;
[McpServerToolType]
public sealed class AutomationTools(AutomationService automations)
{
    [McpServerTool(Name="list_automations", ReadOnly=true, Idempotent=true, Destructive=false, UseStructuredContent=true)]
    [Description("List this account's durable automations in an approved vault, with the next five scheduled occurrences as a preview (record-change rules preview as empty) and warnings for missing scoped/target files. Disabled rules are listed but never execute.")]
    public Task<IReadOnlyList<AutomationView>> List(string vault, CancellationToken cancellationToken=default) => automations.ListAsync(vault, cancellationToken);
    [McpServerTool(Name="save_automation", Destructive=false, UseStructuredContent=true)]
    [Description("Create or edit a durable automation. triggerKind is schedule (localDateTime yyyy-MM-ddTHH:mm, IANA timeZone, repeat none/daily/weekly/monthly/yearly, offsetMinutes, missedPolicy latest/skip/all for occurrences missed while disabled or between sweeps) or record-change (fires once per revision of path). actionKind is set-property only: actionPath/actionRowId/actionPropertyId identify one record property and actionValueJson is its literal JSON value. Calculated, relation, file, rich and button properties are rejected. Editing requires id and current revision; account sign-in and write scope required. Automations never send messages or external effects.")]
    public Task<Mindspace.Infrastructure.Data.AutomationRule> Save(string vault, AutomationInput input, Guid? id=null, long? revision=null, CancellationToken cancellationToken=default) => automations.SaveAsync(vault, input, id, revision, cancellationToken);
    [McpServerTool(Name="set_automation_enabled", Destructive=false, UseStructuredContent=true)]
    [Description("Pause or resume an automation without editing its trigger or action. Paused rules execute nothing and their cursor does not advance, so the missed-run policy applies on resume. Requires the current revision.")]
    public Task<Mindspace.Infrastructure.Data.AutomationRule> SetEnabled(string vault, Guid id, bool enabled, long revision, CancellationToken cancellationToken=default) => automations.SetEnabledAsync(vault, id, enabled, revision, cancellationToken);
    [McpServerTool(Name="delete_automation", Idempotent=true, Destructive=true, UseStructuredContent=true)]
    [Description("Delete this account's automation and its run history in an approved vault. Leaves pages and records unchanged.")]
    public async Task<object> Delete(string vault, Guid id, CancellationToken cancellationToken=default) { await automations.DeleteAsync(vault,id,cancellationToken); return new { deleted=true }; }
    [McpServerTool(Name="run_due_automations", Destructive=false, UseStructuredContent=true)]
    [Description("Run one durable sweep now: process due schedule occurrences and record-change revisions for enabled rules, plus due retries with backoff. Returns runs created or attempted. Duplicate sweeps never duplicate a write: each occurrence is recorded once and each attempt uses its own command idempotency key. Requires write scope.")]
    public Task<IReadOnlyList<Mindspace.Infrastructure.Data.AutomationRun>> RunDue(string vault, CancellationToken cancellationToken=default) => automations.RunDueAsync(vault, cancellationToken);
    [McpServerTool(Name="list_automation_runs", ReadOnly=true, Idempotent=true, Destructive=false, UseStructuredContent=true)]
    [Description("List this account's automation run history in an approved vault, newest first: status, attempts, next retry and readable errors. Does not include record values.")]
    public Task<IReadOnlyList<Mindspace.Infrastructure.Data.AutomationRun>> Runs(string vault, CancellationToken cancellationToken=default) => automations.RunsAsync(vault, cancellationToken);
    [McpServerTool(Name="retry_automation_run", Destructive=false, UseStructuredContent=true)]
    [Description("Make a failed or cancelled automation run due for the next sweep. The retry uses a fresh command idempotency key; the set-property action is idempotent.")]
    public Task<Mindspace.Infrastructure.Data.AutomationRun> RetryRun(string vault, Guid runId, CancellationToken cancellationToken=default) => automations.RetryRunAsync(vault, runId, cancellationToken);
    [McpServerTool(Name="cancel_automation_run", Destructive=false, UseStructuredContent=true)]
    [Description("Cancel a pending or failed automation run so later sweeps skip it. Its occurrence stays consumed by the durable cursor.")]
    public Task<Mindspace.Infrastructure.Data.AutomationRun> CancelRun(string vault, Guid runId, CancellationToken cancellationToken=default) => automations.CancelRunAsync(vault, runId, cancellationToken);
}
