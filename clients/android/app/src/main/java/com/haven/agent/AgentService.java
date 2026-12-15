package com.haven.agent;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.os.IBinder;
import android.os.Looper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class AgentService extends Service implements LocationListener {
    public static volatile boolean running = false;
    private ScheduledExecutorService executor;
    private LocationManager locationManager;
    private volatile Location latest;
    private String server, key;
    private Ringtone ringtone;
    private final Set<String> handled = new HashSet<>();
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getStringExtra("server") == null || intent.getStringExtra("key") == null) { stopSelf(); return START_NOT_STICKY; }
        if (running) return START_NOT_STICKY;
        running = true;
        server = intent.getStringExtra("server"); key = intent.getStringExtra("key");
        NotificationManager notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel("haven-sharing", "Haven device sharing", NotificationManager.IMPORTANCE_LOW));
        notifications.cancel(2);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notice = new Notification.Builder(this, "haven-sharing").setContentTitle("Haven sharing is active").setContentText("Check Manage devices for connection status. Tap to open.").setSmallIcon(android.R.drawable.ic_lock_lock).setContentIntent(open).setOngoing(true).build();
        try {
            startForeground(1, notice);
            locationManager = (LocationManager) getSystemService(LOCATION_SERVICE);
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) { stopSelf(); return START_NOT_STICKY; }
            for (String provider : locationManager.getProviders(true)) {
                if (LocationManager.GPS_PROVIDER.equals(provider) || LocationManager.NETWORK_PROVIDER.equals(provider)) {
                    try { locationManager.requestLocationUpdates(provider, 15000, 0, this, Looper.getMainLooper()); Location last = locationManager.getLastKnownLocation(provider); if (last != null && (latest == null || last.getTime() > latest.getTime())) latest = last; } catch (IllegalArgumentException | SecurityException ignored) { }
                }
            }
            if (executor != null) executor.shutdownNow(); executor = Executors.newSingleThreadScheduledExecutor(); executor.scheduleWithFixedDelay(this::poll, 0, 15, TimeUnit.SECONDS);
        } catch (RuntimeException error) { stopSelf(); }
        return START_NOT_STICKY;
    }
    @Override public void onLocationChanged(Location location) { latest = location; }
    private JSONObject post(String path, JSONObject data) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(server + path).openConnection();
        connection.setConnectTimeout(10000); connection.setReadTimeout(10000); connection.setInstanceFollowRedirects(false); connection.setRequestMethod("POST"); connection.setDoOutput(true);
        connection.setRequestProperty("Authorization", "Bearer " + key); connection.setRequestProperty("Content-Type", "application/json");
        try { try (OutputStream out = connection.getOutputStream()) { out.write(data.toString().getBytes(StandardCharsets.UTF_8)); }
            if (connection.getResponseCode() == 401) {
                PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                Notification error = new Notification.Builder(this, "haven-sharing").setContentTitle("Haven enrollment rejected").setContentText("Enroll this device again and enter its new key.").setSmallIcon(android.R.drawable.ic_dialog_alert).setContentIntent(open).setAutoCancel(true).build();
                getSystemService(NotificationManager.class).notify(2, error);
                stopSelf(); throw new IllegalStateException("Device removed");
            }
            if (connection.getResponseCode() != 200) throw new IllegalStateException("Server request failed");
            try (InputStream in = connection.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) { byte[] buffer = new byte[4096]; int count; while ((count = in.read(buffer)) != -1) { out.write(buffer, 0, count); if (out.size() > 65536) throw new IllegalStateException("Response too large"); } return new JSONObject(out.toString("UTF-8")); }
        } finally { connection.disconnect(); }
    }
    private void poll() {
        try {
            JSONObject heartbeat = new JSONObject(); Location location = latest;
            if (location != null && location.hasAccuracy() && System.currentTimeMillis() - location.getTime() < 300000) heartbeat.put("location", new JSONObject().put("latitude", location.getLatitude()).put("longitude", location.getLongitude()).put("accuracy", location.getAccuracy()).put("timestamp", location.getTime()));
            JSONArray commands = post("/api/agent/heartbeat", heartbeat).getJSONArray("commands");
            for (int i = 0; i < commands.length(); i++) {
                JSONObject command = commands.getJSONObject(i); String id = command.getString("id"); if (!handled.add(id)) continue;
                try { post("/api/agent/commands/" + id + "/claim", new JSONObject()); } catch (Exception ignored) { handled.remove(id); continue; }
                String status = "completed", detail = "";
                try {
                    if ("lock".equals(command.getString("type"))) {
                        DevicePolicyManager policy = getSystemService(DevicePolicyManager.class); ComponentName admin = new ComponentName(this, HavenDeviceAdmin.class);
                        if (!policy.isAdminActive(admin)) throw new IllegalStateException("Screen lock permission is disabled."); policy.lockNow(); detail = "Android lock requested.";
                    } else if ("alarm".equals(command.getString("type"))) {
                        if (ringtone != null) ringtone.stop(); ringtone = RingtoneManager.getRingtone(this, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)); if (ringtone == null) throw new IllegalStateException("No alarm sound available."); ringtone.play();
                        Ringtone playing = ringtone; executor.schedule(playing::stop, 10, TimeUnit.SECONDS); detail = "Alarm played for 10 seconds.";
                    } else throw new IllegalStateException("Unsupported command.");
                } catch (Exception error) { status = "failed"; detail = error instanceof IllegalStateException ? error.getMessage() : "Device could not perform command."; }
                try { post("/api/agent/commands/" + id, new JSONObject().put("status", status).put("detail", detail)); } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { /* Connection will be retried; notification stays visible. */ }
    }
    @Override public void onDestroy() { if (executor != null) executor.shutdownNow(); if (locationManager != null) locationManager.removeUpdates(this); if (ringtone != null) ringtone.stop(); key = null; running = false; super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
