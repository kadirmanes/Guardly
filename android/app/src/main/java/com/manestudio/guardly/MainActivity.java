package com.manestudio.guardly;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Uygulamaya özel yerel eklentiler super.onCreate'ten önce kaydedilmeli.
        registerPlugin(GuardianPlugin.class);
        super.onCreate(savedInstanceState);
        createNotificationChannels();

        // WebView içinden gelen mikrofon isteğini (getUserMedia) onayla. Android çalışma zamanı
        // izni ayrıca yolculuk başlarken Guardian eklentisi üzerinden, bağlamıyla birlikte istenir.
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        for (String resource : request.getResources()) {
                            if (!PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                                request.deny();
                                return;
                            }
                        }
                        request.grant(request.getResources());
                    });
                }
            });
        }
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);

            NotificationChannel emergency = new NotificationChannel(
                "emergency-alarm",
                "Acil Durum Alarmı",
                NotificationManager.IMPORTANCE_HIGH
            );
            emergency.setDescription("Guardly acil durum bildirimleri");
            emergency.enableVibration(true);
            emergency.setVibrationPattern(new long[]{0, 500, 200, 500, 200, 500});
            emergency.setShowBadge(true);
            emergency.setBypassDnd(true);
            emergency.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            AudioAttributes audioAttr = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            emergency.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), audioAttr);
            nm.createNotificationChannel(emergency);

            NotificationChannel normal = new NotificationChannel(
                "default",
                "Genel Bildirimler",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            normal.setDescription("Genel uygulama bildirimleri");
            nm.createNotificationChannel(normal);
        }
    }
}
