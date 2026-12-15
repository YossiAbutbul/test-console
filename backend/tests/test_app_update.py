"""Settings > Updates: the GitHub check, and the guards around installing."""

from __future__ import annotations

import hashlib
import io
import sys
from pathlib import Path

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from backend import update
from backend.api import app_update
from backend.main import APP_VERSION

#: What the routes read off the request: the running version, via the app.
_REQ = SimpleNamespace(app=SimpleNamespace(version=APP_VERSION))


def _run(coro):
    return asyncio.run(coro)


def _release(version: str, asset: bytes | None = b"setup", digest: str | None = "auto") -> dict:
    assets = []
    if asset is not None:
        d = f"sha256:{hashlib.sha256(asset).hexdigest()}" if digest == "auto" else digest
        assets.append({
            "name": f"TestConsole-Update-{version}.exe",
            "browser_download_url": f"https://github.com/x/releases/download/v{version}/a.exe",
            "size": len(asset),
            "digest": d,
        })
    assets.append({"name": f"TestConsole-{version}.zip", "browser_download_url": "z", "size": 1})
    return {"tag_name": f"v{version}", "html_url": "https://github.com/x/releases/tag", "body": "notes",
            "published_at": "2026-12-07T00:00:00Z", "assets": assets}


@pytest.fixture(autouse=True)
def _no_cache(monkeypatch):
    monkeypatch.setattr(update, "_cache", None)


def test_versions_compare_numerically():
    assert update.is_newer("1.10.0", "1.9.0")
    assert not update.is_newer("1.9.0", "1.9.0")
    assert not update.is_newer("1.8.9", "1.9.0")
    assert not update.is_newer("nightly", "1.9.0")


def test_release_picks_the_update_asset_and_its_digest():
    rel = update.parse_release(_release("2.0.0", b"abc"))
    assert rel.version == "2.0.0"
    assert rel.asset_url.endswith("a.exe")
    assert rel.asset_sha256 == hashlib.sha256(b"abc").hexdigest()


def test_release_without_installer_has_no_asset():
    assert update.parse_release(_release("2.0.0", asset=None)).asset_url is None


def test_check_reports_newer_but_a_checkout_with_local_changes_cannot_install(monkeypatch):
    monkeypatch.setattr(update, "_get_json", lambda url: _release("99.0.0"))
    monkeypatch.setattr(update, "source_blocker", lambda: "This checkout has local changes: commit or stash them, then update.")
    body = _run(app_update.check(_REQ))
    assert body.current == APP_VERSION and body.latest == "99.0.0"
    assert body.newer is True
    assert body.can_install is False and "local changes" in body.reason


def test_a_clean_checkout_can_update_with_no_file_on_the_release(monkeypatch):
    # A source checkout pulls: the release's installer and zips are not needed.
    monkeypatch.setattr(update, "_get_json", lambda url: _release("99.0.0", asset=None))
    monkeypatch.setattr(update, "source_blocker", lambda: None)
    body = _run(app_update.check(_REQ))
    assert body.can_install is True and body.reason is None


def test_check_says_when_the_release_has_no_installer(monkeypatch):
    # An installed copy: it updates from the release's installer.
    monkeypatch.setattr(update.paths, "FROZEN", True)
    monkeypatch.setattr(update, "is_installed", lambda: True)
    monkeypatch.setattr(update, "_get_json", lambda url: _release("99.0.0", asset=None))
    monkeypatch.setattr(update, "install_blocker", lambda: None)
    body = _run(app_update.check(_REQ))
    assert body.can_install is False and "no installer" in body.reason


def test_check_maps_github_failure_to_502(monkeypatch):
    def boom(url):
        raise update.UpdateError("Could not reach GitHub: offline")
    monkeypatch.setattr(update, "_get_json", boom)
    with pytest.raises(HTTPException) as e:
        _run(app_update.check(_REQ))
    assert e.value.status_code == 502 and "offline" in e.value.detail


def test_install_refused_from_a_checkout_that_cannot_pull(monkeypatch):
    monkeypatch.setattr(update, "source_blocker", lambda: "This checkout is on 'feat/x', not main")
    with pytest.raises(HTTPException) as e:
        _run(app_update.install(_REQ))
    assert e.value.status_code == 409 and "feat/x" in e.value.detail


