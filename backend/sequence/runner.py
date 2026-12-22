"""Test Sequence run engine: several sweeps, one after another, in the backend.

It lives here, not in the page, for the reason Load Pull's runner does: a
browser loop dies with its tab, mid-point, sometimes with the DUT keyed. Now a
tab can close or reload and the run goes on; the page re-attaches by polling
`status`. And as a run the backend holds, it is guarded against every other
(`api/runs.py`), which a browser loop never was.

    per step:     re-cable pause if its bench setup differs, then its points
    per point:    as the step's executor does it (steps.py)
    at the end:   the rig left idle, however the run ended

A step that measured and missed its limits is a result: the run carries on.
A step that raises -- a modem that will not start, a DUT that did not come
back -- ends the run, since the next step would meet the same DUT.

One run at a time, tracked by the module-level `runner`.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Optional, Protocol

from ..sweep.models import RunState
from .ble_link import BleLink
from .models import Current, Note, PathLoss, RecablePrompt, SequenceIn, SequenceStatus, SetupId, StepIn, StepOutcome
from .rig import Rig
from .steps import EXECUTORS, PROTOCOL_OF, Executor, Row, StepCtx, message

log = logging.getLogger(__name__)

#: How long shutdown waits for the run to stop and key the DUT down. As the
#: other runners (sweep/runner.py _SHUTDOWN_GRACE_S).
_SHUTDOWN_GRACE_S = 15.0
#: Notes kept for the page; it reads only the ones it has not seen.
_NOTES_KEPT = 200

_SETUP_NAMES = {"main": "Main", "ble": "BLE"}


class Clock(Protocol):
    def now_ms(self) -> float: ...
    def mono_ms(self) -> float: ...
    async def sleep(self, seconds: float, cancel: Optional[asyncio.Event] = None) -> None: ...


class RealClock:
    def now_ms(self) -> float:
        return time.time() * 1000

    def mono_ms(self) -> float:
        return time.monotonic() * 1000

    async def sleep(self, seconds: float, cancel: Optional[asyncio.Event] = None) -> None:
        if seconds <= 0:
            return
        if cancel is None:
            await asyncio.sleep(seconds)
            return
        # A settle Stop cuts short.
        try:
            await asyncio.wait_for(cancel.wait(), seconds)
        except asyncio.TimeoutError:
            pass


@dataclass
class _Ctx:
    seq: SequenceIn
    rig: Rig
    clock: Clock
    state: RunState = RunState.RUNNING
    outcomes: list[StepOutcome] = field(default_factory=list)
    rows: dict[str, list[Row]] = field(default_factory=dict)
    current: Optional[Current] = None
    bench: Optional[SetupId] = None
    notes: list[Note] = field(default_factory=list)
    note_seq: int = 0
    started_at: Optional[float] = None
    finished_at: Optional[float] = None
    error: Optional[str] = None
    ended: Optional[str] = None
    cancel: asyncio.Event = field(default_factory=asyncio.Event)
    cancel_reason: Optional[str] = None
    task: Optional[asyncio.Task] = None
    prompt: Optional[RecablePrompt] = None
    prompt_answer: Optional[asyncio.Future] = None
    prompt_seq: int = 0
    #: The step in flight's executor, for Stop to tell the DUT.
    executor: Optional[Executor] = None
    #: Protocols whose steps started, for leaving the rig idle.
    used: set[str] = field(default_factory=set)
    ble: Optional[BleLink] = None


def _verdict(passed: int, failed: int, errors: int) -> str:
    """FAIL leads: a step with one FAIL is a failed step whatever else it holds."""
    if failed:
        return "fail"
    if errors:
        return "error"
    if passed:
        return "pass"
    return "na"


def _loss_text(setup: str, loss: PathLoss) -> str:
    """"BLE table, 3 points, 20 dB default", for the log."""
    n = len(loss.points)
    return f"{_SETUP_NAMES[setup]} table, {n} point{'' if n == 1 else 's'}, {loss.default_db:g} dB default"


def _fmt_freq(test: str, mhz: float) -> str:
    return f"{mhz:.1f}" if test.startswith("lte") else f"{mhz:g}"


#: The step id a sweep page's own run goes by (frontend useAutomationRun).
PAGE_RUN_PREFIX = "run:"


class SequenceRunner:
    def __init__(self) -> None:
        self._ctx: Optional[_Ctx] = None
        self._lock = asyncio.Lock()

    # ---------- what the routes call ----------

    def status(self) -> SequenceStatus:
        ctx = self._ctx
        if ctx is None:
            return SequenceStatus()
        return SequenceStatus(
            state=ctx.state,
            steps=[o.model_copy() for o in ctx.outcomes],
            current=ctx.current.model_copy() if ctx.current else None,
            prompt=ctx.prompt,
            bench=ctx.bench,
            notes=list(ctx.notes),
            started_at=ctx.started_at,
            finished_at=ctx.finished_at,
            error=ctx.error,
            ended=ctx.ended if ctx.state != RunState.RUNNING else None,
            partial=ctx.seq.partial,
        )

    def running(self) -> bool:
        return self._ctx is not None and self._ctx.state == RunState.RUNNING

    def name(self) -> str:
        """What the run is, for an operator told it holds the rig: a sweep
        page's own run (one step, named after the page, "run:power") by its
        test; anything else is a Test Sequence."""
        ctx = self._ctx
        if ctx is not None and len(ctx.seq.steps) == 1 and ctx.seq.steps[0].uid.startswith(PAGE_RUN_PREFIX):
            return ctx.seq.steps[0].label
        return "Test Sequence"

    def rows(self, uid: str, since: int = 0) -> list[Row]:
        """A step's rows from index `since`."""
        if self._ctx is None:
            return []
        return [dict(r) for r in self._ctx.rows.get(uid, [])[since:]]

    async def start(self, seq: SequenceIn, rig: Rig, clock: Optional[Clock] = None) -> SequenceStatus:
        async with self._lock:
            if self.running():
                raise RuntimeError("A Test Sequence is already running")
            ctx = _Ctx(
                seq=seq, rig=rig, clock=clock or RealClock(), started_at=time.time(), bench=seq.bench,
                outcomes=[StepOutcome(uid=s.uid, planned=len(s.points)) for s in seq.steps],
            )
            ctx.ble = BleLink(
                rig, ctx.clock.now_ms, lambda s: ctx.clock.sleep(s), lambda m: self._note(ctx, m),
            )
            # RUNNING from here, not from inside the task, so a second start
            # arriving before the task runs is refused. Same race as the others.
            self._ctx = ctx
            ctx.task = asyncio.create_task(self._run(ctx))
            return self.status()

    async def cancel(self, reason: Optional[str] = None) -> SequenceStatus:
        ctx = self._ctx
        if ctx and ctx.state == RunState.RUNNING:
            if reason and ctx.cancel_reason is None:
                ctx.cancel_reason = reason
            ctx.cancel.set()
            # A run parked on a re-cable prompt must not sit there.
            self._answer(ctx, False)
            # Tell the DUT now rather than at the end of the point: abandoning
            # a point only ends our side of the conversation.
            ex = ctx.executor
            if ex is not None:
                try:
                    await ex.on_stop()
                except Exception as e:
                    log.warning("stop on cancel failed: %s", message(e))
        return self.status()

    def answer_prompt(self, seq: int, ok: bool) -> SequenceStatus:
        """The operator's reply to re-cable prompt `seq`. A stale reply -- to a
        prompt already answered from another tab -- is ignored."""
        ctx = self._ctx
        if ctx and ctx.prompt and ctx.prompt.seq == seq:
            self._answer(ctx, ok)
        return self.status()

    async def shutdown(self) -> None:
        """Stop a running sequence, and let it leave the rig idle, before the
        process releases the hardware under it."""
        ctx = self._ctx
        if ctx is None or ctx.state != RunState.RUNNING or ctx.task is None:
            return
        log.warning("Backend shutting down mid Test Sequence")
        await self.cancel("backend shut down mid-run")
        try:
            await asyncio.wait_for(asyncio.shield(ctx.task), _SHUTDOWN_GRACE_S)
        except Exception as e:
            log.warning("Test Sequence did not stop within %.0fs: %s", _SHUTDOWN_GRACE_S, e)

    # ---------- the run ----------

    def _note(self, ctx: _Ctx, msg: str, level: str = "info") -> None:
        ctx.note_seq += 1
        ctx.notes.append(Note(seq=ctx.note_seq, message=msg, level=level))
        del ctx.notes[:-_NOTES_KEPT]
        getattr(log, "warning" if level != "info" else "info")("sequence: %s", msg)

    @staticmethod
    def _answer(ctx: _Ctx, ok: bool) -> None:
        fut = ctx.prompt_answer
        if fut is not None and not fut.done():
            fut.set_result(ok)
        ctx.prompt = None
        ctx.prompt_answer = None

    async def _recable(self, ctx: _Ctx, step: StepIn) -> bool:
        """Wait for the operator to re-cable for `step`. Unbounded: it waits on
        a person, with the rig idle -- every step keys the DUT down at its end,
        so nothing transmits on the wrong cabling while it waits."""
        ctx.prompt_seq += 1
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        ctx.prompt_answer = fut
        ctx.prompt = RecablePrompt(
            seq=ctx.prompt_seq, step_uid=step.uid, from_setup=ctx.bench, to_setup=step.setup,
            path_loss=ctx.seq.loss_for(step.setup),
        )
        self._note(ctx, f"waiting to re-cable for {step.label}: "
                        f"{_SETUP_NAMES.get(ctx.bench or '', 'not known')} → {_SETUP_NAMES[step.setup]}")
        return await fut

    async def _run(self, ctx: _Ctx) -> None:
        final = RunState.DONE
        try:
            for i, step in enumerate(ctx.seq.steps):
                if ctx.cancel.is_set():
                    ctx.ended = "stopped"
                    break
                # Measured in full by the run this one continues: its rows
                # are carried over, and the bench is not moved for it.
                if step.rerun is None and step.start_at >= len(step.points) > 0:
                    self._carry(ctx, step, i)
                    continue
                if step.setup != ctx.bench:
                    ok = await self._recable(ctx, step)
                    if ctx.cancel.is_set():
                        ctx.ended = "stopped"
                        break
                    if not ok:
                        ctx.ended = "declined"
                        self._note(ctx, "stopped at a re-cable prompt", "warn")
                        break
                    ctx.bench = step.setup
                await self._run_step(ctx, step, i)
                out = ctx.outcomes[i]
                if ctx.cancel.is_set():
                    ctx.ended = "stopped"
                    break
                if out.message:
                    ctx.ended = "error"
                    ctx.error = out.message
                    break
            if ctx.ended in ("stopped", "declined"):
                final = RunState.CANCELLED
                if ctx.cancel_reason:
                    ctx.error = ctx.cancel_reason
            elif ctx.ended == "error":
                final = RunState.ERROR
        except Exception as e:
            final = RunState.ERROR
            ctx.ended = "error"
            ctx.error = message(e)
            log.exception("Test Sequence failed")
        finally:
            self._answer(ctx, False)
            ctx.current = None
            ctx.executor = None
            await self._leave_idle(ctx)
            ctx.finished_at = time.time()
            # Published last, once the rig is idle: the page stops polling when
            # the run leaves RUNNING, and a new run must not start while this
            # one is still tearing down.
            ctx.state = final
            log.info("Test Sequence ended: %s", final.value)

    def _carry(self, ctx: _Ctx, step: StepIn, index: int) -> None:
        """A step the continued run had finished: its rows and outcome as they
        were, without touching the rig."""
        out = ctx.outcomes[index]
        rows: list[Row] = [dict(r) for r in step.done_rows]
        ctx.rows[step.uid] = rows
        out.passed = sum(1 for r in rows if r.get("verdict") == "pass")
        out.failed = sum(1 for r in rows if r.get("verdict") == "fail")
        out.errors = sum(1 for r in rows if r.get("error"))
        out.measured = len(rows)
        out.ms = step.done_ms
        out.dut = step.dut
        out.verdict = _verdict(out.passed, out.failed, out.errors)

    async def _run_step(self, ctx: _Ctx, step: StepIn, index: int) -> None:
        out = ctx.outcomes[index]
        out.verdict = "running"
        prefix = f"step {index + 1} · {step.label}"
        clock = ctx.clock
        # The step's own setup's table: each cabling has its own loss.
        loss = ctx.seq.loss_for(step.setup)
        sctx = StepCtx(
            rig=ctx.rig, step=step, path_loss=loss, cancel=ctx.cancel,
            sleep=lambda s: clock.sleep(s, ctx.cancel), sleep_plain=lambda s: clock.sleep(s),
            now_ms=clock.now_ms, mono_ms=clock.mono_ms,
            note=lambda m, level="info": self._note(ctx, f"{prefix} · {m}", level),
            ble=ctx.ble,
        )
        ex = EXECUTORS[step.test](sctx)
        ctx.executor = ex
        ctx.used.add(PROTOCOL_OF[step.test])
        points = ex.points
        # Continue: the rows the stopped run measured come first, and the
        # points they cover are not measured again.
        start = min(step.start_at, len(points))
        # Rerun: only these points, each replacing its own row; the row it
        # had stays until the new one is measured, so Stop loses nothing.
        rerun = None if step.rerun is None else sorted(set(step.rerun))
        todo = list(range(start, len(points))) if rerun is None else rerun
        rows: list[Row] = [dict(r) for r in step.done_rows]
        ctx.rows[step.uid] = rows

        def progress(k: int) -> Current:
            """`k` of the points to do are done; a rerun counts only its own."""
            if rerun is None:
                return Current(uid=step.uid, index=index, done=start + k, total=len(points))
            return Current(uid=step.uid, index=index, done=k, total=len(todo))

        ctx.current = progress(0)
        out.dut = ctx.rig.dut() or step.dut
        timeout = ex.step_timeout_s()
        t0 = clock.mono_ms() - step.done_ms
        if rerun is not None:
            which = ", ".join(str(i + 1) for i in rerun)
            self._note(ctx, f"{prefix}: rerunning point{'' if len(rerun) == 1 else 's'} {which} of {len(points)}")
        elif start:
            self._note(ctx, f"{prefix}: continuing at point {start + 1} of {len(points)}")
        else:
            self._note(ctx, f"{prefix}: started, {len(points)} points")
        if ctx.seq.setups is not None:
            self._note(ctx, f"{prefix} · path loss: {_loss_text(step.setup, loss)}")

        def tally() -> None:
            out.passed = sum(1 for r in rows if r.get("verdict") == "pass")
            out.failed = sum(1 for r in rows if r.get("verdict") == "fail")
            out.errors = sum(1 for r in rows if r.get("error"))
            out.measured = len(rows)

        tally()
        remeasured = 0
        try:
            if step.supply_v is not None:
                await self._set_step_supply(sctx, step.supply_v)
            await ex.before()
            for k, i in enumerate(todo):
                p = points[i]
                if ctx.cancel.is_set():
                    break
                ctx.current = progress(k)
                # Deliberately untimed: it may wait on a reboot.
                await ex.before_item(p, i)
                if ctx.cancel.is_set():
                    break
                try:
                    row = await asyncio.wait_for(ex.measure(p), timeout)
                except asyncio.TimeoutError:
                    msg = f"point {i + 1} timed out after {timeout:.0f}s"
                    self._note(ctx, f"{prefix} · {msg}", "error")
                    row = {**ex.blank_row(p), "error": msg}
                # Stopped while this point was in flight: what came back is
                # partial, and recording it would read as a failed measurement
                # rather than the point the operator interrupted.
                if ctx.cancel.is_set():
                    break
                if rerun is None:
                    rows.append(row)
                else:
                    rows[i] = row
                    out.replaced += 1
                remeasured += 1
                tally()
        except Exception as e:
            out.message = f"step {index + 1} ({step.label}): {message(e)}"
            self._note(ctx, f"{prefix}: {message(e)}", "error")
        finally:
            try:
                await ex.after()
            except Exception as e:
                self._note(ctx, f"{prefix} · could not leave the DUT idle: {message(e)}", "error")
            ctx.executor = None

        tally()
        out.ms = round(clock.mono_ms() - t0)
        if rerun is not None:
            # The step's verdict is its table's, whatever became of the rerun:
            # a modem that would not start took no reading away. Why it ended
            # is the run's error.
            out.verdict = "stopped" if out.measured < out.planned else _verdict(out.passed, out.failed, out.errors)
            short = remeasured < len(todo)
            self._note(ctx, f"{prefix}: {remeasured}/{len(todo)} points measured again",
                       "warn" if short or out.errors else "info")
        elif out.message:
            out.verdict = "error"
        elif ctx.cancel.is_set() and out.measured < out.planned:
            out.verdict = "stopped"
            self._note(ctx, f"{prefix}: stopped after {out.measured}/{out.planned} points", "warn")
        else:
            out.verdict = _verdict(out.passed, out.failed, out.errors)
            self._note(ctx, f"{prefix}: finished, {out.measured}/{out.planned} points"
                            + (f", {out.errors} errors" if out.errors else ""),
                       "warn" if out.errors else "info")
        # Apart from the error count: a point that measured cleanly and missed
        # its limits is a result, not a fault.
        judged = out.passed + out.failed
        if judged:
            self._note(ctx, f"{prefix} · {out.passed}/{judged} points within limits",
                       "warn" if out.failed else "info")
        if sctx.uncalibrated:
            fl = ", ".join(_fmt_freq(step.test, f) for f in sorted(sctx.uncalibrated))
            table = f"the {_SETUP_NAMES[step.setup]} table's" if ctx.seq.setups is not None else "the"
            self._note(ctx, f"{prefix} · path loss not calibrated at {fl} MHz. Those points used {table} "
                            f"default {loss.default_db:g} dB and their measured power is only as "
                            "good as that figure.", "warn")

    @staticmethod
    async def _set_step_supply(sctx: StepCtx, volts: float) -> None:
        """A step's "Set supply voltage", before its first point keys the DUT.

        Read back rather than taken on trust: a setpoint the analyzer refused
        would otherwise measure the whole step at the old voltage and report
        it as the one asked for. Left set at the end, as a page's Send leaves
        it: the next step either sets its own or runs at this one.
        """
        rb = await sctx.rig.supply_voltage(volts)
        if rb is None:
            raise RuntimeError(f"could not read the supply setpoint back after setting {volts:g} V")
        if abs(rb - volts) > 0.0015:
            raise RuntimeError(f"supply set to {volts:g} V, but the analyzer reads {rb:.3f} V")
        sctx.note(f"supply set to {volts:g} V")

    async def _leave_idle(self, ctx: _Ctx) -> None:
        """Switch off what the run started, however it ended. Each part on its
        own: one that fails does not keep the others on."""
        done: list[str] = []
        if "LoRa" in ctx.used:
            try:
                await ctx.rig.stop()
                done.append("LoRa TX off")
            except Exception as e:
                self._note(ctx, f"LoRa stop at the end failed: {message(e)}", "error")
        if "LTE" in ctx.used:
            # The pages leave the modem on for the operator's next Send; a
            # sequence's end is the end of the bench's use.
            try:
                await ctx.rig.lte_modem_off()
                done.append("LTE modem off")
            except Exception as e:
                self._note(ctx, f"LTE modem off at the end failed: {message(e)}", "error")
        if "BLE" in ctx.used and ctx.ble is not None:
            try:
                await ctx.ble.finish_tone()
                done.append("BLE back on the link")
            except Exception as e:
                self._note(ctx, f"BLE did not come back at the end: {message(e)}", "error")
        if done:
            self._note(ctx, f"rig left idle: {', '.join(done)}")


runner = SequenceRunner()
