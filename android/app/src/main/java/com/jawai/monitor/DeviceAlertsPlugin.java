package com.jawai.monitor;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name = "DeviceAlerts", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class DeviceAlertsPlugin extends Plugin {
    private static final String CHANNEL = "jawai_connected_alerts";
    private static final AtomicInteger IDS = new AtomicInteger((int)(System.currentTimeMillis() & 0x7fffffff));
    private final Handler main = new Handler(Looper.getMainLooper());
    private ToneGenerator tone;
    private final Runnable releaseTone = () -> {
        if (tone != null) {
            tone.stopTone();
            tone.release();
            tone = null;
        }
    };

    private NotificationManager manager() {
        return (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel c = new NotificationChannel(CHANNEL, "FactoryLive connected alerts",
                NotificationManager.IMPORTANCE_DEFAULT);
            c.setDescription("New alarms and warnings while FactoryLive is connected");
            // Alarm audio is independently controlled by the Alarm sound toggle.
            c.setSound(null, null);
            c.enableVibration(false);
            c.setLockscreenVisibility(android.app.Notification.VISIBILITY_PRIVATE);
            manager().createNotificationChannel(c);
        }
    }

    private boolean allowed() {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) return false;
        if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = manager().getNotificationChannel(CHANNEL);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return true;
    }

    private void permissionResult(PluginCall call) {
        createChannel();
        JSObject result = new JSObject();
        result.put("allowed", allowed());
        call.resolve(result);
    }

    @PluginMethod public void notificationStatus(PluginCall call) { permissionResult(call); }

    @PluginMethod public void enableNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "permissionFinished");
        } else permissionResult(call);
    }

    @PermissionCallback private void permissionFinished(PluginCall call) { permissionResult(call); }

    private boolean playTone() {
        main.removeCallbacks(releaseTone);
        releaseTone.run();
        try {
            tone = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 70);
            boolean playing = tone.startTone(ToneGenerator.TONE_PROP_BEEP2, 600);
            main.postDelayed(releaseTone, 750);
            return playing;
        } catch (RuntimeException error) {
            releaseTone.run();
            return false;
        }
    }

    @PluginMethod public void previewAlarm(PluginCall call) {
        main.post(() -> {
            if (playTone()) call.resolve();
            else call.reject("Alarm sound unavailable");
        });
    }

    @PluginMethod public void stopAlarm(PluginCall call) {
        main.post(() -> {
            main.removeCallbacks(releaseTone);
            releaseTone.run();
            call.resolve();
        });
    }

    @PluginMethod public void deliver(PluginCall call) {
        String title = call.getString("title", "FactoryLive");
        String body = call.getString("body", "New alert");
        boolean notification = Boolean.TRUE.equals(call.getBoolean("notification", false));
        boolean alarm = Boolean.TRUE.equals(call.getBoolean("alarm", false));
        main.post(() -> {
            boolean notified = false;
            if (notification && allowed()) {
                try {
                    createChannel();
                    Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(getContext().getPackageName());
                    NotificationCompat.Builder builder = new NotificationCompat.Builder(getContext(), CHANNEL)
                        .setSmallIcon(android.R.drawable.ic_dialog_alert)
                        .setContentTitle(title).setContentText(body)
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                        .setAutoCancel(true).setSilent(true)
                        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                        .setPriority(NotificationCompat.PRIORITY_DEFAULT);
                    if (launch != null) builder.setContentIntent(PendingIntent.getActivity(getContext(), 0, launch,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
                    NotificationManagerCompat.from(getContext()).notify(IDS.incrementAndGet(), builder.build());
                    notified = true;
                } catch (RuntimeException ignored) { /* permission or channel changed */ }
            }
            JSObject result = new JSObject();
            result.put("notified", notified);
            result.put("sounded", alarm && playTone());
            call.resolve(result);
        });
    }

    @Override protected void handleOnDestroy() {
        main.removeCallbacks(releaseTone);
        main.post(releaseTone);
    }
}
