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
$server = (Read-Host 'Haven server HTTPS URL').TrimEnd('/')
$serverUri = $null
if (-not [Uri]::TryCreate($server, [UriKind]::Absolute, [ref]$serverUri) -or $serverUri.Scheme -ne 'https' -or $serverUri.UserInfo -or $serverUri.Query -or $serverUri.Fragment -or $serverUri.AbsolutePath -ne '/') { throw 'Enter the HTTPS origin, for example https://haven.example.com.' }
$keyDirectory = Join-Path $env:LOCALAPPDATA 'Haven'
$keyFile = Join-Path $keyDirectory 'agent.key'
if ((Test-Path $keyFile) -and ((Read-Host 'Use the saved enrollment key? [Y/n]') -notmatch '^[Nn]')) {
  $secureKey = Get-Content -Raw $keyFile | ConvertTo-SecureString
} else {
  $secureKey = Read-Host 'Enrollment key' -AsSecureString
}
$keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try { $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer) }
if ($key -notmatch '^[A-Za-z0-9_-]{43}$') { throw 'Invalid enrollment key.' }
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
        try { Invoke-RestMethod -Uri "$server/api/agent/commands/$($command.id)/claim" -Method Post -Headers $headers -ContentType 'application/json' -Body '{}' -TimeoutSec 15 | Out-Null } catch { continue }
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
