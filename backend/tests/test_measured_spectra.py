"""The analyzer's sweep kept beside each reading, for product reports: from
every test the analyzer measures, never from the power sensor, and never at
the reading's expense."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any, Optional

import pytest

from backend.api import freq_accuracy as fa
from backend.api import instruments as inst
from backend.api.instruments._state import state
from backend.reports import atp, spectrum_charts
from backend.reports.spectra import PointSpectra, ReportSpectra, UnitSpectrum
from backend.sequence.models import SequenceIn
from backend.sequence.rig import Reading
from backend.sequence.runner import SequenceRunner
from backend.tests import test_freq_accuracy as zoom
from backend.tests.test_sequence_runner import (
    FakeClock, FakeRig, ble_cw, freq_step, lora_cw, run, sync,
)
from backend.tests.test_spectrum_power_meter import FakeAnalyzer

TRACE = {"dbm": [-80.0, 14.0, -80.0], "start_hz": 1.0, "stop_hz": 3.0, "capture": "Peak"}


class Tracing(FakeAnalyzer):
    fail = False

    def trace(self):
        self.calls.append(("trace data",))
        if self.fail:
            raise TimeoutError("no answer")
        return [-80.123, -3.25, -80.0], 914.5e6, 915.5e6


@pytest.fixture
def analyzer():
    prev = (state.power_sensor, state.dc_analyzer, state.spectrum)
    an = Tracing(level="-3.25")

    class Sensor:
        def read_power(self, unit): return 5.0
    state.power_sensor, state.dc_analyzer, state.spectrum = Sensor(), None, an
    state.spectrum_applied = None
    yield an
    state.power_sensor, state.dc_analyzer, state.spectrum = prev
    state.spectrum_applied = None


def measure(**kw):
    return asyncio.run(inst.measure(freq_hz=915_000_000, current=False, **kw))


def test_the_sweep_just_read_is_handed_back_before_the_analyzer_runs_on(analyzer):
    r = measure(source="spectrum", trace=True)
    assert r.power_dbm == pytest.approx(-3.25) and r.error is None
    assert r.trace == {
        "dbm": [-80.12, -3.25, -80.0], "start_hz": 914.5e6, "stop_hz": 915.5e6,
        "capture": "Peak · single sweep, span 1000 kHz, RBW 100 kHz, VBW 300 kHz",
    }
    c = analyzer.calls
    assert c.index(("sweep",)) < c.index(("trace data",)) < c.index(("cont", True))


def test_only_the_analyzer_and_only_when_asked(analyzer):
    assert measure(trace=True).trace is None            # the sensor
    assert measure(source="spectrum").trace is None     # a manual read
    assert ("trace data",) not in analyzer.calls


def test_a_trace_that_cannot_be_read_does_not_cost_the_reading(analyzer):
    analyzer.fail = True
    r = measure(source="spectrum", trace=True)
    assert r.power_dbm == pytest.approx(-3.25) and r.error is None and r.trace is None


@dataclass
class TracingRig(FakeRig):
    kept: Optional[dict] = None
    trace_ms: float = 0
    clock: Any = None

    async def measure(self, freq_hz, power, expected_dbm, current=True):
        r = await super().measure(freq_hz, power, expected_dbm, current)
        if self.clock:
            await self.clock.sleep(self.trace_ms / 1000)
        return Reading(r.power_dbm, r.current_a, r.voltage_v, r.error, trace=self.kept, trace_ms=self.trace_ms)

    async def zoom_measure(self, n, center_hz, stage):
        return {**await super().zoom_measure(n, center_hz, stage), "trace": self.kept if n == 1 else None}


@sync
async def test_a_row_keeps_its_spectrum_with_the_path_loss():
    step = lora_cw("a", [(915.0, 14, 0, None)])
    r = await run({"steps": [step], "bench": "main"}, TracingRig(kept=TRACE))
    [row] = r.rows("a")
    assert row["spectrum"] == {**TRACE, "loss_db": round(row["measured_dbm"] - row["measured_dbm_raw"], 2)}


@sync
async def test_a_row_without_one_says_nothing_and_a_refused_command_keeps_none():
    step = lora_cw("a", [(915.0, 14, 0, None)])
    r = await run({"steps": [step], "bench": "main"}, TracingRig())
    assert "spectrum" not in r.rows("a")[0]
    r = await run({"steps": [step], "bench": "main"}, TracingRig(kept=TRACE, tx_ok=False))
    assert "spectrum" not in r.rows("a")[0]


@sync
async def test_reading_the_trace_does_not_make_a_ble_reading_late():
    """The sweep is over before its trace is read out, so the tone may end
    meanwhile."""
    clock = FakeClock()
    rig = TracingRig(kept=TRACE, trace_ms=60_000, clock=clock)
    r = SequenceRunner()
    await r.start(SequenceIn(steps=[ble_cw("b", [(0, 6, None, None)], tone_s=3)], bench="ble"), rig, clock=clock)
    while r.running():
        await asyncio.sleep(0)
    [row] = r.rows("b")
    assert row["ok"], row["error"]
    assert row["spectrum"]["dbm"] == TRACE["dbm"]


@sync
async def test_a_frequency_step_keeps_the_first_stage():
    step = freq_step("f", "freq-accuracy", [dict(freq_mhz=902.3, power_dbm=14, pa_mode=2, limit_ppm=None)])
    r = await run({"steps": [step], "bench": "main"}, TracingRig(kept=TRACE))
    assert r.rows("f")[0]["spectrum"] == {**TRACE, "loss_db": 0}


def test_the_frequency_page_gets_the_first_stage_apart_from_its_status(monkeypatch):
    class An(zoom.FakeAnalyzer):
        def trace(self):
            return [-80.0, -12.5, -80.0], self.center - self.span / 2, self.center + self.span / 2

    out = zoom._run(monkeypatch, An(), zoom.FakeDevice())
    assert "spectrum" not in out.model_dump()["points"][0]
    monkeypatch.setattr(fa._run, "status", out)
    [s] = asyncio.run(fa.spectra())
    # Centred on the nominal: the same frequencies for every unit.
    assert (s["start_hz"], s["stop_hz"]) == (zoom.NOMINAL - 500_000, zoom.NOMINAL + 500_000)


def _points(test: str, n: int) -> list[PointSpectra]:
    u = UnitSpectrum(label="AA", name="", run=1, dbm=[1.0, 2.0], peak_dbm=2.0, percent=99)
    return [PointSpectra(test=test, title=test, point=str(i), freq_mhz=915, temperature="25", capture="c",
                         start_hz=1, stop_hz=2, loss_added=False, mean_dbm=[1.0, 2.0], units=[u]) for i in range(n)]


def test_a_test_with_hundreds_of_points_gets_no_graphs_in_the_sheets_and_is_named():
    rs = ReportSpectra(product="p", unit_count=1,
                       points=_points("lora-load-pull", spectrum_charts.MAX_CHARTS + 1) + _points("tx-cw-automation", 2))
    got = spectrum_charts.charted(rs)
    assert [p.test for p in got.points] == ["tx-cw-automation"] * 2
    assert got.not_in_sheets == ["lora-load-pull"]


def test_every_power_test_has_a_template_sheet_for_its_graphs():
    from backend.reports.sheets import SHEET_NAMES
    assert {t for t in (*SHEET_NAMES, "power-sweep") if t not in atp.TARGETS and t not in atp.SPECTRA_ONLY} == set()
