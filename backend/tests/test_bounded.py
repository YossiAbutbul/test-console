"""wait_abandoning: gives up on time even when what it waits on ignores the
cancel -- the WinRT GATT call on a dropped link that made BLE tone readings
land after the tone (see protocol/bounded.py)."""

from __future__ import annotations

import asyncio
import time

import pytest

from backend.device import Device
from backend.protocol.bounded import wait_abandoning


async def _stubborn(seconds: float) -> str:
    """Shrugs off cancellation until `seconds` have passed, as the GATT op does."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        try:
            await asyncio.sleep(end - time.monotonic())
        except asyncio.CancelledError:
            continue
    return "late"


def test_returns_the_result_in_time() -> None:
    async def quick() -> int:
        return 7
    assert asyncio.run(wait_abandoning(quick(), 1.0)) == 7


def test_gives_up_on_a_stubborn_operation_at_the_deadline() -> None:
    async def go() -> float:
        t0 = time.monotonic()
        with pytest.raises(TimeoutError):
            await wait_abandoning(_stubborn(1.5), 0.1)
        took = time.monotonic() - t0
        await asyncio.sleep(1.6)  # let the abandoned task finish before the loop closes
        return took
    assert asyncio.run(go()) < 0.5


def test_wait_for_would_have_waited_it_out() -> None:
    # The reason this exists: wait_for on 3.11+ waits the cancel out.
    async def go() -> float:
        t0 = time.monotonic()
        try:
            await asyncio.wait_for(_stubborn(0.6), 0.1)
        except TimeoutError:
            pass
        return time.monotonic() - t0
    assert asyncio.run(go()) >= 0.5


class _HangingTransport:
    async def send(self, frame_bytes: bytes, timeout: float = 5.0):
        # A send whose own timeout is stuck behind a cancel that is ignored.
        await _stubborn(1.5)
        raise TimeoutError("no reply")


def test_tone_start_returns_at_its_timeout_on_a_hanging_link() -> None:
    async def go():
        dev = Device(_HangingTransport())  # type: ignore[arg-type]
        t0 = time.monotonic()
        out = await dev.ble_tone_start(channel=22, duration_s=10, timeout=0.2)
        took = time.monotonic() - t0
        await asyncio.sleep(1.6)
        return out, took
    out, took = asyncio.run(go())
    assert not out.acknowledged and "TimeoutError" in (out.error or "")
    assert took < 0.7
