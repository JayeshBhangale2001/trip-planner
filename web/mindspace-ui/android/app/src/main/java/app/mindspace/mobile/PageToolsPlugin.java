package app.mindspace.mobile;

import android.content.Context;
import android.util.Base64;
import java.util.UUID;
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

    private static final int MAX_EXPORT_BYTES = 16 * 1024 * 1024;

    @PluginMethod
    public void exportMarkdown(PluginCall call) {
        String text = call.getString("text");
        if (text == null) { call.reject("Missing note content."); return; }
        String name = call.getString("name", "Note.md");
        if (!name.endsWith(".md")) name += ".md";
        shareFile(call, name, text.getBytes(StandardCharsets.UTF_8), "text/markdown");
    }

    @PluginMethod
    public void exportFile(PluginCall call) {
        String data = call.getString("base64");
        String mime = call.getString("mimeType", "application/octet-stream");
        if (data == null || data.length() > ((MAX_EXPORT_BYTES + 2L) / 3L) * 4L + 8L) {
            call.reject("Missing file data or export exceeds 16 MB."); return;
        }
        if (!mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) {
            call.reject("Invalid export type."); return;
        }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            shareFile(call, call.getString("name", "Mindspace export"), bytes, mime);
        } catch (IllegalArgumentException error) { call.reject("Invalid export data.", error); }
    }

    private void shareFile(PluginCall call, String requestedName, byte[] bytes, String mime) {
        if (bytes.length > MAX_EXPORT_BYTES) { call.reject("Android exports are limited to 16 MB."); return; }
        String name = requestedName.replaceAll("[^\\p{L}\\p{N} ._-]", "_");
        if (name.trim().isEmpty() || name.equals(".") || name.equals("..")) name = "Mindspace export";
        // Each hand-off owns its file: a subsequent export cannot overwrite a URI already shared.
        File directory = new File(getContext().getCacheDir(), "note-exports/" + UUID.randomUUID());
        File file = new File(directory, name);
        try {
            if (!directory.mkdirs()) { call.reject("Could not create export folder."); return; }
            try (FileOutputStream stream = new FileOutputStream(file)) { stream.write(bytes); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().runOnUiThread(() -> {
                try { getActivity().startActivity(Intent.createChooser(intent, "Export file")); call.resolve(); }
                catch (Exception error) { file.delete(); directory.delete(); call.reject("Could not open the export sheet.", error); }
            });
        } catch (Exception error) { file.delete(); directory.delete(); call.reject("Could not export the file.", error); }
    }
}
