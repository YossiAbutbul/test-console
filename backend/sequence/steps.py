"""The five sweeps, frequency accuracy, LoRa occupied bandwidth and Mode Sweep, one point at a time: line-for-line
ports of each test's `createRun` in `frontend/src/tests/<id>/sweepTest.ts` (Mode Sweep: of backend/sweep/runner.py).

Each executor knows its points, the row a point produces, and the commands
around it. The loop that walks the points -- order, timeouts, Stop -- is the
runner's (runner.py `_run_points`), as `runSequence` was the browser's.

`measure` never raises: a failure lands in the row, and the DUT is keyed down
in `finally` whatever happened, so a bad point cannot leave it transmitting
into the next one.
"""

from __future__ import annotations

import asyncio
import math
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Optional

from .ble_link import BleLink
from ..freqacc.zoom import ref_level_for, sweep_timeout_s
from .judge import (
    AUTO_TONE_MAX_S, auto_tone_seconds, find_loss, off_air_reason, point_verdict, verdict_of,
    verdict_within_margin,
)
from ..obw import live as obw_live
from ..obw.calc import compute_obw
from ..obw.verdict import Unmeasured, judge as judge_obw
from .models import (
    BlePoint, FreqPoint, FreqSettings, LoraCwPoint, LoraModPoint, LteCwPoint, LteModPoint, ModeSweepPoint,
    ModeSweepSettings, ObwPoint, LteObwPoint, BleObwPoint, ObwSettings, PathLoss, StepIn, SupplyCwPoint, SupplySettings, LteSupplyPoint, BleSupplyPoint,
)
from .rig import Rig, TxResult
from ..spectrum import snapshot

Row = dict[str, Any]

#: Budget for the commands and reads either side of the settle delay.
#: LoRa as automationLayout.ts STEP_OVERHEAD_TIMEOUT_MS; LTE sends two frames a
#: point and has its own (LteAutomationPanel STEP_OVERHEAD_TIMEOUT_MS).
LORA_OVERHEAD_S = 30.0
LTE_OVERHEAD_S = 40.0
#: BLE: a tone, its grace, a relink and two reads (bleCw/plan.ts stepBudgetMs).
_BLE_RELINK_S = 30.0
_BLE_MEASURE_HEADROOM_S = 15.0


def message(e: BaseException) -> str:
    """An exception as a row's error: a route function's `detail`, else its text."""
    detail = getattr(e, "detail", None)
    if detail:
        return str(detail)
    return str(e) or type(e).__name__


@dataclass
class StepCtx:
    rig: Rig
    step: StepIn
    path_loss: PathLoss
    cancel: asyncio.Event
    #: A settle Stop cuts short.
    sleep: Callable[[float], Awaitable[None]]
    #: A wait nothing cuts short (a tone on air).
    sleep_plain: Callable[[float], Awaitable[None]]
    #: Epoch ms (BLE tone timing) and a monotonic clock in ms (read timing).
    now_ms: Callable[[], float]
    mono_ms: Callable[[], float]
    note: Callable[..., None]
    ble: BleLink
    #: Frequencies (MHz) read with no path-loss row, for one note at the end.
    uncalibrated: set[float] = field(default_factory=set)

    def loss(self, freq_mhz: float) -> float:
        db, calibrated = find_loss(self.path_loss, freq_mhz)
        if not calibrated:
            self.uncalibrated.add(freq_mhz)
        return db

    def expected_loss(self, freq_mhz: float) -> float:
        """The loss for ranging the analyzer -- looked up without counting it
        as a reading made at an uncalibrated frequency."""
        return find_loss(self.path_loss, freq_mhz)[0]

    @property
    def settle_s(self) -> float:
        return self.step.settle_ms / 1000


class Executor:
    """One test's points and what a run of them does to the rig."""

    def __init__(self, ctx: StepCtx) -> None:
        self.ctx = ctx

    @property
    def points(self) -> list[Any]:
        raise NotImplementedError

    def step_timeout_s(self) -> float:
        raise NotImplementedError

    def blank_row(self, p: Any) -> Row:
        raise NotImplementedError

    def freq_mhz(self, p: Any) -> float:
        return p.freq_mhz

    async def before(self) -> None:
        """Once, before the first point (outside the step timeout)."""

    async def before_item(self, p: Any, i: int) -> None:
        """Before each point, outside its timeout: work that waits on the DUT
        rebooting may take as long as it takes."""

    async def measure(self, p: Any) -> Row:
        raise NotImplementedError

    async def after(self) -> None:
        """Leaves the DUT idle at the end of the step, however it ended."""

    async def on_stop(self) -> None:
        """Called at once on Stop: tell the DUT, since abandoning a point only
        ends our side of the conversation."""


def _reading_into(row: Row, m: Any, raw_key: str = "measured_dbm_raw") -> None:
    row[raw_key] = m.power_dbm
    row["current_a"] = m.current_a
    row["voltage_v"] = m.voltage_v


def _keep_trace(row: Row, m: Any, loss: float) -> None:
    """The analyzer's sweep onto the row, for product reports. Only of a
    reading that stands: a refused command's sweep is of a silent DUT."""
    if row["ok"] and m.power_dbm is not None and m.trace is not None:
        row["spectrum"] = snapshot.for_row(m.trace, loss)


# ---------------------------------------------------------------- LoRa


