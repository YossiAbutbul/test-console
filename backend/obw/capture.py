"""Capturing a modulated signal's spectrum for the OBW calculation.

Synchronous and given the analyzer, as freqacc/zoom.py: the live rig runs each
call on the spectrum bus (api/sequence.py LiveRig.obw_*), the tests use a fake.
Only the driver's own setters and verified queries (spectrum/fsc3.py) are used.

Per point, the DUT keyed in between:

    prepare (before keying) -> key -> settle -> clear the hold
    -> hold for `hold_s` while the analyzer sweeps freely -> read the trace

Peak detector and max hold, as ANSI C63.10 6.9 asks for both the 99 % and the
x dB bandwidth. The ETSI EN 300 220-1 method (Table 12) asks for the RMS
detector instead; the step's `detector` carries which. A LoRa chirp sweeps across its band, so a single sweep of a
swept analyzer catches only part of it; holding the maximum over many sweeps
fills the band in. The hold runs free-running rather than as single sweeps,
because a single INIT:IMM restarts a held trace on some R&S firmware -- free
running, a max hold only ever rises.
"""

from __future__ import annotations
from ..spectrum.framing import frame

from dataclasses import dataclass
from typing import Any, Optional

from ..spectrum.config import DETECTORS


class CaptureError(RuntimeError):
    """The analyzer refused a setting or handed back no trace."""


@dataclass
class Capture:
    values_dbm: list[float]
    start_hz: float
    stop_hz: float
    #: The RBW the analyzer actually used, which may be rounded to its steps.
    rbw_hz: Optional[float]


def _check(problems: list[str], what: str) -> None:
    if problems:
        raise CaptureError(f"spectrum analyzer refused {what}: " + "; ".join(problems))


def prepare(an: Any, center_hz: float, span_hz: float, rbw_hz: float, vbw_hz: float,
            ref_level_dbm: float, detector: str = "POS") -> None:
    """Everything for one point. Sent before the DUT is keyed: nothing here
    needs the signal, and it keeps the settings changes off the air time."""
    if detector.upper() not in DETECTORS:
        raise CaptureError(f"detector {detector} is not available on this analyzer")
    # A refusal is read from the error queue, oldest first: errors left there
    # by anything before (the Spectrum page, a desynced session) would be
    # blamed on these commands. Measured: three stale -410s failed a setup.
    an.clear_errors()
    problems = an.set_ref_offset(0)          # levels at the analyzer; path loss is added in software
    problems += an.set_attenuation(auto=True)
    problems += an.set_ref_level(ref_level_dbm)
    # Span with RBW and VBW through frame(): after a Frequency Accuracy
    # step's narrow RBW the span alone was refused (spectrum/framing.py).
    problems += frame(an, center_hz, span_hz, rbw_hz, vbw_hz)
    # Follows span and RBW: a fixed time left from elsewhere could be too fast
    # for a narrow RBW and flatten the trace.
    problems += an.set_sweep_time(auto=True)
    problems += an.set_detector(detector)
    problems += an.set_trace_mode("MAXH")
    problems += an.set_continuous(True)
    _check(problems, "the OBW setup")
    an.state["trace_mode"] = "MAXH"          # what restart_trace returns to


def clear(an: Any) -> None:
    """Empty the hold, once the signal is up: whatever the analyzer held from
    before the DUT keyed is not this point's spectrum."""
    _check(an.restart_trace(), "clearing the max hold")


def read(an: Any) -> Capture:
    values, start, stop = an.trace()
    if not values:
        raise CaptureError("the analyzer returned an empty trace")
    if start is None or stop is None:
        raise CaptureError("the analyzer did not report the trace's frequency span")
    try:
        rbw: Optional[float] = float(an.q("BAND:RES?"))
    except (TypeError, ValueError):
        rbw = None
    return Capture(values_dbm=values, start_hz=start, stop_hz=stop, rbw_hz=rbw)


def release(an: Any) -> None:
    """Clear write and free-running again: a power read or the Spectrum page
    must not land on a held trace. Then re-read, so the Spectrum page shows
    what the test left."""
    an.set_trace_mode("WRIT")
    an.set_continuous(True)
    an.read_state()
