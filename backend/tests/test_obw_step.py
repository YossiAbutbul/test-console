"""The LoRa OBW step against a fake rig, and the capture against a fake analyzer.

What matters on the rig: the analyzer is set up before the DUT keys, the DUT
keys LoRa modulation (modem 1) with the page's own command, and it is keyed
down after every point whatever happened.
"""
from __future__ import annotations

import math
from typing import Any

import pytest

from backend.obw import capture
from backend.obw.capture import Capture, CaptureError
from backend.sweep.models import RunState
from backend.tests.test_sequence_runner import IDLE_LORA, FakeRig, _body, run, sync

CENTER = 915e6


def lora_trace(width_hz: float = 125e3, span_hz: float = 375e3, n: int = 631, top_dbm: float = -10.0,
               floor_dbm: float = -90.0) -> Capture:
    """A flat-topped LoRa-like spectrum with Gaussian skirts, as max hold draws it."""
    start = CENTER - span_hz / 2
    df = span_hz / (n - 1)
    s = 4e3
    vals = []
    for i in range(n):
        f = start + i * df - CENTER
        d = 0.5 * (math.erf((f + width_hz / 2) / (math.sqrt(2) * s)) - math.erf((f - width_hz / 2) / (math.sqrt(2) * s)))
        vals.append(10 * math.log10(d * 10 ** (top_dbm / 10) + 10 ** (floor_dbm / 10)))
    return Capture(values_dbm=vals, start_hz=start, stop_hz=start + span_hz, rbw_hz=3000.0)


def point(**kw: Any) -> dict:
    return {"freq_mhz": 915, "power_dbm": 14, "bandwidth": 0, "datarate": 7,
            "span_hz": 375_000, "rbw_hz": 3_000, "vbw_hz": 10_000, **kw}


def step(points: list[dict], **kw: Any) -> dict:
    return {"uid": "o", "test": "lora-obw", "setup": "main", "label": "LoRa Occupied BW", "settle_ms": 400,
            "points": points, "obw": {"hold_s": 2.0, "detector": "POS"}, **kw}


@sync
async def test_sets_up_the_analyzer_then_keys_lora_holds_reads_and_keys_down():
    rig = FakeRig(obw_trace=lora_trace())
    r = await run({"steps": [step([point(), point(freq_mhz=902.3, datarate=12)])], "bench": "main"}, rig)
    assert rig.trace == [
        "obw begin",
        "obw prepare center=915000000 span=375000 rbw=3000 vbw=10000 ref=19 det=POS",
        "/device/lora-modulated " + _body(timeout=5, bandwidth=0, freq_hz=915_000_000, power_dbm=14, modem=1,
                                          datarate=7),
        "obw clear",
        # Every 0.5 s through the 2 s hold, the last one the result.
        "obw read", "obw read", "obw read", "obw read",
        IDLE_LORA,
        "obw prepare center=902300000 span=375000 rbw=3000 vbw=10000 ref=19 det=POS",
        "/device/lora-modulated " + _body(timeout=5, bandwidth=0, freq_hz=902_300_000, power_dbm=14, modem=1,
                                          datarate=12),
        "obw clear",
        "obw read", "obw read", "obw read", "obw read",
        IDLE_LORA,
        IDLE_LORA,
        "obw end",
        IDLE_LORA,  # the run's end leaves the rig idle
    ]
    row = r.rows("o")[0]
    # The flat 125 kHz plus its skirts.
    assert 0.99 * 125e3 < row["obw_hz"] < 135e3
    assert row["center_offset_hz"] == pytest.approx(0, abs=500)
    assert row["xdb_hz"] is not None and row["xdb_hz"] > 125e3
    assert row["peak_dbm"] == pytest.approx(-10, abs=0.5)
    assert len(row["trace_dbm"]) == 631
    assert row["verdict"] is None          # no limits: reported, not judged
    assert row["error"] is None and row["ok"] is True
    assert r.status().state == RunState.DONE


@sync
async def test_ref_level_follows_the_power_after_the_path_loss():
    rig = FakeRig(obw_trace=lora_trace())
    await run({"steps": [step([point()])], "bench": "main",
               "path_loss": {"default_db": 0, "points": [{"freq_mhz": 915, "db": 30}]}}, rig)
    # 14 dBm - 30 dB arrives at -16 dBm; 5 dB headroom.
    assert "ref=-11" in rig.trace[1]