class _LoraBase(Executor):
    def step_timeout_s(self) -> float:
        return self.ctx.settle_s + LORA_OVERHEAD_S

    async def _tx(self, p: Any):
        raise NotImplementedError

    async def measure(self, p: Any) -> Row:
        """TX on at this point -> settle -> read power/CC -> TX off.

        Off after every point rather than left transmitting into the next,
        so each reading starts from the same state.
        """
        ctx = self.ctx
        row = self.blank_row(p)
        if ctx.cancel.is_set():
            return row
        try:
            tx = await self._tx(p)
            row["ok"] = tx.ok
            row["status"] = tx.status
            if not tx.ok:
                row["error"] = f"tx status={tx.status}"
            else:
                await ctx.sleep(ctx.settle_s)
                if ctx.cancel.is_set():
                    return row
                # The analyzer is ranged to the power as it arrives after the
                # cable; the sensor ignores it.
                m = await ctx.rig.measure(
                    round(p.freq_mhz * 1_000_000), ctx.step.power, p.power_dbm - ctx.expected_loss(p.freq_mhz),
                )
                _reading_into(row, m)
                # Per point: a run sweeps frequencies, so one figure would be
                # right for at most one of them.
                loss = ctx.loss(p.freq_mhz)
                row["measured_dbm"] = None if m.power_dbm is None else m.power_dbm + loss
                # Judged on the corrected power against what was asked for.
                row["verdict"] = verdict_within_margin(row["measured_dbm"], p.power_dbm, p.margin_db)
                _keep_trace(row, m, loss)
                if m.error:
                    row["error"] = m.error
        except Exception as e:
            # A cancelled request is the operator stopping, not a fault.
            row["error"] = None if ctx.cancel.is_set() else message(e)
        finally:
            try:
                await ctx.rig.stop()
            except Exception:
                pass  # reported by the end-of-run stop
        return row

    async def after(self) -> None:
        try:
            await self.ctx.rig.stop()
        except Exception:
            pass

    async def on_stop(self) -> None:
        try:
            await self.ctx.rig.stop()
        except Exception as e:
            self.ctx.note(f"stop failed: {message(e)}", "error")


class LoraCw(_LoraBase):
    @property
    def points(self) -> list[LoraCwPoint]:
        return [LoraCwPoint(**p) for p in self.ctx.step.points]

    def blank_row(self, p: LoraCwPoint) -> Row:
        return {
            "freq_mhz": p.freq_mhz, "set_power_dbm": p.power_dbm, "pa_mode": p.pa_mode,
            "measured_dbm": None, "measured_dbm_raw": None, "current_a": None, "voltage_v": None,
            "margin_db": p.margin_db, "verdict": None, "ok": False, "status": None, "error": None,
        }

    async def _tx(self, p: LoraCwPoint):
        return await self.ctx.rig.lora_power(round(p.freq_mhz * 1_000_000), p.power_dbm, p.pa_mode)


class LoraModulated(_LoraBase):
    @property
    def points(self) -> list[LoraModPoint]:
        return [LoraModPoint(**p) for p in self.ctx.step.points]

    def blank_row(self, p: LoraModPoint) -> Row:
        return {
            "freq_mhz": p.freq_mhz, "set_power_dbm": p.power_dbm,
            "modem": p.modem, "bandwidth": p.bandwidth, "datarate": p.datarate,
            "measured_dbm": None, "measured_dbm_raw": None, "current_a": None, "voltage_v": None,
            "margin_db": p.margin_db, "verdict": None, "ok": False, "status": None, "error": None,
        }

    async def _tx(self, p: LoraModPoint):
        return await self.ctx.rig.lora_modulated(
            p.bandwidth, round(p.freq_mhz * 1_000_000), p.power_dbm, p.modem, p.datarate,
        )


#: The modem field of the modulated command: LoRa, not FSK (device/lora.py Modem).
MODEM_LORA = 1
#: Allowed for the analyzer's setup and its trace read (a 25 s query at worst).
_OBW_ANALYZER_S = 40.0


