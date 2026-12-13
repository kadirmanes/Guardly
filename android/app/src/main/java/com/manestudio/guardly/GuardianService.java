package com.manestudio.guardly;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Yolculuk boyunca çalışan ön plan hizmeti.
 *
 * Uygulama arka plana geçse ya da ekran kapansa bile:
 *  - konumu almaya devam eder,
 *  - ivmeölçerle düşme algılamaya devam eder,
 *  - CPU'yu uyanık tutarak uygulamanın zamanlayıcılarının çalışmasını sağlar.
 * Kullanıcı, bildirim çubuğunda kalıcı bir "Guardly seni koruyor" bildirimi görür.
 */
public class GuardianService extends Service implements SensorEventListener {

    public static final String ACTION_START = "com.manestudio.guardly.guardian.START";
    public static final String ACTION_STOP = "com.manestudio.guardly.guardian.STOP";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_TEXT = "text";

    private static final String TAG = "GuardianService";
    private static final String CHANNEL_ID = "guardian-tracking";
    private static final int NOTIFICATION_ID = 4711;
    private static final long LOCATION_INTERVAL_MS = 10_000;
    private static final float LOCATION_MIN_DISTANCE_M = 5f;
    private static final long WAKE_LOCK_TIMEOUT_MS = 12L * 60 * 60 * 1000; // en fazla 12 saat

    /** Hizmetten eklentiye olay aktarımı. */
    public interface Listener {
        void onLocation(Location location);
        void onFall(double magnitude, long timestampMs);
    }

    @Nullable
    private static volatile Listener listener;
    private static volatile boolean running = false;

    public static void setListener(@Nullable Listener l) {
        listener = l;
    }

    public static boolean isRunning() {
        return running;
    }

    private LocationManager locationManager;
    private SensorManager sensorManager;
    private PowerManager.WakeLock wakeLock;
    private final FallDetector fallDetector = new FallDetector();

    private final LocationListener locationListener = new LocationListener() {
        @Override
        public void onLocationChanged(@NonNull Location location) {
            Listener l = listener;
            if (l != null) l.onLocation(location);
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {}

        @Override
        public void onProviderEnabled(@NonNull String provider) {}

        @Override
        public void onProviderDisabled(@NonNull String provider) {}
    };

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            stopTracking();
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        String title = intent != null ? intent.getStringExtra(EXTRA_TITLE) : null;
        String text = intent != null ? intent.getStringExtra(EXTRA_TEXT) : null;
        Notification notification = buildNotification(
            title != null ? title : "Guardly seni koruyor",
            text != null ? text : "Yolculuğun takip ediliyor"
        );

        try {
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type);
        } catch (Exception e) {
            // Örn. konum izni yoksa Android 14+ ön plan hizmetini başlatmaz.
            Log.e(TAG, "startForeground başarısız", e);
            stopSelf();
            return START_NOT_STICKY;
        }

        startTracking();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopTracking();
        super.onDestroy();
    }

    @SuppressLint("MissingPermission")
    private void startTracking() {
        if (running) return;
        running = true;

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Guardly:Journey");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
        }

        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (locationManager != null) {
            for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                try {
                    if (locationManager.isProviderEnabled(provider)) {
                        locationManager.requestLocationUpdates(
                            provider, LOCATION_INTERVAL_MS, LOCATION_MIN_DISTANCE_M, locationListener, Looper.getMainLooper());
                        Location last = locationManager.getLastKnownLocation(provider);
                        if (last != null) locationListener.onLocationChanged(last);
                    }
                } catch (SecurityException | IllegalArgumentException e) {
                    Log.w(TAG, "Konum sağlayıcı başlatılamadı: " + provider, e);
                }
            }
        }

        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            Sensor accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            if (accelerometer != null) {
                fallDetector.reset();
                sensorManager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_GAME);
            }
        }
    }

    private void stopTracking() {
        if (locationManager != null) {
            locationManager.removeUpdates(locationListener);
            locationManager = null;
        }
        if (sensorManager != null) {
            sensorManager.unregisterListener(this);
            sensorManager = null;
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        wakeLock = null;
        running = false;
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event.sensor.getType() != Sensor.TYPE_ACCELEROMETER) return;
        long now = System.currentTimeMillis();
        double magnitude = fallDetector.onSample(event.values[0], event.values[1], event.values[2], now);
        if (magnitude > 0) {
            Listener l = listener;
            if (l != null) l.onFall(magnitude, now);
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    private Notification buildNotification(String title, String text) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Yolculuk takibi", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Yolculuk sürerken gösterilen kalıcı bildirim");
            channel.setShowBadge(false);
            nm.createNotificationChannel(channel);
        }

        Intent launch = new Intent(this, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(contentIntent)
            .build();
    }
}
