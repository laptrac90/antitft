<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:de8c52ea493f57ce2f027889930823e16ec70b210487b07c3abdd660b1e32dda -->

# Haven

Haven is an experimental, self-hosted device management prototype. It includes an account dashboard, a Windows PowerShell agent, an Android agent, and the original local-only web dashboard. Enrolled agents can report location, play an alarm, and request a device lock when the device owner grants the necessary permissions.

## Important limits

This is a prototype, not a production security service. It has no multi-factor authentication, email verification, password recovery, remote wipe, push delivery, or independent security audit. Use only with devices you own or have permission to manage. A public deployment requires HTTPS, secure hosting and further security review. Commands expire after two minutes; a device that is offline or whose agent is stopped cannot receive them. A reported lock request does not independently verify that the screen actually locked. The Android debug APK is for testing and must not be used as a production release.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:768db0b0c874165adaf4e11ba68b26ecda02f1f94751df82ce7dfd3df1318cb2 -->

## Server and dashboard

Install Node.js 24, then run `npm ci` and `npm start` and visit http://localhost:4173. The server binds to loopback by default. Data is stored in a private SQLite file at `~/.local/share/haven/haven.sqlite`; `HAVEN_DB_PATH` changes this location. Accounts have separate devices, location and command histories. Passwords are hashed; session and device keys are stored as hashes. Device location stays on the server until it is cleared or the device is removed. If the agent is still sharing, a cleared location may be sent again on its next update.

For an internet deployment with Supabase Postgres and Vercel HTTPS, follow the [deployment and PowerShell build guide](docs/remote-and-build.md). To host the Node server yourself, place it behind a correctly configured HTTPS reverse proxy with a trusted certificate. Keep the Node server bound to loopback and set `HAVEN_SECURE_COOKIES=1` and `HAVEN_PUBLIC_ORIGIN=https://your-hostname` before starting it. Do not expose the plain HTTP server to the internet. The local Preview is for development and does not provide a publicly reachable HTTPS server for native agents.

In **Manage devices**, create an account, enroll each device and copy the enrollment key directly into that device's agent. Treat the key as a password; it is displayed only once. Removing a device revokes its key and deletes its stored location and commands. The dashboard shows a command as pending, claimed, completed, failed, expired, or unknown. A claimed command whose result cannot be reported becomes unknown rather than being replayed automatically.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8709173a9d5be58cd7a38d2832ccbf65815f5220815d27143b5192ecd536cc02 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8732ae61c55f9d2a13792eebd6671a7f2ca88cf21fc7d122d4fa6f8928e80cbe -->

## Native device management

Build both apps on Windows 10 or 11 from the repository root with `.\build-apps.cmd`. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:1826e99d47a45074ec1070b2122673a2820b7ea2a9155e435de50471e25d3654 -->

Extract `dist\Haven-windows.zip` and open `HavenManager.exe` to manage devices. Choose **Start sharing this Windows device** to open the agent console on a device you want to share.

<!-- /coderabbit-ai-generated:v1 --> Install the Android debug APK and choose **Manage devices** to manage devices, or start sharing on that phone. The manager supports account creation, sign-in, enrollment, location, alarm, lock, removal and command activity. Refresh to see updates. An enrollment key is shown once: copy it to the agent on the enrolled device. Only enroll devices you own or have permission to manage.

Both apps accept the Supabase project reference or the HTTPS origin of the Haven API. Device control needs a reachable HTTPS API and database; a browser dashboard is not required. Configure the Supabase migration and Edge Function using the [deployment guide](docs/supabase-local-dashboard.md#set-up-supabase). Android and Windows sharing still require device permissions and a running agent. The Windows agent runs in a visible console. The Android APK is a debug build for testing.

## Android agent

<!-- /coderabbit-ai-generated:v1 -->

On Windows, run `.\build-apps.cmd` from the repository root to build both the Windows package and Android debug APK. The [build guide](docs/remote-and-build.md#build-windows-and-android-with-one-command) covers setup and output locations. On other hosts, build with Android SDK 35, build tools 34.0.0, JDK 17, and Gradle 8.9: from `clients/android`, run `./gradlew --no-daemon :app:assembleDebug`. Install the debug APK only on a test device.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:db3a3c48a71eb50827279b2d3459e6ca49f53bd627f5aa830d4709183730dab4 -->

Open Haven Agent, enter the HTTPS server origin or Supabase project reference and enrollment key, allow location and notifications, and start sharing.

<!-- /coderabbit-ai-generated:v1 --> Enable device administrator permission separately if remote lock is desired. The app stores the key encrypted using Android Keystore; use **Forget enrollment key** to remove it. The foreground service shows a persistent notification and can be stopped in the app. After the process or device is restarted, start sharing again. Location and alarm availability depend on device settings and Android restrictions.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:0f415728e08239200fff74f49d4d66146a3b40378b12539c7abea47d3c1ff678 -->

## Windows agent

For a Supabase-based setup without a separate hosted dashboard, see [the local dashboard guide](docs/supabase-local-dashboard.md).


<!-- /coderabbit-ai-generated:v1 -->
Run `clients/windows/HavenAgent.ps1` in Windows PowerShell 5.1 in the interactive desktop session. Enter the HTTPS server origin and enrollment key, and type YES to start. The key is encrypted for the current Windows user in `%LOCALAPPDATA%\Haven\agent.key`; delete this file to forget it. Keep the visible console open. Windows location access must be enabled, and the Windows user must allow location. Locking uses the current interactive session; Windows may reject or be unable to perform it. The PowerShell build guide packages this script with a Windows console EXE.



<!-- /coderabbit-ai-generated:v1 -->## Original local dashboard

The overview still provides local location and alarm controls without an account. Its saved location remains in that browser, separate from the server. Opening a map sends coordinates to OpenStreetMap. The web app shell can be installed with Chrome or Edge and used offline after the first load; it cannot perform operating-system remote locking.

## Checks

Run `npm test` for behavior and API integration tests. Actual location, alarm, administrator permission and lock behavior must also be tested on supported Windows and Android devices.


<!-- /coderabbit-ai-generated:v1 -->
