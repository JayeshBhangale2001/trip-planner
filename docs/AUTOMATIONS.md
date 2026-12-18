# Durable automations

Sign in with a Mindspace account and open a server vault. Choose **Automate** on a page or database, or **Automations** in the header.
An automation is a durable, per-account rule stored on the server:

- **Trigger**: a schedule (`yyyy-MM-ddTHH:mm` local date/time, IANA time zone such as `Asia/Kolkata`, repeat one-time/daily/weekly/monthly/yearly, offset minutes where positive is earlier) or a record-change trigger that fires once per revision of the scoped page/database.
- **Missed-run policy** (schedules): `latest` runs only the newest occurrence missed while disabled or between sweeps, `skip` records missed occurrences without running them, and `all` runs each missed occurrence (bounded per sweep). Disabled rules never execute and their cursor does not advance, so the policy applies on resume.
- **Action**: `set-property` only. One literal JSON value is written to one record property on one database through the same transactional command service (M5) as manual edits: title/text/number/checkbox/date/select properties only. Calculated, relation, file, rich and button properties are rejected at save time and again at execution time. Automations never send email/messages and never touch external systems; external effects belong to M10's authorized outbox.

## Hosting, cursors and recovery

There is deliberately no background worker and no paid service. A sweep runs only when the signed-in owner calls **Run due now** in the panel, or `run_due_automations` over MCP — exactly like reminder delivery, which is performed by the owner's devices rather than a sleeping web server.

Execution cursors and run history persist in the database, so restarts and delayed sweeps recover predictably:

- Schedules advance a durable `LastProcessedThrough` cursor together with each occurrence's run record in the same save. Schedule evaluation reuses the reminder wall-clock rules (`ReminderSchedule`), including DST transitions and month boundaries.
- Record-change rules advance a `LastSeenRevision` cursor. A rule's own action write advances its cursor silently (`LastAutomationRevision`) so automations cannot trigger themselves in a loop.
- Each occurrence is stored once per rule (UTC ISO instant for schedules, `rev:<n>` for record-change), so duplicate sweeps cannot duplicate writes; the set-property action itself is idempotent and each attempt uses a fresh command idempotency key.
- Failed attempts retry with bounded backoff (1, 5, 25, 125, 625 minutes, at most 5 attempts) and then stay failed with a readable error until the owner retries or cancels them. Pausing, cancelling, revoking write access, or deleting the rule stops subsequent runs.
- Creating or re-pointing a trigger starts its cursor from now/current revision, so a new rule never fires retroactively for occurrences or revisions that predate it.
- A vault supports up to 50 automations per account. The panel and MCP list show the next five scheduled occurrences as a preview and a warning when the scoped or target file no longer exists; record-change rules preview as empty.

## MCP

- `list_automations(vault)`: own rules with next-occurrence previews and warnings. Disabled rules are listed but never execute.
- `save_automation(vault, input, id?, revision?)`: create or edit. Input fields: `name`, `triggerKind` (`schedule`/`record-change`), `path`, `localDateTime`, `timeZone`, `repeat`, `offsetMinutes`, `missedPolicy`, `actionKind` (`set-property`), `actionPath`, `actionRowId`, `actionPropertyId`, `actionValueJson`. Editing requires the current ID and revision.
- `set_automation_enabled(vault, id, enabled, revision)`: pause or resume without editing the trigger or action.
- `run_due_automations(vault)`: run one sweep now; returns the runs created or attempted.
- `list_automation_runs(vault)`: run history, newest first — status, attempts, next retry and readable errors (no record values).
- `retry_automation_run(vault, runId)`: make a failed or cancelled run due for the next sweep.
- `cancel_automation_run(vault, runId)`: cancel a pending or failed run; its occurrence stays consumed by the durable cursor.
- `delete_automation(vault, id)`: delete the rule and its run history; pages and records are unchanged.

All tools enforce account/vault access; mutations require delegated `vault:write`. Automation rules and runs persist on the server independently of devices and are excluded from vault ZIP exports.
