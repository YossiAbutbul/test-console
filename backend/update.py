"""Finding a newer release on GitHub, and installing it in place.

The repo is public, so the Releases API answers without a token. Each release
carries `TestConsole-Update-<version>.exe` (scripts/publish-release.ps1
-Installer): the app-only build of the rig installer, with no vendor drivers
in it. Updating is downloading that, checking it, starting it silently, and
stopping this process so the installer can replace its files. The installer
starts the new version when it is done (`/UPDATE=1`, see
packaging/installer/TestConsole.iss).

A copy unzipped from a release zip (the Rig or DUT-only bundle) updates
itself too, from the same flavour's zip on the release: downloaded, checked,
unpacked beside the app, and swapped in by a small script once this process
has stopped (`_SWAP_PS1`). The operator kept unzipping each version into a new
folder and remaking the desktop shortcut, because that copy could only point
at the release page.

A source checkout (started with "Test Console.bat") updates by `git pull`:
fast-forward only, refused over local changes or off `main`, then the Python
and npm dependencies if their lists changed, and a restart -- asked of the
launcher window (scripts/launch.ps1), which rebuilds the UI and starts the
backend again in the same console. Started any other way, nothing can restart
it, so the pull is made and the operator is told to restart.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

from . import capabilities, paths

log = logging.getLogger(__name__)

REPO = "YossiAbutbul/test-console"
LATEST_URL = f"https://api.github.com/repos/{REPO}/releases/latest"

#: The release asset an installed copy updates from. Must match
#: OutputBaseFilename in TestConsole.iss when built with /DAppOnly.
ASSET_NAME = "TestConsole-Update-{version}.exe"
#: What an unzipped copy updates from, by flavour. Must match the names
#: scripts/publish-release.ps1 gives them (-RigBundle, -Bundle).
RIG_ZIP_NAME = "TestConsole-Rig-{version}.zip"
DUT_ZIP_NAME = "TestConsole-DUT-only-{version}.zip"
EXE_NAME = "TestConsole.exe"

#: Long enough that reopening Settings does not spend the anonymous API's
#: 60-requests-an-hour allowance; short enough that a release published while
#: the app is open shows up on the next deliberate check (which forces).
_CACHE_S = 600
_TIMEOUT_S = 15

_VERSION_RE = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)$")


class UpdateError(Exception):
    """Anything that stops a check or an install, worded for the operator."""


@dataclass(frozen=True)
class Asset:
    name: str
    url: str
    size: int | None
    #: As Release.asset_sha256.
    sha256: str | None


@dataclass(frozen=True)
class Release:
    version: str
    url: str
    notes: str
    published_at: str | None
    asset_url: str | None
    asset_size: int | None
    #: Hex SHA-256 from GitHub's own `digest` field. Releases from before
    #: GitHub recorded digests have none; then only the size is checked.
    asset_sha256: str | None
    #: Every file on the release, by name: an unzipped copy picks its zip here.
    assets: dict[str, Asset] = field(default_factory=dict)


def parse_version(text: str) -> tuple[int, int, int] | None:
    m = _VERSION_RE.match(text.strip())
    return (int(m[1]), int(m[2]), int(m[3])) if m else None


def is_newer(latest: str, current: str) -> bool:
    a, b = parse_version(latest), parse_version(current)
    return a is not None and b is not None and a > b


def parse_release(data: dict) -> Release:
    version = str(data.get("tag_name", "")).lstrip("v")
    if parse_version(version) is None:
        raise UpdateError(f"The latest release is tagged {data.get('tag_name')!r}, not a version.")
    assets: dict[str, Asset] = {}
    for a in data.get("assets") or []:
        if a.get("name") and a.get("browser_download_url"):
            d = a.get("digest") or ""
            assets[a["name"]] = Asset(a["name"], a["browser_download_url"], a.get("size"),
                                      d[7:].lower() if d.startswith("sha256:") else None)
    want = ASSET_NAME.format(version=version)
    asset = next((a for a in data.get("assets") or [] if a.get("name") == want), None)
    digest = (asset or {}).get("digest") or ""
    return Release(
        version=version,
        url=str(data.get("html_url") or f"https://github.com/{REPO}/releases"),
        notes=str(data.get("body") or ""),
        published_at=data.get("published_at"),
        asset_url=(asset or {}).get("browser_download_url"),
        asset_size=(asset or {}).get("size"),
        asset_sha256=digest[7:].lower() if digest.startswith("sha256:") else None,
        assets=assets,
    )


def _request(url: str, accept: str) -> urllib.request.Request:
    # A generic agent: GitHub requires one, and it should say nothing about
    # the operator or the machine.
    return urllib.request.Request(url, headers={"Accept": accept, "User-Agent": "test-console-updater"})


def _get_json(url: str) -> dict:
    try:
        with urllib.request.urlopen(_request(url, "application/vnd.github+json"), timeout=_TIMEOUT_S) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise UpdateError("No release has been published yet.") from e
        if e.code == 403:
            raise UpdateError("GitHub refused the check (rate limit). Try again in an hour.") from e
        raise UpdateError(f"GitHub answered {e.code}.") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise UpdateError(f"Could not reach GitHub: {getattr(e, 'reason', e)}") from e


_cache: tuple[float, Release] | None = None
_cache_lock = threading.Lock()


def latest_release(force: bool = False) -> Release:
    global _cache
    with _cache_lock:
        if not force and _cache and time.monotonic() - _cache[0] < _CACHE_S:
            return _cache[1]
        rel = parse_release(_get_json(LATEST_URL))
        _cache = (time.monotonic(), rel)
        return rel


# --- a source checkout ---------------------------------------------------------

#: Set by scripts/launch.ps1, which restarts the backend when it exits having
#: asked for that (RESTART_FLAG). Started any other way, nothing would.
SUPERVISED_ENV = "TESTCONSOLE_SUPERVISED"
#: Written before an update's exit; launch.ps1 sees it, removes it and starts
#: the backend again. A file, not an exit code: uvicorn exits 0 on a graceful
#: stop whatever asked for it.
RESTART_FLAG = ".restart-requested"
BRANCH = "main"


def repo_root() -> Path:
    return paths._REPO_ROOT


def _git(*args: str, timeout: float = 60) -> str:
    try:
        r = subprocess.run(["git", "-C", str(repo_root()), *args], capture_output=True, text=True,
                           timeout=timeout, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except FileNotFoundError as e:
        raise UpdateError("git is not installed or not on PATH.") from e
    except subprocess.TimeoutExpired as e:
        raise UpdateError(f"git {args[0]} took too long. Check the network and try again.") from e
    if r.returncode != 0:
        msg = (r.stderr or r.stdout).strip().splitlines()
        raise UpdateError(f"git {args[0]} failed: {msg[-1] if msg else r.returncode}")
    return r.stdout.strip()


def source_blocker() -> str | None:
    """Why this checkout cannot pull itself up to date, or None if it can."""
    if not (repo_root() / ".git").exists():
        return "Running from source without git: update the files by hand and restart the backend."
    try:
        branch = _git("rev-parse", "--abbrev-ref", "HEAD", timeout=10)
        if branch != BRANCH:
            return f"This checkout is on '{branch}', not {BRANCH}: switch to {BRANCH} to update from here."
        # Pulling over the operator's own edits would either fail halfway or
        # fold them into the new version; neither is this button's to decide.
        if _git("status", "--porcelain", "--untracked-files=no", timeout=10):
            return "This checkout has local changes: commit or stash them, then update."
    except UpdateError as e:
        return str(e)
    return None


def supervised() -> bool:
    return os.environ.get(SUPERVISED_ENV) == "1"


@dataclass(frozen=True)
class Pulled:
    old: str
    new: str
    changed: list[str]


def pull_source() -> Pulled:
    """`git pull --ff-only` on main, then the dependencies whose lists
    changed. Raises UpdateError worded for the operator."""
    old = _git("rev-parse", "HEAD", timeout=10)
    _git("pull", "--ff-only", "origin", BRANCH, timeout=180)
    new = _git("rev-parse", "HEAD", timeout=10)
    changed = _git("diff", "--name-only", old, new, timeout=30).splitlines() if old != new else []
    root = repo_root()
    if "requirements.txt" in changed:
        _run_step([str(root / ".venv" / "Scripts" / "python.exe"), "-m", "pip", "install", "-q", "-r",
                   str(root / "requirements.txt")], "Installing the Python packages")
    if {"frontend/package.json", "frontend/package-lock.json"} & set(changed):
        _run_step(["npm.cmd" if sys.platform == "win32" else "npm", "install", "--prefix", str(root / "frontend")],
                  "Installing the frontend packages")
    return Pulled(old, new, changed)


def _run_step(cmd: list[str], what: str) -> None:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=900, cwd=str(repo_root()),
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.TimeoutExpired) as e:
        raise UpdateError(f"{what} failed: {e}. The new code is pulled; run it by hand.") from e
    if r.returncode != 0:
        tail = (r.stderr or r.stdout).strip().splitlines()
        raise UpdateError(f"{what} failed: {tail[-1] if tail else r.returncode}. The new code is pulled; run it by hand.")


def request_restart() -> None:
    (repo_root() / RESTART_FLAG).write_text("update\n", encoding="utf-8")


# --- a frozen copy ---------------------------------------------------------------

def app_dir() -> Path:
    return Path(sys.executable).parent


def is_installed() -> bool:
    """Installed by the Setup, rather than unzipped. Inno Setup leaves its
    uninstaller beside the app it installed; an unzipped bundle has none."""
    return (app_dir() / "unins000.exe").is_file()


def asset_for(rel: Release) -> Asset | None:
    """The file on `rel` this copy updates from, or None if it has none.

    The installer for an installed copy (and from source, where nothing is
    installed and the tests run). For an unzipped copy, the zip of its own
    flavour: a Rig copy must not be replaced by the DUT-only build, which
    would silently drop every instrument. The flavour is what is bundled, as
    capabilities.py decides it, not the folder's name, which is the
    operator's to change.
    """
    if not paths.FROZEN or is_installed():
        if not rel.asset_url:
            return None
        return Asset(ASSET_NAME.format(version=rel.version), rel.asset_url, rel.asset_size, rel.asset_sha256)
    name = (RIG_ZIP_NAME if capabilities.rig_packages_present() else DUT_ZIP_NAME).format(version=rel.version)
    return rel.assets.get(name)


def missing_asset_reason(rel: Release) -> str:
    if not paths.FROZEN or is_installed():
        return f"Release {rel.version} has no installer attached. Download it from the release page."
    which = "Rig" if capabilities.rig_packages_present() else "DUT-only"
    return f"Release {rel.version} has no {which} zip attached. Download it from the release page."


def install_blocker() -> str | None:
    """Why this copy cannot update itself, or None if it can."""
    if not paths.FROZEN:
        return source_blocker()
    if sys.platform != "win32":
        return "Updating in place is only supported on Windows."
    if is_installed():
        return None
    # An unzipped copy replaces its own files, so it needs to be able to
    # write beside itself: not so under Program Files without admin rights.
    probe = app_dir() / ".update-write-check"
    try:
        probe.write_bytes(b"")
        probe.unlink()
    except OSError:
        return f"This folder cannot be written to ({app_dir()}). Move the app to a folder you own, or install it with the Setup."
    return None


def download(rel: Release, dest_dir: Path | None = None) -> Path:
    """Fetch this copy's update file and check it is the one GitHub published."""
    asset = asset_for(rel)
    if asset is None:
        raise UpdateError(missing_asset_reason(rel))
    dest_dir = dest_dir or Path(tempfile.gettempdir()) / "TestConsole-update"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / asset.name
    part = dest.with_suffix(".part")
    h = hashlib.sha256()
    size = 0
    try:
        with urllib.request.urlopen(_request(asset.url, "application/octet-stream"), timeout=_TIMEOUT_S) as r, \
                open(part, "wb") as f:
            while chunk := r.read(1 << 16):
                f.write(chunk)
                h.update(chunk)
                size += len(chunk)
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        part.unlink(missing_ok=True)
        raise UpdateError(f"Download failed: {getattr(e, 'reason', e)}") from e
    # A truncated or substituted file would otherwise be run with admin
    # rights, which is the one thing this must never do.
    if asset.size is not None and size != asset.size:
        part.unlink(missing_ok=True)
        raise UpdateError(f"Download incomplete ({size} of {asset.size} bytes). Try again.")
    if asset.sha256 and h.hexdigest() != asset.sha256:
        part.unlink(missing_ok=True)
        raise UpdateError("The downloaded update does not match its published checksum; not using it.")
    part.replace(dest)
    return dest


