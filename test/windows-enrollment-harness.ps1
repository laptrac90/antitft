param([string]$Scenario, [string]$Agent)

$ErrorActionPreference = 'Stop'
$token = $env:HAVEN_TEST_TOKEN
$global:HavenTestAnswers = switch ($Scenario) {
  'retry' { @('https://haven.example.com', 'wrong-key', "  $token  ", 'NO') }
  'supabase-ref' { @('abcdefghijklmnopqrst', $token, 'NO') }
  'supabase-url' { @('https://abcdefghijklmnopqrst.supabase.co/', $token, 'NO') }
  'supabase' { @('https://project.supabase.co', 'N', 'https://haven.example.com', $token, 'NO') }
  'invalid-saved' { @('https://haven.example.com', 'Y', $token, 'NO') }
  'unreadable-saved' { @('https://haven.example.com', 'Y', $token, 'NO') }
  'valid-saved' { @('https://haven.example.com', 'Y', 'NO') }
}
if ($Scenario -in 'invalid-saved', 'unreadable-saved', 'valid-saved') {
  $directory = Join-Path $env:LOCALAPPDATA 'Haven'
  New-Item -ItemType Directory -Force -Path $directory | Out-Null
  $saved = if ($Scenario -eq 'unreadable-saved') { 'not-a-secure-string' } else { ConvertTo-SecureString $(if ($Scenario -eq 'valid-saved') { $token } else { 'wrong-key' }) -AsPlainText -Force | ConvertFrom-SecureString }
  Set-Content -Path (Join-Path $directory 'agent.key') -Value $saved
}
function global:Add-Type { }
function global:Read-Host {
  param([string]$Prompt, [switch]$AsSecureString)
  if ($Prompt -eq 'Type YES to start') {
    if ($Scenario -in 'supabase-ref', 'supabase-url' -and $server -cne 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/haven') { throw 'Incorrect Supabase agent endpoint.' }
    if ($key -cne $env:HAVEN_TEST_TOKEN -or $headers.Authorization -cne "Bearer $env:HAVEN_TEST_TOKEN") { throw 'The agent did not use the expected key.' }
    Write-Host 'Accepted expected key'
  }
  if ($global:HavenTestAnswers.Count -eq 0) { throw "Unexpected prompt: $Prompt" }
  $answer = $global:HavenTestAnswers[0]
  $global:HavenTestAnswers = @($global:HavenTestAnswers | Select-Object -Skip 1)
  if ($AsSecureString) { return ConvertTo-SecureString $answer -AsPlainText -Force }
  return $answer
}
& $Agent
