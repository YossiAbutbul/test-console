"""What a test sequence is made of, as the page sends it and reads it back.

The page still plans: each test turns its settings into points in the browser
(`frontend/src/tests/<id>/sweepTest.ts`), so the editors stay as they are. This
side executes those points. Rows are plain dicts with the field names the
page's result tables already use (`AutomationResultRow` and its siblings in
`frontend/src/store/*PageStore.ts`), so the tables, reports and CSV exports
read them unchanged.
"""

from __future__ import annotations

from typing import Any, Literal, Optional, Union

from pydantic import BaseModel, Field

from ..sweep.models import RunState, SpectrumSettings

TestId = Literal[
    "power", "modulated", "lte-cw", "lte-modulated", "ble-cw", "ble-modulated", "freq-accuracy", "lte-freq-accuracy",
    "lora-obw", "lte-obw", "ble-obw", "power-sweep", "supply-cw", "lte-supply-cw", "ble-supply-cw",
]
SetupId = Literal["main", "ble"]


class LoraCwPoint(BaseModel):
    freq_mhz: float
    power_dbm: int
    pa_mode: int = Field(ge=0, le=2)
    #: Tolerance around `power_dbm`, or None when the point is not judged.
    margin_db: Optional[float] = None


class LoraModPoint(BaseModel):
    freq_mhz: float
    power_dbm: int
    modem: int
    bandwidth: int
    datarate: int
    margin_db: Optional[float] = None


class LteCwPoint(BaseModel):
    earfcn: int
    band: Optional[int] = None
    freq_mhz: float
    power_dbm: float = Field(ge=0, le=23)
    margin_db: Optional[float] = None


class LteModPoint(BaseModel):
    earfcn: int
    band: Optional[int] = None
    freq_mhz: float
    power_dbm: float = Field(ge=0, le=23)
    bandwidth: int
    mcs: int
    rb_count: int
    margin_db: Optional[float] = None


class BlePoint(BaseModel):
    channel: int = Field(ge=0, le=39)
    freq_mhz: float
    #: The tone power parameter, 6-31.
    power: int = Field(ge=6, le=31)
    min_dbm: Optional[float] = None
    max_dbm: Optional[float] = None


class BlePackets(BaseModel):
    """BLE Modulated only: what every point's test packets carry. Run-wide,
    as on the page; the channel and power are the point's. Bounds mirror
    BleTxTestRequest (api/device/ble.py)."""

    data_length: int = Field(default=1, ge=0, le=37)
    payload_pattern: int = Field(default=1, ge=0, le=0xFF)
    phy_type: int = Field(default=2, ge=0, le=0xFF)


class FreqPoint(BaseModel):
    """A frequency accuracy point: a CW carrier the analyzer zooms in on."""

    #: The carrier's nominal frequency; for LTE the EARFCN's uplink centre as
    #: the page resolved it. The error is against this.
    freq_mhz: float = Field(gt=0)
    #: LoRa: whole dBm. LTE: 0..23 dBm.
    power_dbm: float = Field(ge=0, le=255)
    pa_mode: int = Field(default=2, ge=0, le=2)
    #: LTE only: the channel keyed.
    earfcn: Optional[int] = Field(default=None, ge=0)
    #: The final error must be within +- this many ppm; None: not judged.
    limit_ppm: Optional[float] = Field(default=None, gt=0)


class FreqStage(BaseModel):
    span_hz: float = Field(gt=0, le=3_000_000_000)
    rbw_hz: float = Field(gt=0)
    vbw_hz: float = Field(gt=0)


class FreqSettings(BaseModel):
    """The zoom, as the Frequency accuracy page's Measure settings hold it."""

    #: Widest first; each re-centres on the previous stage's peak.
    stages: list[FreqStage] = Field(min_length=1, max_length=6)
    #: Each stage's peak must be within +- this many ppm of nominal, by stage;
    #: None (or missing) for a stage that is not judged.
    stage_limits_ppm: list[Optional[float]] = Field(default_factory=list)


class ObwCaptureFields(BaseModel):
    """What every occupied-bandwidth point carries beside its signal: the
    analyzer settings the signal's width calls for, and the limits it is
    judged by.

    The page resolves the limit profile (FCC, ETSI, custom) into these, so a
    point carries what it is judged against and the backend applies no
    standard of its own (frontend/src/tests/loraObw/limits.ts)."""

    span_hz: float = Field(gt=0, le=100_000_000)
    rbw_hz: float = Field(gt=0)
    vbw_hz: float = Field(gt=0)
    percent: float = Field(default=99.0, gt=0, lt=100)
    x_db: float = Field(default=20.0, gt=0, le=100)
    #: Limits; None is not judged.
    obw_min_hz: Optional[float] = None
    obw_max_hz: Optional[float] = None
    xdb_min_hz: Optional[float] = None
    xdb_max_hz: Optional[float] = None
    #: Both 99 % edges must lie inside these (ETSI: the sub-band).
    edge_lo_mhz: Optional[float] = None
    edge_hi_mhz: Optional[float] = None
    #: What the limits are, for the results table: "FCC 15.247 · 20 dB ≤ 500 kHz".
    limit_label: str = ""


