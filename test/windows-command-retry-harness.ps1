param([string]$Agent)

$ErrorActionPreference = 'Stop'
$global:HavenTestAnswers = @('https://haven.example.com', $env:HAVEN_TEST_TOKEN, 'YES')
$global:heartbeatCount = 0
$global:claimCount = 0
$global:reportCount = 0
function global:Add-Type { }
function global:Read-Host {
  param([string]$Prompt, [switch]$AsSecureString)
  $answer = $global:HavenTestAnswers[0]
  $global:HavenTestAnswers = @($global:HavenTestAnswers | Select-Object -Skip 1)
  if ($AsSecureString) { return ConvertTo-SecureString $answer -AsPlainText -Force }
  return $answer
}
function global:New-Object {
  param([string]$TypeName)
  if ($TypeName -eq 'System.Device.Location.GeoCoordinateWatcher') {
    $fake = [pscustomobject]@{ Position = [pscustomobject]@{ Location = $null } }
    $fake | Add-Member -MemberType ScriptMethod -Name Start -Value { }
    $fake | Add-Member -MemberType ScriptMethod -Name Stop -Value { }
    return $fake
  }
  return Microsoft.PowerShell.Utility\New-Object $TypeName
}
function global:Invoke-RestMethod {
  param([string]$Uri, $Method, $Headers, $ContentType, $Body, $TimeoutSec)
  if ($Uri.EndsWith('/heartbeat')) {
    $global:heartbeatCount++
    return @{ commands = @(@{ id = 'command1'; type = 'unsupported' }) }
  }
  if ($Uri.EndsWith('/claim')) {
    $global:claimCount++
    if ($global:claimCount -eq 1) { throw 'Simulated network failure before claim' }
    return @{ ok = $true }
  }
  if ($Uri.EndsWith('/commands/command1')) { $global:reportCount++; return @{ ok = $true } }
  throw 'Unexpected request'
}
function global:Start-Sleep {
  param($Seconds, $Milliseconds)
  if ($global:heartbeatCount -ge 3) { throw 'Finished test' }
}
try { & $Agent } catch { if ($_.Exception.Message -ne 'Finished test') { throw } }
if ($global:claimCount -ne 2 -or $global:reportCount -ne 1) {
  throw "Expected a retry and one result; claims=$global:claimCount reports=$global:reportCount"
}
Write-Host 'Retried failed claim and reported only once'
