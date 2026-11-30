"""Test Sequence: the Voltage Sweep step -- LoRa CW repeated at each DC supply
voltage.

Against the fake rig and clock of test_sequence_runner.py. What matters on the
bench: the supply moves only between points with the DUT keyed down, once per
voltage, and goes back to where it was however the step ends, so the next
test does not run the DUT at an extreme.
"""
from __future__ import annotations

from typing import Any, Optional

import pytest
from fastapi import HTTPException

from backend.api.sequence import _check_points
from backend.sequence.models import SequenceIn
from backend.sweep.models import RunState

from .test_sequence_runner import FakeRig, run, sync

MAIN = {"default_db": 20.0, "points": []}


def supply_cw(uid: str, volts: list[float], freqs: list[float], max_v: float = 5.0,
              margin: Optional[float] = 1.0, **kw: Any) -> dict:
    """The page's plan: the CW points repeated per voltage, voltage by voltage."""
    return {
        "uid": uid, "test": "supply-cw", "setup": "main", "label": "LoRa Voltage Sweep", "settle_ms": 400,
        "points": [{"freq_mhz": f, "power_dbm": 14, "pa_mode": 2, "margin_db": margin, "supply_v": v}
                   for v in volts for f in freqs],
        "supply": {"settle_ms": 500, "max_v": max_v, "nominal_v": 3.6},
        **kw,
    }


def seq_of(*steps: dict) -> dict:
    return {"steps": list(steps), "bench": "main", "setups": {"main": MAIN}}


@sync
async def test_the_supply_moves_once_per_voltage_between_keyed_down_points_and_goes_back():
    rig = FakeRig(power=-6.0)
    r = await run(seq_of(supply_cw("s", [3.24, 3.6, 3.96], [902.3, 915.0])), rig)
    assert r.status().state == RunState.DONE
    sets = [t for t in rig.trace if t.startswith("supply")]
    # Once per voltage, then back to the 3.6 V it found.
    assert sets == ["supply 3.24 V", "supply 3.6 V", "supply 3.96 V", "supply 3.6 V"]
    # Every move is after a stop: the DUT is never keyed while the supply moves.
    moves = [i for i, t in enumerate(rig.trace) if t.startswith("supply")]
    assert moves[0] == 0   # the first, before anything was keyed
    assert all(rig.trace[i - 1].startswith("/device/stop") for i in moves[1:])
    rows = r.rows("s")
    assert [row["supply_v"] for row in rows] == [3.24, 3.24, 3.6, 3.6, 3.96, 3.96]
    # Judged as LoRa CW: -6 + 20 dB loss = 14 dBm against 14 +- 1.
    assert all(row["verdict"] == "pass" for row in rows)
    assert all(row["current_a"] == pytest.approx(0.1) for row in rows)
    notes = [n.message for n in r.status().notes]
    assert any("supply back to 3.6 V" in m for m in notes)


@sync
async def test_the_first_voltage_is_set_before_the_first_point():
    rig = FakeRig()
    await run(seq_of(supply_cw("s", [3.24], [915.0])), rig)
    assert rig.trace.index("supply 3.24 V") < next(i for i, t in enumerate(rig.trace) if t.startswith("/device/lora-power"))


@sync
async def test_a_supply_that_is_off_is_refused_and_nothing_is_keyed():
    rig = FakeRig(supply_on=False)
    r = await run(seq_of(supply_cw("s", [3.24, 3.96], [915.0])), rig)
    out = r.status().steps[0]
    assert out.verdict == "error"
    assert "DC supply is off" in (out.message or "")
    assert not any(t.startswith("supply") or t.startswith("/device/lora-power") for t in rig.trace)


@sync
async def test_stopped_mid_step_the_supply_still_goes_back():
    rig = FakeRig()
    runner_ref: list = []

    def on_tx():
        # Stop once the step has moved the supply to its first test voltage.
        if rig.supply_setpoint == 3.96 and runner_ref:
            return runner_ref[0].cancel()
        return None

    rig.on_tx = on_tx
    from backend.sequence.runner import SequenceRunner
    r = SequenceRunner()
    runner_ref.append(r)
    await run(seq_of(supply_cw("s", [3.96, 3.24], [902.3, 915.0])), rig, runner=r)
    assert rig.supply_setpoint == pytest.approx(3.6)
    assert "supply 3.24 V" not in rig.trace


@sync
async def test_a_failed_restore_says_where_the_supply_was_left():
    rig = FakeRig()
    calls = {"n": 0}
    real = rig.supply_set

    async def flaky(v):
        calls["n"] += 1
        if calls["n"] == 2:   # the restore, after the one test voltage
            raise RuntimeError("bus timeout")
        await real(v)

    rig.supply_set = flaky  # type: ignore[method-assign]
    r = await run(seq_of(supply_cw("s", [3.24], [915.0])), rig)
    errs = [n.message for n in r.status().notes if n.level == "error"]
    assert any("could not put the supply back to 3.6 V" in m and "still at 3.24 V" in m for m in errs)


