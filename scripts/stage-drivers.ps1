<#
.SYNOPSIS
    Copy the rig's driver packages into packaging\drivers\ for the installer.

.DESCRIPTION
    The installer (packaging\installer\TestConsole.iss) carries whatever driver
    packages are staged under packaging\drivers\ and installs each with pnputil.
    This fills that folder from a PC on which the drivers already work -- the
    rig PC -- by copying the complete, signed packages out of the Windows
    driver store:

      packaging\drivers\ftdi\ftdibus\     FTDI USB bus driver   (RF switch)
      packaging\drivers\ftdi\ftdiport\    FTDI virtual COM port (RF switch)
      packaging\drivers\arcus\performaxusb\  Arcus Performax USB (trombone motor)
      packaging\drivers\keysight\IOLibrariesSuite-setup.exe  (only with -KeysightInstaller)

    From the driver store rather than from the vendor download because the store
    copy is exactly the package that is bound to the hardware here and known to
    work, already unpacked to an INF with its catalogue and .sys files. The
    Arcus one in particular arrives as an installer that only unpacks another
    installer; the store skips both.

    Nothing staged is committed (packaging\drivers\ is git-ignored): these are
    vendor files, and their licences are the vendors' to grant.

    Keysight IO Libraries is not a driver package that pnputil can install --
    it is the VISA runtime plus its USBTMC driver plus services -- so it is
    staged only as its own installer, and only if you hand one over. It is
    large; without it the installer checks for the suite and points at the
    download page instead.

    Reads the driver store only; needs no administrator rights.

.PARAMETER KeysightInstaller
    Path to a downloaded Keysight IO Libraries Suite installer (.exe) to embed.

.EXAMPLE
    .\scripts\stage-drivers.ps1
.EXAMPLE
    .\scripts\stage-drivers.ps1 -KeysightInstaller "$HOME\Downloads\IOLibSuite_21_3_293.exe"
#>
[CmdletBinding()]
param(
    [string]$KeysightInstaller
)

$ErrorActionPreference = 'Stop'

$Root  = Split-Path -Parent $PSScriptRoot
$Stage = Join-Path $Root 'packaging\drivers'
$Store = Join-Path $env:WINDIR 'System32\DriverStore\FileRepository'

# group -> original INF names. The group is what the installer offers as one
# checkbox; FTDI needs both of its packages or the board enumerates with no
# COM port.
$Packages = [ordered]@{
    ftdi  = @('ftdibus.inf', 'ftdiport.inf')
    arcus = @('performaxusb.inf')
}

function Step($msg) { Write-Host "  $msg" -ForegroundColor Cyan }

# pnputil's listing pairs each published name (oemNN.inf, the copy Windows is
# actually using) with the vendor's original name. Parsed as text because it
# has no structured output on every Windows 10 build this might run on.
$published = @{}
$current = $null
foreach ($line in (pnputil /enum-drivers)) {
    if ($line -match '^\s*Published Name:\s*(\S+)') { $current = $Matches[1] }
    elseif ($line -match '^\s*Original Name:\s*(\S+)' -and $current) {
        $orig = $Matches[1].ToLower()
        # Several versions can sit in the store; the highest oemNN is the one
        # installed last, which is the one in use.
        $n = [int]($current -replace '\D', '')
        if (-not $published.ContainsKey($orig) -or $n -gt $published[$orig].N) {
            $published[$orig] = @{ Name = $current; N = $n }
        }
        $current = $null
    }
}

$missing = @()
foreach ($group in $Packages.Keys) {
    foreach ($inf in $Packages[$group]) {
        $dest = Join-Path $Stage "$group\$([IO.Path]::GetFileNameWithoutExtension($inf))"
        if (-not $published.ContainsKey($inf)) {
            $missing += "$group/$inf (not installed on this PC)"
            continue
        }
        # The store folder is named <inf>_<arch>_<hash>; with several versions
        # present, the one whose INF is byte-identical to the published copy in
        # C:\Windows\INF is the one in use.
        $oem = Join-Path $env:WINDIR "INF\$($published[$inf].Name)"
        $want = (Get-FileHash $oem).Hash
        $src = Get-ChildItem $Store -Directory -Filter "$inf`_*" |
            Where-Object { (Get-FileHash (Join-Path $_.FullName $inf)).Hash -eq $want } |
            Select-Object -First 1
        if (-not $src) {
            $missing += "$group/$inf (in use as $($published[$inf].Name) but no matching driver-store folder)"
            continue
        }
        if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
        New-Item -ItemType Directory -Force $dest | Out-Null
        # .PNF is Windows' precompiled cache of the INF, rebuilt on install.
        Copy-Item (Join-Path $src.FullName '*') $dest -Recurse -Force -Exclude '*.PNF'
        Step "$group/$inf  <-  $($src.Name)"
    }
}

if ($KeysightInstaller) {
    if (-not (Test-Path $KeysightInstaller -PathType Leaf)) {
        throw "No such file: $KeysightInstaller"
    }
    $kdir = Join-Path $Stage 'keysight'
    New-Item -ItemType Directory -Force $kdir | Out-Null
    # A fixed name, because the installer script refers to it by name at
    # compile time and Keysight's file names change with every release.
    Copy-Item $KeysightInstaller (Join-Path $kdir 'IOLibrariesSuite-setup.exe') -Force
    Step "keysight  <-  $(Split-Path -Leaf $KeysightInstaller)"
}

if ($missing) {
    Write-Host "`n  Not staged:" -ForegroundColor Yellow
    $missing | ForEach-Object { Write-Host "    $_" -ForegroundColor Yellow }
    Write-Host "  The installer simply leaves out whatever is not staged.`n"
} else {
    Write-Host "`n  Staged under $Stage`n" -ForegroundColor Green
}