class _ObwSteps:
    """Occupied bandwidth, whichever radio is on the air: key the modulated
    signal, let the analyzer hold its spectrum, read the trace and work the
    bandwidth out from it (obw/calc.py). The analyzer is set up before the DUT
    keys and handed back to clear write at the end of the step
    (obw/capture.py).

    Mixed in front of the radio's own executor, whose modem, link and power
    handling (before, before_item, on_stop) it leaves as they are; `_key` and
    `_unkey` are the radio's.
    """

    ctx: StepCtx
    #: The hold counted on the clock, trace reads included, and ended early
    #: rather than run past the transmission (BLE, whose end is fixed). Else
    #: only the waits between reads count, so the hold is never shorter than
    #: asked.
    _hold_by_clock = False

    @property
    def settings(self) -> ObwSettings:
        return self.ctx.step.obw or ObwSettings()

    def _signal(self, p: Any) -> Row:
        """What the point keys, as its row's first fields."""
        raise NotImplementedError

    def _ref_level(self, p: Any) -> float:
        # Ranged to the power as it arrives after the cable, as a power read.
        return ref_level_for(p.power_dbm - self.ctx.expected_loss(p.freq_mhz))

    async def _key(self, p: Any) -> TxResult:
        raise NotImplementedError

    async def _unkey(self, p: Any, row: Row) -> None:
        raise NotImplementedError

    def blank_row(self, p: Any) -> Row:
        return {
            **self._signal(p),
            "span_hz": p.span_hz, "rbw_set_hz": p.rbw_hz, "vbw_hz": p.vbw_hz, "percent": p.percent, "x_db": p.x_db,
            "obw_min_hz": p.obw_min_hz, "obw_max_hz": p.obw_max_hz, "xdb_min_hz": p.xdb_min_hz,
            "xdb_max_hz": p.xdb_max_hz, "edge_lo_mhz": p.edge_lo_mhz, "edge_hi_mhz": p.edge_hi_mhz,
            "limit_label": p.limit_label,
            "obw_hz": None, "obw_low_hz": None, "obw_high_hz": None, "center_offset_hz": None,
            "xdb_hz": None, "xdb_low_hz": None, "xdb_high_hz": None,
            "peak_dbm": None, "peak_hz": None, "channel_power_dbm": None, "noise_floor_dbm": None, "rbw_hz": None,
            "trace_dbm": None, "trace_start_hz": None, "trace_stop_hz": None,
            "note": "", "verdict": None, "ok": False, "status": None, "error": None,
        }

    async def before(self) -> None:
        await self.ctx.rig.obw_begin()
        await super().before()  # type: ignore[misc]

    async def measure(self, p: Any) -> Row:
        """Analyzer set up -> TX on -> settle -> clear the hold -> hold ->
        read the trace -> TX off, then the bandwidth from the trace."""
        ctx = self.ctx
        rig = ctx.rig
        row = self.blank_row(p)
        if ctx.cancel.is_set():
            return row
        # The last point's trace is not this one's.
        obw_live.clear()
        cap = None
        try:
            await rig.obw_prepare(
                round(p.freq_mhz * 1_000_000), p.span_hz, p.rbw_hz, p.vbw_hz, self._ref_level(p),
                self.settings.detector,
            )
            tx = await self._key(p)
            row["ok"] = tx.ok
            row["status"] = tx.status
            if not tx.ok:
                row["error"] = f"tx status={tx.status}"
                return row
            await ctx.sleep(ctx.settle_s)
            if ctx.cancel.is_set():
                return row
            await rig.obw_clear()
            # Held for hold_s, the trace read every LIVE_EVERY_S on the way so
            # the page can watch the max hold fill in; the last read is the
            # point's result.
            hold = self.settings.hold_s
            t0 = ctx.mono_ms()
            held = 0.0
            while True:
                step = min(obw_live.LIVE_EVERY_S, hold - held)
                await ctx.sleep(step)
                held = min(hold, (ctx.mono_ms() - t0) / 1000) if self._hold_by_clock else held + step
                if ctx.cancel.is_set():
                    return row
                cap = await rig.obw_read()
                if held >= hold - 1e-9:
                    break
                obw_live.publish(ctx.step.uid, self._analysed(p, cap, ctx.expected_loss(p.freq_mhz)), held, hold)
            self._after_read(row)
            if row["error"]:
                return row
        except Exception as e:
            row["ok"] = False
            # A cancelled request is the operator stopping, not a fault.
            row["error"] = None if ctx.cancel.is_set() else message(e)
            return row
        finally:
            # Keyed down before the arithmetic: the trace is all it needs.
            await self._unkey(p, row)

        lost = row["error"]
        result = self._analysed(p, cap, ctx.loss(p.freq_mhz), row)
        # A link lost after the reading is said, but took nothing from it.
        if lost and not result["error"]:
            result["error"] = lost
        obw_live.publish(ctx.step.uid, result, self.settings.hold_s, self.settings.hold_s)
        return result

    def _after_read(self, row: Row) -> None:
        """Whether the last read can stand, right after it: sets the row's
        error when it cannot."""

    def _analysed(self, p: Any, cap: Any, loss: float, row: Optional[Row] = None) -> Row:
        """The row for a captured trace: the bandwidths, the verdict, the notes.
        Used for each live read during the hold and for the final one."""
        row = dict(row) if row is not None else {**self.blank_row(p), "ok": True, "status": 0}
        freq_hz = round(p.freq_mhz * 1_000_000)
        row["trace_dbm"] = [round(v, 2) for v in cap.values_dbm]
        row["trace_start_hz"] = cap.start_hz
        row["trace_stop_hz"] = cap.stop_hz
        try:
            r = compute_obw(cap.values_dbm, cap.start_hz, cap.stop_hz, percent=p.percent, x_db=p.x_db,
                            rbw_hz=cap.rbw_hz or p.rbw_hz)
        except ValueError as e:
            row["ok"] = False
            row["error"] = f"OBW: {e}"
            return row
        # Widths and edges are relative: path loss moves only the levels.
        row.update({
            "obw_hz": r.obw_hz, "obw_low_hz": r.low_hz, "obw_high_hz": r.high_hz,
            "center_offset_hz": r.center_hz - freq_hz,
            "xdb_hz": r.xdb_hz, "xdb_low_hz": r.xdb_low_hz, "xdb_high_hz": r.xdb_high_hz,
            "peak_dbm": r.peak_dbm + loss, "peak_hz": r.peak_hz,
            "channel_power_dbm": None if r.channel_power_dbm is None else r.channel_power_dbm + loss,
            "noise_floor_dbm": r.noise_floor_dbm, "rbw_hz": cap.rbw_hz,
        })
        notes = list(r.warnings)
        try:
            verdict, fails = judge_obw(r, p)
            row["verdict"] = verdict
            notes = fails + notes
        except Unmeasured as e:
            row["error"] = str(e)
        row["note"] = "; ".join(notes)
        return row

    async def after(self) -> None:
        await super().after()  # type: ignore[misc]
        obw_live.clear()
        try:
            await self.ctx.rig.obw_end()
        except Exception as e:
            self.ctx.note(f"could not hand the analyzer back: {message(e)}", "warn")


class LoraObw(_ObwSteps, _LoraBase):
    @property
    def points(self) -> list[ObwPoint]:
        return [ObwPoint(**p) for p in self.ctx.step.points]

    def step_timeout_s(self) -> float:
        return self.ctx.settle_s + self.settings.hold_s + LORA_OVERHEAD_S + _OBW_ANALYZER_S

    def _signal(self, p: ObwPoint) -> Row:
        return {"freq_mhz": p.freq_mhz, "set_power_dbm": p.power_dbm, "bandwidth": p.bandwidth, "datarate": p.datarate}

    async def _key(self, p: ObwPoint) -> TxResult:
        return await self.ctx.rig.lora_modulated(
            p.bandwidth, round(p.freq_mhz * 1_000_000), p.power_dbm, MODEM_LORA, p.datarate)

    async def _unkey(self, p: ObwPoint, row: Row) -> None:
        try:
            await self.ctx.rig.stop()
        except Exception:
            pass  # reported by the end-of-run stop


#: Consecutive CW commands that raised before a Mode Sweep step gives up: the
#: DUT link is gone. As _LINK_FAIL_LIMIT in backend/sweep/runner.py.
_MODE_SWEEP_LINK_FAILS = 3


