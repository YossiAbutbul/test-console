"""Occupied bandwidth from a spectrum trace. Pure: no I/O, no instrument.

Two readings, because limits are written against both:

  * the x % power bandwidth (99 % by default; FCC 2.1049, ETSI EN 300 220):
    the band holding x % of the power, with (100 - x) / 2 % left on either
    side of it;
  * the x dB bandwidth (FCC 15.247: 20 dB for a hopping channel, 6 dB for
    digital modulation): from the lowest to the highest frequency at which
    the trace is no more than x dB below its peak.

Why it is done here rather than read from the analyzer's own OBW function:
the FSC3 has none on its verified command list, the FSV's differs from it, and
the trace is the evidence the page shows anyway -- one calculation, judged on
what the operator sees.

How the trace is treated:

  * Each of the N points stands for a bin of width df = span / (N - 1)
    centred on it. Within a bin the power is taken as spread evenly, so an edge
    that falls inside one is placed by linear interpolation across the bin.
    That is what keeps the result from moving with the point count: a coarse
    trace puts the edge a fraction of a bin in, not on the nearest point.
  * A point is power within one RBW. The power in its bin is that scaled by
    df / ENBW, so the integrated channel power is the same whatever the point
    count or the RBW. (The percentage bandwidth does not need it -- the factor
    cancels in the ratio -- but the channel power does.)
  * The noise across the span is integrated with the signal, as the standards
    have it. When it is a large enough share of the total to move the edges,
    the result says so rather than quietly subtracting it.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Optional, Sequence

#: Equivalent noise bandwidth of a Gaussian RBW filter over its 3 dB width.
GAUSSIAN_ENBW = 1.0645

#: An RBW wider than this share of the OBW widens the reading by more than
#: the standards allow for (ANSI C63.10 and EN 300 220 ask for 1-5 %).
RBW_MAX_FRACTION = 0.05

#: A band edge nearer the span's edge than this share of the span is likely
#: cut off by it: the span should be 2-3 times the OBW, which leaves a third.
SPAN_EDGE_FRACTION = 0.05

#: The noise floor is the median of this lowest share of the trace.
NOISE_FLOOR_FRACTION = 0.10

#: Noise may be at most this share of the power left outside the band
#: (1 % for a 99 % OBW) before the edges it moves are worth a warning.
NOISE_SHARE_OF_TAIL = 0.10


class ObwError(ValueError):
    """The trace cannot be measured at all."""


@dataclass
class ObwResult:
    #: x % power bandwidth and its edges, Hz.
    percent: float
    obw_hz: float
    low_hz: float
    high_hz: float
    #: Midway between the two edges.
    center_hz: float
    #: x dB bandwidth and its edges, Hz; None when an edge is outside the span.
    x_db: float
    xdb_hz: Optional[float]
    xdb_low_hz: Optional[float]
    xdb_high_hz: Optional[float]
    peak_dbm: float
    peak_hz: float
    #: Integrated over the span, at the analyzer input; None without an RBW.
    channel_power_dbm: Optional[float]
    noise_floor_dbm: float
    bin_hz: float
    warnings: list[str] = field(default_factory=list)


def _khz(hz: float) -> str:
    return f"{hz / 1000:.1f} kHz"


def _edge(cum: list[float], p: list[float], target: float, e0: float, df: float) -> float:
    """The frequency where the cumulative power reaches `target`, inside the
    bin that crosses it. `cum[k]` is the power below edge k."""
    n = len(p)
    for k in range(n):
        if cum[k + 1] >= target:
            frac = 0.0 if p[k] <= 0 else (target - cum[k]) / p[k]
            return e0 + (k + min(1.0, max(0.0, frac))) * df
    return e0 + n * df


def _xdb_edges(v: Sequence[float], f0: float, df: float, thr: float) -> tuple[Optional[float], Optional[float]]:
    """The outermost crossings of `thr`, each interpolated in dB between the
    last point below it and the first at or above it. Outermost rather than
    the first crossing out from the peak: a max-held top ripples, and a dip in
    it is not the edge of the signal (ANSI C63.10 6.9.2)."""
    above = [i for i, x in enumerate(v) if x >= thr]
    lo_i, hi_i = above[0], above[-1]
    lo = hi = None
    if lo_i > 0:
        a, b = v[lo_i - 1], v[lo_i]
        lo = f0 + (lo_i - 1 + (thr - a) / (b - a)) * df
    if hi_i < len(v) - 1:
        a, b = v[hi_i], v[hi_i + 1]
        hi = f0 + (hi_i + (a - thr) / (a - b)) * df
    return lo, hi


def compute_obw(
    values_dbm: Sequence[float],
    start_hz: float,
    stop_hz: float,
    *,
    percent: float = 99.0,
    x_db: float = 20.0,
    rbw_hz: Optional[float] = None,
) -> ObwResult:
    """The x % power bandwidth and the x dB bandwidth of one trace."""
    v = [float(x) for x in values_dbm]
    n = len(v)
    if n < 3:
        raise ObwError(f"a trace of {n} points cannot be measured")
    if not all(math.isfinite(x) for x in v):
        raise ObwError("the trace holds unreadable points")
    if not (math.isfinite(start_hz) and math.isfinite(stop_hz)) or stop_hz <= start_hz:
        raise ObwError("the trace has no frequency span (zero span?)")
    if not 0 < percent < 100:
        raise ObwError(f"OBW percentage {percent} is not between 0 and 100")
    if not x_db > 0:
        raise ObwError(f"x dB must be positive, not {x_db}")

    df = (stop_hz - start_hz) / (n - 1)
    lin = [10 ** (x / 10) for x in v]
    total_lin = sum(lin)
    # Relative bin powers; the df / ENBW factor is constant and cancels here.
    cum = [0.0]
    for x in lin:
        cum.append(cum[-1] + x)
    tail = (100 - percent) / 200
    e0 = start_hz - df / 2
    low = _edge(cum, lin, tail * total_lin, e0, df)
    high = _edge(cum, lin, (1 - tail) * total_lin, e0, df)
    obw = high - low

    ip = max(range(n), key=lambda i: v[i])
    peak = v[ip]
    xlo, xhi = _xdb_edges(v, start_hz, df, peak - x_db)

    k = max(1, round(n * NOISE_FLOOR_FRACTION))
    floor = sorted(v)[:k][k // 2]

    channel = None
    if rbw_hz is not None and rbw_hz > 0:
        channel = 10 * math.log10(total_lin * df / (GAUSSIAN_ENBW * rbw_hz))

    warnings: list[str] = []
    noise_share = 10 ** (floor / 10) * n / total_lin
    if noise_share > NOISE_SHARE_OF_TAIL * (100 - percent) / 100:
        warnings.append(
            f"the noise floor is only {peak - floor:.0f} dB under the peak: its power across the span "
            f"widens the {percent:g} % bandwidth. Lower the reference level or narrow the span.")
    edge = max(df, SPAN_EDGE_FRACTION * (stop_hz - start_hz))
    if low - start_hz < edge or stop_hz - high < edge:
        warnings.append(f"the {percent:g} % band reaches the edge of the span; widen the span.")
    if rbw_hz is not None and obw > 0 and rbw_hz > RBW_MAX_FRACTION * obw:
        warnings.append(
            f"RBW {_khz(rbw_hz)} is {100 * rbw_hz / obw:.0f} % of the occupied bandwidth (at most "
            f"{100 * RBW_MAX_FRACTION:.0f} %): the filter widens the reading.")
    if xlo is None or xhi is None:
        warnings.append(f"the trace does not fall {x_db:g} dB below its peak inside the span; widen it.")

    return ObwResult(
        percent=percent, obw_hz=obw, low_hz=low, high_hz=high, center_hz=(low + high) / 2,
        x_db=x_db, xdb_hz=None if xlo is None or xhi is None else xhi - xlo, xdb_low_hz=xlo, xdb_high_hz=xhi,
        peak_dbm=peak, peak_hz=start_hz + ip * df, channel_power_dbm=channel,
        noise_floor_dbm=floor, bin_hz=df, warnings=warnings,
    )
