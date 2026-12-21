package app.mindspace.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Encrypted on-phone outbox, mirroring SecureStorePlugin storage. Holds the
 * device-token config and queued SMS entries until the server accepts them.
 * Entry ids are deterministic (sender + body + received time) so live
 * duplicate delivery and repeated historical imports dedupe locally.
 */
final class SmsOutbox {

    private static final String FILE = "mindspace_sms_sync";
    private static final String KEY_OUTBOX = "outbox_json";
    private static final String KEY_INGEST_URL = "ingest_url";
    private static final String KEY_DEVICE_TOKEN = "device_token";
    private static final String KEY_VAULT = "vault";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_LAST_ERROR = "last_error";

    private SmsOutbox() {
    }

    static String entryId(String sender, String body, long receivedAtMillis) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest((sender + "\n" + body + "\n" + receivedAtMillis).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) hex.append(String.format(java.util.Locale.ROOT, "%02x", b));
            return hex.toString();
        } catch (Exception error) {
            return sender + "|" + receivedAtMillis + "|" + body.hashCode();
        }
    }

    static synchronized boolean enqueue(Context context, String sender, String body, long receivedAtMillis) {
        try {
            SharedPreferences prefs = preferences(context);
            JSONArray entries = readEntries(prefs);
            String id = entryId(sender, body, receivedAtMillis);
            for (int i = 0; i < entries.length(); i++) {
                JSONObject existing = entries.optJSONObject(i);
                if (existing != null && id.equals(existing.optString("id"))) return false;
            }
            JSONObject entry = new JSONObject();
            entry.put("id", id);
            entry.put("sender", sender);
            entry.put("body", body);
            entry.put("receivedAtMillis", receivedAtMillis);
            entries.put(entry);
            prefs.edit().putString(KEY_OUTBOX, entries.toString()).commit();
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    static synchronized List<JSONObject> pending(Context context) {
        List<JSONObject> result = new ArrayList<>();
        try {
            JSONArray entries = readEntries(preferences(context));
            for (int i = 0; i < entries.length(); i++) {
                JSONObject entry = entries.optJSONObject(i);
                if (entry != null) result.add(entry);
            }
        } catch (Exception ignored) {
            // An unreadable outbox reads as empty; queued entries are not invented.
        }
        return result;
    }

    static synchronized int pendingCount(Context context) {
        return pending(context).size();
    }

    static synchronized void remove(Context context, String id) {
        try {
            SharedPreferences prefs = preferences(context);
            JSONArray entries = readEntries(prefs);
            JSONArray kept = new JSONArray();
            for (int i = 0; i < entries.length(); i++) {
                JSONObject entry = entries.optJSONObject(i);
                if (entry != null && !id.equals(entry.optString("id"))) kept.put(entry);
            }
            prefs.edit().putString(KEY_OUTBOX, kept.toString()).commit();
        } catch (Exception ignored) {
        }
    }

    static synchronized void configure(Context context, String ingestUrl, String deviceToken, String vault) {
        try {
            preferences(context).edit()
                .putString(KEY_INGEST_URL, ingestUrl)
                .putString(KEY_DEVICE_TOKEN, deviceToken)
                .putString(KEY_VAULT, vault == null || vault.isEmpty() ? "Wallet SMS" : vault)
                .remove(KEY_LAST_ERROR)
                .commit();
        } catch (Exception ignored) {
        }
    }

    static synchronized void setEnabled(Context context, boolean enabled) {
        try {
            preferences(context).edit().putString(KEY_ENABLED, enabled ? "true" : "false").commit();
        } catch (Exception ignored) {
        }
    }

    static synchronized boolean isEnabled(Context context) {
        try {
            return "true".equals(preferences(context).getString(KEY_ENABLED, "false"));
        } catch (Exception error) {
            return false;
        }
    }

    static synchronized boolean isConfigured(Context context) {
        return !getConfig(context, KEY_INGEST_URL).isEmpty() && !getConfig(context, KEY_DEVICE_TOKEN).isEmpty();
    }

    static synchronized String getConfig(Context context, String key) {
        try {
            String value = preferences(context).getString(key, null);
            return value == null ? "" : value;
        } catch (Exception error) {
            return "";
        }
    }

    static synchronized void setLastError(Context context, String message) {
        try {
            preferences(context).edit().putString(KEY_LAST_ERROR, message).commit();
        } catch (Exception ignored) {
        }
    }

    static synchronized String ingestUrl(Context context) { return getConfig(context, KEY_INGEST_URL); }
    static synchronized String deviceToken(Context context) { return getConfig(context, KEY_DEVICE_TOKEN); }
    static synchronized String vault(Context context) {
        String vault = getConfig(context, KEY_VAULT);
        return vault.isEmpty() ? "Wallet SMS" : vault;
    }
    static synchronized String lastError(Context context) { return getConfig(context, KEY_LAST_ERROR); }

    private static JSONArray readEntries(SharedPreferences prefs) {
        String raw = prefs.getString(KEY_OUTBOX, null);
        if (raw == null || raw.isEmpty()) return new JSONArray();
        try {
            return new JSONArray(raw);
        } catch (Exception error) {
            return new JSONArray();
        }
    }

    private static SharedPreferences preferences(Context context) throws Exception {
        MasterKey key = new MasterKey.Builder(context.getApplicationContext())
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build();
        return EncryptedSharedPreferences.create(
            context.getApplicationContext(),
            FILE,
            key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }
}
