"""Finding a newer release on GitHub, and installing it in place.

The repo is public, so the Releases API answers without a token. Each release
carries `TestConsole-Update-<version>.exe` (scripts/publish-release.ps1
-Installer): the app-only build of the rig installer, with no vendor drivers
in it. Updating is downloading that, checking it, starting it silently, and
stopping this process so the installer can replace its files. The installer
starts the new version when it is done (`/UPDATE=1`, see
packaging/installer/TestConsole.iss).

Only an *installed* copy can update itself. From a source checkout the answer
is `git pull`, and a copy unzipped from the DUT-only bundle has no installer
record to upgrade; both are told so rather than offered a button that would
install a second copy somewhere else.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from . import paths

log = logging.getLogger(__name__)

REPO = "YossiAbutbul/test-console"
LATEST_URL = f"https://api.github.com/repos/{REPO}/releases/latest"

#: The release asset an installed copy updates from. Must match
#: OutputBaseFilename in TestConsole.iss when built with /DAppOnly.
ASSET_NAME = "TestConsole-Update-{version}.exe"

#: Long enough that reopening Settings does not spend the anonymous API's
#: 60-requests-an-hour allowance; short enough that a release published while
#: the app is open shows up on the next deliberate check (which forces).
_CACHE_S = 600
_TIMEOUT_S = 15

_VERSION_RE = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)$")


class UpdateError(Exception):
    """Anything that stops a check or an install, worded for the operator."""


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


def install_blocker() -> str | None:
    """Why this copy cannot update itself, or None if it can."""
    if not paths.FROZEN:
        return "Running from source: pull from git and restart the backend."
    if sys.platform != "win32":
        return "Updating in place is only supported on Windows."
    # Inno Setup leaves its uninstaller beside the app it installed; an
    # unzipped bundle has none, and the update installer would put a second
    # copy in Program Files rather than replace this one.
    if not (Path(sys.executable).parent / "unins000.exe").is_file():
        return "This copy was not installed with the installer. Download the new version from the release page."
    return None


def download(rel: Release, dest_dir: Path | None = None) -> Path:
    """Fetch the update installer and check it is the file GitHub published."""
    if not rel.asset_url:
        raise UpdateError(f"Release {rel.version} has no installer attached. Download it from the release page.")
    dest_dir = dest_dir or Path(tempfile.gettempdir()) / "TestConsole-update"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / ASSET_NAME.format(version=rel.version)
    part = dest.with_suffix(".part")
    h = hashlib.sha256()
    size = 0
    try:
        with urllib.request.urlopen(_request(rel.asset_url, "application/octet-stream"), timeout=_TIMEOUT_S) as r, \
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
    if rel.asset_size is not None and size != rel.asset_size:
        part.unlink(missing_ok=True)
        raise UpdateError(f"Download incomplete ({size} of {rel.asset_size} bytes). Try again.")
    if rel.asset_sha256 and h.hexdigest() != rel.asset_sha256:
        part.unlink(missing_ok=True)
        raise UpdateError("The downloaded installer does not match its published checksum; not running it.")
    part.replace(dest)
    return dest


def launch(installer: Path) -> None:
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


def exit_soon(delay_s: float = 2.0) -> None:
    """Stop the server gracefully once the response has gone out.

    SIGINT rather than os._exit: uvicorn treats it as Ctrl-C, so the lifespan
    hook still runs and the BLE link and instruments are released, exactly as
    when the operator closes the console window. Raised on a timer thread, but
    Python runs the handler on the main thread, where uvicorn installed it.
    """
    threading.Timer(delay_s, signal.raise_signal, args=(signal.SIGINT,)).start()
