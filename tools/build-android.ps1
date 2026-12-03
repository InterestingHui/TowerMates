# tools/build-android.ps1
# One command to produce dist/towermates-<version>.apk
#
#   powershell -ExecutionPolicy Bypass -File tools/build-android.ps1
#   ... -RebuildAssets     also regenerate launcher icon + splash
#   ... -Clean             gradle clean first
#
# Requires: JDK 21 and Android SDK. Both are looked up in this order:
#   1) $env:JAVA_HOME / $env:ANDROID_HOME
#   2) D:\lhui\_android-toolchain\jdk21 + D:\lhui\_android-toolchain\sdk
# ASCII only on purpose: PowerShell 5.1 reads scripts as ANSI, Chinese comments
# would come out garbled on some machines.

param(
    [switch]$RebuildAssets,
    [switch]$Clean
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root

function Fail($msg) { Write-Host "[FAIL] $msg" -ForegroundColor Red; exit 1 }

# ---------- toolchain ----------
if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME 'bin\javac.exe'))) {
    $candidate = 'D:\lhui\_android-toolchain\jdk21'
    if (Test-Path (Join-Path $candidate 'bin\javac.exe')) { $env:JAVA_HOME = $candidate }
}
if (-not $env:JAVA_HOME) { Fail 'JAVA_HOME not set (need a JDK, not a JRE)' }
$env:Path = (Join-Path $env:JAVA_HOME 'bin') + ';' + $env:Path

if (-not $env:ANDROID_HOME) {
    $candidate = 'D:\lhui\_android-toolchain\sdk'
    if (Test-Path $candidate) { $env:ANDROID_HOME = $candidate }
}
if (-not $env:ANDROID_HOME) { Fail 'ANDROID_HOME not set' }

Write-Host "JAVA_HOME    = $env:JAVA_HOME"
Write-Host "ANDROID_HOME = $env:ANDROID_HOME"

if (-not (Test-Path 'android\keystore.properties')) {
    Fail 'android\keystore.properties missing - cannot produce a signed release APK'
}

# ---------- 1. web bundle ----------
Write-Host "`n[1/5] build/www" -ForegroundColor Cyan
node tools/build-apk-web.js
if ($LASTEXITCODE -ne 0) { Fail 'build-apk-web failed' }

# ---------- 2. icon / splash ----------
if ($RebuildAssets) {
    Write-Host "`n[2/5] icon + splash" -ForegroundColor Cyan
    node tools/make-apk-assets.js
    npx capacitor-assets generate --android --assetPath resources `
        --iconBackgroundColor '#07090f' --iconBackgroundColorDark '#07090f' `
        --splashBackgroundColor '#07090f' --splashBackgroundColorDark '#07090f'
    node tools/make-apk-assets.js --flatten
} else {
    Write-Host "`n[2/5] icon + splash (skipped, use -RebuildAssets)" -ForegroundColor DarkGray
}

# ---------- 3. cap sync ----------
Write-Host "`n[3/5] cap sync" -ForegroundColor Cyan
npx cap sync android
if ($LASTEXITCODE -ne 0) { Fail 'cap sync failed' }

# ---------- 4. gradle ----------
Write-Host "`n[4/5] assembleRelease" -ForegroundColor Cyan
Push-Location android
try {
    if ($Clean) { & .\gradlew.bat clean --console=plain; if ($LASTEXITCODE -ne 0) { Fail 'gradle clean failed' } }
    & .\gradlew.bat assembleRelease --console=plain
    if ($LASTEXITCODE -ne 0) { Fail 'assembleRelease failed' }
} finally { Pop-Location }

$apk = 'android\app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path $apk)) { Fail "APK not found at $apk" }

# ---------- 5. deliver ----------
Write-Host "`n[5/5] deliver" -ForegroundColor Cyan
$version = (Select-String -Path 'android\app\build.gradle' -Pattern 'versionName\s+"([^"]+)"').Matches[0].Groups[1].Value
$dest = "dist\towermates-$version.apk"
New-Item -ItemType Directory -Force -Path 'dist' | Out-Null
Copy-Item $apk $dest -Force

$sizeMb = [math]::Round((Get-Item $dest).Length / 1MB, 2)
Write-Host ""
Write-Host "APK      : $Root\$dest" -ForegroundColor Green
Write-Host "version  : $version"
Write-Host "size     : $sizeMb MB"

$aapt = Join-Path $env:ANDROID_HOME 'build-tools\35.0.0\aapt.exe'
if (Test-Path $aapt) {
    & $aapt dump badging $dest | Select-String -Pattern "^package:|^application-label|^sdkVersion|^targetSdkVersion|^launchable-activity" | ForEach-Object { Write-Host $_ }
}

if ($sizeMb -gt 30) { Write-Host "[WARN] APK exceeds the 30 MB budget" -ForegroundColor Yellow }