class ObwPoint(ObwCaptureFields):
    """A LoRa occupied-bandwidth point."""

    freq_mhz: float = Field(gt=0)
    power_dbm: int
    #: LoRa bandwidth code, 0/1/2 = 125/250/500 kHz, as the modulated command.
    bandwidth: int = Field(ge=0, le=2)
    #: Spreading factor.
    datarate: int = Field(ge=6, le=12)


class LteObwPoint(ObwCaptureFields, LteModPoint):
    """An LTE occupied-bandwidth point: the LTE Modulated signal. Its power is
    not judged, so `margin_db` stays None."""


class BleObwPoint(ObwCaptureFields, BlePoint):
    """A BLE occupied-bandwidth point: BLE Modulated's packets (the step's
    `ble_packets`). Its power is not judged."""


class ObwSettings(BaseModel):
    """How long the analyzer holds the trace, and with which detector."""

    hold_s: float = Field(default=10.0, ge=0.2, le=60)
    detector: Literal["POS", "RMS", "APE", "SAMP"] = "POS"


class ModeSweepPoint(BaseModel):
    """A Mode Sweep point: one HpMax x PaDutyCycle x Power combination of the
    LoRa CW command, as backend/sweep/runner.py walks its blocks. The page
    flattens the blocks into these, in the runner's order."""

    freq_mhz: float = Field(gt=0)
    #: Ranges as backend/sweep/models.py POWER_RANGE, PA_DC_RANGE and
    #: HP_MAX_RANGE: all 1-based, since a 0 hangs the DUT rather than being
    #: refused by it.
    power_dbm: int = Field(ge=1, le=22)
    pa_duty_cycle: int = Field(ge=1, le=4)
    hp_max: int = Field(ge=1, le=7)
    pa_mode: int = Field(default=0, ge=0, le=2)


class ModeSweepSettings(BaseModel):
    """Off, the DC analyzer's readings are left out of the rows, as the
    Mode Sweep page's own run does with `measure_current`."""

    measure_current: bool = True


class SupplyCwPoint(LoraCwPoint):
    """A LoRa CW point at one DC supply voltage. The page plans the CW points
    once and repeats them at each voltage, voltage by voltage, so the supply
    moves once per voltage rather than once per point."""

    #: What the DC analyzer's output is set to before this point. Capped
    #: against the step's `max_v` (api/sequence.py), as the sidebar footer is.
    supply_v: float = Field(gt=0, le=60)


class LteSupplyPoint(LteCwPoint):
    """An LTE CW point at one DC supply voltage, as SupplyCwPoint for LoRa."""

    supply_v: float = Field(gt=0, le=60)


class BleSupplyPoint(BlePoint):
    """A BLE CW point at one DC supply voltage, as SupplyCwPoint for LoRa."""

    supply_v: float = Field(gt=0, le=60)


class SupplySettings(BaseModel):
    """How the supply is stepped, for a Voltage Sweep step."""

    #: Wait after moving the supply, before the next point keys the DUT: the
    #: DUT's own regulators and the analyzer's output both take a moment.
    settle_ms: int = Field(default=500, ge=0, le=60_000)
    #: The highest voltage the step may set: the sidebar's DC supply limit
    #: (Settings), sent so the backend refuses what the page should not have
    #: planned. 60 is the analyzer's own ceiling.
    max_v: float = Field(gt=0, le=60)
    #: Where the supply goes back to at the end if its setpoint could not be
    #: read before the step started.
    nominal_v: float = Field(gt=0, le=60)


Point = Union[
    LoraCwPoint, LoraModPoint, LteCwPoint, LteModPoint, BlePoint, FreqPoint, ObwPoint, LteObwPoint, BleObwPoint, ModeSweepPoint, SupplyCwPoint,
    LteSupplyPoint, BleSupplyPoint,
]


class PowerSource(BaseModel):
    """What reads power: the sensor, or the analyzer at these settings."""

    source: Literal["sensor", "spectrum"] = "sensor"
    spectrum: SpectrumSettings = Field(default_factory=SpectrumSettings)


class DutId(BaseModel):
    """The unit a step was measured on, for the reports."""

    mac: str
    name: Optional[str] = None