def test_install_refused_during_a_run(monkeypatch):
    monkeypatch.setattr(update, "install_blocker", lambda: None)
    monkeypatch.setattr(app_update, "active_run", lambda: "Mode Sweep")
    launched = []
    monkeypatch.setattr(update, "launch", launched.append)
    with pytest.raises(HTTPException) as e:
        _run(app_update.install(_REQ))
    assert e.value.status_code == 409 and "Mode Sweep" in e.value.detail
    assert not launched


def test_install_downloads_launches_and_exits(monkeypatch, tmp_path):
    # An installed copy: it updates from the release's installer.
    monkeypatch.setattr(update.paths, "FROZEN", True)
    monkeypatch.setattr(update, "is_installed", lambda: True)
    monkeypatch.setattr(update, "install_blocker", lambda: None)
    monkeypatch.setattr(app_update, "active_run", lambda: None)
    monkeypatch.setattr(update, "_get_json", lambda url: _release("99.0.0"))
    fetched = tmp_path / "x.exe"
    monkeypatch.setattr(update, "download", lambda rel: fetched)
    launched, exits = [], []
    monkeypatch.setattr(update, "launch", launched.append)
    monkeypatch.setattr(update, "exit_soon", lambda: exits.append(1))
    out = _run(app_update.install(_REQ))
    assert out.version == "99.0.0" and launched == [fetched] and exits == [1]


def test_install_refuses_when_already_latest(monkeypatch):
    monkeypatch.setattr(update, "install_blocker", lambda: None)
    monkeypatch.setattr(app_update, "active_run", lambda: None)
    monkeypatch.setattr(update, "_get_json", lambda url: _release(APP_VERSION))
    monkeypatch.setattr(update, "launch", lambda p: pytest.fail("launched"))
    with pytest.raises(HTTPException) as e:
        _run(app_update.install(_REQ))
    assert e.value.status_code == 409


def test_installed_copy_is_recognised_by_its_uninstaller(monkeypatch, tmp_path):
    exe = tmp_path / "TestConsole.exe"
    monkeypatch.setattr(update.paths, "FROZEN", True)
    monkeypatch.setattr(sys, "executable", str(exe))
    monkeypatch.setattr(sys, "platform", "win32")
    # Unzipped, in a folder it can write to: it updates itself from the zip.
    assert not update.is_installed() and update.install_blocker() is None
    (tmp_path / "unins000.exe").write_bytes(b"")
    assert update.is_installed() and update.install_blocker() is None


class _Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.close()


def _serve(monkeypatch, payload: bytes):
    monkeypatch.setattr(update.urllib.request, "urlopen", lambda req, timeout: _Resp(payload))


def test_download_keeps_a_file_that_matches(monkeypatch, tmp_path):
    rel = update.parse_release(_release("2.0.0", b"good"))
    _serve(monkeypatch, b"good")
    path = update.download(rel, tmp_path)
    assert path.read_bytes() == b"good" and path.name == "TestConsole-Update-2.0.0.exe"


def test_download_rejects_a_substituted_file(monkeypatch, tmp_path):
    rel = update.parse_release(_release("2.0.0", b"good"))
    _serve(monkeypatch, b"evil")  # same length, different bytes
    with pytest.raises(update.UpdateError, match="checksum"):
        update.download(rel, tmp_path)
    assert not list(Path(tmp_path).iterdir())


def test_download_rejects_a_truncated_file(monkeypatch, tmp_path):
    rel = update.parse_release(_release("2.0.0", b"complete", digest=None))
    _serve(monkeypatch, b"compl")
    with pytest.raises(update.UpdateError, match="incomplete"):
        update.download(rel, tmp_path)


# --- An unzipped copy updates from its own flavour's zip ---------------------

def _portable(monkeypatch, tmp_path, rig: bool):
    monkeypatch.setattr(update.paths, "FROZEN", True)
    monkeypatch.setattr(sys, "executable", str(tmp_path / "TestConsole.exe"))
    monkeypatch.setattr(update.capabilities, "rig_packages_present", lambda: rig)


