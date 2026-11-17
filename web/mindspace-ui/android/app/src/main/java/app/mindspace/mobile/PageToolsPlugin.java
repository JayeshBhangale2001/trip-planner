package app.mindspace.mobile;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.io.FileOutputStream;

/** Native print/share sheets for the same Markdown documents used on the web. */
@CapacitorPlugin(name = "PageTools")
public class PageToolsPlugin extends Plugin {
    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Mindspace note");
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                if (manager == null) { call.reject("Printing is unavailable on this device."); return; }
                PrintDocumentAdapter adapter = getBridge().getWebView().createPrintDocumentAdapter(name);
                manager.print(name, new PrintDocumentAdapter() {
                    @Override public void onStart() { adapter.onStart(); }
                    @Override public void onLayout(PrintAttributes oldAttrs, PrintAttributes newAttrs, CancellationSignal cancellation, LayoutResultCallback callback, Bundle extras) { adapter.onLayout(oldAttrs, newAttrs, cancellation, callback, extras); }
                    @Override public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal cancellation, WriteResultCallback callback) { adapter.onWrite(pages, destination, cancellation, callback); }
                    @Override public void onFinish() { adapter.onFinish(); call.resolve(); }
                }, null);
            } catch (Exception error) { call.reject("Could not open the print sheet.", error); }
        });
    }

    @PluginMethod
    public void exportMarkdown(PluginCall call) {
        String text = call.getString("text");
        if (text == null) { call.reject("Missing note content."); return; }
        String name = call.getString("name", "Note.md").replaceAll("[^\\p{L}\\p{N} ._-]", "_");
        if (!name.endsWith(".md")) name += ".md";
        try {
            File directory = new File(getContext().getCacheDir(), "note-exports");
            if (!directory.exists() && !directory.mkdirs()) { call.reject("Could not create export folder."); return; }
            File file = new File(directory, name);
            try (FileOutputStream stream = new FileOutputStream(file)) { stream.write(text.getBytes(StandardCharsets.UTF_8)); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_SEND).setType("text/markdown").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().runOnUiThread(() -> { try { getActivity().startActivity(Intent.createChooser(intent, "Export Markdown")); call.resolve(); } catch (Exception error) { call.reject("Could not open the share sheet.", error); } });
        } catch (Exception error) { call.reject("Could not export the note.", error); }
    }
}
