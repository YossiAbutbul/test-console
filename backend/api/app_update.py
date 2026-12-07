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


@router.get("/check", response_model=UpdateCheck)
async def check(request: Request, force: bool = False) -> UpdateCheck:
    current = request.app.version
    try:
        rel = await asyncio.to_thread(update.latest_release, force)
    except update.UpdateError as e:
        raise HTTPException(502, str(e)) from e
    blocker = update.install_blocker()
    if blocker is None and not rel.asset_url:
        blocker = f"Release {rel.version} has no installer attached. Download it from the release page."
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
            path = await asyncio.to_thread(update.download, rel)
            update.launch(path)
        except update.UpdateError as e:
            raise HTTPException(502, str(e)) from e
        except OSError as e:
            raise HTTPException(500, f"Could not start the installer: {e}") from e
    log.info("update to %s started; stopping so the installer can replace the app", rel.version)
    update.exit_soon()
    return UpdateStarted(version=rel.version)
