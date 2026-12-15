<#
.SYNOPSIS
    One command to bring the whole test console up.

.DESCRIPTION
    Default (production) mode runs ONE process. The backend already serves the
    built SPA out of frontend/dist (see backend/main.py), so there is no second
    server to babysit and no proxy in the path -- API and UI both answer on
    :8000. The frontend is rebuilt only when something under frontend/ is newer
    than the last build.

    -Dev is the other shape: Vite on :5173 with HMR, proxying to uvicorn on
    :8000, which is what you want while editing the UI.

    In both modes uvicorn runs in the FOREGROUND of this window on purpose.
    Ctrl+C then reaches it directly and the lifespan hook gets to hand the BLE
    link, the VISA sessions and the COM ports back. A force-kill skips that and
    is the usual reason the next connect refuses.

.EXAMPLE
    .\scripts\launch.ps1
.EXAMPLE
    .\scripts\launch.ps1 -Dev
#>
[CmdletBinding()]
param(
    # Vite dev server + HMR on :5173 instead of the bundled build.
    [switch]$Dev,
    # Skip the staleness check and use frontend/dist as it stands.
    [switch]$NoBuild,
    # Do not open a browser window.
    [switch]$NoBrowser,
    [int]$Port = 8000
)

$ErrorActionPreference = 'Stop'

$Root     = Split-Path -Parent $PSScriptRoot
$Python   = Join-Path $Root '.venv\Scripts\python.exe'
$Frontend = Join-Path $Root 'frontend'
$Dist     = Join-Path $Frontend 'dist'

function Fail($msg) { Write-Host "`n  $msg`n" -ForegroundColor Red; exit 1 }
function Step($msg) { Write-Host "  $msg" -ForegroundColor Cyan }

# Said before anything else. A double-clicked window that stays blank for even
# a few seconds reads as hung, and people close it and click again.
$Host.UI.RawUI.WindowTitle = 'Test Console - starting...'
Write-Host ''
Write-Host '  Test Console - starting...' -ForegroundColor Green
Write-Host ''

# Runs a native command with its output captured to a log, showing a spinner
# and the elapsed time meanwhile. For steps that are quiet for long stretches
# (tsc prints nothing until it is done), so the window visibly keeps moving.
# The log is printed only when the command fails. Returns the exit code.
function Invoke-WithSpinner([string]$label, [string]$exe, [string[]]$argv, [string]$cwd) {
    $log = Join-Path ([IO.Path]::GetTempPath()) ("testconsole-{0}.log" -f [guid]::NewGuid())
    $err = "$log.err"
    $p = Start-Process -FilePath $exe -ArgumentList $argv -WorkingDirectory $cwd `
                       -RedirectStandardOutput $log -RedirectStandardError $err `
                       -NoNewWindow -PassThru
    # Touching .Handle makes .NET keep the process handle open; without it
    # ExitCode reads back empty once Start-Process's object has let go of it.
    $null = $p.Handle
    $frames = '|', '/', '-', '\'
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $i = 0
    # No spinner when the output is not a console (piped, logged): the `r
    # redraws would land in the log as hundreds of lines.
    $tty = -not [Console]::IsOutputRedirected
    while (-not $p.HasExited) {
        if ($tty) {
            Write-Host -NoNewline ("`r  {0} {1}  {2:mm\:ss}  " -f $frames[$i % 4], $label, $sw.Elapsed) -ForegroundColor Cyan
        }
        $i++
        Start-Sleep -Milliseconds 150
    }
    $p.WaitForExit()
    $code = $p.ExitCode
    $mark = if ($code -eq 0) { 'done' } else { 'FAILED' }
    $colour = if ($code -eq 0) { 'Cyan' } else { 'Red' }
    $line = "  {0} {1} ({2:mm\:ss})" -f $label, $mark, $sw.Elapsed
    if ($tty) { Write-Host -NoNewline "`r" }
    Write-Host ($line.PadRight(60)) -ForegroundColor $colour
    if ($code -ne 0) {
        Get-Content $log, $err -ErrorAction SilentlyContinue | Write-Host
    }
    Remove-Item $log, $err -ErrorAction SilentlyContinue
    return $code
}

# The venv interpreter is spelled out rather than inherited: a bare `python`
# picks up whichever is first on PATH, and the system install has neither the
# instrument wrappers nor uvicorn.
if (-not (Test-Path $Python)) {
    Fail "No virtualenv at .venv. Run scripts\setup-new-pc.ps1, or:`n    python -m venv .venv`n    .\.venv\Scripts\pip.exe install -r requirements.txt"
}

