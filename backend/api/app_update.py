"""Settings' "Updates" row: is there a newer release, and install it.

Under /app-update rather than /update so it can never be mistaken for, or
proxied alongside, a route that updates a device or a report.
"""

from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import update
from .runs import active_run

log = logging.getLogger(__name__)

router = APIRouter(prefix="/app-update", tags=["app-update"])

_installing = asyncio.Lock()


class UpdateCheck(BaseModel):
    current: str
    latest: str
    newer: bool
    release_url: str
    notes: str
    published_at: str | None
    #: True when the button can install it here; otherwise `reason` says why.
    can_install: bool
    reason: str | None


class UpdateStarted(BaseModel):
    version: str
    #: The app is stopping to come back as `version`: the page waits for it
    #: and reloads. False when a source checkout was pulled but nothing can
    #: restart it (not started by the launcher): the operator restarts it.
    restart: bool = True


@router.get("/check", response_model=UpdateCheck)
async def check(request: Request, force: bool = False) -> UpdateCheck:
    current = request.app.version
    try:
        rel = await asyncio.to_thread(update.latest_release, force)
    except update.UpdateError as e:
        raise HTTPException(502, str(e)) from e
    blocker = update.install_blocker()
    # A source checkout pulls; it needs no file on the release.
    if blocker is None and update.paths.FROZEN and update.asset_for(rel) is None:
        blocker = update.missing_asset_reason(rel)
    return UpdateCheck(
        current=current,
        latest=rel.version,
        newer=update.is_newer(rel.version, current),
        release_url=rel.url,
        notes=rel.notes,
        published_at=rel.published_at,
        can_install=blocker is None,
        reason=blocker,
    )


@router.post("/install", response_model=UpdateStarted)
async def install(request: Request) -> UpdateStarted:
    blocker = update.install_blocker()
    if blocker:
        raise HTTPException(409, blocker)
    # The update closes the app, and closing it mid-run leaves the run's
    # hardware wherever the last point put it.
    run = active_run()
    if run:
        raise HTTPException(409, f"{run} is running. Stop it before updating.")
    if _installing.locked():
        raise HTTPException(409, "An update is already being installed.")
    async with _installing:
        try:
            rel = await asyncio.to_thread(update.latest_release, True)
            if not update.is_newer(rel.version, request.app.version):
                raise HTTPException(409, f"{request.app.version} is already the latest.")
            if not update.paths.FROZEN:
                await asyncio.to_thread(update.pull_source)
                if not update.supervised():
                    log.info("pulled %s; not started by the launcher, so left for a manual restart", rel.version)
                    return UpdateStarted(version=rel.version, restart=False)
                update.request_restart()
                log.info("pulled %s; restarting through the launcher", rel.version)
                update.exit_soon()
                return UpdateStarted(version=rel.version)
            path = await asyncio.to_thread(update.download, rel)
            update.launch(path)
        except update.UpdateError as e:
            raise HTTPException(502, str(e)) from e
        except OSError as e:
            raise HTTPException(500, f"Could not start the installer: {e}") from e
    log.info("update to %s started; stopping so the installer can replace the app", rel.version)
    update.exit_soon()
    return UpdateStarted(version=rel.version)