@pytest.mark.parametrize("limits,verdict,note", [
    ({"xdb_max_hz": 500e3}, "pass", ""),
    ({"xdb_max_hz": 100e3}, "fail", "20 dB BW"),
    ({"xdb_min_hz": 500e3, "x_db": 6}, "fail", "6 dB BW"),
    ({"obw_max_hz": 140e3}, "pass", ""),
    ({"obw_max_hz": 100e3}, "fail", "99 % OBW"),
    ({"edge_lo_mhz": 914.9, "edge_hi_mhz": 915.1}, "pass", ""),
    ({"edge_lo_mhz": 914.95, "edge_hi_mhz": 915.1}, "fail", "low edge"),
    ({"edge_lo_mhz": 914.9, "edge_hi_mhz": 915.05}, "fail", "high edge"),
])
@sync
async def test_judges_each_kind_of_limit(limits, verdict, note):
    rig = FakeRig(obw_trace=lora_trace())
    r = await run({"steps": [step([point(**limits)])], "bench": "main"}, rig)
    row = r.rows("o")[0]
    assert row["verdict"] == verdict
    assert note in row["note"]


@sync
async def test_an_x_db_limit_on_a_width_wider_than_the_span_is_an_error():
    rig = FakeRig(obw_trace=lora_trace(width_hz=360e3))
    r = await run({"steps": [step([point(xdb_max_hz=500e3)])], "bench": "main"}, rig)
    row = r.rows("o")[0]
    assert row["verdict"] is None
    assert "wider than the span" in row["error"]


@sync
async def test_a_failed_trace_read_is_an_error_and_still_keyed_down():
    rig = FakeRig(obw_read_error="no answer")
    r = await run({"steps": [step([point(), point(freq_mhz=902.3)])], "bench": "main"}, rig)
    rows = r.rows("o")
    assert [row["error"] for row in rows] == ["no answer", "no answer"]
    # The first read fails; the stop follows it at once.
    reads = [i for i, line in enumerate(rig.trace) if line == "obw read"]
    assert len(reads) == 2 and all(rig.trace[i + 1] == IDLE_LORA for i in reads)
    assert rig.trace[-2:] == ["obw end", IDLE_LORA]


@sync
async def test_a_refused_tx_skips_the_capture():
    rig = FakeRig(tx_ok=False, obw_trace=lora_trace())
    r = await run({"steps": [step([point()])], "bench": "main"}, rig)
    assert "obw read" not in rig.trace and "obw clear" not in rig.trace
    assert r.rows("o")[0]["error"] == "tx status=3"


@sync
async def test_stop_during_the_hold_keys_down_and_records_nothing():
    rig = FakeRig(obw_trace=lora_trace())
    runner_ref: dict = {}

    async def stop_on_tx():
        await runner_ref["r"].cancel()

    from backend.sequence.runner import SequenceRunner
    runner_ref["r"] = SequenceRunner()
    rig.on_tx = stop_on_tx
    r = await run({"steps": [step([point(), point(freq_mhz=902.3)])], "bench": "main"}, rig, runner=runner_ref["r"])
    assert "obw read" not in rig.trace
    assert r.rows("o") == []
    assert IDLE_LORA in rig.trace[rig.trace.index("/device/lora-modulated " + _body(
        timeout=5, bandwidth=0, freq_hz=915_000_000, power_dbm=14, modem=1, datarate=7)):]
    assert "obw end" in rig.trace


def test_the_api_refuses_an_obw_step_without_its_capture_settings() -> None:
    from fastapi import HTTPException

    from backend.api.sequence import _check_points
    from backend.sequence.models import SequenceIn

    s = step([point()])
    del s["obw"]
    with pytest.raises(HTTPException) as e:
        _check_points(SequenceIn(steps=[s]))
    assert "no OBW capture settings" in e.value.detail
    with pytest.raises(HTTPException):
        _check_points(SequenceIn(steps=[step([point(datarate=13)])]))


# ------------------------------------------------------------ the capture


