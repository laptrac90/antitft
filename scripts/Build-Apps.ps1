[CmdletBinding()]
param(
    [ValidateSet('All', 'Windows', 'Android')]
    [string]$Target = 'All'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$isWindowsHost = $env:OS -eq 'Windows_NT'

if ($Target -in 'All', 'Windows') {
    if (-not $isWindowsHost) { throw 'Windows packaging requires Windows. Use -Target Android on other platforms.' }
    $source = Join-Path $root 'clients/windows'
    $folder = Join-Path $dist 'windows'
    $exe = Join-Path $folder 'HavenAgent.exe'
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework/v4.0.30319/csc.exe'
    if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'Install or enable .NET Framework 4.8.' }
    New-Item -Force -ItemType Directory -Path $folder | Out-Null
    & $compiler /nologo /target:exe /optimize+ "/out:$exe" (Join-Path $source 'HavenLauncher.cs')
    if ($LASTEXITCODE -ne 0) { throw "Windows build failed (exit $LASTEXITCODE)." }
    $agent = Join-Path $folder 'HavenAgent.ps1'
    Copy-Item -LiteralPath (Join-Path $source 'HavenAgent.ps1') -Destination $agent -Force
    $archive = Join-Path $dist 'Haven-windows.zip'
    Compress-Archive -LiteralPath @($exe, $agent) -DestinationPath $archive -Force
    Write-Host "Windows package: $archive"
}

if ($Target -in 'All', 'Android') {
    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($isWindowsHost) { Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
    if (-not $sdk -or -not (Test-Path -LiteralPath (Join-Path $sdk 'platforms/android-35/android.jar') -PathType Leaf) -or
        -not (Test-Path -LiteralPath (Join-Path $sdk 'build-tools/34.0.0') -PathType Container)) {
        throw 'Set ANDROID_HOME to an SDK with platforms;android-35 and build-tools;34.0.0 installed.'
    }
    $env:ANDROID_HOME = $sdk
    $project = Join-Path $root 'clients/android'
    $gradle = if ($isWindowsHost) { 'gradlew.bat' } else { 'gradlew' }
    & (Join-Path $project $gradle) -p $project --no-daemon --max-workers=2 :app:assembleDebug
    if ($LASTEXITCODE -ne 0) { throw "Android build failed (exit $LASTEXITCODE). Check JAVA_HOME and the SDK licenses." }
    New-Item -Force -ItemType Directory -Path $dist | Out-Null
    $apk = Join-Path $dist 'Haven-android-debug.apk'
    Copy-Item -LiteralPath (Join-Path $project 'app/build/outputs/apk/debug/app-debug.apk') -Destination $apk -Force
    Write-Host "Android debug APK: $apk"
}