class ModeSweep(Executor):
    """LoRa Mode Sweep: the CW command over HpMax x PaDutyCycle x Power at one
    frequency, power and current read at each, as backend/sweep/runner.py
    walks it -- here as a step, so it is corrected by its setup's path loss
    (per point, where the page's own run takes one figure) and read through
    the instrument buses rather than sessions of its own.

    Not judged: a sweep maps the PA, it has no limits. Its rows say N/A.

    No stop between points, as the sweep: the DUT takes a new CW while keyed,
    and measured on the bench a stop made no difference to the readings, only
    cost 1.5 s a point. Keyed down at the end of the step, and on Stop.
    """

    def __init__(self, ctx: StepCtx) -> None:
        super().__init__(ctx)
        #: CW commands that raised in a row.
        self._fails = 0
        self._last_error: Optional[str] = None

    @property
    def points(self) -> list[ModeSweepPoint]:
        return [ModeSweepPoint(**p) for p in self.ctx.step.points]

    @property
    def settings(self) -> ModeSweepSettings:
        return self.ctx.step.mode_sweep or ModeSweepSettings()

    def step_timeout_s(self) -> float:
        return self.ctx.settle_s + LORA_OVERHEAD_S

    def blank_row(self, p: ModeSweepPoint) -> Row:
        # The sweep's own row fields (sweep/models.py ResultRow), so the Mode
        # Sweep page's words for them carry over; the hex frames are not kept.
        return {
            "freq_hz": round(p.freq_mhz * 1_000_000), "freq_mhz": p.freq_mhz,
            "power_dbm_setting": p.power_dbm, "pa_duty_cycle": p.pa_duty_cycle, "hp_max": p.hp_max,
            "pa_mode": p.pa_mode, "tx_power_dbm": None, "tx_power_dbm_raw": None,
            "current_a": None, "voltage_v": None, "verdict": None, "ok": False, "status": None, "error": None,
        }

    async def before_item(self, p: ModeSweepPoint, i: int) -> None:
        # Several commands failed in a row: the link is gone, and every point
        # after would fail in milliseconds and the step still read finished.
        if self._fails >= _MODE_SWEEP_LINK_FAILS:
            raise RuntimeError(
                f"DUT not answering: {_MODE_SWEEP_LINK_FAILS} commands failed in a row, last: {self._last_error}"
            )

    async def measure(self, p: ModeSweepPoint) -> Row:
        ctx = self.ctx
        row = self.blank_row(p)
        if ctx.cancel.is_set():
            return row
        freq_hz = row["freq_hz"]
        try:
            try:
                tx = await ctx.rig.lora_cw(freq_hz, p.power_dbm, p.pa_duty_cycle, p.hp_max, p.pa_mode)
            except Exception as e:
                self._fails += 1
                self._last_error = message(e)
                raise
            self._fails = 0
            row["ok"] = tx.ok
            row["status"] = tx.status
            if not tx.ok:
                # A refusal still measures cleanly as "no signal"; said so,
                # rather than a reading of an unpowered DUT.
                row["error"] = f"DUT rejected the command (status={tx.status})"
            await ctx.sleep(ctx.settle_s)
            if ctx.cancel.is_set():
                return row
            m = await ctx.rig.measure(
                freq_hz, ctx.step.power, p.power_dbm - ctx.expected_loss(p.freq_mhz),
                current=self.settings.measure_current,
            )
            loss = ctx.loss(p.freq_mhz)
            row["tx_power_dbm_raw"] = m.power_dbm
            row["tx_power_dbm"] = None if m.power_dbm is None else m.power_dbm + loss
            _keep_trace(row, m, loss)
            if self.settings.measure_current:
                row["current_a"] = m.current_a
                row["voltage_v"] = m.voltage_v
            if m.error and not row["error"]:
                row["error"] = m.error
        except Exception as e:
            row["error"] = None if ctx.cancel.is_set() else message(e)
        return row

    async def after(self) -> None:
        try:
            await self.ctx.rig.stop()
        except Exception:
            pass  # reported by the end-of-run stop

    async def on_stop(self) -> None:
        try:
            await self.ctx.rig.stop()
        except Exception as e:
            self.ctx.note(f"stop failed: {message(e)}", "error")


# ---------------------------------------------------------------- LTE


class _LteBase(Executor):
    def __init__(self, ctx: StepCtx) -> None:
        super().__init__(ctx)
        #: The point keyed and not yet aborted, for Stop and the step's end.
        self._live: Optional[Any] = None

    def step_timeout_s(self) -> float:
        return self.ctx.settle_s + LTE_OVERHEAD_S

    async def _test(self, p: Any, start: bool):
        raise NotImplementedError

    async def before(self) -> None:
        # Once for the whole run: the boot is ~10 s. Cycling rather than
        # skipping when the modem looks up means the sweep starts from a modem
        # in a known state, with nothing left running on it.
        self.ctx.note("restarting the modem")
        try:
            await self.ctx.rig.lte_modem_off()
        except Exception as e:
            # Most likely already down, which is where this was going.
            self.ctx.note(f"LTE modem off (run start) failed: {message(e)}", "warn")
        r = await self.ctx.rig.lte_modem_on()
        if not r.ok:
            raise RuntimeError(f"modem on rejected (status {r.status})")

    async def measure(self, p: Any) -> Row:
        """Test on -> settle -> read power/CC -> abort.

        The abort is not tidiness: the modem takes one test at a time and
        drops a START that arrives while another runs, so without it every
        later point would silently measure this one's channel.
        """
        ctx = self.ctx
        row = self.blank_row(p)
        if ctx.cancel.is_set():
            return row
        try:
            tx = await self._test(p, True)
            row["ok"] = tx.ok
            row["status"] = tx.status
            if not tx.ok:
                row["error"] = f"tx status={tx.status}"
            else:
                self._live = p
                await ctx.sleep(ctx.settle_s)
                if ctx.cancel.is_set():
                    return row
                m = await ctx.rig.measure(
                    round(p.freq_mhz * 1e6), ctx.step.power, p.power_dbm - ctx.expected_loss(p.freq_mhz),
                )
                _reading_into(row, m)
                loss = ctx.loss(p.freq_mhz)
                row["measured_dbm"] = None if m.power_dbm is None else m.power_dbm + loss
                row["verdict"] = verdict_within_margin(row["measured_dbm"], p.power_dbm, p.margin_db)
                _keep_trace(row, m, loss)
                if m.error:
                    row["error"] = m.error
        except Exception as e:
            row["error"] = None if ctx.cancel.is_set() else message(e)
        finally:
            try:
                await self._test(p, False)
                self._live = None
            except Exception:
                pass  # reported by the end-of-run abort
        return row

    async def _abort_live(self) -> None:
        live = self._live
        if live is None:
            return
        try:
            await self._test(live, False)
        except Exception as e:
            self.ctx.note(f"abort failed: {message(e)}", "error")
        self._live = None

    async def after(self) -> None:
        await self._abort_live()

    async def on_stop(self) -> None:
        await self._abort_live()


