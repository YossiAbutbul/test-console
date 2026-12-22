"""LTE and BLE occupied bandwidth against the fake rig: what each keys, that
it is keyed down, and that a BLE trace read after the packets is not judged.
"""
from __future__ import annotations

import asyncio
import json

import pytest

from backend.sequence.models import SequenceIn
from backend.sequence.runner import SequenceRunner
from backend.sequence.steps import BLE_OBW_MARGIN_S
from backend.sweep.models import RunState
from backend.tests.test_obw_step import lora_trace
from backend.tests.test_sequence_runner import FakeClock, FakeRig, _body, run, sync

CAPTURE = {"span_hz": 375_000, "rbw_hz": 3_000, "vbw_hz": 10_000}
OBW = {"hold_s": 2.0, "detector": "POS"}


def lte_step(**point) -> dict:
    return {"uid": "o", "test": "lte-obw", "setup": "main", "label": "LTE Occupied BW", "settle_ms": 400, "obw": OBW,
            "points": [{"earfcn": 18900, "band": 2, "freq_mhz": 1880, "power_dbm": 23, "bandwidth": 2, "mcs": 5,
                        "rb_count": 6, **CAPTURE, **point}]}


def ble_step(hold_s: float = 2.0, **point) -> dict:
    return {"uid": "o", "test": "ble-obw", "setup": "ble", "label": "BLE Occupied BW", "settle_ms": 400,
            "obw": {**OBW, "hold_s": hold_s},
            "ble_packets": {"data_length": 37, "payload_pattern": 0, "phy_type": 1},
            "points": [{"channel": 22, "freq_mhz": 2446, "power": 31, **CAPTURE, **point}]}


@sync
async def test_lte_holds_the_modulated_test_and_ends_it():
    rig = FakeRig(obw_trace=lora_trace())
    r = await run({"steps": [lte_step(obw_max_hz=1.2e6)], "bench": "main"}, rig)
    sig = dict(earfcn=18900, time_ms=600000, tx_power_dbm=23, bandwidth=2, mcs=5, rb_count=6, rb_start=0, nb_index=0)
    start = "/device/lte/modulated " + _body(timeout=5, start=True, **sig)
    stop = "/device/lte/modulated " + _body(timeout=5, start=False, **sig)
    t = rig.trace
    prep = next(i for i, x in enumerate(t) if x.startswith("obw prepare center=1880000000"))
    # The analyzer before the DUT keys, and keyed down after the last read.
    assert prep < t.index(start) < t.index("obw clear") < t.index("obw read") < t.index(stop)
    assert any("modem-on" in x for x in t[:t.index(start)])
    assert "obw end" in t
    row = r.rows("o")[0]
    assert row["earfcn"] == 18900 and row["set_power_dbm"] == 23 and row["rb_count"] == 6
    assert row["verdict"] == "pass" and row["error"] is None
    assert r.status().state == RunState.DONE


@sync
async def test_ble_packets_outlast_the_hold_and_the_width_is_judged():
    rig = FakeRig(obw_trace=lora_trace())
    r = await run({"steps": [ble_step(obw_min_hz=500e3)], "bench": "ble"}, rig)
    sent = [json.loads(x.split(" ", 1)[1]) for x in rig.trace if x.startswith("packets ")]
    # ceil(0.4 s settle + 2 s hold) + the margin.
    assert [p["duration_s"] for p in sent] == [3 + BLE_OBW_MARGIN_S]
    assert rig.trace.index("obw read") < len(rig.trace) - 1 - rig.trace[::-1].index("relink")
    row = r.rows("o")[0]
    assert row["channel"] == 22 and row["power_param"] == 31
    assert row["verdict"] == "fail" and "99 % OBW" in row["note"]   # 125 kHz is under 500 kHz


@sync
async def test_a_ble_trace_read_after_the_packets_is_an_error_not_a_verdict():
    """The DUT advertises once they end, and a max hold keeps it."""
    clock = FakeClock()

    class SlowAnalyzer(FakeRig):
        async def obw_read(self):
            await clock.sleep(2 + 2.4 + BLE_OBW_MARGIN_S)
            return await super().obw_read()

    r = SequenceRunner()
    await r.start(SequenceIn(steps=[ble_step()], bench="ble"), SlowAnalyzer(obw_trace=lora_trace()), clock=clock)
    while r.status().state == RunState.RUNNING:
        await asyncio.sleep(0)
    row = r.rows("o")[0]
    assert row["verdict"] is None and row["ok"] is False
    assert "after the packets ended" in row["error"]


@pytest.mark.parametrize("make", [lte_step, ble_step])
def test_the_api_refuses_a_step_without_its_capture(make):
    from fastapi import HTTPException

    from backend.api.sequence import _check_points

    s = make()
    _check_points(SequenceIn(steps=[s]))
    del s["obw"]
    with pytest.raises(HTTPException):
        _check_points(SequenceIn(steps=[s]))
