package app.mindspace.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureStorePlugin.class);
        registerPlugin(PageToolsPlugin.class);
        registerPlugin(SmsSyncPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