class LteCw(_LteBase):
    @property
    def points(self) -> list[LteCwPoint]:
        return [LteCwPoint(**p) for p in self.ctx.step.points]

    def blank_row(self, p: LteCwPoint) -> Row:
        return {
            "earfcn": p.earfcn, "band": p.band, "freq_mhz": p.freq_mhz, "set_power_dbm": p.power_dbm,
            "measured_dbm": None, "measured_dbm_raw": None, "current_a": None, "voltage_v": None,
            "margin_db": p.margin_db, "verdict": None, "ok": False, "status": None, "error": None,
        }

    async def _test(self, p: LteCwPoint, start: bool):
        return await self.ctx.rig.lte_cw(p.earfcn, p.power_dbm, start)


class LteModulated(_LteBase):
    @property
    def points(self) -> list[LteModPoint]:
        return [LteModPoint(**p) for p in self.ctx.step.points]

    def blank_row(self, p: LteModPoint) -> Row:
        return {
            "earfcn": p.earfcn, "band": p.band, "freq_mhz": p.freq_mhz, "set_power_dbm": p.power_dbm,
            "bandwidth": p.bandwidth, "mcs": p.mcs, "rb_count": p.rb_count,
            "measured_dbm": None, "measured_dbm_raw": None, "current_a": None, "voltage_v": None,
            "margin_db": p.margin_db, "verdict": None, "ok": False, "status": None, "error": None,
        }

    async def _test(self, p: LteModPoint, start: bool):
        return await self.ctx.rig.lte_modulated(p.earfcn, p.power_dbm, p.bandwidth, p.mcs, p.rb_count, start)


class LteObw(_ObwSteps, LteModulated):
    """LTE occupied bandwidth: LTE Modulated's signal, held on the air for the
    max hold rather than for one power read."""

    @property
    def points(self) -> list[LteObwPoint]:
        return [LteObwPoint(**p) for p in self.ctx.step.points]

    def step_timeout_s(self) -> float:
        return self.ctx.settle_s + self.settings.hold_s + LTE_OVERHEAD_S + _OBW_ANALYZER_S

    def _signal(self, p: LteObwPoint) -> Row:
        return {
            "earfcn": p.earfcn, "band": p.band, "freq_mhz": p.freq_mhz, "set_power_dbm": p.power_dbm,
            "bandwidth": p.bandwidth, "mcs": p.mcs, "rb_count": p.rb_count,
        }

    async def _test(self, p: LteObwPoint, start: bool):
        return await self.ctx.rig.lte_modulated(
            p.earfcn, p.power_dbm, p.bandwidth, p.mcs, p.rb_count, start, hold=True)

    async def _key(self, p: LteObwPoint) -> TxResult:
        tx = await self._test(p, True)
        if tx.ok:
            self._live = p
        return tx

    async def _unkey(self, p: LteObwPoint, row: Row) -> None:
        # Always, as every LTE point: the modem drops a START that arrives
        # while another test runs.
        try:
            await self._test(p, False)
            self._live = None
        except Exception:
            pass  # reported by the end-of-run abort


# ---------------------------------------------------------------- BLE


