"""The OBW point in hand, as the analyzer holds it right now.

The run's rows only carry a point once it is finished; the page also wants to
watch the max hold fill in during the hold. The step reads the trace every
`LIVE_EVERY_S` while it holds and publishes it, analysed, here; the page polls
GET /sequence/obw-live. One run at a time holds the rig, so one slot is enough.
"""

from __future__ import annotations

import threading
from typing import Any, Optional

#: How often the trace is read during the hold. A TRAC:DATA? on the FSC3
#: takes a fraction of this, and the max hold keeps building meanwhile.
LIVE_EVERY_S = 0.5

_lock = threading.Lock()
_slot: Optional[dict[str, Any]] = None
_seq = 0


def publish(uid: str, row: dict[str, Any], held_s: float, hold_s: float) -> None:
    global _slot, _seq
    with _lock:
        _seq += 1
        _slot = {"uid": uid, "seq": _seq, "held_s": held_s, "hold_s": hold_s, "row": row}


def clear() -> None:
    global _slot
    with _lock:
        _slot = None


def get() -> Optional[dict[str, Any]]:
    with _lock:
        return _slot
