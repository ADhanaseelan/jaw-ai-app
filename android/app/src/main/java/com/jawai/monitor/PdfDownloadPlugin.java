package com.jawai.monitor;

import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.ContentResolver;
import android.database.Cursor;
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
import java.util.Locale;

@CapacitorPlugin(name = "PdfDownload")
public class PdfDownloadPlugin extends Plugin {
    private static final String PDF = "application/pdf";
    private static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    @PluginMethod public void save(PluginCall call) {
        String format = call.getString("format", "pdf");
        String action = call.getString("action", "open");
        String filename = call.getString("filename", "factorylive-report");
        String base64 = call.getString("base64");
        if (!("pdf".equals(format) || "excel".equals(format)) || !("open".equals(action) || "share".equals(action))) {
            call.reject("Invalid report format or action"); return;
        }
        if (base64 == null || base64.isEmpty() || base64.length() > 40_000_000) {
            call.reject("Report content missing or too large"); return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Android 10 or newer is required to save directly to Downloads"); return;
        }
        String mime = "excel".equals(format) ? XLSX : PDF;
        String ext = "excel".equals(format) ? ".xlsx" : ".pdf";
        filename = filename.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!filename.toLowerCase(Locale.ROOT).endsWith(ext)) filename += ext;
        ContentResolver resolver = getContext().getContentResolver();
        Uri uri = null;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/JawAI");
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            // Insert a new item for every export. Never update or truncate a previous URI.
            uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IllegalStateException("Downloads file could not be created");
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IllegalStateException("Cannot open report output");
                out.write(bytes); out.flush();
            }
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (resolver.update(uri, ready, null, null) != 1) throw new IllegalStateException("Could not finalize download");
        } catch (Exception error) {
            if (uri != null) {
                try { resolver.delete(uri, null, null); } catch (Exception ignored) {}
            }
            call.reject("Could not save report: " + error.getMessage()); return;
        }
        // MediaStore may choose a suffix to avoid name collisions. Report its actual name.
        try (Cursor cursor = resolver.query(uri, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) filename = cursor.getString(0);
        } catch (Exception ignored) {}
        final Uri saved = uri;
        final String actualName = filename;
        getActivity().runOnUiThread(() -> {
            JSObject result = new JSObject();
            result.put("filename", actualName);
            result.put("location", "Downloads/JawAI");
            result.put("opened", false); result.put("shared", false);
            // A viewer or share sheet failure must not remove a saved file.
            if ("open".equals(action)) {
                try {
                    Intent view = new Intent(Intent.ACTION_VIEW);
                    view.setDataAndType(saved, mime);
                    view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    getActivity().startActivity(view);
                    result.put("opened", true);
                    call.resolve(result); return;
                } catch (Exception ignored) { /* Offer the share sheet as fallback. */ }
            }
            try {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, saved);
                send.setClipData(ClipData.newRawUri(actualName, saved));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, "Share FactoryLive report");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(chooser);
                result.put("shared", true);
            } catch (Exception ignored) {}
            call.resolve(result);
        });
    }
}