@sync
async def test_an_unread_setpoint_goes_back_to_the_nominal():
    rig = FakeRig(supply_setpoint=None)
    await run(seq_of(supply_cw("s", [3.24], [915.0])), rig)
    assert rig.supply_setpoint == pytest.approx(3.6)


def test_a_voltage_above_the_limit_is_refused_before_the_supply_is_touched() -> None:
    seq = SequenceIn(**seq_of(supply_cw("s", [3.24, 3.6, 5.5], [915.0], max_v=5.0)))
    with pytest.raises(HTTPException) as e:
        _check_points(seq)
    assert e.value.status_code == 422
    assert "5.5 V is above the 5 V DC supply limit" in e.value.detail
    # A raised limit (Settings) lets it through.
    _check_points(SequenceIn(**seq_of(supply_cw("s", [3.24, 5.5], [915.0], max_v=6.0))))


def test_a_supply_step_without_its_settings_is_refused() -> None:
    step = supply_cw("s", [3.24], [915.0])
    del step["supply"]
    with pytest.raises(HTTPException) as e:
        _check_points(SequenceIn(**seq_of(step)))
    assert "no supply settings" in e.value.detail


# ---------- LTE and BLE: the same stepping around each radio's own CW


def lte_supply_cw(uid: str, volts: list[float], earfcns: list[tuple[int, float]], **kw: Any) -> dict:
    return {
        "uid": uid, "test": "lte-supply-cw", "setup": "main", "label": "LTE Voltage Sweep", "settle_ms": 400,
        "points": [{"earfcn": e, "band": 2, "freq_mhz": f, "power_dbm": 20, "margin_db": 1.0, "supply_v": v}
                   for v in volts for e, f in earfcns],
        "supply": {"settle_ms": 500, "max_v": 5.0, "nominal_v": 3.6},
        **kw,
    }


def ble_supply_cw(uid: str, volts: list[float], channels: list[int], **kw: Any) -> dict:
    return {
        "uid": uid, "test": "ble-supply-cw", "setup": "ble", "label": "BLE Voltage Sweep", "settle_ms": 400,
        "tone_s": None,
        "points": [{"channel": c, "freq_mhz": 2402 + 2 * c, "power": 31, "min_dbm": None, "max_dbm": None,
                    "supply_v": v} for v in volts for c in channels],
        "supply": {"settle_ms": 500, "max_v": 5.0, "nominal_v": 3.6},
        **kw,
    }


@sync
async def test_lte_steps_the_supply_around_its_own_cw_and_restarts_the_modem_once():
    rig = FakeRig(power=-0.0)
    seq = {"steps": [lte_supply_cw("l", [3.24, 3.96], [(18900, 1880.0)])], "bench": "main",
           "setups": {"main": {"default_db": 20.0, "points": []}}}
    r = await run(seq, rig)
    assert r.status().state == RunState.DONE
    assert [t for t in rig.trace if t.startswith("supply")] == ["supply 3.24 V", "supply 3.96 V", "supply 3.6 V"]
    # The modem is cycled once for the step, as LTE CW does, not per voltage.
    assert sum(1 for t in rig.trace if t.startswith("/device/lte/modem-on")) == 1
    starts = [i for i, t in enumerate(rig.trace) if t.startswith("/device/lte/cw") and '"start":true' in t]
    moves = [i for i, t in enumerate(rig.trace) if t.startswith("supply")]
    # The second voltage is set only after the first point's test was aborted.
    assert moves[1] > starts[0]
    assert '"start":false' in rig.trace[moves[1] - 1]
    assert [row["supply_v"] for row in r.rows("l")] == [3.24, 3.96]
    assert all(row["earfcn"] == 18900 for row in r.rows("l"))


@sync
async def test_ble_sets_the_supply_before_its_tone_and_puts_it_back():
    rig = FakeRig(power=-10.0)
    seq = {"steps": [ble_supply_cw("b", [3.24, 3.96], [19])], "bench": "ble",
           "setups": {"ble": {"default_db": 3.0, "points": []}}}
    r = await run(seq, rig)
    assert r.status().state == RunState.DONE
    sets = [t for t in rig.trace if t.startswith("supply")]
    assert sets == ["supply 3.24 V", "supply 3.96 V", "supply 3.6 V"]
    tones = [i for i, t in enumerate(rig.trace) if t.startswith("tone")]
    assert rig.trace.index("supply 3.24 V") < tones[0] < rig.trace.index("supply 3.96 V") < tones[1]
    assert [row["supply_v"] for row in r.rows("b")] == [3.24, 3.96]


def test_lte_and_ble_voltages_are_held_to_the_limit_too() -> None:
    for step in (lte_supply_cw("l", [5.5], [(18900, 1880.0)]), ble_supply_cw("b", [5.5], [19])):
        seq = SequenceIn(steps=[step], bench=step["setup"], setups={step["setup"]: MAIN})
        with pytest.raises(HTTPException) as e:
            _check_points(seq)
        assert "5.5 V is above the 5 V DC supply limit" in e.value.detail
