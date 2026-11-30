"""Test Sequence: each bench setup's own path loss, and the Mode Sweep step.

Against the fake rig and clock of test_sequence_runner.py. The point of the
path loss tests is that a step is corrected by its own cabling's table -- a
BLE step read through the Main path's loss looked like a real measurement and
was off by the difference between two cables.
"""
from __future__ import annotations

import pytest
from fastapi import HTTPException

from backend.api.sequence import _check_points
from backend.sequence.models import SequenceIn
from backend.sweep.models import RunState

from .test_sequence_runner import FakeRig, ble_cw, lora_cw, run, sync

MAIN = {"default_db": 20.0, "points": [{"freq_mhz": 915, "db": 21.5}]}
BLE = {"default_db": 3.0, "points": [{"freq_mhz": 2440, "db": 4.25}]}


# ---------- path loss per setup


@sync
async def test_each_step_is_corrected_by_its_own_setups_table():
    rig = FakeRig(power=-7.0)
    seq = {
        "steps": [lora_cw("a", [(915, 14, 1, None)]), ble_cw("c", [(19, 31, None, None)])],
        "bench": "main", "setups": {"main": MAIN, "ble": BLE},
        # The one-table field a sweep page sends: ignored once setups are given.
        "path_loss": {"default_db": 99.0, "points": []},
    }
    r = await run(seq, rig)
    assert r.rows("a")[0]["measured_dbm"] == pytest.approx(-7.0 + 21.5)
    # Channel 19 is 2440 MHz: the BLE table's point, not Main's default.
    assert r.rows("c")[0]["measured_dbm"] == pytest.approx(-7.0 + 4.25)
    # The analyzer is ranged through the same table.
    assert rig.reads[0][1] == pytest.approx(14 - 21.5)
    notes = [n.message for n in r.status().notes]
    assert any("path loss: Main table, 1 point, 20 dB default" in m for m in notes)
    assert any("path loss: BLE table, 1 point, 3 dB default" in m for m in notes)


@sync
async def test_an_uncalibrated_frequency_is_noted_against_its_setups_default():
    rig = FakeRig(power=-7.0)
    seq = {"steps": [ble_cw("c", [(0, 31, None, None)])], "bench": "ble", "setups": {"ble": BLE}}
    r = await run(seq, rig)
    assert r.rows("c")[0]["measured_dbm"] == pytest.approx(-7.0 + 3.0)
    warn = [n.message for n in r.status().notes if n.level == "warn"]
    assert any("2402 MHz" in m and "the BLE table's default 3 dB" in m for m in warn)


@sync
async def test_without_setups_every_step_uses_the_one_table():
    """What a sweep page's own one-step run sends, unchanged."""
    rig = FakeRig(power=-7.0)
    seq = {"steps": [ble_cw("c", [(19, 31, None, None)])], "bench": "ble",
           "path_loss": {"default_db": 10.0, "points": []}}
    r = await run(seq, rig)
    assert r.rows("c")[0]["measured_dbm"] == pytest.approx(3.0)
    assert not any("path loss:" in n.message for n in r.status().notes)


@sync
async def test_the_recable_prompt_carries_the_table_of_the_setup_it_moves_to():
    rig = FakeRig()
    seen: list = []
    seq = {"steps": [lora_cw("a", [(915, 14, 1, None)]), ble_cw("c", [(19, 31, None, None)])],
           "bench": "main", "setups": {"main": MAIN, "ble": BLE}}

    def answer(p):
        seen.append(p)
        return True

    r = await run(seq, rig, answer)
    assert r.status().state == RunState.DONE
    assert [(p.to_setup, p.path_loss.default_db, len(p.path_loss.points)) for p in seen] == [("ble", 3.0, 1)]


def test_a_step_whose_setup_has_no_table_is_refused_before_anything_is_keyed() -> None:
    seq = SequenceIn(steps=[lora_cw("a", [(915, 14, 1, None)]), ble_cw("c", [(19, 31, None, None)])],
                     bench="main", setups={"main": MAIN})
    with pytest.raises(HTTPException) as e:
        _check_points(seq)
    assert e.value.status_code == 422
    assert "step 2" in e.value.detail and "path loss" in e.value.detail
    # Every setup in use has one: fine.
    _check_points(seq.model_copy(update={"setups": {**seq.setups, "ble": seq.setups["main"]}}))