def launch(update_file: Path) -> None:
    """Start replacing this copy with `update_file`, detached, so it outlives
    this process: the installer for an installed copy, the zip otherwise."""
    if update_file.suffix.lower() == ".zip":
        _launch_swap(stage(update_file, app_dir()), app_dir())
    else:
        _launch_installer(update_file)


def _launch_installer(installer: Path) -> None:
    """Start the installer detached, so it outlives this process.

    /SILENT shows progress but asks nothing; UAC still asks for admin, which
    is the operator's to give. /CLOSEAPPLICATIONS lets it close this app if it
    is still running when it reaches the files; /UPDATE=1 makes it start the
    new version when it is done.
    """
    flags = 0
    if sys.platform == "win32":
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    subprocess.Popen(
        [str(installer), "/SILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CLOSEAPPLICATIONS", "/UPDATE=1"],
        creationflags=flags, close_fds=True,
    )


#: Staged beside the app, not in %TEMP%: moving a folder is a rename only
#: within one volume, and PowerShell's Move-Item refuses a folder across two.
STAGE_PREFIX = ".update-"


def stage(zip_path: Path, into: Path) -> Path:
    """Unpack the release zip beside the app; the folder holding the new exe.

    Every zip has one top folder (TestConsole-Rig or TestConsole) with the
    exe and its _internal folder in it. Anything else is not a bundle this knows
    how to swap in, and nothing is touched.
    """
    dest = into / (STAGE_PREFIX + zip_path.stem)
    _rmtree(dest)
    try:
        with zipfile.ZipFile(zip_path) as z:
            for n in z.namelist():
                # extractall sanitises these too; refusing is plainer than
                # quietly writing somewhere other than the zip said.
                if n.startswith(("/", "\\")) or ".." in Path(n).parts:
                    raise UpdateError(f"The update zip has an unsafe path ({n}); not using it.")
            z.extractall(dest)
    except zipfile.BadZipFile as e:
        _rmtree(dest)
        raise UpdateError(f"The update zip could not be read: {e}") from e
    tops = [p for p in dest.iterdir() if p.is_dir()]
    new = tops[0] if len(tops) == 1 else dest
    if not (new / EXE_NAME).is_file() or not (new / "_internal").is_dir():
        _rmtree(dest)
        raise UpdateError(f"The update zip has no {EXE_NAME} and _internal folder; not using it.")
    return new


