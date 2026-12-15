package com.haven.agent;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Bundle;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.ArrayAdapter;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class ManagementActivity extends Activity {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private LinearLayout body;
    private TextView status;
    private EditText server, email, password, deviceName;
    private Spinner platform;
    private ServerAddress address;
    private String cookie;
    private int pending;
    private interface Task { void run() throws Exception; }
    @Override public void onCreate(Bundle state) { super.onCreate(state); showLogin(); }
    private void page(String title) {
        body = new LinearLayout(this); body.setOrientation(LinearLayout.VERTICAL); body.setPadding  (36, 48, 36, 36);
        ScrollView scroll = new ScrollView(this); scroll.setFillViewport(true); scroll.addView(body); setContentView(scroll);
        label(title, 24); status = label("", 15);
    }
    private TextView label(String text, int size) { TextView t = new TextView(this); t.setTextSize(size); t.setText(text); t.setPadding(0, 12, 0, 12); body.addView(t); return t; }
    private EditText input(String hint, boolean secret) { EditText e = new EditText(this); e.setSingleLine(); e.setHint(hint); if (secret) e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD); body.addView(e); return e; }
    private void button(String name, Runnable action) { Button b = new Button(this); b.setText(name); b.setEnabled(pending == 0); b.setOnClickListener(v -> action.run()); body.addView(b); }
    private void buttonsEnabled(boolean enabled) { for (int i = 0; i < body.getChildCount(); i++) if (body.getChildAt(i) instanceof Button) body.getChildAt(i).setEnabled(enabled); }
    private void task(Task action) {
        pending++; buttonsEnabled(false); status.setText("Working…");
        worker.execute(() -> { try { action.run(); } catch (Exception e) { runOnUiThread(() -> { if (!isFinishing()) status.setText(e.getMessage() == null ? "Request failed." : e.getMessage()); }); }
            finally { runOnUiThread(() -> { pending--; if (!isFinishing() && pending == 0) buttonsEnabled(true); }); }
        });
    }
    private void showLogin() {
        page("Haven · Manage devices");
        server = input("HTTPS server URL or Supabase project reference", false); server.setText(new DeviceKeyStore(this).server());
        email = input("Email", false); password = input("Password", true);
        button("Sign in", () -> authenticate("login")); button("Create account", () -> authenticate("register"));
        label("New passwords must contain at least 12 characters.", 14);
    }
    private void authenticate(String action) {
        final String endpoint = server.getText().toString(), user = email.getText().toString(), pass = password.getText().toString();
        task(() -> { address = ServerAddress.parse(endpoint); cookie = null; JSONObject data = request("POST", "/api/" + action, new JSONObject().put("email", user).put("password", pass));
            if (cookie == null) throw new IllegalStateException("Server did not return a session.");
            runOnUiThread(() -> { if (!isFinishing()) showDashboard(data.optString("email")); }); });
    }
    private JSONObject request(String method, String path, JSONObject data) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(address.base + path).openConnection();
        c.setInstanceFollowRedirects(false); c.setConnectTimeout(10000); c.setReadTimeout(10000); c.setRequestMethod(method); c.setRequestProperty("Origin", address.origin);
        if (cookie != null) c.setRequestProperty("Cookie", cookie);
        try {
            if (data != null) { c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json"); try (OutputStream out = c.getOutputStream()) { out.write(data.toString().getBytes(StandardCharsets.UTF_8)); } }
            int code = c.getResponseCode();
            String sessionCookie = SessionCookie.find(c.getHeaderFields());
            if (code >= 200 && code < 300 && sessionCookie != null) cookie = sessionCookie;
            InputStream stream = code < 400 ? c.getInputStream() : c.getErrorStream(); JSONObject result = new JSONObject();
            if (stream != null) try (InputStream in = stream; ByteArrayOutputStream out = new ByteArrayOutputStream()) { byte[] buffer = new byte[4096]; int n; while ((n = in.read(buffer)) != -1) { out.write(buffer, 0, n); if (out.size() > 1048576) throw new IllegalStateException("Response too large."); } result = new JSONObject(out.toString("UTF-8")); }
            if (code < 200 || code >= 300) throw new IllegalStateException(result.optString("error", "Server request failed (" + code + ")."));
            return result;
        } finally { c.disconnect(); }
    }
    private void showDashboard(String user) {
        page("Haven · " + user);
        button("Refresh devices", this::refresh);
        button("Sign out", () -> task(() -> { request("POST", "/api/logout", null); cookie = null; runOnUiThread(this::showLogin); }));
        label("Enroll a device you own or have permission to manage", 17);
        deviceName = input("Device name", false); platform = new Spinner(this); platform.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, new String[]{"android", "windows"})); body.addView(platform);
        button("Create enrollment key", () -> {
            final String name = deviceName.getText().toString(), selected = platform.getSelectedItem().toString();
            new AlertDialog.Builder(this).setMessage("Confirm that you own this device or have its owner's permission to manage it.").setNegativeButton("Cancel", null).setPositiveButton("Confirm", (d, w) -> task(() -> {
                JSONObject result = request("POST", "/api/devices", new JSONObject().put("name", name).put("platform", selected).put("capabilities", new JSONArray().put("location").put("alarm").put("lock")));
                String key = result.getString("token"); runOnUiThread(() -> { if (!isFinishing()) new AlertDialog.Builder(this).setTitle("Enrollment key — shown once").setMessage(key + "\n\nCopy this key to the device agent. Anyone with it can act as this device.").setPositiveButton("Copy", (dialog, which) -> { ((ClipboardManager)getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Haven enrollment key", key)); refresh(); }).setNegativeButton("Close", (dialog, which) -> refresh()).show(); });
            })).show();
        });
        label("Devices and recent requests", 18); refresh();
    }
    private void refresh() { task(() -> { JSONObject result = request("GET", "/api/devices", null); runOnUiThread(() -> { if (!isFinishing()) render(result); }); }); }
    private void render(JSONObject data) {
        while (body.getChildCount() > 9) body.removeViewAt(9);
        JSONArray devices = data.optJSONArray("devices");
        if (devices == null || devices.length() == 0) label("No devices enrolled.", 15);
        else for (int i = 0; i < devices.length(); i++) {
            JSONObject d = devices.optJSONObject(i); if (d == null) continue;
            String id = d.optString("id"), name = d.optString("name");
            long seen = d.optLong("last_seen", 0), located = d.optLong("located_at", 0);
            String text = name + " · " + d.optString("platform") + "\n" + (seen > 0 ? "Last connected: " + new Date(seen) : "Waiting for agent. On this device, start sharing and enter its enrollment key. If the key was lost, remove the device and enroll it again.");
            if (located > 0) text += "\nLocation: " + d.optDouble("latitude") + ", " + d.optDouble("longitude") + " ±" + d.optDouble("accuracy") + " m · " + new Date(located);
            label(text, 16);
            JSONArray caps = d.optJSONArray("capabilities"); String capabilities = caps == null ? "" : caps.toString();
            if (capabilities.contains("\"alarm\"")) button("Alarm · " + name, () -> action(id, "alarm"));
            if (capabilities.contains("\"lock\"")) button("Lock · " + name, () -> action(id, "lock"));
            if (located > 0) button("Clear location · " + name, () -> action(id, "clear"));
            button("Remove · " + name, () -> new AlertDialog.Builder(this).setMessage("Remove " + name + " and revoke its key?").setNegativeButton("Cancel", null).setPositiveButton("Remove", (dialog, which) -> action(id, "remove")).show());
        }
        label("Recent requests (refresh for updates; requests expire after two minutes)", 18); JSONArray commands = data.optJSONArray("commands");
        if (commands != null) for (int i = 0; i < commands.length(); i++) { JSONObject c = commands.optJSONObject(i); if (c != null) label(c.optString("type") + " · " + c.optString("status") + " · " + c.optString("detail") + " · " + new Date(c.optLong("created_at")), 14); }
        status.setText("Updated.");
    }
    private void action(String id, String type) { task(() -> { String path = "/api/devices/" + id; if (type.equals("remove")) request("DELETE", path, null); else if (type.equals("clear")) request("DELETE", path + "/location", null); else request("POST", path + "/commands", new JSONObject().put("type", type)); JSONObject result = request("GET", "/api/devices", null); runOnUiThread(() -> { if (!isFinishing()) render(result); }); }); }
    @Override protected void onDestroy() { worker.shutdownNow(); super.onDestroy(); }
}