class BleCw(Executor):
    def __init__(self, ctx: StepCtx) -> None:
        super().__init__(ctx)
        #: Set by a point whose DUT did not come back; the next point ends the run.
        self._lost: Optional[str] = None
        #: Longest time yet, from a tone's start being sent to its reading
        #: finishing -- what an auto tone is sized from.
        self._slowest_window: Optional[float] = None
        #: The auto tone last used, so a change is noted once.
        self._last_auto: Optional[int] = None
        #: The tone power of the point before, or None before the first one
        #: measured: of the step, of a continued run or of a rerun, where the
        #: points before it in the plan say nothing of what the DUT is on.
        self._prev_power: Optional[int] = None

    @property
    def points(self) -> list[BlePoint]:
        return [BlePoint(**p) for p in self.ctx.step.points]

    def step_timeout_s(self) -> float:
        tone = AUTO_TONE_MAX_S if self.ctx.step.tone_s is None else self.ctx.step.tone_s
        return tone + 0.2 + _BLE_RELINK_S + _BLE_MEASURE_HEADROOM_S

    def blank_row(self, p: BlePoint) -> Row:
        return {
            "channel": p.channel, "freq_mhz": p.freq_mhz, "power_param": p.power,
            "measured_dbm": None, "measured_dbm_raw": None, "current_a": None, "voltage_v": None,
            "min_dbm": p.min_dbm, "max_dbm": p.max_dbm, "verdict": None,
            "status": None, "ok": False, "error": None,
        }

    async def before_item(self, p: BlePoint, i: int) -> None:
        # A DUT that did not come back from the last point ends the run here,
        # rather than failing every point after it in milliseconds.
        if self._lost:
            raise RuntimeError(self._lost)
        prev, self._prev_power = self._prev_power, p.power
        if prev == p.power:
            return
        # The first point (of the step, or of a continued run) asks the DUT
        # afresh rather than trusting what an earlier step believed, but
        # resets only if the power differs. It used to reset unconditionally,
        # and a reset is a reboot: it took the LTE modem down whenever a
        # sequence moved from LTE to BLE, though the DUT was already on the
        # power. The read-back is the DUT's own word, so nothing is assumed.
        if prev is None:
            await self.ctx.ble.read_power()
        if self.ctx.ble.power == p.power:
            self.ctx.note(f"tone power {p.power}: the DUT is on it already, no reset")
            return
        self.ctx.note(f"tone power {p.power}: resetting the DUT")
        await self.ctx.ble.ensure_power(p.power)

    async def measure(self, p: BlePoint) -> Row:
        """Tone on -> settle -> read power/CC -> wait out the tone -> relink."""
        ctx = self.ctx
        row = self.blank_row(p)
        if ctx.cancel.is_set():
            return row
        started = False
        auto = ctx.step.tone_s is None
        tone_s = auto_tone_seconds(self._slowest_window) if auto else ctx.step.tone_s
        if auto and tone_s != self._last_auto:
            w = self._slowest_window
            ctx.note(
                f"auto tone: {tone_s} s for the first point, until a reading has been timed" if w is None
                else f"auto tone: {tone_s} s per point (slowest reading finished {w / 1000:.1f} s into its tone)"
            )
            self._last_auto = tone_s
        try:
            r = await self._start(p, tone_s)
            started = True
            # Unanswered is the expected shape: the link goes with the tone.
            row["status"] = r.status if r.acknowledged else None
            await ctx.sleep(ctx.settle_s)
            if ctx.cancel.is_set():
                return row
            loss = ctx.loss(p.freq_mhz)
            read_start = ctx.mono_ms()
            m = await ctx.rig.measure(round(p.freq_mhz * 1e6), ctx.step.power, None)
            # Less the trace, which is read out after the sweep: the readings
            # were done by then, and the tone need not outlast it.
            read_ms = ctx.mono_ms() - read_start - m.trace_ms
            _reading_into(row, m)
            row["measured_dbm"] = None if m.power_dbm is None else m.power_dbm + loss
            row["verdict"] = verdict_of(row["measured_dbm"], p.min_dbm, p.max_dbm)
            row["ok"] = not m.error
            if m.error:
                row["error"] = m.error
            # A late read keeps its numbers, so it can be seen for what it
            # was, but is not judged or counted as measured.
            read_end = ctx.now_ms() - m.trace_ms
            until = ctx.ble.until_ms
            off_air = off_air_reason(read_end, until, read_ms)
            if off_air:
                row["ok"] = False
                row["verdict"] = None
                row["error"] = f"{off_air}; {m.error}" if m.error else off_air
            _keep_trace(row, m, loss)
            # From when the start went out: everything the tone has to outlast.
            if until is not None:
                span = read_end - (until - tone_s * 1000)
                self._slowest_window = max(self._slowest_window or 0, span)
        except Exception as e:
            row["error"] = None if ctx.cancel.is_set() else message(e)
        finally:
            if started:
                try:
                    await ctx.ble.finish_tone()
                except Exception as e:
                    lost = f"DUT did not come back after the tone: {message(e)}"
                    self._lost = lost
                    row["ok"] = False
                    if not row["error"]:
                        row["error"] = lost
        return row

    async def _start(self, p: BlePoint, duration_s: int):
        """Put the DUT on air for the point. A tone here; BleModulated sends
        packets, and the rest of the point is the same."""
        return await self.ctx.ble.tone(p.channel, duration_s)

    async def after(self) -> None:
        # A tone left on air -- a point abandoned by its timeout -- is waited
        # out, so the step ends with the DUT back on the link.
        await self.ctx.ble.finish_tone()

    async def on_stop(self) -> None:
        until = self.ctx.ble.until_ms
        if until is not None:
            left = max(0, round((until - self.ctx.now_ms()) / 1000 + 0.499))
            self.ctx.note(
                f"Stopping. The tone on air cannot be cut short; reconnecting when it ends in {left} s", "warn",
            )


class BleModulated(BleCw):
    """BLE CW with modulated test packets in place of the tone. The DUT is
    off the link for them just the same, so timing, relink and the auto
    duration are all the tone's."""

    async def _start(self, p: BlePoint, duration_s: int):
        pk = self.ctx.step.ble_packets
        if pk is None:
            # Refused at the route (api/sequence.py); here for a direct caller.
            raise RuntimeError("no packet settings for the BLE Modulated step")
        return await self.ctx.ble.packets(
            p.channel, duration_s, pk.data_length, pk.payload_pattern, pk.phy_type,
        )


#: The level a BLE point is ranged for: its power is a firmware parameter, not
#: dBm, so the most a BLE DUT here is taken to put out.
_BLE_OBW_EXPECTED_DBM = 10.0
#: Packets on the air past the settle and the hold, for the last trace read.
#: Mirrored by OBW_AIR_MARGIN_S in frontend/src/tests/radioObw/radioObwTests.ts.
BLE_OBW_MARGIN_S = 8
_BLE_AIR_MAX_S = 255


class BleObw(_ObwSteps, BleModulated):
    """BLE occupied bandwidth: BLE Modulated's packets, long enough for the
    hold. They cannot be stopped once started, and when they end the DUT
    advertises on 2402, 2426 and 2480 MHz, which a max hold would catch: the
    hold runs on the clock and a trace read too late is not judged."""

    _hold_by_clock = True

    @property
    def points(self) -> list[BleObwPoint]:
        return [BleObwPoint(**p) for p in self.ctx.step.points]

    def _air_s(self) -> int:
        return min(_BLE_AIR_MAX_S, math.ceil(self.ctx.settle_s + self.settings.hold_s) + BLE_OBW_MARGIN_S)

    def step_timeout_s(self) -> float:
        return self._air_s() + _BLE_RELINK_S + _BLE_MEASURE_HEADROOM_S + _OBW_ANALYZER_S

    def _signal(self, p: BleObwPoint) -> Row:
        return {"channel": p.channel, "freq_mhz": p.freq_mhz, "power_param": p.power}

    def _ref_level(self, p: BleObwPoint) -> float:
        return ref_level_for(_BLE_OBW_EXPECTED_DBM - self.ctx.expected_loss(p.freq_mhz))

    async def _key(self, p: BleObwPoint) -> TxResult:
        r = await self._start(p, self._air_s())
        # Unanswered is the expected shape: the link goes with the packets.
        # A refusal raises (ble_link.py).
        return TxResult(ok=True, status=r.status if r.acknowledged and r.status is not None else 0)

    def _after_read(self, row: Row) -> None:
        until = self.ctx.ble.until_ms
        now = self.ctx.now_ms()
        if until is not None and now > until:
            row["ok"] = False
            row["error"] = (f"the trace was read {(now - until) / 1000:.1f} s after the packets ended, so it may hold "
                            "the DUT's advertising; shorten the hold")

    async def _unkey(self, p: BleObwPoint, row: Row) -> None:
        # A no-op with nothing on the air.
        try:
            await self.ctx.ble.finish_tone()
        except Exception as e:
            lost = f"DUT did not come back after the packets: {message(e)}"
            self._lost = lost
            row["ok"] = False
            if not row["error"]:
                row["error"] = lost


