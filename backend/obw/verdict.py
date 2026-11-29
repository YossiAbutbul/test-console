"""Judging an OBW result against the limits a point carries.

The page resolves a standard (FCC 15.247, ETSI EN 300 220, custom) into
plain limits per point (frontend/src/tests/loraObw/limits.ts), so this knows
no standard: every limit that is set must hold, and a point with none is not
judged.
"""

from __future__ import annotations

from typing import Any, Literal, Optional

from .calc import ObwResult

Verdict = Literal["pass", "fail"]


class Unmeasured(ValueError):
    """A limit is set on a width the trace could not give."""


def _khz(hz: float) -> str:
    return f"{hz / 1000:.1f} kHz"


def judge(r: ObwResult, p: Any) -> tuple[Optional[Verdict], list[str]]:
    """(verdict, why each failed check failed). None when nothing is judged.

    Raises Unmeasured when a limit is set on the x dB width and the trace
    never fell that far inside the span: neither pass nor fail is honest
    there, and the point is reported as an error for the operator to widen
    the span.
    """
    checked = False
    fails: list[str] = []
    pct = f"{r.percent:g} %"

    if p.obw_min_hz is not None or p.obw_max_hz is not None:
        checked = True
        if p.obw_min_hz is not None and r.obw_hz < p.obw_min_hz:
            fails.append(f"{pct} OBW {_khz(r.obw_hz)} < {_khz(p.obw_min_hz)}")
        if p.obw_max_hz is not None and r.obw_hz > p.obw_max_hz:
            fails.append(f"{pct} OBW {_khz(r.obw_hz)} > {_khz(p.obw_max_hz)}")

    if p.xdb_min_hz is not None or p.xdb_max_hz is not None:
        if r.xdb_hz is None:
            raise Unmeasured(f"the {r.x_db:g} dB bandwidth is wider than the span; widen it to judge it")
        checked = True
        what = f"{r.x_db:g} dB BW {_khz(r.xdb_hz)}"
        if p.xdb_min_hz is not None and r.xdb_hz < p.xdb_min_hz:
            fails.append(f"{what} < {_khz(p.xdb_min_hz)}")
        if p.xdb_max_hz is not None and r.xdb_hz > p.xdb_max_hz:
            fails.append(f"{what} > {_khz(p.xdb_max_hz)}")

    if p.edge_lo_mhz is not None:
        checked = True
        if r.low_hz < p.edge_lo_mhz * 1e6:
            fails.append(f"{pct} low edge {r.low_hz / 1e6:.4f} MHz below {p.edge_lo_mhz:g} MHz")
    if p.edge_hi_mhz is not None:
        checked = True
        if r.high_hz > p.edge_hi_mhz * 1e6:
            fails.append(f"{pct} high edge {r.high_hz / 1e6:.4f} MHz above {p.edge_hi_mhz:g} MHz")

    if not checked:
        return None, []
    return ("fail" if fails else "pass"), fails
