"""Continue: a stopped Test Sequence picked up where it stopped.

The page sends the whole sequence again with what the stopped run measured:
each finished step's rows (carried over, nothing keyed for them), the
interrupted step's rows and the point it got to. The run measures only the
rest, and its tables and tallies read as one run.
"""
from __future__ import annotations

from backend.sweep.models import RunState
from backend.tests.test_sequence_runner import FakeRig, ble_cw, lora_cw, run, sync


def _row(freq: float, verdict: str = "pass") -> dict:
    return {"freq_mhz": freq, "power_dbm": 14, "measured_dbm": 14.0, "verdict": verdict, "error": None}


@sync
async def test_a_finished_step_is_carried_over_and_the_interrupted_one_continues():
    rig = FakeRig(power=14.0)
    seq = {
        "steps": [
            lora_cw("a", [(902.3, 14, 1, 1.0)], start_at=1, done_rows=[_row(902.3, "fail")], done_ms=4000),
            lora_cw("b", [(902.3, 14, 1, 1.0), (915, 14, 1, 1.0), (927.5, 14, 1, 1.0)],
                    start_at=1, done_rows=[_row(902.3)], done_ms=2000),
        ],
        "bench": "main",
    }
    r = await run(seq, rig)
    s = r.status()
    assert s.state == RunState.DONE
    # Step a: its rows as they were, its verdict from them, nothing keyed.
    assert [o.verdict for o in s.steps] == ["fail", "pass"]
    assert s.steps[0].measured == 1 and s.steps[0].ms == 4000
    # Step b: only the two points after the one already measured.
    keyed = [t for t in rig.trace if t.startswith("/device/lora-power")]
    assert len(keyed) == 2
    assert '"freq_hz":915000000' in keyed[0] and '"freq_hz":927500000' in keyed[1]
    assert [row["freq_mhz"] for row in r.rows("b")] == [902.3, 915, 927.5]
    assert s.steps[1].measured == 3 and s.steps[1].planned == 3
    assert any("continuing at point 2 of 3" in n.message for n in s.notes)


@sync
async def test_continuing_into_a_ble_step_sets_the_tone_power_at_its_first_point():
    """The DUT may have been reset since: the point before the first one run
    is not taken to have left the power set."""
    rig = FakeRig(power=12.0)
    seq = {"steps": [dict(ble_cw("c", [(0, 31, None, None), (39, 31, None, None)]),
                          start_at=1, done_rows=[{"channel": 0, "verdict": None, "error": None}])],
           "bench": "ble"}
    await run(seq, rig)
    assert rig.trace[:2] == ["setPower 31", "relink"]
    assert sum(t.startswith("tone ") for t in rig.trace) == 1


@sync
async def test_no_recable_is_asked_for_a_step_already_done():
    rig = FakeRig(power=14.0)
    asked: list = []
    seq = {"steps": [dict(ble_cw("c", [(0, 31, None, None)]), start_at=1,
                          done_rows=[{"channel": 0, "verdict": None, "error": None}]),
                     lora_cw("a", [(915, 14, 1, None)])],
           "bench": "main"}
    await run(seq, rig, lambda p: asked.append(p) or True)
    assert asked == []