def _rmtree(p: Path) -> None:
    import shutil
    shutil.rmtree(p, ignore_errors=True)


#: Runs once this process has gone, because Windows will not let a running
#: program's files be moved. Old files are moved aside (a rename, so it either
#: happens or does not), the new ones moved in, and on any failure the old
#: ones moved back, so the copy is never left half one version and half the
#: other. It reopens the app either way: a failed update still leaves the
#: operator with a working app, and the log says why.
_SWAP_PS1 = r"""
param([int]$ParentId, [string]$App, [string]$New, [string]$Log, [switch]$NoStart)
$ErrorActionPreference = 'Stop'
function Note($m) { Add-Content -LiteralPath $Log -Value ('{0:s}  {1}' -f (Get-Date), $m) }
$int = Join-Path $App '_internal'; $oldInt = Join-Path $App '_internal.old'
$exe = Join-Path $App 'TestConsole.exe'; $oldExe = Join-Path $App 'TestConsole.exe.old'
function Start-App { if (-not $NoStart) { Start-Process -FilePath $exe -WorkingDirectory $App } }
try { Wait-Process -Id $ParentId -Timeout 90 -ErrorAction SilentlyContinue } catch {}
Remove-Item -LiteralPath $oldInt, $oldExe -Recurse -Force -ErrorAction SilentlyContinue
# The process can be gone a moment before its files are released (an
# antivirus scan, a handle closing), so the first move is retried.
$aside = $false
for ($i = 0; $i -lt 30 -and -not $aside; $i++) {
  try { Rename-Item -LiteralPath $int -NewName '_internal.old'; $aside = $true } catch { Start-Sleep -Seconds 1 }
}
if (-not $aside) {
  Note 'The old files stayed locked; not updated.'
  # Still running (it did not stop): opening another would be a second app.
  if (-not (Get-Process -Id $ParentId -ErrorAction SilentlyContinue)) { Start-App }
  exit 1
}
try {
  Rename-Item -LiteralPath $exe -NewName 'TestConsole.exe.old'
  Move-Item -LiteralPath (Join-Path $New '_internal') -Destination $int
  Move-Item -LiteralPath (Join-Path $New 'TestConsole.exe') -Destination $exe
  Note 'Updated.'
} catch {
  Note "Update failed, old version restored: $_"
  if (Test-Path -LiteralPath $int) { Remove-Item -LiteralPath $int -Recurse -Force -ErrorAction SilentlyContinue }
  Rename-Item -LiteralPath $oldInt -NewName '_internal' -ErrorAction SilentlyContinue
  if (-not (Test-Path -LiteralPath $exe)) { Rename-Item -LiteralPath $oldExe -NewName 'TestConsole.exe' -ErrorAction SilentlyContinue }
  Start-App; exit 1
}
Start-App
Remove-Item -LiteralPath $oldInt, $oldExe -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Split-Path $New) -Recurse -Force -ErrorAction SilentlyContinue
"""


