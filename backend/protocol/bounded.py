"""A wait that gives up on time, even when what it waits on will not.

`asyncio.wait_for` (Python 3.11) cancels on timeout and then *waits for the
cancellation to finish*. A WinRT GATT operation on a link the peer has just
dropped does not finish on cancel: it sits until Windows gives up on the link
(the supervision timeout), and `wait_for` sits with it. That turned a BLE
tone's 3 s send timeout and 5 s release into ~17 s, so a 10 s tone was over
before its reading started -- every point read the DUT back to advertising
(-2 dBm, 1 mA) and was refused as late.

`wait_abandoning` cancels and walks away. Only for operations whose outcome
no longer matters once the deadline passes -- a write to a DUT leaving the
link, the teardown of a session being discarded.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Awaitable, TypeVar

log = logging.getLogger(__name__)

T = TypeVar("T")


def _drain(task: "asyncio.Task[object]") -> None:
    # Retrieve the abandoned task's outcome, so a late failure is a debug
    # line rather than "Task exception was never retrieved".
    if task.cancelled():
        return
    e = task.exception()
    if e is not None:
        log.debug("abandoned operation ended with %s: %s", type(e).__name__, e)


async def wait_abandoning(aw: Awaitable[T], timeout: float) -> T:
    """`aw`'s result, or TimeoutError after `timeout` s -- without waiting
    for a cancelled `aw` to wind down."""
    task = asyncio.ensure_future(aw)
    try:
        done, _ = await asyncio.wait({task}, timeout=timeout)
    except asyncio.CancelledError:
        # Our caller was stopped: `asyncio.wait` leaves the task running.
        task.cancel()
        task.add_done_callback(_drain)
        raise
    if task in done:
        return task.result()
    task.cancel()
    task.add_done_callback(_drain)
    raise TimeoutError(f"gave up after {timeout:g} s")
