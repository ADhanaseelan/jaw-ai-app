package com.jawai.monitor;

import android.content.ContentValues;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;

@CapacitorPlugin(name = "PdfDownload")
public class PdfDownloadPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String filename = call.getString("filename", "jaw-ai-report.pdf");
        String base64 = call.getString("base64");
        if (base64 == null || base64.isEmpty()) {
            call.reject("PDF content is missing");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Android 10 or newer is required to save directly to Downloads");
            return;
        }
        filename = filename.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!filename.toLowerCase(java.util.Locale.ROOT).endsWith(".pdf")) filename += ".pdf";
        Uri uri = null;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
            values.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/JawAI");
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IllegalStateException("Downloads file could not be created");
            try (OutputStream output = resolver.openOutputStream(uri)) {
                if (output == null) throw new IllegalStateException("Cannot open PDF output");
                output.write(bytes);
                output.flush();
            }
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(uri, ready, null, null);
            JSObject result = new JSObject();
            result.put("filename", filename);
            result.put("location", "Downloads/JawAI");
            result.put("uri", uri.toString());
            // Open saved PDF using the installed PDF viewer. If none is installed,
            // still return success: the file remains in Downloads/JawAI.
            try {
                Intent view = new Intent(Intent.ACTION_VIEW);
                view.setDataAndType(uri, "application/pdf");
                view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(view);
                result.put("opened", true);
            } catch (Exception viewerUnavailable) {
                // Viewer launch errors must not undo a successfully saved download.
                result.put("opened", false);
            }
            call.resolve(result);
        } catch (Exception error) {
            if (uri != null) getContext().getContentResolver().delete(uri, null, null);
            call.reject("Could not save PDF: " + error.getMessage());
        }
    }
}