# ---------------------------------------------------------------- Frequency accuracy


class _SupplySteps:
    """A radio's CW points at each of several DC supply voltages: the points as
    they are, repeated per voltage, with the analyzer's output moved between
    them. Mixed in front of the radio's own executor (LoraCw, LteCw, BleCw),
    whose keying, reading and judging it leaves as they are.

    The supply moves only between points, with the DUT keyed down (every
    point ends with a stop or an abort), and only when the next point's
    voltage differs: the page orders the points voltage by voltage. At the
    end it goes back to the setpoint it had before the step, however the
    step ended, so the DUT is not left at an extreme for the next test.
    """

    #: The point model, the radio's own plus `supply_v`.
    POINT: Any = None
    ctx: StepCtx

    def __init__(self, ctx: StepCtx) -> None:
        super().__init__(ctx)  # type: ignore[call-arg]
        #: What the supply was set to before the step, restored at the end.
        self._restore: Optional[float] = None
        #: What this step last set; None until it sets one.
        self._applied: Optional[float] = None

    @property
    def points(self) -> list[Any]:
        return [self.POINT(**p) for p in self.ctx.step.points]

    @property
    def supply(self) -> SupplySettings:
        s = self.ctx.step.supply
        if s is None:   # refused by api/sequence.py; here for the runner's tests
            raise RuntimeError("no supply settings")
        return s

    def blank_row(self, p: Any) -> Row:
        return {"supply_v": p.supply_v, **super().blank_row(p)}  # type: ignore[misc]

    async def before(self) -> None:
        on, v = await self.ctx.rig.supply_get()
        # Off, the DUT is not powered from the analyzer, or not at all:
        # stepping a supply nothing draws from would read as a pass at every
        # voltage. Switching it on is the operator's call (the sidebar).
        if not on:
            raise RuntimeError("the DC supply is off. Switch it on in the sidebar first: this test steps its voltage")
        self._restore = v if v is not None else self.supply.nominal_v
        await super().before()  # type: ignore[misc]

    async def before_item(self, p: Any, i: int) -> None:
        # The supply first: a BLE power change reboots the DUT, and it should
        # come back up at the voltage it is about to be measured at.
        if self._applied is None or abs(p.supply_v - self._applied) >= 1e-6:
            await self.ctx.rig.supply_set(p.supply_v)
            self._applied = p.supply_v
            self.ctx.note(f"supply set to {p.supply_v:g} V")
            await self.ctx.sleep(self.supply.settle_ms / 1000)
        await super().before_item(p, i)  # type: ignore[misc]

    async def after(self) -> None:
        await super().after()  # type: ignore[misc]
        if self._applied is None or self._restore is None or abs(self._applied - self._restore) < 1e-6:
            return
        try:
            await self.ctx.rig.supply_set(self._restore)
            self._applied = self._restore
            self.ctx.note(f"supply back to {self._restore:g} V")
        except Exception as e:
            # Said plainly: the DUT is still at the last test voltage.
            self.ctx.note(f"could not put the supply back to {self._restore:g} V, it is still at "
                          f"{self._applied:g} V: {message(e)}", "error")


class SupplyCw(_SupplySteps, LoraCw):
    """LoRa CW at each supply voltage."""

    POINT = SupplyCwPoint


class LteSupplyCw(_SupplySteps, LteCw):
    """LTE CW at each supply voltage. The modem is restarted once, before the
    first voltage, as for LTE CW."""

    POINT = LteSupplyPoint


class BleSupplyCw(_SupplySteps, BleCw):
    """BLE CW at each supply voltage."""

    POINT = BleSupplyPoint