class StepIn(BaseModel):
    uid: str
    test: TestId
    setup: SetupId
    #: "LoRa CW", or the operator's name for the step -- for the log.
    label: str
    points: list[dict[str, Any]]
    settle_ms: int = Field(ge=0, le=600_000)
    power: PowerSource = Field(default_factory=PowerSource)
    #: BLE only: a fixed tone length in whole seconds, or None for auto.
    #: BLE Modulated uses it for the packets' duration.
    tone_s: Optional[int] = Field(default=None, ge=1, le=255)
    #: BLE Modulated and BLE occupied bandwidth: the packets' payload and PHY.
    ble_packets: Optional[BlePackets] = None
    #: Frequency accuracy only: the zoom stages and their tolerances.
    freq: Optional[FreqSettings] = None
    #: Occupied bandwidth only: the capture.
    obw: Optional[ObwSettings] = None
    #: Mode Sweep only.
    mode_sweep: Optional[ModeSweepSettings] = None
    #: Voltage Sweep only: how the supply is stepped.
    supply: Optional[SupplySettings] = None
    #: A CW step's "Set supply voltage": the DC analyzer's setpoint for the
    #: step, set (output left as it is) and read back before the first point.
    #: None leaves the analyzer alone. 5 V is SUPPLY_MAX_V in
    #: frontend/src/lib/supplyVoltage.ts: a slipped "36" never reaches the DUT.
    supply_v: Optional[float] = Field(default=None, gt=0, le=5)
    #: Continue: the point this step starts at, the ones before it already
    #: measured by the run that stopped (their rows in `done_rows`). Equal to
    #: the point count, the step is done and only its rows are carried over.
    start_at: int = Field(default=0, ge=0)
    #: Continue: the rows the stopped run measured for this step, so the
    #: step's table and tally are the whole step and not the part run now.
    done_rows: list[dict[str, Any]] = Field(default_factory=list)
    #: Continue: the time the stopped run spent on the step, ms.
    done_ms: int = Field(default=0, ge=0)
    #: Rerun: the points (by index) to measure again, their rows in
    #: `done_rows` replaced in place and every other row left as it is. The
    #: rows line up with the points: `done_rows[i]` is point i's.
    rerun: Optional[list[int]] = None
    #: Continue: the unit a step carried over was measured on.
    dut: Optional[DutId] = None


class PathLossPoint(BaseModel):
    freq_mhz: float
    db: float


class PathLoss(BaseModel):
    """The bench's path loss, as the page holds it (`lib/pathLoss.ts`)."""

    default_db: float = 0.0
    points: list[PathLossPoint] = Field(default_factory=list)


class SequenceIn(BaseModel):
    steps: list[StepIn] = Field(min_length=1)
    #: The setup the bench is on as the run starts, if known.
    bench: Optional[SetupId] = None
    #: The one table for every step, when `setups` is not given: what a sweep
    #: page's own one-step run sends (frontend useAutomationRun).
    path_loss: PathLoss = Field(default_factory=PathLoss)
    #: Each bench setup's own path loss. The cabling differs per setup -- BLE
    #: comes off another output -- so a BLE step judged against the Main
    #: table read the wrong cable. Given, a
    #: step uses its setup's table and a step whose setup has none is refused
    #: (api/sequence.py); the Test Sequence page sends it.
    setups: Optional[dict[SetupId, PathLoss]] = None
    #: A rerun of part of the sequence (one test, or points of it): the page
    #: keeps the other steps' results. Echoed in the status, so a page that
    #: finds the run going after a reload does not clear them.
    partial: bool = False

    def loss_for(self, setup: SetupId) -> PathLoss:
        """The table a step on `setup` is corrected by."""
        if self.setups is None:
            return self.path_loss
        return self.setups[setup]


StepVerdict = Literal["pass", "fail", "na", "error", "stopped", "not-run", "running"]


class StepOutcome(BaseModel):
    uid: str
    verdict: StepVerdict = "not-run"
    passed: int = 0
    failed: int = 0
    measured: int = 0
    planned: int = 0
    errors: int = 0
    ms: int = 0
    #: Rerun: rows replaced so far. `measured` does not move when a row is
    #: replaced, so this is what tells the page to read the rows again.
    replaced: int = 0
    #: The unit on the link as the step started. Kept here, not read by the
    #: page as the results land: a BLE test takes the DUT off the link, and
    #: the page may not be open at all.
    dut: Optional[DutId] = None
    #: Why the step ended the run, for `error`.
    message: Optional[str] = None


class RecablePrompt(BaseModel):
    """The run is waiting for the bench to be re-cabled before a step."""

    seq: int
    step_uid: str
    from_setup: Optional[SetupId] = None
    to_setup: SetupId
    #: The path loss the steps on `to_setup` will be corrected by, so the
    #: operator re-cabling can see it is that cabling's table.
    path_loss: Optional[PathLoss] = None


class Note(BaseModel):
    """A line for the page's log, numbered so a page polls only new ones."""

    seq: int
    message: str
    level: Literal["info", "warn", "error"] = "info"


class Current(BaseModel):
    uid: str
    #: Its place among the steps that run.
    index: int
    #: Points finished, of planned.
    done: int
    total: int


class SequenceStatus(BaseModel):
    state: RunState = RunState.IDLE
    steps: list[StepOutcome] = Field(default_factory=list)
    current: Optional[Current] = None
    prompt: Optional[RecablePrompt] = None
    #: The setup the bench is known to be on.
    bench: Optional[SetupId] = None
    notes: list[Note] = Field(default_factory=list)
    started_at: Optional[float] = None
    finished_at: Optional[float] = None
    error: Optional[str] = None
    #: How it ended: stopped by the operator, declined at a re-cable, or a
    #: step that could not go on. None while running or after a clean finish.
    ended: Optional[Literal["stopped", "declined", "error"]] = None
    #: As the run was started (SequenceIn.partial).
    partial: bool = False


class RecableAnswer(BaseModel):
    seq: int
    ok: bool

