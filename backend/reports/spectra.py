"""The spectra in a report, averaged over its units.

Each point measured with the spectrum analyzer carries the trace it was read
from (models.Spectrum): the max hold of an occupied bandwidth, the sweep of a
power reading, a frequency zoom's first stage. Power sensor points have none.
Here the traces of one
point -- same test, signal, capture settings, frequency grid and temperature
-- are laid over each other, one per unit, with their average.

Averaged in power (mW), then written back in dBm: averaging the dBm figures
themselves reads low as soon as the units differ. Verdicts stay per unit; the
average is judged by nothing. Drawn in the report's workbook by
spectrum_charts.py.
"""

from __future__ import annotations

import math
from typing import Optional

from pydantic import BaseModel, Field

from .models import Entry, Product, Spectrum
from .sheets import SHEET_NAMES, unit_label


class UnitSpectrum(BaseModel):
    """One unit's trace of the point, path loss added."""

    #: What to call it: the MAC, or which run it is when no MAC was given.
    label: str
    name: str = ""
    #: The run's number in the report, as its sheets count them.
    run: int
    dbm: list[float]
    peak_dbm: float
    percent: float
    obw_hz: Optional[float] = None
    power_dbm: Optional[float] = None
    verdict: Optional[str] = None


class Marker(BaseModel):
    """The tested frequency on the average trace, and the power measured."""

    freq_mhz: float
    #: Where it sits: the average trace's level there or, on a power reading,
    #: the power itself.
    dbm: float
    #: The units' measured power, averaged as the traces are.
    power_dbm: float
    text: str


class PointSpectra(BaseModel):
    test: str
    title: str
    point: str
    freq_mhz: float
    temperature: str
    capture: str
    start_hz: float
    stop_hz: float
    #: Whether any trace had path loss added to it.
    loss_added: bool
    mean_dbm: list[float]
    units: list[UnitSpectrum]
    #: None when the tested frequency is outside the sweep.
    marker: Optional[Marker] = None


class ReportSpectra(BaseModel):
    product: str
    #: Units in the whole report: "3 of 5" on a point is out of these.
    unit_count: int
    points: list[PointSpectra] = Field(default_factory=list)
    #: Tests with more points than the sheets are given graphs of
    #: (spectrum_charts.py charted), by title.
    not_in_sheets: list[str] = Field(default_factory=list)


def mean_dbm(traces: list[list[float]]) -> list[float]:
    """The power average of equally long traces, point by point."""
    n = len(traces)
    return [round(10 * math.log10(sum(10 ** (v / 10) for v in vs) / n), 2) for vs in zip(*traces)]


def _marker(freq_mhz: float, start_hz: float, stop_hz: float, mean: list[float], units: list[UnitSpectrum]) -> Optional[Marker]:
    at = (freq_mhz * 1e6 - start_hz) / (stop_hz - start_hz)
    if not 0 <= at <= 1:
        return None
    powers = [u.power_dbm for u in units if u.power_dbm is not None]
    obw = any(u.obw_hz is not None for u in units)
    if len(powers) == len(units):
        name = "channel power"
    else:
        # A power reading is the sweep's peak marker, so its trace has it. An
        # occupied bandwidth's peak is not its power, and is called what it is.
        powers = [u.peak_dbm for u in units]
        name = "peak" if obw else "power"
    [power] = mean_dbm([[v] for v in powers])
    # The carrier is a little off the nominal, and the trace has steps: the
    # level at the very bin can be under the reading it belongs to. A
    # bandwidth's marker stays on the trace: resource blocks can sit away
    # from the channel's centre, with nothing on it.
    level = mean[round(at * (len(mean) - 1))] if obw else power
    return Marker(freq_mhz=freq_mhz, dbm=level, power_dbm=power,
                  text=f"{freq_mhz:g} MHz · avg {name} {power:.2f} dBm")


def _temp_order(t: str) -> tuple[int, float]:
    try:
        return (0, float(t))
    except ValueError:
        return (1, 0.0)


def build_spectra(prod: Product) -> ReportSpectra:
    number = {e.id: i for i, e in enumerate(prod.entries, start=1)}
    tests = list(dict.fromkeys(e.test for e in prod.entries))
    #: Point -> unit -> its trace. A unit measured again replaces itself, so
    #: it is counted once, by its latest reading (entries can be reordered;
    #: `added_at` cannot).
    groups: dict[tuple, dict[str, tuple[Entry, Spectrum]]] = {}
    for e in sorted(prod.entries, key=lambda e: e.added_at):
        # Without a MAC, runs cannot be told to be one unit: each stands alone.
        unit = e.dut.mac or f"run:{e.id}"
        for s in e.spectra:
            # The grid as the analyzer reported it, to the Hz: values are
            # averaged by position, so the positions must be one frequency.
            key = (e.test, s.freq_mhz, s.point, _temp_order(e.temperature), e.temperature, s.capture,
                   round(s.start_hz), round(s.stop_hz), len(s.dbm))
            groups.setdefault(key, {})[unit] = (e, s)

    points = []
    for key in sorted(groups, key=lambda k: (tests.index(k[0]), *k[1:])):
        units = []
        members = sorted(groups[key].values(), key=lambda m: number[m[0].id])
        for e, s in members:
            dbm = [round(v + s.loss_db, 2) for v in s.dbm]
            units.append(UnitSpectrum(
                label=e.dut.mac or f"Run {number[e.id]}, no MAC", name=unit_label(e), run=number[e.id],
                dbm=dbm, peak_dbm=max(dbm), percent=s.percent, obw_hz=s.obw_hz, power_dbm=s.power_dbm, verdict=s.verdict,
            ))
        first = members[0][1]
        mean = mean_dbm([u.dbm for u in units])
        points.append(PointSpectra(
            test=key[0], title=SHEET_NAMES.get(key[0]) or members[0][0].title, point=first.point,
            freq_mhz=first.freq_mhz, temperature=key[4], capture=first.capture,
            start_hz=first.start_hz, stop_hz=first.stop_hz, loss_added=any(s.loss_db for _, s in members),
            mean_dbm=mean, units=units,
            marker=_marker(first.freq_mhz, first.start_hz, first.stop_hz, mean, units),
        ))
    return ReportSpectra(
        product=prod.name, unit_count=len({e.dut.mac for e in prod.entries if e.dut.mac}), points=points,
    )