def _with_zips(version: str) -> dict:
    data = _release(version)
    for name in (f"TestConsole-Rig-{version}.zip", f"TestConsole-DUT-only-{version}.zip"):
        data["assets"].append({"name": name, "browser_download_url": f"https://x/{name}", "size": 3,
                               "digest": "sha256:" + "a" * 64})
    return data


@pytest.mark.parametrize("rig,want", [(True, "TestConsole-Rig-9.0.0.zip"), (False, "TestConsole-DUT-only-9.0.0.zip")])
def test_unzipped_copy_takes_the_zip_of_its_own_flavour(monkeypatch, tmp_path, rig, want):
    _portable(monkeypatch, tmp_path, rig)
    a = update.asset_for(update.parse_release(_with_zips("9.0.0")))
    assert a is not None and a.name == want and a.sha256 == "a" * 64


def test_installed_copy_still_takes_the_installer(monkeypatch, tmp_path):
    _portable(monkeypatch, tmp_path, True)
    (tmp_path / "unins000.exe").write_bytes(b"")
    assert update.asset_for(update.parse_release(_with_zips("9.0.0"))).name == "TestConsole-Update-9.0.0.exe"


def test_check_says_when_the_release_has_no_zip_for_this_copy(monkeypatch, tmp_path):
    _portable(monkeypatch, tmp_path, True)
    monkeypatch.setattr(update, "_get_json", lambda url: _release("99.0.0"))  # installer only
    monkeypatch.setattr(update, "install_blocker", lambda: None)
    out = _run(app_update.check(_REQ))
    assert not out.can_install and "no Rig zip" in out.reason


def _zip(path: Path, files: dict[str, bytes]) -> Path:
    import zipfile
    with zipfile.ZipFile(path, "w") as z:
        for n, b in files.items():
            z.writestr(n, b)
    return path


def test_stage_unpacks_beside_the_app(tmp_path):
    z = _zip(tmp_path / "TestConsole-Rig-9.0.0.zip",
             {"TestConsole-Rig/TestConsole.exe": b"new", "TestConsole-Rig/_internal/lib.dll": b"x"})
    app = tmp_path / "app"
    app.mkdir()
    new = update.stage(z, app)
    assert new.parent.parent == app and (new / "TestConsole.exe").read_bytes() == b"new"


def test_stage_refuses_a_zip_that_is_not_a_bundle(tmp_path):
    z = _zip(tmp_path / "u.zip", {"readme.txt": b"hi"})
    app = tmp_path / "app"
    app.mkdir()
    with pytest.raises(update.UpdateError):
        update.stage(z, app)
    assert list(app.iterdir()) == []


def _fake_app(root: Path, tag: bytes) -> Path:
    (root / "_internal").mkdir(parents=True)
    (root / "_internal" / "lib.dll").write_bytes(tag)
    (root / "TestConsole.exe").write_bytes(tag)
    return root


def _swap(monkeypatch, tmp_path, new: Path, app: Path) -> str:
    import subprocess
    monkeypatch.setattr(update.paths, "data_root", lambda: tmp_path)
    # A process id that has already gone: the script waits for it, then swaps.
    gone = subprocess.Popen(["cmd", "/c", "exit"]); gone.wait()
    subprocess.run(update.swap_command(new, app, gone.pid, no_start=True), check=False, timeout=120)
    return (tmp_path / "update.log").read_text(encoding="utf-8")


@pytest.mark.skipif(sys.platform != "win32", reason="the swap is a PowerShell script")
def test_swap_replaces_the_files_in_place(monkeypatch, tmp_path):
    app = _fake_app(tmp_path / "app", b"old")
    (app / "keep-me.txt").write_bytes(b"mine")
    new = _fake_app(app / ".update-x" / "TestConsole-Rig", b"new")
    log = _swap(monkeypatch, tmp_path, new, app)
    assert "Updated." in log
    assert (app / "TestConsole.exe").read_bytes() == b"new"
    assert (app / "_internal" / "lib.dll").read_bytes() == b"new"
    # Nothing left behind but what the operator put there.
    assert sorted(p.name for p in app.iterdir()) == ["TestConsole.exe", "_internal", "keep-me.txt"]


