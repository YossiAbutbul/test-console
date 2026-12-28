<#
.SYNOPSIS
    Create (or update) the GitHub Release page for a pushed tag.

.DESCRIPTION
    A pushed tag is not a GitHub Release: the Releases panel only lists what
    was created through GitHub itself. This makes that page with the GitHub
    CLI, titled with the version and with that version's section of
    CHANGELOG.md as its notes, so the page and the changelog say the same
    thing. Run again for the same tag and it updates the notes rather than
    failing.

    -Bundle also builds the DUT-only desktop bundle (scripts/build-app.ps1
    -Zip) and attaches it as TestConsole-DUT-only-<version>.zip. That takes
    minutes. "DUT-only" is in the name because the file is chosen from the
    release page by name alone, and the plain TestConsole-<version>.zip it
    used to be called was taken for the full app and installed on a rig PC,
    which then had no instrument pages.

    The user guide's PDF (docs/user-guide) is always attached. It is the one
    in the working tree, so not for a tag of another version. It may be named
    for an earlier version, when nothing in it needed changing since.

    The notes end with a Downloads section saying what each attached file is
    for, built from what is actually attached after the upload, so a later
    run without -Bundle, -RigBundle or -Installer still describes the files already there.

    -RigBundle also builds the full rig bundle (scripts/build-app.ps1 -Rig
    -Zip) and attaches it as TestConsole-Rig-<version>.zip: the instrument
    app as a plain zip, for a PC that has the drivers but where nobody can
    run an installer (no admin rights). Unzipped copies update themselves from
    the zip of their own kind (backend/update.py). Takes minutes.

    -Installer also builds the app-only update installer
    (scripts/build-installer.ps1 -AppOnly) and attaches it as
    TestConsole-Update-<version>.exe. Installed copies look for exactly that
    name to update themselves from Settings (backend/update.py), so a release
    published without it is one they report but cannot install. Takes minutes.

    All three are built from a fresh clone of the tag in the temp folder, not
    in this one, and nothing is published unless every build succeeded. The
    clone is deleted afterwards; the files are on the release page.

    scripts/release.ps1 -Push calls this; run it alone for a tag that is
    already pushed.

    Needs the GitHub CLI signed in to the account that owns the repo
    (winget install GitHub.cli, then gh auth login).

.EXAMPLE
    .\scripts\publish-release.ps1 -Tag v1.0.0
.EXAMPLE
    .\scripts\publish-release.ps1 -Tag v1.1.0 -Bundle
.EXAMPLE
    .\scripts\publish-release.ps1 -Tag v1.12.0 -RigBundle
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^v\d+\.\d+\.\d+$')]
    [string]$Tag,
    # Build the DUT-only zip and attach it.
    [switch]$Bundle,
    # Build the full rig zip and attach it.
    [switch]$RigBundle,
    # Build the app-only update installer and attach it.
    [switch]$Installer
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Fail($msg) { Write-Host "publish-release: $msg" -ForegroundColor Red; exit 1 }

# Runs a native command for its exit code alone. Windows PowerShell 5.1 turns
# a native command's redirected stderr into an error record, and under 'Stop'
# that ends the script: `gh release view` answers "release not found" there
# for every new tag, and `gh auth status` prints its account there whenever its
# output is not a console. Both stopped a v1.2.0 publish before it did anything.
function Test-Native([scriptblock]$cmd) {
    $eap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & $cmd *> $null; return $LASTEXITCODE -eq 0 }
    finally { $ErrorActionPreference = $eap }
}

# winget puts gh on PATH only for shells opened after the install.
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
# Without admin rights winget's MSI cannot install at all; the portable zip
# unpacked under %LOCALAPPDATA%\gh-cli is the fallback, and it is not on PATH.
if (-not $gh) {
    $fallbacks = @(
        (Join-Path $env:ProgramFiles 'GitHub CLI\gh.exe'),
        (Join-Path $env:LOCALAPPDATA 'gh-cli\bin\gh.exe')
    )
    $gh = $fallbacks | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $gh) { Fail 'GitHub CLI not found; winget install GitHub.cli (or unzip the portable build to %LOCALAPPDATA%\gh-cli), then gh auth login.' }
}
if (-not (Test-Native { & $gh auth status })) { Fail 'GitHub CLI is not signed in; run gh auth login.' }

