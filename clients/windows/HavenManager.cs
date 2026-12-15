using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed class HavenManager : Form
{
    private readonly FlowLayoutPanel panel = new FlowLayoutPanel();
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private TextBox server, email, password, deviceName;
    private ComboBox platform;
    private Label status;
    private string origin, endpoint, cookie;
    private bool busy;

    [STAThread] private static void Main() { ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12; Application.EnableVisualStyles(); Application.Run(new HavenManager()); }
    private HavenManager() { Text = "Haven - Manage devices"; Size = new Size(680, 750); panel.Dock = DockStyle.Fill; panel.AutoScroll = true; panel.FlowDirection = FlowDirection.TopDown; panel.WrapContents = false; Controls.Add(panel); LoginPage(); }
    private Label Label(string text) { var label = new Label { Text = text, AutoSize = true, MaximumSize = new Size(600, 0), Margin = new Padding(8) }; panel.Controls.Add(label); return label; }
    private TextBox Input(string hint, bool secret) { Label(hint); var input = new TextBox { Width = 450, UseSystemPasswordChar = secret, Margin = new Padding(8) }; panel.Controls.Add(input); return input; }
    private void Button(string text, Action action) { var button = new Button { Text = text, AutoSize = true, Margin = new Padding(8) }; button.Click += (s, e) => action(); panel.Controls.Add(button); }
    private void Page(string title) { panel.Controls.Clear(); Label(title); status = Label(""); }
    private void LoginPage() {
        Page("Haven - Manage devices"); server = Input("HTTPS server URL or Supabase project reference", false); email = Input("Email", false); password = Input("Password", true);
        Button("Sign in", () => Authenticate("login")); Button("Create account", () => Authenticate("register")); Button("Start sharing this Windows device", StartAgent); Label("New passwords must contain at least 12 characters.");
    }
    private void Configure(string value) {
        value = value.Trim(); if (System.Text.RegularExpressions.Regex.IsMatch(value, "^[a-z0-9]{20}$")) value = "https://" + value + ".supabase.co";
        Uri uri; if (!Uri.TryCreate(value, UriKind.Absolute, out uri) || uri.Scheme != "https" || !String.IsNullOrEmpty(uri.UserInfo) || uri.AbsolutePath != "/" || !String.IsNullOrEmpty(uri.Query) || !String.IsNullOrEmpty(uri.Fragment)) throw new Exception("Enter an HTTPS server origin or Supabase project reference.");
        origin = uri.GetLeftPart(UriPartial.Authority); endpoint = origin;
        if (System.Text.RegularExpressions.Regex.IsMatch(uri.Host, "^[a-z0-9]{20}\\.supabase\\.co$", System.Text.RegularExpressions.RegexOptions.IgnoreCase) && uri.IsDefaultPort) endpoint += "/functions/v1/haven";
    }
    private Dictionary<string, object> Request(string method, string path, object payload) {
        var request = (HttpWebRequest)WebRequest.Create(endpoint + path); request.Method = method; request.AllowAutoRedirect = false; request.Timeout = 10000; request.ReadWriteTimeout = 10000; request.Headers["Origin"] = origin;
        if (cookie != null) request.Headers[HttpRequestHeader.Cookie] = cookie;
        if (payload != null) { byte[] bytes = Encoding.UTF8.GetBytes(json.Serialize(payload)); request.ContentType = "application/json"; request.ContentLength = bytes.Length; using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length); }
        else if (method == "POST") request.ContentLength = 0;
        HttpWebResponse response;
        try { response = (HttpWebResponse)request.GetResponse(); } catch (WebException e) { response = e.Response as HttpWebResponse; if (response == null) throw new Exception("Could not reach the server."); }
        using (response) {
            string content; using (var reader = new StreamReader(response.GetResponseStream())) content = reader.ReadToEnd();
            var data = json.Deserialize<Dictionary<string, object>>(content);
            if ((int)response.StatusCode < 200 || (int)response.StatusCode >= 300) throw new Exception(data.ContainsKey("error") ? Convert.ToString(data["error"]) : "Server request failed.");
            string header = response.Headers["Set-Cookie"]; if (header != null && header.StartsWith("haven_session=", StringComparison.Ordinal)) cookie = header.Split(';')[0];
            return data;
        }
    }
    private async void Run(Func<Dictionary<string, object>> work, Action<Dictionary<string, object>> done) {
        if (busy) return; busy = true; status.Text = "Working...";
        try { var result = await Task.Run(work); busy = false; if (!IsDisposed) done(result); }
        catch (Exception error) { busy = false; if (!IsDisposed) status.Text = error.Message; }
    }
    private void Authenticate(string action) {
        string url = server.Text, user = email.Text, pass = password.Text;
        Run(() => { Configure(url); cookie = null; var data = Request("POST", "/api/" + action, new { email = user, password = pass }); if (cookie == null) throw new Exception("Server did not return a session."); return data; }, data => Dashboard(Convert.ToString(data["email"])));
    }
    private void Dashboard(string user) {
        Page("Haven - " + user); Button("Refresh devices", RefreshDevices); Button("Start sharing this Windows device", StartAgent); Button("Sign out", () => Run(() => Request("POST", "/api/logout", null), d => { cookie = null; LoginPage(); }));
        Label("Enroll a device you own or have permission to manage"); deviceName = Input("Device name", false);
        platform = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 200, Margin = new Padding(8) }; platform.Items.AddRange(new object[] { "windows", "android" }); platform.SelectedIndex = 0; panel.Controls.Add(platform);
        Button("Create enrollment key", () => {
            if (MessageBox.Show("Do you own this device or have its owner's permission to manage it?", "Confirm", MessageBoxButtons.YesNo) != DialogResult.Yes) return;
            string name = deviceName.Text, selected = platform.Text;
            Run(() => Request("POST", "/api/devices", new { name = name, platform = selected, capabilities = new[] { "location", "alarm", "lock" } }), d => {
                string key = Convert.ToString(d["token"]); ShowKey(key); status.Text = "Refresh to see the device.";
            });
        });
        Label("Devices and recent requests"); deviceControlsStart = panel.Controls.Count; RefreshDevices();
    }
    private void StartAgent() {
        try { System.Diagnostics.Process.Start(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "HavenAgent.exe")); }
        catch (Exception error) { MessageBox.Show("Could not start the Windows agent: " + error.Message); }
    }
    private void ShowKey(string key) {
        using (var dialog = new Form { Text = "Enrollment key - shown once", Width = 560, Height = 180, StartPosition = FormStartPosition.CenterParent }) {
            var message = new Label { Text = "Copy this key to the device agent. Anyone with it can act as this device.", Dock = DockStyle.Top, Height = 35 };
            var value = new TextBox { Text = key, ReadOnly = true, Dock = DockStyle.Top };
            var copy = new Button { Text = "Copy key", Dock = DockStyle.Top };
            copy.Click += (s, e) => { try { Clipboard.SetText(key); copy.Text = "Copied"; } catch { MessageBox.Show("Select and copy the key manually."); } };
            dialog.Controls.Add(copy); dialog.Controls.Add(value); dialog.Controls.Add(message); dialog.ShowDialog(this);
        }
    }
    private int deviceControlsStart;
    private void RefreshDevices() { Run(() => Request("GET", "/api/devices", null), Render); }
    private static long Number(object value) { return value == null ? 0 : Convert.ToInt64(value); }
    private void Render(Dictionary<string, object> data) {
        while (panel.Controls.Count > deviceControlsStart) { var control = panel.Controls[deviceControlsStart]; panel.Controls.Remove(control); control.Dispose(); }
        var devices = (IList)data["devices"];
        if (devices.Count == 0) Label("No devices enrolled.");
        foreach (Dictionary<string, object> d in devices) {
            string id = Convert.ToString(d["id"]), name = Convert.ToString(d["name"]); long seen = Number(d["last_seen"]), located = Number(d["located_at"]);
            string text = name + " - " + d["platform"] + "\n" + (seen > 0 ? "Last connected: " + DateTimeOffset.FromUnixTimeMilliseconds(seen).LocalDateTime : "Waiting for agent. On this device, start sharing and enter its enrollment key. If the key was lost, remove the device and enroll it again.");
            if (located > 0) text += "\nLocation: " + d["latitude"] + ", " + d["longitude"] + " ±" + d["accuracy"] + " m - " + DateTimeOffset.FromUnixTimeMilliseconds(located).LocalDateTime;
            Label(text); var caps = (IList)d["capabilities"];
            if (caps.Contains("alarm")) Button("Alarm - " + name, () => DeviceAction(id, "alarm"));
            if (caps.Contains("lock")) Button("Lock - " + name, () => DeviceAction(id, "lock"));
            if (located > 0) Button("Clear location - " + name, () => DeviceAction(id, "clear"));
            Button("Remove - " + name, () => { if (MessageBox.Show("Remove " + name + " and revoke its key?", "Confirm", MessageBoxButtons.YesNo) == DialogResult.Yes) DeviceAction(id, "remove"); });
        }
        Label("Recent requests (refresh for updates; requests expire after two minutes)"); foreach (Dictionary<string, object> c in (IList)data["commands"]) Label(c["type"] + " - " + c["status"] + " - " + c["detail"] + " - " + DateTimeOffset.FromUnixTimeMilliseconds(Number(c["created_at"])).LocalDateTime);
        status.Text = "Updated.";
    }
    private void DeviceAction(string id, string action) {
        Run(() => { string path = "/api/devices/" + id; if (action == "remove") Request("DELETE", path, null); else if (action == "clear") Request("DELETE", path + "/location", null); else Request("POST", path + "/commands", new { type = action }); return Request("GET", "/api/devices", null); }, Render);
    }
}
