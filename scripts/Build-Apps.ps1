[CmdletBinding()]
param(
    [ValidateSet('All', 'Windows', 'Android')]
    [string]$Target = 'All'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$isWindowsHost = $env:OS -eq 'Windows_NT'

function Find-Jdk17 {
    $candidates = @()
    if ($env:JAVA_HOME) { $candidates += $env:JAVA_HOME }
    $java = Get-Command java.exe -ErrorAction SilentlyContinue
    if ($java) { $candidates += Split-Path -Parent (Split-Path -Parent $java.Source) }
    foreach ($parent in @("$env:ProgramFiles\Microsoft", "$env:ProgramFiles\Eclipse Adoptium")) {
        if (Test-Path -LiteralPath $parent) {
            $candidates += @(Get-ChildItem -LiteralPath $parent -Directory | Sort-Object Name -Descending | ForEach-Object { $_.FullName })
        }
    }
    foreach ($candidate in $candidates) {
        $release = Join-Path $candidate 'release'
        if ((Test-Path -LiteralPath (Join-Path $candidate 'bin/javac.exe') -PathType Leaf) -and
            (Test-Path -LiteralPath $release -PathType Leaf) -and
            (Select-String -LiteralPath $release -Pattern '^JAVA_VERSION="17[.\"]' -Quiet)) {
            return $candidate
        }
    }
    return $null
}

function Initialize-AndroidTools {
    $jdk = Find-Jdk17
    if (-not $jdk) {
        $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
        if (-not $winget) { throw 'JDK 17 was not found. Install JDK 17 or Windows App Installer (winget), then run this command again.' }
        Write-Host 'Installing Microsoft OpenJDK 17 with winget. Windows may ask for permission.'
        & $winget.Source install --exact --id Microsoft.OpenJDK.17 --accept-source-agreements --accept-package-agreements
        if ($LASTEXITCODE -ne 0) { throw "JDK installation failed (exit $LASTEXITCODE). Install JDK 17 and run this command again." }
        $jdk = Find-Jdk17
        if (-not $jdk) { throw 'JDK 17 was installed but could not be found. Set JAVA_HOME to its installation folder and run this command again.' }
    }
    $env:JAVA_HOME = $jdk
    $env:Path = "$(Join-Path $jdk 'bin');$env:Path"

    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
    $env:ANDROID_HOME = $sdk
    $env:ANDROID_SDK_ROOT = $sdk
    $platform = Join-Path $sdk 'platforms/android-35/android.jar'
    $buildTools = Join-Path $sdk 'build-tools/34.0.0/aapt.exe'
    if ((Test-Path -LiteralPath $platform -PathType Leaf) -and (Test-Path -LiteralPath $buildTools -PathType Leaf)) { return }

    $manager = Join-Path $sdk 'cmdline-tools/latest/bin/sdkmanager.bat'
    if (-not (Test-Path -LiteralPath $manager -PathType Leaf)) {
        Write-Host 'Android SDK command-line tools are needed. Review https://developer.android.com/studio/terms'
        if ((Read-Host 'Accept the Android SDK terms and download the tools? [y/N]') -notmatch '^[Yy](es)?$') {
            throw 'Android SDK terms were not accepted; installation stopped.'
        }
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $temp = Join-Path ([IO.Path]::GetTempPath()) ('haven-sdk-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $temp | Out-Null
        try {
            $zip = Join-Path $temp 'tools.zip'
            Write-Host 'Downloading Android SDK command-line tools...'
            Invoke-WebRequest -UseBasicParsing -Uri 'https://dl.google.com/android/repository/commandlinetools-win-17093898_latest.zip' -OutFile $zip
            $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
            if ($hash -ne '38B020BC7228564CED7CA5657410569F2528E1A64D4987D9A3EB5CA19C2FDF4A') { throw 'Android SDK tools checksum mismatch.' }
            Expand-Archive -LiteralPath $zip -DestinationPath $temp
            $toolsDir = Join-Path $sdk 'cmdline-tools'
            $destination = Join-Path $toolsDir 'latest'
            New-Item -ItemType Directory -Force -Path $toolsDir | Out-Null
            if (Test-Path -LiteralPath $destination) { throw "Incomplete Android tools at $destination. Remove that folder and retry." }
            Move-Item -LiteralPath (Join-Path $temp 'cmdline-tools') -Destination $destination
        } finally {
            Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    Write-Host 'Review and accept the Android SDK package licenses when prompted.'
    & $manager "--sdk_root=$sdk" --licenses
    if ($LASTEXITCODE -ne 0) { throw 'Android SDK licenses were not accepted. Run the command again to retry.' }
    & $manager "--sdk_root=$sdk" 'platform-tools' 'platforms;android-35' 'build-tools;34.0.0'
    if ($LASTEXITCODE -ne 0) { throw "Android SDK installation failed (exit $LASTEXITCODE)." }
    if (-not (Test-Path -LiteralPath $platform -PathType Leaf) -or -not (Test-Path -LiteralPath $buildTools -PathType Leaf)) {
        throw 'Android SDK installation did not produce the required platform and build tools.'
    }
}

if ($Target -in 'All', 'Windows') {
    if (-not $isWindowsHost) { throw 'Windows packaging requires Windows. Use -Target Android on other platforms.' }
    $source = Join-Path $root 'clients/windows'
    $folder = Join-Path $dist 'windows'
    $exe = Join-Path $folder 'HavenAgent.exe'
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework/v4.0.30319/csc.exe'
    if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'Install or enable .NET Framework 4.8.' }
    New-Item -Force -ItemType Directory -Path $folder | Out-Null
    $archive = Join-Path $dist 'Haven-windows.zip'
    Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue
    & $compiler /nologo /target:exe /optimize+ "/out:$exe" (Join-Path $source 'HavenLauncher.cs')
    if ($LASTEXITCODE -ne 0) { throw "Windows build failed (exit $LASTEXITCODE)." }
    & $compiler /nologo /target:winexe /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "/out:$(Join-Path $folder 'HavenManager.exe')" (Join-Path $source 'HavenManager.cs')
    if ($LASTEXITCODE -ne 0) { throw "Windows manager build failed (exit $LASTEXITCODE)." }
    $manager = Join-Path $folder 'HavenManager.exe'
    $agent = Join-Path $folder 'HavenAgent.ps1'
    Copy-Item -LiteralPath (Join-Path $source 'HavenAgent.ps1') -Destination $agent -Force
    Compress-Archive -LiteralPath @($exe, $agent, $manager) -DestinationPath $archive -Force
    Write-Host "Windows package: $archive"
}

if ($Target -in 'All', 'Android') {
    if ($isWindowsHost) {
        Initialize-AndroidTools
    } else {
        $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }
        if (-not $sdk -or -not (Test-Path -LiteralPath (Join-Path $sdk 'platforms/android-35/android.jar') -PathType Leaf) -or
            -not (Test-Path -LiteralPath (Join-Path $sdk 'build-tools/34.0.0') -PathType Container)) {
            throw 'Set ANDROID_HOME to an SDK with platforms;android-35 and build-tools;34.0.0 installed.'
        }
        $env:ANDROID_HOME = $sdk
    }
    $project = Join-Path $root 'clients/android'
    $gradle = if ($isWindowsHost) { 'gradlew.bat' } else { 'gradlew' }
    $apk = Join-Path $dist 'Haven-android-debug.apk'
    Remove-Item -LiteralPath $apk -Force -ErrorAction SilentlyContinue
    & (Join-Path $project $gradle) -p $project --no-daemon --max-workers=2 :app:assembleDebug
    if ($LASTEXITCODE -ne 0) { throw "Android build failed (exit $LASTEXITCODE). Check JAVA_HOME and the SDK licenses." }
    New-Item -Force -ItemType Directory -Path $dist | Out-Null
    Copy-Item -LiteralPath (Join-Path $project 'app/build/outputs/apk/debug/app-debug.apk') -Destination $apk -Force
    Write-Host "Android debug APK: $apk"
}