# ---------- Mode Sweep


def mode_sweep(uid: str, points: list[tuple[float, int, int, int]], pa_mode: int = 0, **kw) -> dict:
    return {
        "uid": uid, "test": "power-sweep", "setup": "main", "label": "Mode Sweep", "settle_ms": 400,
        "points": [{"freq_mhz": f, "power_dbm": p, "pa_duty_cycle": d, "hp_max": h, "pa_mode": pa_mode}
                   for f, p, d, h in points],
        **kw,
    }


@sync
async def test_mode_sweep_sends_the_cw_command_per_combination_and_stops_once():
    rig = FakeRig(power=-5.0)
    seq = {"steps": [mode_sweep("m", [(902.3, 10, 1, 1), (902.3, 11, 1, 1), (902.3, 10, 2, 3)], pa_mode=1)],
           "bench": "main", "setups": {"main": {"default_db": 20.0, "points": []}}}
    r = await run(seq, rig)
    cws = [t for t in rig.trace if t.startswith("/device/lora-cw")]
    assert cws == [
        '/device/lora-cw {"timeout":5,"freq_hz":902300000,"power_dbm":10,"pa_duty_cycle":1,"hp_max":1,"pa_mode":1}',
        '/device/lora-cw {"timeout":5,"freq_hz":902300000,"power_dbm":11,"pa_duty_cycle":1,"hp_max":1,"pa_mode":1}',
        '/device/lora-cw {"timeout":5,"freq_hz":902300000,"power_dbm":10,"pa_duty_cycle":2,"hp_max":3,"pa_mode":1}',
    ]
    # As the sweep: no stop between points, one at the end of the step (and
    # the run's own on the way out).
    first_stop = rig.trace.index("/device/stop {\"timeout\":5}")
    assert first_stop > rig.trace.index(cws[-1])
    rows = r.rows("m")
    assert [(x["power_dbm_setting"], x["pa_duty_cycle"], x["hp_max"]) for x in rows] == [(10, 1, 1), (11, 1, 1), (10, 2, 3)]
    assert rows[0]["tx_power_dbm"] == pytest.approx(15.0)
    assert rows[0]["tx_power_dbm_raw"] == pytest.approx(-5.0)
    assert rows[0]["current_a"] == pytest.approx(0.1)
    # Not judged: a sweep maps the PA.
    out = r.status().steps[0]
    assert out.verdict == "na" and out.measured == 3


@sync
async def test_mode_sweep_with_current_off_does_not_ask_the_dc_analyzer():
    rig = FakeRig()
    seq = {"steps": [mode_sweep("m", [(915, 10, 1, 1)], mode_sweep={"measure_current": False})], "bench": "main"}
    r = await run(seq, rig)
    assert [c for _f, _e, c in rig.reads] == [False]
    assert r.rows("m")[0]["current_a"] is None


@sync
async def test_mode_sweep_gives_up_when_the_dut_stops_answering():
    rig = FakeRig()

    def boom():
        raise RuntimeError("Not connected")

    rig.on_tx = boom
    seq = {"steps": [mode_sweep("m", [(915, p, 1, 1) for p in range(1, 10)])], "bench": "main"}
    r = await run(seq, rig)
    s = r.status()
    assert s.state == RunState.ERROR
    assert "3 commands failed in a row" in (s.error or "")
    # Three tries, not nine.
    assert len([t for t in rig.trace if t.startswith("/device/lora-cw")]) == 3
    assert rig.trace[-1] == "/device/stop {\"timeout\":5}"


def test_the_api_refuses_a_mode_sweep_point_out_of_range() -> None:
    bad = SequenceIn(steps=[mode_sweep("m", [(915, 0, 1, 1)])], bench="main")
    with pytest.raises(HTTPException) as e:
        _check_points(bad)
    assert e.value.status_code == 422
    short = SequenceIn(steps=[mode_sweep("m", [(915, 10, 1, 1)], settle_ms=100)], bench="main")
    with pytest.raises(HTTPException):
        _check_points(short)
