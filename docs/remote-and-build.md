<!-- coderabbit-ai-generated:v1 -->

# Haven: Supabase HTTPS deployment and app builds

## Deploy the dashboard and API

Haven serves the browser dashboard and device API at the same HTTPS URL. Vercel runs the Node.js function and serves the web files. Supabase provides the PostgreSQL database. Keep the database credentials in the server's environment only. The agents need only the Haven HTTPS URL and their own enrollment key.

1. Apply [the migration](../supabase/migrations/20261215110000_haven.sql) to the intended Supabase project once, before starting the server. For a manual setup, paste the file into the Supabase SQL Editor and run it in a single transaction (wrap it in `BEGIN;` and `COMMIT;`). If the migration was already applied, continue to the next step.
2. In the Supabase SQL Editor, create a dedicated login with a password generated in your password manager. Replace the placeholder locally before running this SQL, and avoid saving it as a shared query. For PowerShell users with `psql` installed, `CREATE ROLE haven_runtime LOGIN IN ROLE haven_app;` followed by the interactive `\password haven_runtime` command sets the password without putting it into the query text.

   ```sql
   CREATE ROLE haven_runtime LOGIN IN ROLE haven_app PASSWORD 'REPLACE_WITH_A_STRONG_PASSWORD';
   ```

3. In **Supabase → Connect → Transaction pooler**, copy your connection string. Use `haven_runtime.<project-ref>` as the username and replace the password placeholder with the URL-encoded role password. Use the copied host and port. The string should look like `postgresql://haven_runtime.<project-ref>:<encoded-password>@<pooler-host>:6543/postgres`, without a query string. TLS is enabled with certificate validation. If your connection requires the Supabase CA certificate, add its PEM as `HAVEN_DATABASE_CA` on the server.
4. From the repository root, with Node.js 24 installed, run in PowerShell:

   ```powershell
   npm.cmd ci
   npm.cmd test
   npx.cmd --yes vercel@latest login
   npx.cmd --yes vercel@latest link
   ```

   In the linked Vercel project, add `HAVEN_DATABASE_URL` as a **Secret** for Production and paste the pooler URL there. If you want to enforce one domain, set `HAVEN_PUBLIC_ORIGIN` to that deployment origin, for example `https://haven.example.com`, with no trailing slash. It defaults to the origin serving the HTTPS request, so do not set a custom origin until its domain is configured.

   ```powershell
   npx.cmd --yes vercel@latest --prod
   ```

5. Open the production HTTPS URL and choose **Manage devices**. Create an account or use an imported account and enroll the device. Enter the same HTTPS URL (without a path) and the device's enrollment key in the agent. Make sure the production URL is reachable from the agent without a Vercel login screen.

### Optional: bring over an existing SQLite database

Before first use of the hosted dashboard, stop the old server and back up its SQLite file. Use the app's dedicated pooler URL and certificate if required. Importing keeps accounts, locations, existing device keys, and history. Dashboard users sign in again. Pending and claimed commands become expired and unknown, respectively, so the new server never replays a command from the old server.

```powershell
$connection = Read-Host 'Haven pooler URL' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($connection)
try {
    $env:HAVEN_DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    node scripts/import-sqlite.js "$HOME/.local/share/haven/haven.sqlite"
    if ($LASTEXITCODE -ne 0) { throw 'Import failed' }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    Remove-Item Env:HAVEN_DATABASE_URL -ErrorAction SilentlyContinue
}
```

After importing, point the agents at the new HTTPS URL and continue using their existing enrollment keys. The import refuses a nonempty target.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f61350765fa1f90363132e544c39f1c87934d035cda63faad692f2d3817eb463 -->

## Build Windows and Android with one command

On Windows 10 or 11, extract the complete repository ZIP (or clone the repository) and open PowerShell in the folder containing `build-apps.cmd`, `scripts`, and `clients`. If the ZIP contains an outer folder, open the inner folder first. Use your actual ZIP filename; `Haven-source.zip` is not a required filename. If `build-apps.cmd` or `scripts\Build-Apps.ps1` is missing, download the complete source rather than an individual file.

