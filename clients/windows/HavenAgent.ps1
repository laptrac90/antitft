# Haven Windows agent: runs visibly in the current interactive Windows session.
# Run with Windows PowerShell 5.1 in the interactive user session. The key is encrypted for this Windows user.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Device
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class HavenWindows {
    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool LockWorkStation();
}
'@
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
while ($true) {
  $server = (Read-Host 'Haven dashboard HTTPS URL or Supabase project reference').Trim().TrimEnd('/')
  if ($server -cmatch '^[a-z0-9]{20}$') { $server = "https://$server.supabase.co" }
  $serverUri = $null
  if (-not [Uri]::TryCreate($server, [UriKind]::Absolute, [ref]$serverUri) -or $serverUri.Scheme -ne 'https' -or $serverUri.UserInfo -or $serverUri.Query -or $serverUri.Fragment -or $serverUri.AbsolutePath -ne '/') {
    Write-Warning 'Enter the HTTPS address of the Haven dashboard, for example https://haven.example.com, without a path.'
    continue
  }
  if ($serverUri.DnsSafeHost -cmatch '^[a-z0-9]{20}\.supabase\.co$' -and $serverUri.IsDefaultPort) {
    $server += '/functions/v1/haven'
  } elseif ($serverUri.DnsSafeHost.EndsWith('.supabase.co', [StringComparison]::OrdinalIgnoreCase)) {
    Write-Warning 'This looks like a Supabase project URL. Normally you need the HTTPS address where you open the Haven dashboard.'
    if ((Read-Host 'Use this URL anyway? [y/N]') -notmatch '^[Yy](es)?$') { continue }
  }
  break
}
$keyDirectory = Join-Path $env:LOCALAPPDATA 'Haven'
$keyFile = Join-Path $keyDirectory 'agent.key'
$useSavedKey = (Test-Path $keyFile) -and ((Read-Host 'Use the saved enrollment key? [Y/n]') -notmatch '^[Nn]')
while ($true) {
  if ($useSavedKey) {
    try { $secureKey = ConvertTo-SecureString -String (Get-Content -Raw $keyFile).Trim() }
    catch { Write-Warning 'The saved enrollment key could not be read. Enter the key again.'; $useSavedKey = $false; continue }
  } else {
    $secureKey = Read-Host 'Enrollment key' -AsSecureString
  }
  $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
  try { $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer).Trim() } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer) }
  if ($key -cmatch '^[A-Za-z0-9_-]{43}$') {
    $secureKey = ConvertTo-SecureString -String $key -AsPlainText -Force
    break
  }
  $key = $null
  $useSavedKey = $false
  Write-Warning 'Invalid enrollment key. In the Haven dashboard, open Manage devices, enroll this device, and copy the 43-character key. It is shown only once; create a new enrollment if needed.'
}
$headers = @{ Authorization = "Bearer $key" }
Write-Host 'This agent shares this device location and receives alarm and lock requests while this window is open.'
if ((Read-Host 'Type YES to start') -cne 'YES') { exit }
New-Item -ItemType Directory -Force -Path $keyDirectory | Out-Null
$secureKey | ConvertFrom-SecureString | Set-Content -Path $keyFile -Encoding ASCII
$watcher = New-Object System.Device.Location.GeoCoordinateWatcher
$handled = New-Object 'System.Collections.Generic.HashSet[string]'
try {
  $watcher.Start()
  Write-Host 'Haven is running. Keep this window open. Press Ctrl+C to stop sharing.'
  while ($true) {
    $payload = @{}
    $coordinate = $watcher.Position.Location
    if ($coordinate -and -not $coordinate.IsUnknown -and -not [double]::IsNaN($coordinate.HorizontalAccuracy) -and $coordinate.HorizontalAccuracy -ge 0 -and $watcher.Position.Timestamp -gt [DateTimeOffset]::UtcNow.AddMinutes(-5)) {
      $payload.location = @{ latitude = $coordinate.Latitude; longitude = $coordinate.Longitude; accuracy = $coordinate.HorizontalAccuracy; timestamp = $watcher.Position.Timestamp.ToUnixTimeMilliseconds() }
    }
    try {
      $result = Invoke-RestMethod -Uri "$server/api/agent/heartbeat" -Method Post -Headers $headers -ContentType 'application/json' -Body (ConvertTo-Json -InputObject $payload -Compress) -TimeoutSec 15
      foreach ($command in $result.commands) {
        if (-not $handled.Add($command.id)) { continue }
        try { Invoke-RestMethod -Uri "$server/api/agent/commands/$($command.id)/claim" -Method Post -Headers $headers -ContentType 'application/json' -Body '{}' -TimeoutSec 15 | Out-Null } catch { [void]$handled.Remove($command.id); continue }
        $status = 'completed'; $detail = ''
        try {
          switch ($command.type) {
            'lock' { if (-not [HavenWindows]::LockWorkStation()) { throw 'Windows rejected the lock request.' }; $detail = 'Windows lock requested.' }
            'alarm' { for ($i = 0; $i -lt 5; $i++) { [Console]::Beep(900, 400); Start-Sleep -Milliseconds 200 }; $detail = 'Alarm played.' }
            default { throw 'Unsupported command.' }
          }
        } catch { $status = 'failed'; $detail = 'The device could not perform this command.' }
        try { Invoke-RestMethod -Uri "$server/api/agent/commands/$($command.id)" -Method Post -Headers $headers -ContentType 'application/json' -Body (ConvertTo-Json -InputObject @{status=$status; detail=$detail} -Compress) -TimeoutSec 15 | Out-Null } catch { Write-Warning 'Could not report command result.' }
        Write-Host "Command $($command.type): $status"
      }
    } catch {
      if ($_.Exception.Response.StatusCode.value__ -eq 401) { Write-Warning 'Device enrollment is no longer valid.'; break }
      Write-Warning 'Could not reach Haven. Will retry.'
    }
    Start-Sleep -Seconds 15
  }
} finally { $watcher.Stop(); $key = $null; $headers = $null }
