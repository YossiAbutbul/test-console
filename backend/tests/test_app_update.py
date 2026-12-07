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


def test_check_reports_newer_but_source_checkout_cannot_install(monkeypatch):
    monkeypatch.setattr(update, "_get_json", lambda url: _release("99.0.0"))
    body = _run(app_update.check(_REQ))
    assert body.current == APP_VERSION and body.latest == "99.0.0"
    assert body.newer is True
    # The tests run from the repo, not a frozen install.
    assert body.can_install is False and "git" in body.reason


def test_check_says_when_the_release_has_no_installer(monkeypatch):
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


def test_install_refused_from_source():
    with pytest.raises(HTTPException) as e:
        _run(app_update.install(_REQ))
    assert e.value.status_code == 409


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
    assert "not installed" in update.install_blocker()
    (tmp_path / "unins000.exe").write_bytes(b"")
    assert update.install_blocker() is None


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
