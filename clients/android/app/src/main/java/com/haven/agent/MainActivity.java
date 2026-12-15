package com.haven.agent;

import android.Manifest;
import android.app.Activity;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.net.URI;

public class MainActivity extends Activity {
    private EditText server, key;
    private TextView status;
    private DeviceKeyStore credentials;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        credentials = new DeviceKeyStore(this);
        LinearLayout layout = new LinearLayout(this); layout.setOrientation(LinearLayout.VERTICAL); layout.setPadding(48, 60, 48, 30); layout.setBackgroundColor(Color.rgb(245, 247, 245));
        TextView title = new TextView(this); title.setText("haven.  Device agent"); title.setTextSize(25); title.setTextColor(Color.rgb(35, 75, 53)); layout.addView(title);
        TextView info = new TextView(this); info.setText("Use only on a device you own or have permission to manage. While sharing is active, Haven sends location to your server and can receive alarm and lock requests. A persistent notification is shown. Stop sharing at any time here."); info.setTextSize(15); info.setPadding(0, 25, 0, 20); layout.addView(info);
        server = new EditText(this); server.setSingleLine(); server.setHint("HTTPS server URL"); server.setInputType(InputType.TYPE_TEXT_VARIATION_URI); layout.addView(server);
        key = new EditText(this); key.setSingleLine(); key.setHint("Enrollment key"); key.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD); layout.addView(key);
        server.setText(credentials.server()); try { key.setText(credentials.read()); } catch (Exception ignored) { }
        Button permissions = new Button(this); permissions.setText("Allow location & notifications"); permissions.setOnClickListener(v -> { if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.POST_NOTIFICATIONS}, 10); else requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 10); }); layout.addView(permissions);
        Button admin = new Button(this); admin.setText("Enable screen lock permission"); admin.setOnClickListener(v -> { Intent intent = new Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN); intent.putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, new ComponentName(this, HavenDeviceAdmin.class)); intent.putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, "Allows Haven to lock this device when you request it from your account."); startActivity(intent); }); layout.addView(admin);
        Button start = new Button(this); start.setText("Start sharing"); start.setOnClickListener(v -> startSharing()); layout.addView(start);
        Button stop = new Button(this); stop.setText("Stop sharing & alarm"); stop.setOnClickListener(v -> { stopService(new Intent(this, AgentService.class)); status.setText("Sharing stopped."); }); layout.addView(stop);
        Button forget = new Button(this); forget.setText("Forget enrollment key"); forget.setOnClickListener(v -> { stopService(new Intent(this, AgentService.class)); credentials.clear(); key.setText(""); status.setText("Sharing stopped and enrollment key forgotten."); }); layout.addView(forget);
        status = new TextView(this); status.setPadding(0, 20, 0, 0); status.setGravity(Gravity.START); layout.addView(status);
        ScrollView scroll = new ScrollView(this); scroll.setFillViewport(true); scroll.addView(layout); setContentView(scroll);
    }
    private void startSharing() {
        try {
            if (AgentService.running) { status.setText("Stop sharing before starting again."); return; }
            URI uri = new URI(server.getText().toString().trim());
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null || !(uri.getPath().isEmpty() || "/".equals(uri.getPath()))) throw new IllegalArgumentException();
            String token = key.getText().toString().trim(); if (!token.matches("[A-Za-z0-9_-]{43}")) throw new IllegalArgumentException();
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) { status.setText("Allow location first."); return; }
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) { status.setText("Allow notifications first."); return; }
            credentials.save(uri.toString().replaceAll("/$", ""), token);
            Intent intent = new Intent(this, AgentService.class); intent.putExtra("server", uri.toString().replaceAll("/$", "")); intent.putExtra("key", token); startForegroundService(intent); status.setText("Sharing started. Check the dashboard for connection status and keep the Haven notification active.");
        } catch (Exception e) { status.setText("Check the HTTPS server URL, enrollment key and device security settings."); }
    }
}
