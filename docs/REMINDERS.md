# Personal reminders

Sign in with a Mindspace account and open a server vault. On a page choose **Remind me**. On a database open a record and choose **Remind me**, then select its date property. Select an explicit date/time or date property, local time, IANA time zone (for example `Asia/Kolkata`), advance notice, and **One time**, daily, weekly, monthly or yearly. Choose **Enable device notifications** to grant permission on each device.

The header **Reminders** opens your inbox across accessible vaults. Use **Mark read** for due occurrences, **Edit** on the page to change a schedule, or **Delete** to stop it. Future recurring occurrences remain after marking read. Reminders are personal even in shared vaults and do not change page contents.

Date-linked reminders use the current saved date on each refresh. Empty, invalid or deleted source dates produce a warning and no queued occurrence. The selected time zone determines wall-clock recurrence; month-end and leap-year dates recover their original day in later valid months/years. Dates moved earlier than the account's read cursor remain read.

## Delivery

- Web: the inbox catches up when opened; optional browser notifications fire while Mindspace is open (checked each minute). This is not background web push.
- Android: Capacitor local notifications run with the app closed and are restored by the plugin after reboot. Timing can be delayed by Android battery settings. Refresh preserves due alarms already waiting for Android; newly missed occurrences catch up once. The nearest 64 events are queued; reopen regularly to replenish recurring notifications and sync date edits/cancellations from other devices. A device that stays offline cannot learn remote changes.
- Notifications link back to their source page/database. Notification permission denial does not disable the inbox. Signing out cancels this device's queued reminders.

## MCP

- `list_reminders(vault)`: own reminders with due/upcoming UTC occurrences and source warnings.
- `save_reminder(vault, input, id?, revision?)`: create or edit. Input fields: `path`, `title`, `localDateTime` (`yyyy-MM-ddTHH:mm`), `timeZone` (IANA), `repeat` (`none`, `daily`, `weekly`, `monthly`, `yearly`), optional `property`, optional `rowId` for database records, `offsetMinutes` (positive = before). Editing requires the current ID and revision from list.
- `dismiss_reminder(vault, id, through)`: mark due occurrences through the UTC timestamp as read, without stopping future repeats.
- `delete_reminder(vault, id)`: remove only your reminder; leave its page unchanged.

All tools enforce account/vault access; mutations require delegated `vault:write`. Reminder settings persist on the server independently of devices and are excluded from vault ZIP exports.