```powershell
.\build-apps.cmd
```

The command produces `dist\Haven-windows.zip` and `dist\Haven-android-debug.apk`. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b67a6d18f6f00328e3ed0cc79cb0f0ab6b52ed03e970b7ba635f70eaafc2b02b -->

The Windows ZIP contains `HavenManager.exe`, `HavenAgent.exe`, and the agent PowerShell script. Use the manager for account and device controls; run the agent on the Windows device being shared.

<!-- /coderabbit-ai-generated:v1 --> The APK is a debug build for testing, not a signed production release. The first run needs internet access, disk space, Windows PowerShell 5.1 and .NET Framework 4.8. It uses an existing JDK 17 or installs Microsoft OpenJDK 17 with winget (Windows App Installer); it may request Windows permission. If winget is unavailable, install JDK 17 manually and set `JAVA_HOME` before running the command.

The command uses `ANDROID_HOME`, then `ANDROID_SDK_ROOT`, or defaults to `%LOCALAPPDATA%\Android\Sdk`. It downloads Google's Android command-line tools when needed, verifies the download, and installs SDK platform 35 and build tools 34.0.0. Review and accept the Android SDK terms and package licenses when prompted. It uses the repository's Gradle wrapper, which downloads Gradle and dependencies on the first build. If the required tools are already installed, it reuses them. Run the command again after correcting any reported error; it returns a nonzero exit code if a build fails.

To build only one target, use `.\build-apps.cmd -Target Windows` or `.\build-apps.cmd -Target Android`. For Android on a non-Windows host, use PowerShell with JDK 17 and the documented SDK packages already installed: `pwsh -File ./scripts/Build-Apps.ps1 -Target Android`.



<!-- /coderabbit-ai-generated:v1 -->

### Run the Windows agent

`dist\Haven-windows.zip` contains the console launcher and its PowerShell script. Extract both into the same folder. The commands below run it with `RemoteSigned` only for the current shell; organizational policy still takes precedence. If Windows blocks downloaded files, verify their source before unblocking them.

```powershell
Expand-Archive -LiteralPath .\dist\Haven-windows.zip -DestinationPath .\dist\Haven-Windows -Force
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
& .\dist\Haven-Windows\HavenAgent.exe
```

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:36032eeb07d0abb5d2ee2ada0a1cd9a1889022ac1b242159efe75c03fc82a389 -->

If PowerShell reports that the script is blocked after downloading the package, verify its source and then run `Unblock-File .\dist\Haven-Windows\HavenAgent.ps1` before launching it again. Organizational execution policy can still prevent the script from running. The launcher keeps its window open after an error when started from File Explorer, so you can read the error message. Rebuild the Windows package with `.\build-apps.cmd -Target Windows` to pick up launcher changes.

<!-- /coderabbit-ai-generated:v1 -->

Enter the Haven HTTPS URL and enrollment key, then type `YES` to start. Enable Windows location access if you want location updates. Keep the console open; press Ctrl+C to stop. Windows stores the key encrypted for the current user.

### Install the Android test APK

With USB debugging enabled on a test phone, connect it by USB and approve the prompt on the phone:

```powershell
& "$env:ANDROID_HOME\platform-tools\adb.exe" devices
& "$env:ANDROID_HOME\platform-tools\adb.exe" install -r .\dist\Haven-android-debug.apk
```

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8e08156c6364abac2c04dc82af489c8778ad01fb866799c341ae3ecc8cd323cd -->

Open Haven Agent, enter the Haven HTTPS URL or Supabase project reference and enrollment key, then start sharing. Choose **Manage devices** in the app to manage devices directly.

<!-- /coderabbit-ai-generated:v1 --> Grant location and notification permissions as prompted. Enable device administrator in the app for lock requests. After a device or process restart, start sharing again. The APK is signed with a debug key for testing; distribute a separately signed release build for production use.