class _FreqAccuracy(Executor):
    """Key a CW carrier, zoom the analyzer in on it stage by stage, judge its
    error in ppm, key it down. As backend/api/freq_accuracy.py runs a plan
    from its own page, through the same zoom (freqacc/zoom.py) on the same
    analyzer bus; the page's run and a step's are one at a time between them.

    LoRa keys LoRa power, LTE the LTE CW test held for minutes (a 10 Hz RBW
    sweep alone runs tens of seconds), aborted once the point is measured.
    """

    lte = False

    def __init__(self, ctx: StepCtx) -> None:
        super().__init__(ctx)
        #: The point keyed and not yet keyed down, for Stop and the step's end.
        self._live: Optional[FreqPoint] = None

    @property
    def settings(self) -> FreqSettings:
        f = self.ctx.step.freq
        if f is None:
            raise RuntimeError("no zoom stages for this frequency accuracy step")
        return f

    @property
    def points(self) -> list[FreqPoint]:
        return [FreqPoint(**p) for p in self.ctx.step.points]

    def _stage_limits(self) -> list[Optional[float]]:
        f = self.settings
        return [f.stage_limits_ppm[i] if i < len(f.stage_limits_ppm) else None for i in range(len(f.stages))]

    def step_timeout_s(self) -> float:
        # Each stage: its settle, then a sweep as long as its span and RBW
        # make it, with the margin the page's run allows a stage.
        per = sum(self.ctx.settle_s + sweep_timeout_s(st.span_hz, st.rbw_hz) + 15.0 for st in self.settings.stages)
        return per + (LTE_OVERHEAD_S if self.lte else LORA_OVERHEAD_S)

    def blank_row(self, p: FreqPoint) -> Row:
        # The page's own result fields (AutoResult in
        # frontend/src/tests/freqAccuracy/AutomationPanel.tsx), so its table,
        # export and report read a step's rows as they read the page's.
        return {
            "freqMhz": p.freq_mhz, "earfcn": p.earfcn, "power": p.power_dbm, "paMode": p.pa_mode,
            "limitPpm": p.limit_ppm, "stagePpm": [], "stageLimits": self._stage_limits(),
            "measuredHz": None, "errorHz": None, "errorPpm": None, "levelDbm": None,
            "note": "", "verdict": None, "error": None,
        }

    async def before(self) -> None:
        await self.ctx.rig.zoom_begin()
        if self.lte:
            # As the page's run: down first and unconditionally -- nothing
            # reports the modem's state, and a test left on it would swallow
            # the first START.
            self.ctx.note("restarting the modem")
            try:
                await self.ctx.rig.lte_modem_off()
            except Exception as e:
                self.ctx.note(f"LTE modem off (run start) failed: {message(e)}", "warn")
            r = await self.ctx.rig.lte_modem_on()
            if not r.ok:
                raise RuntimeError(f"the LTE modem did not come up (status {r.status})")

    async def _key(self, p: FreqPoint, on: bool):
        rig = self.ctx.rig
        if self.lte:
            if p.earfcn is None:
                raise RuntimeError("an LTE point needs an EARFCN")
            return await rig.lte_cw(p.earfcn, p.power_dbm, on, hold=True)
        if on:
            return await rig.lora_power(round(p.freq_mhz * 1_000_000), int(p.power_dbm), p.pa_mode)
        await rig.stop()
        return None

    async def measure(self, p: FreqPoint) -> Row:
        ctx = self.ctx
        row = self.blank_row(p)
        if ctx.cancel.is_set():
            return row
        nominal = round(p.freq_mhz * 1_000_000)
        warnings: list[str] = []
        try:
            # Live before the command goes out: it is keyed down after
            # whether or not it was answered -- a timeout does not prove the
            # DUT did not key.
            self._live = p
            tx = await self._key(p, True)
            if not tx.ok:
                raise RuntimeError(f"the DUT refused the CW command (status {tx.status})")
            await ctx.rig.zoom_prepare(ref_level_for(p.power_dbm))
            # Keyed once for the whole zoom: each stage narrows the span
            # around the peak the one before centred.
            center = float(nominal)
            last: Optional[dict] = None
            for n, st in enumerate(self.settings.stages, start=1):
                if ctx.cancel.is_set():
                    return row
                await ctx.rig.zoom_setup(n, st, center if n == 1 else None)
                # After every re-centre and span change; on stage 1 also the
                # carrier's own settling time.
                await ctx.sleep(ctx.settle_s)
                if ctx.cancel.is_set():
                    return row
                last = await ctx.rig.zoom_measure(n, center, st)
                row["stagePpm"].append((last["marker_hz"] - nominal) / nominal * 1e6)
                if last.get("warning"):
                    warnings.append(last["warning"])
                center = last["marker_hz"]
                # The first stage only: it is centred on the nominal, the same
                # for every unit. The later ones sit on each unit's own peak.
                if n == 1 and last.get("trace"):
                    row["spectrum"] = snapshot.for_row(last["trace"], 0)
            assert last is not None
            err = last["marker_hz"] - nominal
            row["measuredHz"] = last["marker_hz"]
            row["errorHz"] = err
            row["errorPpm"] = err / nominal * 1e6
            row["levelDbm"] = last.get("level_dbm")
            row["verdict"] = point_verdict(row["errorPpm"], p.limit_ppm, row["stagePpm"], row["stageLimits"])
        except Exception as e:
            # A cancelled request is the operator stopping, not a fault.
            row["error"] = None if ctx.cancel.is_set() else message(e)
        finally:
            await self._down()
        row["note"] = row["error"] or " ".join(warnings)
        return row

    async def _down(self) -> None:
        live = self._live
        if live is None:
            return
        try:
            await self._key(live, False)
        except Exception as e:
            self.ctx.note(f"keying the DUT down failed: {message(e)}", "error")
        self._live = None

    async def after(self) -> None:
        await self._down()
        try:
            await self.ctx.rig.zoom_end()
        except Exception:
            pass  # the results stand regardless, as on the page

    async def on_stop(self) -> None:
        if self.lte:
            await self._down()
            return
        # LoRa: stop whatever is on air, live point or not.
        try:
            await self.ctx.rig.stop()
        except Exception as e:
            self.ctx.note(f"stop failed: {message(e)}", "error")


class LoraFreqAccuracy(_FreqAccuracy):
    lte = False


class LteFreqAccuracy(_FreqAccuracy):
    lte = True


EXECUTORS: dict[str, type[Executor]] = {
    "power": LoraCw,
    "modulated": LoraModulated,
    "lte-cw": LteCw,
    "lte-modulated": LteModulated,
    "ble-cw": BleCw,
    "ble-modulated": BleModulated,
    "freq-accuracy": LoraFreqAccuracy,
    "lte-freq-accuracy": LteFreqAccuracy,
    "lora-obw": LoraObw,
    "lte-obw": LteObw,
    "ble-obw": BleObw,
    "power-sweep": ModeSweep,
    "supply-cw": SupplyCw,
    "lte-supply-cw": LteSupplyCw,
    "ble-supply-cw": BleSupplyCw,
}

PROTOCOL_OF: dict[str, str] = {
    "power": "LoRa", "modulated": "LoRa", "lte-cw": "LTE", "lte-modulated": "LTE", "ble-cw": "BLE",
    "ble-modulated": "BLE",
    "freq-accuracy": "LoRa", "lte-freq-accuracy": "LTE", "lora-obw": "LoRa", "power-sweep": "LoRa",
    "lte-obw": "LTE", "ble-obw": "BLE",
    "supply-cw": "LoRa", "lte-supply-cw": "LTE", "ble-supply-cw": "BLE",
}
