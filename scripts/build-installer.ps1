<#
.SYNOPSIS
    Build the full rig installer: dist\installer\TestConsole-Setup-<version>.exe.

.DESCRIPTION
    One setup.exe that turns a bare Windows PC into a rig PC: the frozen app
    (no Python, Node, Git or venv needed on the target), the FTDI and Arcus
    drivers, optionally the Keysight IO Libraries installer, Start-menu and
    desktop shortcuts, and an uninstaller. See packaging\installer\TestConsole.iss
    for what it does on the target, and why.

    Steps:
      1. scripts\build-app.ps1 -Rig      -> dist\TestConsole-Rig\   (unless -NoApp)
      2. reports which drivers are staged under packaging\drivers\
         (fill it with scripts\stage-drivers.ps1; nothing staged is fine)
      3. Inno Setup's compiler           -> dist\installer\

    Not attached to GitHub Releases, on purpose: the installer carries vendor
    driver files whose licences were never checked for redistribution. Hand it
    over directly.

    -AppOnly builds the other flavour, TestConsole-Update-<version>.exe: the
    same app with no drivers, which publish-release.ps1 -Installer attaches to
    the release and which an installed copy downloads from Settings > Updates
    (backend/update.py).

    Needs Inno Setup 6 (https://jrsoftware.org/isdl.php, or
    winget install JRSoftware.InnoSetup).

.PARAMETER NoApp
    Use dist\TestConsole-Rig\ as it stands instead of rebuilding it.

.PARAMETER AppOnly
    Build the driver-less update installer instead of the full one.

.EXAMPLE
    .\scripts\build-installer.ps1
.EXAMPLE
    .\scripts\build-installer.ps1 -NoApp
#>
[CmdletBinding()]
param(
    [switch]$NoApp,
    [switch]$AppOnly
)

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$Iss  = Join-Path $Root 'packaging\installer\TestConsole.iss'

function Fail($msg) { Write-Host "`n  $msg`n" -ForegroundColor Red; exit 1 }
function Step($msg) { Write-Host "`n  $msg" -ForegroundColor Cyan }

# Inno Setup's per-machine and per-user install locations, then PATH. winget
# installs per-user by default and puts nothing on PATH.
$iscc = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'),
    (Join-Path $env:ProgramFiles 'Inno Setup 6\ISCC.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe')
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { $iscc = (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source }
if (-not $iscc) {
    Fail 'Inno Setup 6 not found. Install it (winget install JRSoftware.InnoSetup) and re-run.'
}

$version = (Get-Content (Join-Path $Root 'VERSION') -Raw).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$') { Fail "VERSION does not hold x.y.z: '$version'" }

if (-not $NoApp) {
    Step 'Building the rig bundle...'
    & (Join-Path $PSScriptRoot 'build-app.ps1') -Rig
    if ($LASTEXITCODE -ne 0) { Fail 'build-app.ps1 -Rig failed.' }
}
if (-not (Test-Path (Join-Path $Root 'dist\TestConsole-Rig\TestConsole.exe'))) {
    Fail 'dist\TestConsole-Rig\TestConsole.exe is missing. Drop -NoApp.'
}

# Said out loud because the .iss leaves out whatever is not staged without
# complaint -- that is what lets it build anywhere -- and an installer that
# quietly lacks the motor driver is the kind of thing found on the new PC.
if ($AppOnly) {
    Step 'App only: no drivers.'
} else {
    Step 'Drivers staged:'
    $drivers = Join-Path $Root 'packaging\drivers'
    foreach ($d in @(
        @{ Name = 'FTDI (RF switch)';            Path = 'ftdi' },
        @{ Name = 'Arcus (trombone motor)';      Path = 'arcus' },
        @{ Name = 'Keysight IO Libraries Suite'; Path = 'keysight\IOLibrariesSuite-setup.exe' }
    )) {
        $ok = Test-Path (Join-Path $drivers $d.Path)
        $mark = if ($ok) { 'yes' } else { 'no ' }
        $colour = if ($ok) { 'Green' } else { 'Yellow' }
        Write-Host "    [$mark] $($d.Name)" -ForegroundColor $colour
    }
}

Step "Compiling the installer (v$version)..."
$isccArgs = @('/Q', "/DAppVersion=$version")
if ($AppOnly) { $isccArgs += '/DAppOnly' }
& $iscc @isccArgs $Iss
if ($LASTEXITCODE -ne 0) { Fail 'Inno Setup failed.' }

$kind = if ($AppOnly) { 'Update' } else { 'Setup' }
$out = Join-Path $Root "dist\installer\TestConsole-$kind-$version.exe"
if (-not (Test-Path $out)) { Fail "Inno Setup reported success but $out is missing." }
$size = (Get-Item $out).Length / 1MB
Write-Host ("`n  Built $out ({0:N0} MB).`n" -f $size) -ForegroundColor Green
