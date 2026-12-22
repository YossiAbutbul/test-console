"""The trace a reading was taken from, kept beside it for product reports
(backend/reports/spectra.py).

Read right after a single sweep, before the analyzer is let run on, so it is
the very sweep the marker read. Extra to the reading and never a reason to
lose it: a trace that cannot be read is logged and left out.
"""

from __future__ import annotations

import logging
from typing import Any, Optional

log = logging.getLogger(__name__)

_DETECTOR = {"POS": "Peak", "RMS": "RMS", "APE": "Auto peak", "NEG": "Min peak", "SAMP": "Sample"}


def grab(an: Any, detector: str, span_hz: float, rbw_hz: float, vbw_hz: float) -> Optional[dict]:
    """`dbm`, `start_hz`, `stop_hz` and how it was captured, which decides what
    traces are averaged together."""
    try:
        values, start, stop = an.trace()
        if len(values) < 2 or start is None or stop is None or stop <= start:
            raise ValueError("no usable trace")
    except Exception as e:  # noqa: BLE001 -- see above
        log.warning("spectrum not kept for a reading: %s: %s", type(e).__name__, e)
        return None
    return {
        "dbm": [round(v, 2) for v in values], "start_hz": start, "stop_hz": stop,
        "capture": f"{_DETECTOR.get(detector, detector)} · single sweep, span {span_hz / 1000:g} kHz, "
                   f"RBW {rbw_hz / 1000:g} kHz, VBW {vbw_hz / 1000:g} kHz",
    }


def for_row(trace: Optional[dict], loss_db: float) -> Optional[dict]:
    """The trace as a result row holds it (frontend tests/engine/spectra.ts)."""
    return None if trace is None else {**trace, "loss_db": round(loss_db, 2)}
