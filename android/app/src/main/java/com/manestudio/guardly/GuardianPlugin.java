package com.manestudio.guardly;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

/**
 * JavaScript tarafının yolculuk koruma hizmetini (GuardianService) başlatıp durdurmasını
 * ve hizmetten gelen konum / düşme olaylarını dinlemesini sağlar.
 *
 * Olaylar: "location" {latitude, longitude, accuracy, timestamp}
 *          "fall"     {magnitude, timestamp}
 */
@CapacitorPlugin(
    name = "Guardian",
    permissions = {
        @Permission(
            alias = GuardianPlugin.LOCATION,
            strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }
        ),
        @Permission(alias = GuardianPlugin.MICROPHONE, strings = { Manifest.permission.RECORD_AUDIO }),
        @Permission(alias = GuardianPlugin.NOTIFICATIONS, strings = { "android.permission.POST_NOTIFICATIONS" }),
    }
)
public class GuardianPlugin extends Plugin implements GuardianService.Listener {

    static final String LOCATION = "location";
    static final String MICROPHONE = "microphone";
    static final String NOTIFICATIONS = "notifications";

    @Override
    public void load() {
        GuardianService.setListener(this);
    }

    @Override
    protected void handleOnDestroy() {
        GuardianService.setListener(null);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState(LOCATION) != PermissionState.GRANTED) {
            call.reject("Konum izni verilmedi", "PERMISSION_DENIED");
            return;
        }
        Context context = getContext();
        Intent intent = new Intent(context, GuardianService.class);
        intent.setAction(GuardianService.ACTION_START);
        intent.putExtra(GuardianService.EXTRA_TITLE, call.getString("title", "Guardly seni koruyor"));
        intent.putExtra(GuardianService.EXTRA_TEXT, call.getString("text", "Yolculuğun takip ediliyor"));
        try {
            ContextCompat.startForegroundService(context, intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Koruma hizmeti başlatılamadı: " + e.getMessage(), "START_FAILED", e);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, GuardianService.class);
        intent.setAction(GuardianService.ACTION_STOP);
        try {
            if (GuardianService.isRunning()) {
                context.startService(intent);
            }
        } catch (Exception ignored) {
            context.stopService(new Intent(context, GuardianService.class));
        }
        call.resolve();
    }

    @PluginMethod
    public void isRunning(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("running", GuardianService.isRunning());
        call.resolve(ret);
    }

    @Override
    public void onLocation(Location location) {
        JSObject data = new JSObject();
        data.put("latitude", location.getLatitude());
        data.put("longitude", location.getLongitude());
        data.put("accuracy", (double) location.getAccuracy());
        data.put("timestamp", location.getTime());
        notifyListeners("location", data, false);
    }

    @Override
    public void onFall(double magnitude, long timestampMs) {
        JSObject data = new JSObject();
        data.put("magnitude", magnitude);
        data.put("timestamp", timestampMs);
        notifyListeners("fall", data, true);
    }
}