# npm.cmd by name, not `npm`: Start-Process cannot launch the bare shim, and
# resolving it here keeps that failure out of -Dev mode.
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) { $npm = Get-Command npm -ErrorAction SilentlyContinue }
if (-not $npm) { Fail "npm is not on PATH. Install Node.js (see README)." }
$npm = $npm.Source

# ---------------------------------------------------------------- frontend --

if (-not (Test-Path (Join-Path $Frontend 'node_modules'))) {
    Step 'Installing frontend dependencies (first run only)...'
    & $npm install --prefix $Frontend
    if ($LASTEXITCODE -ne 0) { Fail 'npm install failed.' }
}

function Test-BuildStale {
    $index = Join-Path $Dist 'index.html'
    if (-not (Test-Path $index)) { return $true }
    $built = (Get-Item $index).LastWriteTimeUtc
    # package.json and vite.config change what gets built as surely as src does.
    #
    # Only src is walked. `Get-ChildItem <file> -Recurse` does not look at that
    # one file: Windows PowerShell 5.1 searches the file's whole folder tree for
    # that name, node_modules included -- 683 package.json files, ~10 s per
    # name, and the launcher sat on a blank window for 45 s before saying
    # anything.
    #
    # Tests and their snapshots are left out: they are not in the bundle, and
    # every vitest run rewrites the snapshot files, which made the next launch
    # rebuild the UI for nothing.
    $files = @('index.html', 'package.json', 'vite.config.ts') |
             ForEach-Object { Join-Path $Frontend $_ } |
             Where-Object   { Test-Path $_ -PathType Leaf } |
             ForEach-Object { Get-Item $_ }
    $src = Get-ChildItem (Join-Path $Frontend 'src') -Recurse -File -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -notmatch '\.test\.tsx?$' -and $_.FullName -notmatch '\\__snapshots__\\' }
    foreach ($f in @($files) + @($src)) {
        if ($f.LastWriteTimeUtc -gt $built) { return $true }
    }
    return $false
}

if (-not $Dev -and -not $NoBuild) {
    Step 'Checking whether the UI needs rebuilding...'
    if (Test-BuildStale) {
        Step 'The UI changed since the last build; rebuilding it (about a minute).'
        $code = Invoke-WithSpinner 'Building the UI' $npm @('run', 'build') $Frontend
        if ($code -ne 0) { Fail 'Frontend build failed -- see the errors above.' }
    } else {
        Step 'UI build is current.'
    }
}

if (-not $Dev -and -not (Test-Path (Join-Path $Dist 'index.html'))) {
    Fail "frontend\dist is empty and -NoBuild was given. Drop -NoBuild, or run: npm run build --prefix frontend"
}

# -------------------------------------------------------------------- urls --

$url = if ($Dev) { 'http://localhost:5173' } else { "http://localhost:$Port" }

# Probed over 127.0.0.1 rather than localhost. uvicorn binds IPv4 only, and
# Invoke-WebRequest tries the ::1 that localhost resolves to first, so every
# probe burns its full timeout -- measured at 2000 ms to fail against 73 ms to
# succeed -- and the browser opens minutes late or not at all. Browsers fall
# back off ::1 on their own, so the address bar keeps the friendly name.
$probe = if ($Dev) { 'http://127.0.0.1:5173' } else { "http://127.0.0.1:$Port" }

function Test-Listening($p) {
    [bool](Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)
}

