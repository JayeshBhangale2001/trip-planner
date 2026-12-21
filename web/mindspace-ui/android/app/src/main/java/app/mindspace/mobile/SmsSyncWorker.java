package app.mindspace.mobile;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** Posts queued SMS from the encrypted outbox to POST /api/sms-ingest with the device token. */
public class SmsSyncWorker extends Worker {

    static final String UNIQUE_NAME = "sms-sync";

    public SmsSyncWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    static void enqueue(Context context) {
        try {
            Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
            OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(SmsSyncWorker.class)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build();
            WorkManager.getInstance(context.getApplicationContext())
                .enqueueUniqueWork(UNIQUE_NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, request);
        } catch (Exception ignored) {
            // WorkManager unavailable: entries stay queued in the encrypted outbox.
        }
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        List<JSONObject> pending = SmsOutbox.pending(context);
        if (pending.isEmpty()) return Result.success();
        if (!SmsOutbox.isConfigured(context) || !SmsOutbox.isEnabled(context)) {
            // Nothing is sent before setup/enable; entries stay queued.
            return Result.success();
        }
        String ingestUrl = SmsOutbox.ingestUrl(context);
        String token = SmsOutbox.deviceToken(context);
        String vault = SmsOutbox.vault(context);
        for (JSONObject entry : pending) {
            String id = entry.optString("id");
            try {
                int code = post(ingestUrl, token, vault, entry);
                if (code >= 200 && code < 300) {
                    SmsOutbox.remove(context, id);
                    SmsOutbox.setLastError(context, "");
                } else if (code == 401 || code == 403) {
                    SmsOutbox.setLastError(context, "The device token was rejected by the server. Register the phone again and save the new token.");
                    return Result.failure();
                } else if (code == 429 || code >= 500) {
                    return Result.retry();
                } else {
                    SmsOutbox.setLastError(context, "The server returned HTTP " + code + " for a queued SMS. It is still queued.");
                    return Result.failure();
                }
            } catch (Exception error) {
                return Result.retry();
            }
        }
        return Result.success();
    }

    private int post(String ingestUrl, String token, String vault, JSONObject entry) throws Exception {
        JSONObject payload = new JSONObject();
        payload.put("sender", entry.optString("sender"));
        payload.put("body", entry.optString("body"));
        payload.put("receivedAt", isoUtc(entry.optLong("receivedAtMillis")));
        payload.put("vault", vault);
        payload.put("clientFingerprint", entry.optString("id"));
        byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
        HttpURLConnection connection = (HttpURLConnection) new URL(ingestUrl).openConnection();
        connection.setRequestMethod("POST");
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(15000);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        connection.setRequestProperty("X-Device-Token", token);
        connection.setRequestProperty("Authorization", "Bearer " + token);
        try (OutputStream stream = connection.getOutputStream()) {
            stream.write(bytes);
        }
        int code = connection.getResponseCode();
        connection.disconnect();
        return code;
    }

    private static String isoUtc(long millis) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        return format.format(new Date(millis));
    }
}