@pytest.mark.skipif(sys.platform != "win32", reason="the swap is a PowerShell script")
def test_swap_puts_the_old_version_back_when_it_fails(monkeypatch, tmp_path):
    app = _fake_app(tmp_path / "app", b"old")
    new = app / ".update-x" / "TestConsole-Rig"
    (new / "_internal").mkdir(parents=True)  # and no exe: the second move fails
    log = _swap(monkeypatch, tmp_path, new, app)
    assert "old version restored" in log
    assert (app / "TestConsole.exe").read_bytes() == b"old"
    assert (app / "_internal" / "lib.dll").read_bytes() == b"old"



# --- A source checkout: pull, then a restart through the launcher ------------

def _git(cwd, *args):
    import subprocess
    subprocess.run(["git", "-C", str(cwd), *args], check=True, capture_output=True, text=True)


@pytest.fixture()
def checkout(tmp_path, monkeypatch):
    """A clone of a local "GitHub" on main, one commit behind it."""
    origin, work = tmp_path / "origin.git", tmp_path / "work"
    seed = tmp_path / "seed"
    seed.mkdir()
    _git(seed, "init", "-q", "-b", "main")
    _git(seed, "config", "user.email", "t@example.invalid")
    _git(seed, "config", "user.name", "t")
    (seed / "app.txt").write_text("1\n")
    _git(seed, "add", ".")
    _git(seed, "commit", "-q", "-m", "one")
    _git(tmp_path, "clone", "-q", "--bare", str(seed), str(origin))
    _git(tmp_path, "clone", "-q", str(origin), str(work))
    (seed / "app.txt").write_text("2\n")
    _git(seed, "commit", "-q", "-am", "two")
    _git(seed, "push", "-q", str(origin), "main")
    monkeypatch.setattr(update, "repo_root", lambda: work)
    return work


def test_a_clean_checkout_on_main_pulls(checkout):
    assert update.source_blocker() is None
    pulled = update.pull_source()
    assert pulled.old != pulled.new and pulled.changed == ["app.txt"]
    assert (checkout / "app.txt").read_text() == "2\n"


def test_local_changes_or_another_branch_are_not_pulled_over(checkout):
    (checkout / "app.txt").write_text("mine\n")
    assert "local changes" in update.source_blocker()
    _git(checkout, "checkout", "-q", "--", "app.txt")
    _git(checkout, "checkout", "-q", "-b", "feat/x")
    assert "feat/x" in update.source_blocker()


def test_not_a_git_checkout(tmp_path, monkeypatch):
    monkeypatch.setattr(update, "repo_root", lambda: tmp_path)
    assert "without git" in update.source_blocker()


def _source_install(monkeypatch, supervised: bool):
    monkeypatch.setattr(update, "source_blocker", lambda: None)
    monkeypatch.setattr(app_update, "active_run", lambda: None)
    monkeypatch.setattr(update, "_get_json", lambda url: _release("99.0.0"))
    calls = []
    monkeypatch.setattr(update, "pull_source", lambda: calls.append("pull"))
    monkeypatch.setattr(update, "request_restart", lambda: calls.append("flag"))
    monkeypatch.setattr(update, "exit_soon", lambda: calls.append("exit"))
    monkeypatch.setattr(update, "download", lambda rel: pytest.fail("a checkout downloads nothing"))
    monkeypatch.setenv(update.SUPERVISED_ENV, "1" if supervised else "0")
    return _run(app_update.install(_REQ)), calls


def test_started_by_the_launcher_it_pulls_and_asks_for_a_restart(monkeypatch):
    out, calls = _source_install(monkeypatch, supervised=True)
    assert out.version == "99.0.0" and out.restart is True
    assert calls == ["pull", "flag", "exit"]


def test_started_by_hand_it_pulls_and_leaves_the_restart_to_the_operator(monkeypatch):
    out, calls = _source_install(monkeypatch, supervised=False)
    assert out.restart is False and calls == ["pull"]


def test_the_restart_flag_is_where_the_launcher_looks(tmp_path, monkeypatch):
    monkeypatch.setattr(update, "repo_root", lambda: tmp_path)
    update.request_restart()
    assert (tmp_path / ".restart-requested").is_file()
    launcher = (Path(__file__).resolve().parents[2] / "scripts" / "launch.ps1").read_text(encoding="utf-8")
    assert "'.restart-requested'" in launcher and "TESTCONSOLE_SUPERVISED = '1'" in launcher