# The tag has to be on GitHub already: a release made for a tag that is only
# local would have GitHub create a new tag at the default branch's tip.
if (-not (Test-Native { git ls-remote --exit-code --tags origin "refs/tags/$Tag" })) { Fail "$Tag is not on origin; push it first (git push origin $Tag)." }

$version = $Tag.Substring(1)

# This version's changelog section: from its heading to the next one, or to
# the link references at the bottom.
$cl = Get-Content (Join-Path $Root 'CHANGELOG.md') -Raw
$m = [regex]::Match($cl, "(?ms)^## \[$([regex]::Escape($version))\][^\r\n]*\r?\n(.*?)(?=^## \[|^\[[^\]]+\]: |\z)")
if (-not $m.Success -or -not $m.Groups[1].Value.Trim()) { Fail "no notes for $version in CHANGELOG.md." }
$notesFile = New-TemporaryFile
[IO.File]::WriteAllText($notesFile, $m.Groups[1].Value.Trim() + "`n", [Text.UTF8Encoding]::new($false))

$assets = @()
$guide = Get-ChildItem (Join-Path $Root 'docs\user-guide') -Filter 'Test-Console-User-Guide-v*.pdf' |
    Sort-Object LastWriteTime | Select-Object -Last 1
if ((Get-Content (Join-Path $Root 'VERSION') -Raw).Trim() -ne $version) {
    Write-Host "publish-release: the user guide here is not $version's; not attached." -ForegroundColor Yellow
} elseif (-not $guide) {
    # Said, not failed: the app's files are what installed copies wait for.
    Write-Host 'publish-release: no user guide PDF in docs\user-guide; not attached.' -ForegroundColor Yellow
} else {
    $assets += $guide.FullName
}
# Set once there is a build folder to clean up.
$buildRoot = $null
try {
    if ($Bundle -or $RigBundle -or $Installer) {
        # Built from a fresh clone of the pushed tag, outside this folder. The
        # repo can sit in OneDrive, which locks files in dist\ while it syncs
        # them; that broke the v1.17.1 build half way. A clean clone also has no
        # earlier dist\ to pick up by mistake: that same failure left 1.13.0's
        # zip in place, and it was copied to a 1.17.1 name. And it is the tag's
        # code whatever is checked out here.
        $buildRoot = Join-Path $env:LOCALAPPDATA "Temp\tc-release-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
        Write-Host "publish-release: building $Tag in $buildRoot" -ForegroundColor Cyan
        git -c advice.detachedHead=false clone --quiet --depth 1 --branch $Tag (git remote get-url origin) $buildRoot
        if ($LASTEXITCODE) { Fail "could not clone $Tag." }
        # Installed copies would loop on an update that names another version.
        $builtVersion = (Get-Content (Join-Path $buildRoot 'VERSION') -Raw).Trim()
        if ($builtVersion -ne $version) { Fail "VERSION in $Tag says $builtVersion, not $version." }
        # What the build scripts expect of a checkout: a .venv to make the
        # build venvs from, and the UI's packages.
        & (Join-Path $Root '.venv\Scripts\python.exe') -m venv (Join-Path $buildRoot '.venv')
        if ($LASTEXITCODE) { Fail 'could not make the build checkout''s .venv.' }
        Push-Location (Join-Path $buildRoot 'frontend')
        try {
            npm ci --no-audit --no-fund
            if ($LASTEXITCODE) { Fail 'npm ci failed.' }
        } finally { Pop-Location }
    }
    # Every build is checked by its exit code as well as by its file.
    if ($Bundle) {
        & (Join-Path $buildRoot 'scripts\build-app.ps1') -Zip
        if ($LASTEXITCODE) { Fail 'the DUT-only bundle build failed.' }
        $zip = Join-Path $buildRoot 'dist\TestConsole.zip'
        if (-not (Test-Path $zip)) { Fail 'the bundle build did not produce dist\TestConsole.zip.' }
        $named = Join-Path $buildRoot "dist\TestConsole-DUT-only-$version.zip"
        Move-Item $zip $named
        $assets += $named
    }
    if ($RigBundle) {
        & (Join-Path $buildRoot 'scripts\build-app.ps1') -Rig -Zip
        if ($LASTEXITCODE) { Fail 'the rig bundle build failed.' }
        $zip = Join-Path $buildRoot 'dist\TestConsole-Rig.zip'
        if (-not (Test-Path $zip)) { Fail 'the rig bundle build did not produce dist\TestConsole-Rig.zip.' }
        $named = Join-Path $buildRoot "dist\TestConsole-Rig-$version.zip"
        Move-Item $zip $named
        $assets += $named
    }
    if ($Installer) {
        & (Join-Path $buildRoot 'scripts\build-installer.ps1') -AppOnly
        if ($LASTEXITCODE) { Fail 'the update installer build failed.' }
        $exe = Join-Path $buildRoot "dist\installer\TestConsole-Update-$version.exe"
        if (-not (Test-Path $exe)) { Fail "the installer build did not produce $(Split-Path -Leaf $exe)." }
        $assets += $exe
    }

    # "release not found" is the expected answer for a new tag; see Test-Native.
    if (Test-Native { & $gh release view $Tag }) {
        & $gh release edit $Tag --title $version --notes-file $notesFile
        if ($LASTEXITCODE) { Fail "could not update the $Tag release." }
        if ($assets) {
            & $gh release upload $Tag @assets --clobber
            if ($LASTEXITCODE) { Fail 'could not attach the files.' }
        }
        Write-Host "publish-release: updated the $Tag release." -ForegroundColor Green
    } else {
        & $gh release create $Tag @assets --title $version --notes-file $notesFile --verify-tag
        if ($LASTEXITCODE) { Fail "could not create the $Tag release." }
        Write-Host "publish-release: created the $Tag release." -ForegroundColor Green
    }

    # What each file is for, under the changelog notes. Asked of the release
    # rather than taken from $assets, so it lists everything attached, from
    # this run or an earlier one.
    $names = & $gh release view $Tag --json assets --jq '.assets[].name'
    $lines = foreach ($n in $names) {
        switch -Regex ($n) {
            '^Test-Console-User-Guide-.*\.pdf$' {
                "- **$n**: the user guide."
            }
            '^TestConsole-Update-.*\.exe$' {
                "- **$n**: installs the full app, instrument support included, on a PC " +
                "that already has the drivers (FTDI, Arcus, Keysight IO Libraries). " +
                "Installed copies also update themselves from it (Settings > Updates)."
            }
            '^TestConsole-DUT-only-.*\.zip$' {
                "- **$n**: the DUT-only app for a PC with no rig. Unzip and run " +
                "TestConsole.exe; talks to the DUT over Bluetooth, the instrument pages are disabled."
            }
            '^TestConsole-Rig-.*\.zip$' {
                "- **$n**: the full rig app, instrument support included, with no installer. " +
                "Unzip and run TestConsole.exe on a PC that already has the drivers (FTDI, Arcus, " +
                "Keysight IO Libraries). Unzipped copies newer than 1.15.0 update themselves (Settings > Updates)."
            }
        }
    }
    if ($lines) {
        $body = $m.Groups[1].Value.Trim() + "`n`n### Downloads`n`n" + ($lines -join "`n") + "`n"
        [IO.File]::WriteAllText($notesFile, $body, [Text.UTF8Encoding]::new($false))
        & $gh release edit $Tag --notes-file $notesFile
        if ($LASTEXITCODE) { Fail "could not add the downloads to the $Tag notes." }
    }
} finally {
    Remove-Item $notesFile -ErrorAction SilentlyContinue
    # rd, not Remove-Item: 5.1's stops at the long paths in node_modules.
    if ($buildRoot -and (Test-Path $buildRoot)) { cmd /c rd /s /q "$buildRoot" }
}
