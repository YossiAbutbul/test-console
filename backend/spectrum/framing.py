"""Centre, span, RBW and VBW set together, in an order the FSC3 accepts.

The FSC3 refuses a span its current RBW cannot cover: asked for 1 MHz while
a Frequency Accuracy zoom's last stage had left a 10 Hz RBW, it answered
'-222,"Data out of range;Span[0] out of range."'. Every setup sent the span
first, so whichever measurement followed a narrow zoom -- the next point's
stage 1, an Occupied BW step, a power read on the analyzer -- could fail
there, and the one after it passed because the failed setup had already put
its own RBW in.

Span first is still right when narrowing (a wide RBW over a narrow span is
the other refusal), so the order is kept and a refused span is sent again
once this setup's bandwidths are in. Works with any analyzer exposing
set_frequency / set_rbw / set_vbw returning the list of refusals.
"""
from __future__ import annotations

from typing import Any, Optional


def frame(an: Any, center_hz: Optional[float], span_hz: float, rbw_hz: float, vbw_hz: float) -> list[str]:
    """Set the four, retrying the span after the bandwidths when refused.
    Returns what the analyzer still refused."""
    span = an.set_frequency(center_hz=center_hz, span_hz=span_hz)
    bandwidths = an.set_rbw(rbw_hz) + an.set_vbw(vbw_hz)
    if span:
        span = an.set_frequency(center_hz=center_hz, span_hz=span_hz)
        # The bandwidths again, in case the old narrow span refused them.
        if not span and bandwidths:
            bandwidths = an.set_rbw(rbw_hz) + an.set_vbw(vbw_hz)
    return span + bandwidths