def swap_command(new: Path, app: Path, parent_pid: int, no_start: bool = False) -> list[str]:
    script = Path(tempfile.gettempdir()) / "TestConsole-update" / "swap.ps1"
    script.parent.mkdir(parents=True, exist_ok=True)
    script.write_text(_SWAP_PS1, encoding="utf-8")
    log_file = paths.data_root() / "update.log"
    cmd = ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
           "-WindowStyle", "Hidden", "-File", str(script),
           "-ParentId", str(parent_pid), "-App", str(app), "-New", str(new), "-Log", str(log_file)]
    return cmd + (["-NoStart"] if no_start else [])


def _launch_swap(new: Path, app: Path) -> None:
    flags = 0
    if sys.platform == "win32":
        # Not DETACHED_PROCESS: Windows PowerShell started with no console at
        # all exits at once with code 0 and runs nothing, so the app closed
        # and never updated (v1.14.1 and v1.15.0 did exactly that).
        # CREATE_NO_WINDOW gives it a console of its own that is never shown,
        # which also keeps it alive when the app's own window closes.
        flags = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
    subprocess.Popen(swap_command(new, app, os.getpid()), creationflags=flags, close_fds=True)


def exit_soon(delay_s: float = 2.0) -> None:
    """Stop the server gracefully once the response has gone out.

    SIGINT rather than os._exit: uvicorn treats it as Ctrl-C, so the lifespan
    hook still runs and the BLE link and instruments are released, exactly as
    when the operator closes the console window. Raised on a timer thread, but
    Python runs the handler on the main thread, where uvicorn installed it.
    """
    threading.Timer(delay_s, signal.raise_signal, args=(signal.SIGINT,)).start()
