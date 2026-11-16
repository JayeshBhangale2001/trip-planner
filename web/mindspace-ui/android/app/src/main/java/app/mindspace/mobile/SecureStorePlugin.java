package app.mindspace.mobile;

import android.content.SharedPreferences;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

@CapacitorPlugin(name = "SecureStore")
public class SecureStorePlugin extends Plugin {
    private SharedPreferences preferences;

    private SharedPreferences preferences() throws Exception {
        if (preferences != null) return preferences;
        MasterKey key = new MasterKey.Builder(getContext())
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build();
        preferences = EncryptedSharedPreferences.create(
            getContext(),
            "mindspace_secure",
            key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
        return preferences;
    }

    @PluginMethod
    public void get(PluginCall call) {
        String key = call.getString("key");
        if (key == null || key.isEmpty()) {
            call.reject("Missing key");
            return;
        }
        try {
            String value = preferences().getString(key, null);
            JSObject result = new JSObject();
            result.put("value", value == null ? JSONObject.NULL : value);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not read the saved server settings", error);
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (key == null || key.isEmpty()) {
            call.reject("Missing key");
            return;
        }
        try {
            preferences().edit().putString(key, value == null ? "" : value).apply();
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not save the server settings", error);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key");
        if (key == null || key.isEmpty()) {
            call.reject("Missing key");
            return;
        }
        try {
            preferences().edit().remove(key).apply();
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not remove the saved server settings", error);
        }
    }
}
