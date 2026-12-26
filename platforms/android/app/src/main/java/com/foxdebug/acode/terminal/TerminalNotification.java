package com.foxdebug.acode.terminal;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import androidx.core.app.NotificationCompat;
import com.foxdebug.acode.R;

/** The ongoing notification for running terminals. Android 16 also shows it as a status bar chip. */
final class TerminalNotification {
    static final int ID = 1;
    private static final String CHANNEL_ID = "terminal_exec_channel";
    private static final int OPEN_REQUEST = 0;
    private static final int STOP_REQUEST = 1;
    private static final int WAKE_LOCK_REQUEST = 2;

    private TerminalNotification() {}

    static Notification build(Service service, String title, String summary, long startedAt, boolean wakeLockHeld) {
        createChannel(service);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(service, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_terminal_notification)
            .setContentTitle(title.isEmpty() ? "Acode" : title)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setWhen(startedAt)
            .setUsesChronometer(true)
            .setRequestPromotedOngoing(true)
            .addAction(0, wakeLockHeld ? "Release Wake Lock" : "Acquire Wake Lock",
                serviceIntent(service, WAKE_LOCK_REQUEST, TerminalService.ACTION_TOGGLE_WAKE_LOCK))
            .addAction(0, "Exit", serviceIntent(service, STOP_REQUEST, TerminalService.ACTION_EXIT_SERVICE));
        if (!summary.isEmpty()) builder.setContentText(summary);
        // Resolves to whichever launcher icon alias is enabled.
        Intent open = service.getPackageManager().getLaunchIntentForPackage(service.getPackageName());
        if (open != null) {
            builder.setContentIntent(PendingIntent.getActivity(service, OPEN_REQUEST, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        return builder.build();
    }

    private static void createChannel(Service service) {
        service.getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL_ID, "Running terminals", NotificationManager.IMPORTANCE_LOW));
    }

    private static PendingIntent serviceIntent(Service service, int request, String action) {
        Intent intent = new Intent(service, TerminalService.class).setAction(action);
        return PendingIntent.getService(service, request, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