function Test-BackendHealthy($p) {
    try { return (Invoke-WebRequest "http://127.0.0.1:$p/health" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 }
    catch { return $false }
}

function Open-App($target) {
    # explorer.exe is the fallback because Start-Process on a bare URL throws
    # outright on a machine with no default browser association, and the whole
    # point of this script is that a window appears.
    try { Start-Process $target; return $true }
    catch { try { & explorer.exe $target; return $true } catch { return $false } }
}

# ------------------------------------------------------------------- ports --

if ($Dev -and (Test-Listening 5173)) {
    # Vite would quietly take 5174 instead, and then the browser opens a port
    # nothing is serving. Better to stop than to open the wrong window.
    Fail 'Port :5173 is already taken -- a Vite dev server is probably still running. Stop it and try again.'
}

if (Test-Listening $Port) {
    # A backend from an earlier run is not a failure, it is the app already
    # being up -- refusing to start here is what makes a double-click look
    # like it did nothing. Attach to it instead, but only once /health proves
    # it is ours; anything else holding the port is a genuine clash.
    if (-not (Test-BackendHealthy $Port)) {
        Fail "Port :$Port is held by something that is not the backend. Free it and try again."
    }
    if ($Dev) {
        Fail "A backend is already running on :$Port. Stop it (Ctrl+C in its window) first -- dev mode needs to own it."
    }
    Write-Host ''
    Step "Backend is already running on :$Port -- opening the app against it."
    Write-Host ''
    if (-not $NoBrowser -and -not (Open-App $url)) {
        Write-Host "  Could not open a browser. Go to $url" -ForegroundColor Yellow
    }
    exit 0
}

# --------------------------------------------------------------- processes --

$vite   = $null
$opener = $null

try {
    if ($Dev) {
        Step 'Starting Vite (:5173)...'
        $vite = Start-Process -FilePath $npm -ArgumentList 'run', 'dev' `
                              -WorkingDirectory $Frontend -PassThru
    }

    if (-not $NoBrowser) {
        # Polled in a job so uvicorn can own the foreground: the browser opens
        # when /health actually answers, not on a fixed guess at startup time.
        $opener = Start-Job -ScriptBlock {
            param($probe, $url)
            for ($i = 0; $i -lt 120; $i++) {
                $up = $false
                try { $up = (Invoke-WebRequest "$probe/health" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 }
                catch { }
                if ($up) {
                    # Deliberately outside the probe's catch. Folded in, a
                    # browser that fails to launch is indistinguishable from a
                    # server that is not up yet, so the loop retries in silence
                    # and no window ever appears with nothing said about why.
                    try { Start-Process $url }
                    catch { try { & explorer.exe $url } catch { } }
                    return
                }
                Start-Sleep -Milliseconds 500
            }
        } -ArgumentList $probe, $url
    }

    # The title is the one line of a console that never scrolls away -- it
    # stays in the title bar, the terminal tab and the taskbar while the log
    # runs -- so the warning lives there. Closing this window kills the
    # backend mid-run: the PA can stay keyed and the next connect refuses.
    $Host.UI.RawUI.WindowTitle = 'TEST CONSOLE - RUNNING - DO NOT CLOSE  (Ctrl+C to stop)'

    $bar = '  ' + ('=' * 66)
    Write-Host ''
    Write-Host $bar -ForegroundColor Yellow
    Write-Host '   THIS WINDOW IS THE TEST CONSOLE.  DO NOT CLOSE IT.' -ForegroundColor Yellow
    Write-Host ''
    Write-Host "   The app runs here and is used in the browser at $url" -ForegroundColor Yellow
    Write-Host '   Closing this window stops it for everyone, mid-test included.' -ForegroundColor Yellow
    Write-Host '   To stop it properly, press Ctrl+C in this window.' -ForegroundColor Yellow
    Write-Host '   Minimising it is fine.' -ForegroundColor Yellow
    Write-Host $bar -ForegroundColor Yellow
    Write-Host ''
    Step 'Starting the backend: loading the VISA and .NET instrument runtimes...'
    if (-not $NoBrowser) { Step 'The browser opens by itself once it is ready.' }
    Write-Host ''

    Set-Location $Root
    # Settings > Updates pulls a source checkout and then asks for a restart:
    # it writes the flag and stops the backend, and this loop starts it again
    # in the same window (rebuilding the UI first if the pull changed it).
    # The variable tells the backend there is someone here to do that.
    $env:TESTCONSOLE_SUPERVISED = '1'
    $flag = Join-Path $Root '.restart-requested'
    Remove-Item $flag -ErrorAction SilentlyContinue
    while ($true) {
        & $Python -m uvicorn backend.main:app --timeout-graceful-shutdown 3 --port $Port
        if (-not (Test-Path $flag)) { break }
        Remove-Item $flag -ErrorAction SilentlyContinue
        Write-Host ''
        Step 'Updated from GitHub: restarting the backend...'
        if (-not $Dev -and -not $NoBuild -and (Test-BuildStale)) {
            $code = Invoke-WithSpinner 'Rebuilding the UI' $npm @('run', 'build') $Frontend
            # Started anyway on a failed build: the old UI against the new
            # backend beats no app at all, and the error is above.
            if ($code -ne 0) { Write-Host '  The UI did not rebuild; starting with the previous one.' -ForegroundColor Red }
        }
        Write-Host ''
    }
}
finally {
    if ($opener) { Stop-Job $opener -ErrorAction SilentlyContinue; Remove-Job $opener -Force -ErrorAction SilentlyContinue }
    if ($vite) {
        # /T because npm.cmd is a shim -- killing it alone orphans the node
        # process that actually holds :5173.
        Step 'Stopping Vite...'
        & taskkill.exe /PID $vite.Id /T /F 2>&1 | Out-Null
    }
}
