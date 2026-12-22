"""Rerun: points of a finished step measured again, each in its own row; and
the unit each step was measured on, kept with it.
"""
from __future__ import annotations

import pytest
from fastapi import HTTPException

from backend.api.sequence import _check_points
from backend.sequence.models import DutId, SequenceIn
from backend.sequence.runner import SequenceRunner
from backend.sweep.models import RunState
from backend.tests.test_sequence_runner import FakeRig, ble_cw, lora_cw, run, sync

FREQS = (902.3, 915, 927.5)
UNIT = {"mac": "80E127FAA9F9", "name": "DUT-1"}


def _row(freq: float, dbm: float = 14.0, verdict: str = "pass") -> dict:
    return {"freq_mhz": freq, "measured_dbm": dbm, "verdict": verdict, "error": None}


def rerun_step(which: list[int], rows: list[dict], **kw) -> dict:
    return lora_cw("a", [(f, 14, 1, 1.0) for f in FREQS], rerun=which, done_rows=rows, **kw)


@sync
async def test_a_rerun_replaces_only_its_own_rows_in_place():
    rig = FakeRig(power=14.0)
    old = [_row(902.3, 13.9), _row(915, 9.0, "fail"), _row(927.5, 13.8)]
    r = await run({"steps": [rerun_step([1], old, done_ms=5000)], "bench": "main", "partial": True}, rig)
    s = r.status()
    assert s.state == RunState.DONE and s.partial is True
    keyed = [t for t in rig.trace if t.startswith("/device/lora-power")]
    assert len(keyed) == 1 and '"freq_hz":915000000' in keyed[0]
    rows = r.rows("a")
    assert [x["freq_mhz"] for x in rows] == list(FREQS)
    assert rows[0] == old[0] and rows[2] == old[2]
    assert rows[1]["verdict"] == "pass" and rows[1]["measured_dbm"] != 9.0
    # The step's verdict is its whole table's.
    o = s.steps[0]
    assert (o.verdict, o.passed, o.failed, o.measured, o.replaced) == ("pass", 3, 0, 3, 1)


@sync
async def test_stop_during_a_rerun_keeps_the_rows_it_had():
    old = [_row(902.3, 9.0, "fail"), _row(915, 9.0, "fail"), _row(927.5)]
    runner = SequenceRunner()
    rig = FakeRig(power=14.0)
    seen = 0

    async def stop_on_second() -> None:
        nonlocal seen
        seen += 1
        if seen == 2:
            await runner.cancel()

    rig.on_tx = stop_on_second
    r = await run({"steps": [rerun_step([0, 1], old)], "bench": "main", "partial": True}, rig, runner=runner)
    rows = r.rows("a")
    assert r.status().state == RunState.CANCELLED
    assert rows[0]["verdict"] == "pass"      # measured again before Stop
    assert rows[1] == old[1] and rows[2] == old[2]
    assert r.status().steps[0].replaced == 1


@sync
async def test_a_rerun_of_a_ble_point_asks_the_dut_for_its_power():
    """The points before it in the plan did not just run: what power they
    would have left the DUT on says nothing."""
    rig = FakeRig(power=12.0, ble_power=10)
    step = dict(ble_cw("c", [(0, 31, None, None), (39, 31, None, None)]), rerun=[1],
                done_rows=[{"channel": 0, "error": None}, {"channel": 39, "error": "x"}])
    r = await run({"steps": [step], "bench": "ble", "partial": True}, rig)
    assert rig.trace[:2] == ["setPower 31", "relink"]
    assert sum(t.startswith("tone ") for t in rig.trace) == 1
    assert r.rows("c")[1]["error"] is None


@pytest.mark.parametrize("which, rows", [([5], 3), ([1], 1), ([-1], 3)])
def test_a_rerun_of_a_point_without_a_row_is_refused(which, rows):
    step = rerun_step(which, [_row(f) for f in FREQS[:rows]])
    with pytest.raises((HTTPException, ValueError)):
        _check_points(SequenceIn(steps=[step], bench="main"))


@sync
async def test_each_step_keeps_the_unit_it_was_measured_on():
    rig = FakeRig(unit=DutId(**UNIT))
    carried = lora_cw("a", [(915, 14, 1, None)], start_at=1, done_rows=[_row(915)],
                      dut={"mac": "AA00BB11CC22", "name": None})
    r = await run({"steps": [carried, lora_cw("b", [(915, 14, 1, None)])], "bench": "main"}, rig)
    a, b = r.status().steps
    # Carried over from the stopped run: that run's unit, not this one's.
    assert a.dut is not None and a.dut.mac == "AA00BB11CC22"
    assert b.dut is not None and b.dut.mac == UNIT["mac"]
