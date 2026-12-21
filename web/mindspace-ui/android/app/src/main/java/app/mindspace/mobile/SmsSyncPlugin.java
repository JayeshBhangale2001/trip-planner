package app.mindspace.mobile;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.provider.Telephony;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Native SMS bridge behind the generic invoke-native action (plugin sms-sync).
 * The device token lives only in the encrypted outbox; the ingest URL is
 * completed by the host (current API base + /api/sms-ingest) before configure.
 */
@CapacitorPlugin(name = "SmsSync", permissions = {
    @Permission(strings = {Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS}, alias = "sms")
})
public class SmsSyncPlugin extends Plugin {

    @PluginMethod
    public void configure(PluginCall call) {
        String ingestUrl = call.getString("ingestUrl", "");
        String deviceToken = call.getString("deviceToken", "");
        String vault = call.getString("vault", "Wallet SMS");
        if (ingestUrl == null || !(ingestUrl.startsWith("https://") || ingestUrl.startsWith("http://"))) {
            call.reject("SMS ingest URL is missing or invalid.");
            return;
        }
        if (deviceToken == null || deviceToken.trim().isEmpty()) {
            call.reject("Paste the device token first, then save it on this phone.");
            return;
        }
        SmsOutbox.configure(getContext(), ingestUrl.trim(), deviceToken.trim(), vault);
        call.resolve(statusObject());
    }

    @PluginMethod
    public void enable(PluginCall call) {
        if (permissionGranted()) {
            SmsOutbox.setEnabled(getContext(), true);
            call.resolve(statusObject());
        } else {
            requestPermissionForAlias("sms", call, "permissionsCallback");
        }
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        if (permissionGranted()) SmsOutbox.setEnabled(getContext(), true);
        call.resolve(statusObject());
    }

    @PluginMethod
    public void disable(PluginCall call) {
        SmsOutbox.setEnabled(getContext(), false);
        call.resolve(statusObject());
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(statusObject());
    }

    @PluginMethod
    public void countRecent(PluginCall call) {
        int days = clampDays(call.getInt("days", 30));
        if (!permissionGranted()) {
            call.reject("SMS access is not allowed yet. Use Allow SMS access first.");
            return;
        }
        new Thread(() -> {
            try {
                long since = System.currentTimeMillis() - days * 24L * 60L * 60L * 1000L;
                int[] counts = scan(since, false);
                JSObject result = new JSObject();
                result.put("days", days);
                result.put("scanned", counts[0]);
                result.put("ready", counts[1]);
                result.put("summary", counts[1] + " of " + counts[0] + " SMS in the last " + days + " days look like transactions. Importing queues them for Review; OTPs and balance-only messages stay on the phone.");
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Could not read recent SMS.", error);
            }
        }).start();
    }

    @PluginMethod
    public void importRecent(PluginCall call) {
        int days = clampDays(call.getInt("days", 30));
        if (!permissionGranted()) {
            call.reject("SMS access is not allowed yet. Use Allow SMS access first.");
            return;
        }
        new Thread(() -> {
            try {
                long since = System.currentTimeMillis() - days * 24L * 60L * 60L * 1000L;
                int[] counts = scan(since, true);
                if (counts[1] > 0) SmsSyncWorker.enqueue(getContext());
                JSObject result = new JSObject();
                result.put("days", days);
                result.put("scanned", counts[0]);
                result.put("queued", counts[1]);
                result.put("skipped", counts[0] - counts[1]);
                result.put("pending", SmsOutbox.pendingCount(getContext()));
                result.put("summary", "Queued " + counts[1] + " SMS from the last " + days + " days (" + counts[0] + " scanned). They sync to Review in Wallet SMS; duplicates and non-transaction SMS were skipped.");
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Could not import recent SMS.", error);
            }
        }).start();
    }

    @PluginMethod
    public void syncNow(PluginCall call) {
        SmsSyncWorker.enqueue(getContext());
        JSObject result = statusObject();
        result.put("summary", Summaries.queued(SmsOutbox.pendingCount(getContext())));
        call.resolve(result);
    }

    private int[] scan(long sinceMillis, boolean enqueue) {
        int scanned = 0;
        int queued = 0;
        Cursor cursor = null;
        try {
            cursor = getContext().getContentResolver().query(
                Telephony.Sms.Inbox.CONTENT_URI,
                new String[]{Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE},
                Telephony.Sms.DATE + " >= ?",
                new String[]{String.valueOf(sinceMillis)},
                Telephony.Sms.DATE + " ASC"
            );
            if (cursor == null) return new int[]{0, 0};
            int addressIndex = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS);
            int bodyIndex = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY);
            int dateIndex = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE);
            while (cursor.moveToNext()) {
                scanned++;
                String sender = cursor.getString(addressIndex);
                String body = cursor.getString(bodyIndex);
                long at = cursor.getLong(dateIndex);
                if (body != null && SmsPrefilter.shouldCapture(body)) {
                    if (enqueue) {
                        if (SmsOutbox.enqueue(getContext(), sender == null ? "" : sender, body, at)) queued++;
                    } else {
                        queued++;
                    }
                }
            }
        } finally {
            if (cursor != null) cursor.close();
        }
        return new int[]{scanned, queued};
    }

    private boolean permissionGranted() {
        Context context = getContext();
        return ContextCompat.checkSelfPermission(context, Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED
            && ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    private JSObject statusObject() {
        boolean configured = SmsOutbox.isConfigured(getContext());
        boolean enabled = SmsOutbox.isEnabled(getContext());
        boolean granted = permissionGranted();
        int pending = SmsOutbox.pendingCount(getContext());
        String summary;
        if (!configured) summary = "SMS capture is not set up on this phone yet. Save the device token first.";
        else if (!granted) summary = "Device token saved. Allow SMS access to start capture.";
        else if (!enabled) summary = "SMS capture is paused. " + Summaries.queued(pending);
        else summary = "SMS capture is on. " + Summaries.queued(pending);
        String lastError = SmsOutbox.lastError(getContext());
        if (!lastError.isEmpty()) summary = summary + " " + lastError;
        JSObject result = new JSObject();
        result.put("configured", configured);
        result.put("enabled", enabled);
        result.put("permissionGranted", granted);
        result.put("pending", pending);
        result.put("summary", summary);
        return result;
    }

    private static int clampDays(Integer requested) {
        int days = requested == null ? 30 : requested.intValue();
        if (days < 1) return 1;
        return Math.min(days, 90);
    }

    private static final class Summaries {
        static String queued(int pending) {
            if (pending == 0) return "Nothing is waiting to sync.";
            if (pending == 1) return "1 SMS is queued to sync to Review.";
            return pending + " SMS are queued to sync to Review.";
        }
    }
}
