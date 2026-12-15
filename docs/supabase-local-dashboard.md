<!-- coderabbit-ai-generated:v1 -->

# Haven with a local dashboard and Supabase

This option runs the dashboard on the computer where you open it and uses a Supabase Edge Function for the device API. The Windows agent accepts the Supabase project reference instead of a separate Haven dashboard address. Connections to Supabase use HTTPS. The local dashboard listens only on `127.0.0.1`; start it on each computer where you want to manage devices.

## Set up Supabase

1. Apply the Haven migration and create the dedicated database login as described in [the deployment guide](remote-and-build.md#deploy-the-dashboard-and-api). If the migration is already present, do not apply it again.
2. In Supabase Edge Function secrets, set `HAVEN_DATABASE_URL` to the transaction pooler connection string for the dedicated `haven_runtime` login. If required, set `HAVEN_DATABASE_CA` to the trusted CA certificate. Keep database credentials private and do not put them in the agent or share them in chat.
3. Install Node.js 24 and, in the repository folder on Windows, run `npm.cmd ci`. Log in to the Supabase CLI and deploy the function, replacing `YOUR_PROJECT_REF` with your 20-character project reference:

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:3af36c46ad4091c843b9394c32224a239b9aea37322d1df351674405e778d154 -->

```powershell
node scripts/prepare-supabase-function.js
npx.cmd --yes supabase@2 login
npx.cmd --yes supabase@2 functions deploy haven --project-ref YOUR_PROJECT_REF --no-verify-jwt --use-api
```


<!-- /coderabbit-ai-generated:v1 -->
The function uses Haven's existing session and device-key authentication. Gateway JWT verification must be disabled because Haven device keys are not Supabase JWTs. Haven's login throttle applies to all Edge Function sign-in attempts together.

## Open the dashboard and enroll Windows

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:d221af3c850898cafd7ad86f02d3ae5eaa2d80b5bf3f7b3032e3f311247f127e -->

In the repository folder, start the local dashboard using your 20-character project reference (or its full `https://<project-ref>.supabase.co` URL):

<!-- /coderabbit-ai-generated:v1 -->

```powershell
node scripts/supabase-dashboard.js YOUR_PROJECT_REF
```

Open `http://127.0.0.1:4173`, choose **Manage devices**, sign in or create an account, and enroll the Windows device. Keep this dashboard process open while you use it. Copy the enrollment key; it is displayed only once.

Rebuild the Windows package with `.\build-apps.cmd -Target Windows`, extract it, and start the agent. Enter the project reference or its `https://<project-ref>.supabase.co` URL, then the enrollment key. Type `YES` to start and keep the agent console open. The agent can continue to connect while the local dashboard is closed.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:dff6c591d25e893c81c6b31af045da80f5b9fbcdeba82172e574f1d6088e98ef -->

The Android agent and native manager also accept the Supabase project reference. The Windows package includes `HavenManager.exe`, which manages devices directly without running this local dashboard. On Android, choose **Manage devices** in Haven Agent. Both use the same Supabase Edge Function and account.

<!-- /coderabbit-ai-generated:v1 -->