class FakeAnalyzer:
    def __init__(self, refuse: str | None = None) -> None:
        self.sent: list[str] = []
        self.refuse = refuse
        self.state: dict = {"trace_mode": "WRIT"}

    def _do(self, cmd: str) -> list[str]:
        self.sent.append(cmd)
        return [f"{cmd} -> refused"] if self.refuse and cmd.startswith(self.refuse) else []

    def set_ref_offset(self, db): return self._do(f"offset {db}")
    def set_attenuation(self, db=None, auto=False): return self._do("att auto" if auto else f"att {db}")
    def set_ref_level(self, dbm): return self._do(f"ref {dbm}")
    def set_frequency(self, center_hz=None, span_hz=None): return self._do(f"freq {center_hz:.0f} {span_hz:.0f}")
    def set_rbw(self, hz=None, auto=False): return self._do(f"rbw {hz:.0f}")
    def set_vbw(self, hz=None, auto=False): return self._do(f"vbw {hz:.0f}")
    def set_sweep_time(self, seconds=None, auto=False): return self._do("swt auto")
    def set_detector(self, det): return self._do(f"det {det}")
    def set_trace_mode(self, mode): return self._do(f"mode {mode}")
    def set_continuous(self, on): return self._do(f"cont {on}")

    def clear_errors(self):
        self.sent.append("clear errors")
        return []

    def restart_trace(self):
        return self._do(f"restart {self.state['trace_mode']}")

    def trace(self):
        return [-50.0, -10.0, -50.0], 914.9e6, 915.1e6

    def q(self, cmd, timeout=6.0):
        return "3000" if cmd == "BAND:RES?" else ""

    def read_state(self):
        self.sent.append("read state")


def test_prepare_sets_peak_max_hold_free_running():
    an = FakeAnalyzer()
    capture.prepare(an, 915e6, 375e3, 3e3, 10e3, 19.0)
    assert an.sent == ["clear errors", "offset 0", "att auto", "ref 19.0", "freq 915000000 375000", "rbw 3000", "vbw 10000",
                       "swt auto", "det POS", "mode MAXH", "cont True"]
    capture.clear(an)
    assert an.sent[-1] == "restart MAXH"


def test_prepare_reports_what_the_analyzer_refused():
    with pytest.raises(CaptureError, match="rbw 3000"):
        capture.prepare(FakeAnalyzer(refuse="rbw"), 915e6, 375e3, 3e3, 10e3, 19.0)
    with pytest.raises(CaptureError, match="detector"):
        capture.prepare(FakeAnalyzer(), 915e6, 375e3, 3e3, 10e3, 19.0, detector="QPE")


def test_read_and_release():
    an = FakeAnalyzer()
    c = capture.read(an)
    assert c.values_dbm == [-50.0, -10.0, -50.0] and c.rbw_hz == 3000.0
    assert (c.start_hz, c.stop_hz) == (914.9e6, 915.1e6)
    capture.release(an)
    assert an.sent == ["mode WRIT", "cont True", "read state"]


def test_stale_errors_on_the_analyzer_are_not_blamed_on_the_setup():
    """Measured: three -410 "Query interrupted" left in the FSC3's queue by a
    desynced session failed the setup's first three commands."""
    from backend.spectrum import Analyzer
    from backend.tests.test_spectrum_fsc3 import FakeFsc3

    an = Analyzer("fake", 0, link=FakeFsc3)
    an.connect()
    an.s.errors.extend(['-410,"Query interrupted"'] * 3)
    capture.prepare(an, 915e6, 375e3, 3e3, 10e3, -1.0)
    assert "*CLS" in an.s.sent


@sync
async def test_the_hold_is_published_live_then_cleared():
    from backend.obw import live

    seen: list[tuple[float, float]] = []
    rig = FakeRig(obw_trace=lora_trace())
    real_read = rig.obw_read

    async def read_and_look():
        slot = live.get()
        if slot:
            seen.append((slot["held_s"], slot["row"]["obw_hz"]))
        return await real_read()

    rig.obw_read = read_and_look
    await run({"steps": [step([point()])], "bench": "main"}, rig)
    # Published after each of the first three reads (0.5, 1.0, 1.5 s), each
    # analysed; the final read is the row itself.
    assert [h for h, _ in seen] == [0.5, 1.0, 1.5]
    assert all(w is not None and 120e3 < w < 135e3 for _, w in seen)
    assert live.get() is None
