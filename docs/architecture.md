# Test Console — Architecture Guide

> **Read this first when starting a new session.** It documents how the app
> is structured and the conventions decisions were made under, so you don't
> have to re-discover them from the diff. Keep this file current when you
> restructure the repo. `CLAUDE.md` has the working rules (branching, checks,
> releasing, how to run the backend); this file is the map.

---

## What the app does

A single-operator desk tool that drives:

- A **DUT** (Device Under Test) over **BLE** using a Cat-M2 framed
  protocol. Its LoRa, LTE and BLE radios are keyed with commands such as
  "TX Power", "Modulated", "CW Debug", an LTE TSTRF test or a BLE test tone,
  and status bytes are read back.
- **RF instruments**: Mini-Circuits power sensor, Keysight N6705 DC power
  analyzer, Keysight E5061B network analyzer, R&S SML03 signal generator
  (RS-232), and an R&S FSC3 (LAN) or FSV3000 (GPIB via VISA) spectrum
  analyzer.
- A **Trombone motor** (Arcus DMX-J-SA, USB) for load-pull positioning.
- An **Arduino-controlled RF switch** servo over serial.

Each test page composes some subset of: send DUT command → wait → measure
on the connected instruments → record, export, add to a product report.

**Every multi-point run lives in the backend.** Mode Sweep, Load Pull,
Frequency Accuracy, the five sweep pages, Occupied BW and the Test
Sequence all run their loop server-side; the page plans, starts, polls and
re-attaches. A closed or reloaded tab no longer ends a run mid-point with the
DUT keyed. Only one run holds the rig at a time (`backend/api/runs.py`).

---

## Repo layout

```
backend/
  main.py                FastAPI app, logging filters, OriginGuard, SPA
                         fallback, lifespan (preload runtimes; on shutdown stop
                         every runner, then release BLE, instruments, servo,
                         motor -- in that order)
  origin_guard.py        refuses cross-site browser requests (see Conventions)
  capabilities.py        what this build can drive (GET /capabilities)
  paths.py               where files live, from the repo or the frozen bundle
  desktop.py             entry point of the DUT-only desktop build
  errors.py              DriverUnavailable — shared by drivers and the API
  workbook.py            shared openpyxl styling and the export filename scheme

  device/                DUT command surface, one module per protocol
    device.py              Device: the commands bound to a live transport
    lora.py lte.py ble.py  LoRa/FSK, LTE modem, BLE radio test commands
    info.py common.py      Meter information; shared result type + range checks
  protocol/              DUT Cat-M2 framing — frame.py, transport.py
  ble/                   bleak wrapper: scan, connect, GAP-name heartbeat,
                         relink after a DUT reboot

  sweep/                 Mode Sweep (served by /test/*): models, runner, export
  loadpull/              Load Pull: models, runner (trombone × freq × power ×
                         attenuator, behind a `Rig`), export
  freqacc/zoom.py        Frequency accuracy: zoom in on a CW tone stage by stage
  obw/                   Occupied BW, worked out from the analyzer trace
    calc.py                pure: x % power BW and x dB BW from a trace
    capture.py             analyzer setup, max hold, trace read
    verdict.py             judge a result against the limits a point carries
    live.py                the trace being held now, for the page's live chart
  sequence/              Test Sequence engine; also runs every sweep page
    runner.py              steps in order, re-cable pauses, Stop, leave idle
    steps.py               one executor per step type (ports of sweepTest.ts)
    rig.py                 the `Rig` protocol every step talks through
    ble_link.py            the DUT's BLE radio during a run (port of useBleLink)
    judge.py               verdicts, path-loss lookup, BLE tone timing
                           (ports of lib/verdict.ts, lib/pathLoss.ts, ...)
    models.py              SequenceIn / SequenceStatus / point models
  reports/               Product reports: one JSON per product, Excel sheets
                         (spectra.py: analyzer traces averaged over units,
                         spectrum_charts.py: their charts in the workbooks)
  spectrum/              FSC3 (raw SCPI over TCP) and FSV (VISA) drivers
                         (snapshot.py: a reading's sweep, kept for reports)
  chat/                  Gemini-backed assistant: config, limiter, context
  motor/manager.py       Arcus DLL wrapper + soft limits
  servo/manager.py       pyserial Arduino driver

  api/                   HTTP routers, one file (or package) per resource
    errors.py              handle_driver_errors — exception → status mapping
    runs.py                /runs      — one-run-at-a-time guard, /runs/active
    sequence.py            /sequence  — run/status/rows/obw-live/recable/
                                        cancel, and LiveRig (the real Rig)
    test.py                /test      — Mode Sweep run/cancel/status/export
    loadpull.py            /test/load-pull — run + workbook export
    freq_accuracy.py       /test/frequency-accuracy
    device/                /device/*  — single-shot DUT commands (lora, lte,
                                        ble, info)
    instruments/           /instruments/*
      __init__.py            aggregator + /status, /measure
      _bus.py                the per-instrument bus (see Conventions)
      _state.py              process-wide holder of open sessions
      _common.py             shared schemas + VISA discovery
      power_sensor.py dc_analyzer.py network_analyzer.py
      signal_generator.py spectrum.py
    ble.py motor.py servo.py reports.py chat.py

  hw/                    Hardware adapter layer (RF instruments)
    base.py adapters.py    PowerMeter / CurrentMeter ABCs and their adapters
    dll_setup.py           add_dll_directory bootstrap for bundled DLLs
    preload.py             load the instrument runtimes once, in order
    dlls/<device>/*.dll    vendor DLLs the wrappers expect

  tests/                 pytest suite

frontend/
  src/
    main.tsx              QueryClient + provider chain + installExpandableRows
    App.tsx               Shell: sidebar, window toolbar (title, RigStatus,
                          E-Stop, page keys), inspector, idle mount queue
    theme.ts              MUI palette + component overrides per theme mode

    api/                  Typed fetch clients, one file per backend resource
                          (client.ts http<T>; device.ts keeps txState current;
                          sequence.ts, loadPull.ts, freqAccuracy.ts, reports.ts,
                          instruments.ts, spectrum.ts, ...)

    lib/                  Framework-free helpers. Among them:
      format.ts             fmt / fmtHz / fmtMhz / num — all value formatting
      txState.ts            the "on air" belief after a manual Send
      emergencyStop.ts      the app-wide E-Stop
      expandRows.ts         click-to-expand rows in every table
      lazyNamed.ts          React.lazy for a named export
      lazyOnOpen.tsx        a dialog whose code loads on first open
      useRunStatus.ts       shared polls of /sequence/status and /runs/active
      runMemo.ts            which backend run a page's saved rows came from
      pollWhileVisible.ts   hand-written polls that pause while hidden
      verdict.ts pathLoss.ts settle.ts numericList.ts download.ts csv.ts ...

    ui/                   Shared UI kit — pages compose from these
      tokens.ts feel.ts toolbarSlot.ts Section.tsx PageBody.tsx FieldGrid.tsx
      Readout.tsx StatTile.tsx SegmentedChoice.tsx LatchingKey.tsx JogPad.tsx
      ModalShell.tsx NumberField.tsx table.tsx CheckRail.tsx RunTiming.tsx
      controls.tsx          RunControls (incl. "Rig busy") / SendStopControls /
                            EmergencyStop / MiniAction / KeySpinner / FrameDump
      chart/                ChartFrame, options, PNG export
      index.ts              the import surface — `from '../../ui'`

    components/           App-level widgets (not generic enough for ui/)
      BenchInspector.tsx   the inspector's Connection tab: DUT, path loss,
                           instruments
      BenchCourse.tsx      Load Pull's check course: Instruments, RF path,
                           Path loss, Test point, Trombone
      RigStatus.tsx        toolbar "On air" and "Running" indicators
      GlobalEStop.tsx      toolbar E-Stop key + Shift+Esc
      BackendWatch.tsx     standing notice while the backend does not answer
      StorageWatch.tsx     standing notice when localStorage is full
      Sidebar.tsx          page sections, Settings, DC supply (5 V cap by default)
      ConnectionPanel.tsx InstrumentsModal.tsx PreflightDialog.tsx
      MeasurementCard.tsx LogPanel.tsx ChatPanel.tsx PageHeader.tsx
      reports/AddToReport.tsx ...

    context/              React providers — each owns one slice of state
      ConnectionContext   BLE status (React Query poll)
      DutLinkContext      the one DUT scan and link, shared by every page
      InstrumentsContext  split: actions (stable) / state (changes on poll) /
                          modal / useInstrumentValue(id)
      CapabilitiesContext what this backend can drive (asked once)
      LiveOutputContext   what the rig is putting out, published by pages
      TabBadgesContext    sidebar badges for a run that ended off-screen
      LogContext NotifyContext NicknamesContext PathLossContext
      ThemeModeContext ChatContext

    store/                Persistence / page-level snapshots
      keys.ts               STORAGE_KEYS enum (only place to add new keys)
      persistent.ts         typed localStorage helper + usePersistedState
      makePageStore.ts      factory — use this for a new page snapshot
      useSnapshotState.ts   useState mirrored into a page snapshot
      <page>PageStore.ts    one per page; fullRunStore.ts for Test Sequence

    tests/                One folder per test page
      registry.ts           the pages, in mount order; Sidebar groups them
      types.ts              TestModule shape
      engine/               shared run machinery
        sweepTest.ts          SweepTest: settings → plan → wired step
        useAutomationRun.ts   the run half of a sweep panel
        AutomationKit.tsx     the layout half: Sweep card + Results card
        automationLayout.ts   layout constants, SweepActionsSlot
        useInstrumentPreflight.tsx  connect what a test needs before it runs
        useRunReporter.ts     start / finish / stop / fail vocabulary
        useBackendRun.ts      the same, for Mode Sweep's /test/status
      power/ modulated/     LoRa CW, LoRa Modulated (Manual + Automation)
      loraObw/              LoRa Occupied BW (automation only)
      radioObw/             LTE and BLE Occupied BW: makeObwTest wraps a radio's
                            Modulated SweepTest, as _ObwSteps does its executor
      supplyCw/             Voltage Sweep, LoRa / LTE / BLE: CW at nominal ± a swing;
                            makeSupplyTest wraps a radio's CW SweepTest, and the
                            backend's _SupplySteps wraps its executor
      cwDebug/              LoRa Debug (one-shot)
      freqAccuracy/         Frequency Accuracy, LoRa and LTE (module.ts,
                            lteModule.ts)
      powerSweep/           Mode Sweep — /test/*, xlsx export
      loadPull/             Load Pull, LoRa and LTE (trombone sweep + Smith chart)
      lte/ lteCw/ lteModulated/   LTE modem hook, LTE CW, LTE Modulated
      ble/ bleCw/           BLE link hook, BLE CW
      fullRun/              Test Sequence (folder and key still `fullRun`)
      reports/              Product Reports (FortuneSheet, lazy)
      trombone/ switch/ networkAnalyzer/ powerMeter/ signalGenerator/
      dcAnalyzer/ spectrum/   Components pages

    testing/              fakeBackend, fakeSequence, renderWithApp for vitest
    types/models.ts       Shared TypeScript shapes for backend payloads

docs/                     This guide, the user manual (docs/manual), design
                          notes and reviews (docs/design)
scripts/                  release.ps1, publish-release.ps1, launchers
pyproject.toml            pytest config (testpaths = backend/tests)
requirements.txt          Python deps. rf-instruments + dmx-j-sa come from
                          GitHub.
```

---

## Conventions

### Backend

- **One HTTP file per resource** in `backend/api/` (a package where a
  resource splits, as `device/` and `instruments/`). Route handlers stay
  thin: pydantic schemas plus a call into a driver. The driver is a sibling
  package (`backend/ble/`, `backend/motor/`, `backend/servo/`, `backend/sweep/`,
  `backend/loadpull/`, `backend/sequence/`, `backend/spectrum/`, `backend/hw/`).
  **Known exception:** some instrument drivers still live inside
  `backend/api/instruments/*` rather than a separate driver package.
  Extracting them is the main outstanding structural cleanup.
- **Errors**: drivers raise plain exceptions — `ValueError` for a bad request,
  `RuntimeError` for wrong hardware state, `DriverUnavailable`
  (`backend/errors.py`) when the vendor library is missing. Routes wrap driver
  calls in `handle_driver_errors("<operation>")` from `api/errors.py`, which
  owns the exception → status mapping (400 / 409 / 501 / 504 / 500). Do not
  raise `HTTPException` below the route layer.
- **Every instrument call goes through its bus** (`api/instruments/_bus.py`).
  Each instrument has its own single-thread executor, so a wedged VISA call
  costs one thread rather than the shared pool, callers get a 504 after the
  timeout (25 s by default) instead of hanging, and while a call is stuck
  further calls to that instrument fail fast (`InstrumentBusy`).
  `call_when_free` waits up to 4 s behind another caller's call (a panel's
  poll); `call_sync` is for code already off the event loop. Two callers on
  one VISA session desync it — that is the reason the bus exists, so a new
  route, runner or `Rig` must use `bus(name)` and never call the driver
  directly.
- **Other blocking calls go through `asyncio.to_thread`.** pyserial and DLL
  calls block; running them inline stalls every other request, including the
  status polls the UI depends on.
- **Process-wide sessions** for hardware live in module-level state objects
  (`_state.py` for instruments, `state` in motor/servo). Connect mutates,
  status reads from it. Heartbeats / background tasks **must not**
  force-disconnect — the user's connection survives until they explicitly
  disconnect or the backend process restarts.
  **Mode Sweep is the deliberate exception**: `/test/run` opens its *own*
  power-sensor and DC-analyzer sessions (`api/test.py`) and the runner closes
  them when the sweep ends, so a run is reproducible regardless of what is
  connected by hand.
- **Origin guard** (`origin_guard.py`, a pure-ASGI middleware, so it covers
  WebSockets and does not buffer streaming routes). There is no CORS. A
  request whose `Origin` names anything but this machine (localhost,
  127.0.0.1, ::1, any port) gets 403, and so does one whose `Host` is not
  this machine, which is what stops DNS rebinding. Requests without `Origin`
  (curl, tests, same-origin GETs) pass. The port is not pinned, so a Vite
  dev server that moved to 5174 still works.
- **DLL bootstrap** (`hw/dll_setup.py`) is imported at the top of `main.py`,
  before anything that loads a vendor DLL, so the Windows loader can find
  `mcl_pm_NET45.dll`, `PerformaxCom.dll`, etc. Do not reorder that import.
  `hw/preload.py` then loads the runtimes once, in order, in the lifespan.
- **VISA discovery probes** open each resource with a short timeout and
  read `*IDN?`. They **skip** resources already held by our own session
  (tracked via `*_resource` fields on `_state`) — re-opening corrupts the
  live handle with `VI_ERROR_INV_JOB_ID`.
- **Routes named after subsystems**: `/ble`, `/device`, `/instruments`,
  `/motor`, `/servo`, `/test`, `/sequence`, `/runs`, `/reports`, `/chat`.
  Adding one means a new file in `backend/api/`, an include in
  `backend/main.py` (most routers are re-exported from `backend/api/__init__.py`;
  `runs` and `sequence` are imported directly), a Vite proxy entry, and, if
  it is a GET prefix the SPA fallback must not answer, an entry in
  `_API_PREFIXES` in `main.py`.

### Runs on the backend

- **A run is a runner singleton** with `start` / `status` / `cancel` /
  `shutdown`: `sweep.runner` (Mode Sweep), `loadpull.runner.runner`,
  `api.freq_accuracy` (its own run), and `sequence.runner`. Hardware sits
  behind a `Rig` protocol (`loadpull/runner.py`, `sequence/rig.py`) so the
  loop is tested without any; the live rig (`LiveRig` in `api/loadpull.py` and
  `api/sequence.py`) calls the same functions the routes do, through the same
  buses, and looks the DUT up per command because a BLE reconnect builds a new
  `Device`.
- **One run at a time** (`api/runs.py`). Every start route calls
  `refuse_if_running(name)`: 409, naming the run in flight. While a run holds
  the rig, routes that would key the DUT, change its setup, move the
  trombone or move the RF switch call `refuse_if_rig_busy(...)` and answer
  409. Stop, LTE abort, modem off and a tone-power read always go: they are
  the way out. `GET /runs/active` names the run, for pages to show
  **Rig busy** on Run and grey out Send.
- **The Test Sequence runner also runs every sweep page.** A page's run is a
  one-step sequence whose step uid starts with `run:` (`PAGE_RUN_PREFIX`), and
  `runner.name()` then reports the page's label rather than "Test Sequence".
  Step types: `power`, `modulated`, `lte-cw`, `lte-modulated`, `ble-cw`,
  `freq-accuracy`, `lte-freq-accuracy`, `lora-obw`, `lte-obw`,
  `ble-obw` (`sequence/models.py`).
  The page still plans — its `SweepTest` turns settings into points — and the
  backend executes them. Rows are plain dicts with the field names the
  page's tables already use, so tables, CSV and reports read them unchanged.
- **Per step**: a re-cable pause when its bench setup (`main`, `ble`,
  `load-pull`) differs from the bench's, answered by `POST /sequence/recable`
  (it waits with no page open), then its points. A step that measured and
  missed its limits is a result and the run goes on; a step that raises ends
  the run. However it ends, the rig is left idle: LoRa TX stopped, the LTE
  modem off, BLE back on the link.
- **Shutdown order matters.** `main.py`'s `_release_hardware` stops the sweep,
  Load Pull, Frequency Accuracy and sequence runners first — releasing the
  BLE link under a running sweep used to strand the DUT keyed — then BLE,
  instruments, servo, motor.
- **Ports are line-for-line.** `sequence/steps.py` and `sequence/judge.py`
  mirror `frontend/src/tests/<id>/sweepTest.ts`, `lib/verdict.ts`,
  `lib/pathLoss.ts` and the BLE helpers, each naming its counterpart. Change
  one side, change the other.
- **OBW** is computed from the trace, not read from the analyzer's own OBW
  function (the FSC3 has none on its verified command list). The page resolves
  a standard (FCC 15.247, ETSI EN 300 220, custom) into plain limits per
  point (`tests/loraObw/limits.ts`); `obw/verdict.py` knows no standard.
  During the hold the step publishes the trace to `obw/live.py` twice a
  second for `GET /sequence/obw-live`.

### Frontend

- **Pages mount once and stay mounted**, toggled with `display:none`, so
  sidebar navigation is a CSS swap and form values, results and runs survive
  it. The page on screen mounts first; the rest follow one per idle slot
  (`PageSlot` / `queueMount` in `App.tsx`), so first paint waits for one page,
  not ~20. Rig pages are not mounted at all on a build without instruments.
  `TestPageProps.active` is true only for the page on screen: anything that
  publishes app-wide (notices, chat sources) must be gated on it.
- **Heavy pages and dialogs are lazy.** `lib/lazyNamed.ts` wraps `React.lazy`
  for named exports; Product Reports (FortuneSheet, ~2.7 MB) and Spectrum
  Analyzer (recharts) load that way, under the `<Suspense>` in `PageSlot`.
  The results graphs use `lib/lazyOnOpen.tsx` and load on first open. The
  build's chunk-size warning sits at 3 MB, just above the Reports chunk.
- **One folder per test page** under `src/tests/<id>/`. Each exports a
  `module.ts` (id, label, protocol, group, `root`, Page,
  `requiresConnection`, `requiresInstruments`) and is registered in
  `src/tests/registry.ts`. The sidebar groups the modules: LoRa, LTE, BLE,
  then the `root` groups in `ROOT_ORDER` (Runs & Reports, Components).
- **Compose pages from `src/ui/`, not from raw `sx`.** `Section`, `PageBody`,
  `Readout`, `StatusChip`, `RunControls`, `CheckRail` exist so that headings,
  spacing and control sizes stay identical across pages. Reach for a literal
  only for something genuinely page-specific — and if you write the same
  literal twice, it belongs in `ui/tokens.ts`.
- **No layout shift on state change.** Keys, chips and panels keep their size
  whatever they show (reserved result slots, fixed-width keys, spinners in
  place of label changes).
- **Formatting lives in `src/lib/format.ts`.** Do not add a local `fmt`; the
  precision drift between pages is exactly what that module fixed. Use
  `fmtMhz` in table columns and `fmtHz` in prose.
- **Persisted page state goes in a `*PageStore.ts`** under `src/store/`, built
  with `makePageStore.ts`, read and written through `useSnapshotState`. Add the
  key to `STORAGE_KEYS` in `keys.ts`. Writes are debounced and flushed on
  `beforeunload`; `StorageWatch` says when localStorage is full.
- **Granular context hooks**: `InstrumentsContext` and `LiveOutputContext`
  are split so a component that only needs callbacks doesn't re-render when
  the state updates. Same pattern when adding new contexts that poll.
- **Polls**: React Query's `refetchInterval` pauses with the window hidden;
  hand-written polls use `lib/pollWhileVisible.ts`. A run's own status poll
  does not pause — the run goes on whether anyone is watching.
  `lib/useRunStatus.ts` holds the one `/sequence/status` and `/runs/active`
  query every page shares (1 s while running, 4 s idle).
- **Notifications**: `useNotify().success/info/warning/error(msg, {title?,
  autoHideMs?})` for toasts — info/success auto-clear with a countdown bar,
  warning/error are sticky. `useNotify().complete({severity, title, message})`
  raises the centred modal, reserved for end-of-run outcomes.
- **Path loss is per frequency**: `usePathLoss()` holds a default and a
  per-frequency table (`lib/pathLoss.ts` `findLoss`, exact match within
  0.001 MHz, no interpolation). The sequence and Load Pull runs are sent the
  default and the table and look the loss up per point
  (`sequence/judge.py find_loss`); Mode Sweep is sent one value as
  `SweepConfig.path_loss_db`.
- **Tables**: any row whose text is cut off opens to full height on a click
  and closes on the next. It is app-wide — one document listener
  (`installExpandableRows`, called in `main.tsx`) sets `data-expanded` on the
  `<tr>`, and one theme rule (`EXPANDED_ROW_SX` in `MuiCssBaseline`) unwraps
  its cells. No table opts in. Clicks on controls in a row are left alone.
  A table about to be refilled calls `collapseRows(root)`.

### Safety layer

The rig is live, so a few pieces exist only to make its state visible and
stoppable from every page:

- **On air** (`lib/txState.ts`, shown by `components/RigStatus.tsx`). A
  *belief*, not a reading — the DUT has no "are you transmitting" query. Set
  by `transmitting(...)` and cleared by `stopped(...)` around the requests in
  `api/device.ts`, so every page that sends is covered without remembering to
  report it. An unanswered command marks it unsure ("Maybe on air"); a timed
  test lapses on its own at `untilMs`; LTE (held up by the modem) offers
  **Modem off**; a BLE tone is marked unstoppable. Runs are not tracked here —
  they key the DUT down themselves and show as **Running** in the same slot
  when on another page (from `LiveOutputContext`).
- **E-Stop** (`lib/emergencyStop.ts`, `components/GlobalEStop.tsx`). One key
  in the toolbar of every page, and **Shift+Esc** anywhere (capture phase, so
  a dialog cannot swallow it; live inside text fields on purpose; plain Esc
  is not used because it closes menus all day). It fires every step at once
  and catches each on its own: motor stop, cancel the Test Sequence, Load
  Pull, Frequency Accuracy and Mode Sweep, DUT stop, LTE modem off if the
  on-air belief is LTE, signal generator RF off. Failures go to the log; only
  a failed motor stop raises a notice. Load Pull draws its own E-Stop key
  (motor stop, cancel its run, LoRa DUT stop, drop its jog and attenuator
  prompt) and listens for `ESTOP_EVENT` so the app-wide one clears its jog and
  prompt too.
- **Run lock** for the motor and switch: the backend refuses manual moves with
  409 while a run holds the rig (`refuse_if_rig_busy`); the Trombone and
  Switch pages read `useActiveRun()`, disable their move keys and say which
  run holds them. Stop is never held back.
- **DC supply** in the sidebar footer refuses more than its limit (5 V by default,
  set under Settings, `DcLimitSetting` in `Sidebar.tsx`); the analyzer itself allows 60, and
  higher voltages are set on the DC Analyzer page.
- **Re-cable prompt** focuses Stop, not Continue, so a stray Enter does not
  carry a run on into the wrong cabling.

### Run lifecycle (frontend)

Every test reports itself the same way:

| | loop runs in | page side |
|---|---|---|
| LoRa CW / Modulated, LTE CW / Modulated, BLE CW, Occupied BW (LoRa, LTE, BLE), Voltage Sweep (LoRa, LTE, BLE) | backend (`sequence/`, one-step) | `useAutomationRun` + its `SweepTest` |
| Test Sequence | backend (`sequence/`) | `fullRun/useFullRun.ts` |
| Load Pull | backend (`loadpull/`) | `loadPull/useLoadPullRun.ts` |
| Frequency Accuracy | backend (`api/freq_accuracy.py`) | `freqAccuracy/useFreqRun.ts` |
| Mode Sweep | backend (`sweep/`) | `useBackendRun`, watching `/test/status` |
| Trombone / Switch moves, VNA sweep | instrument | `useActionReporter` on the mutation |

- **`SweepTest`** (`engine/sweepTest.ts`) is a sweep as plain data and
  functions: `fromPage`, `resolve`, `plan`, `problem`, `estimateMs`,
  `instruments`, `wire` (the step as the backend runs it), `report`, `csv`,
  `summary`, and the bench `setup` it needs. The page's panel and a Test
  Sequence step both run through it, so there is one code path.
  (`runSweep` and the browser-side `runSequence` are gone; the backend's
  `_run_points` replaced them.)
- **`useAutomationRun`** is the run half of a sweep panel: preflight, start,
  poll, copy rows into the table, Stop, CSV import, the toolbar "Run" pill,
  and the `AutomationControls` the header draws Run/Stop from. It re-attaches
  to a run that is still going after a reload, and on reopening fetches the
  rows of a run that ended while the page was closed (`lib/runMemo.ts`). It
  also owns the **results guard**: results a run or import put in that were
  never exported or added to a report are *unsaved*, and Run over them asks
  "Replace unsaved results?" first.
- **`AutomationKit`** is the layout half: the Sweep card (plan rows, Settle,
  Add, syntax line, estimate) and the Results card (tally, table, Graph /
  Export / Report / Import / Clear, and one level of **Undo** for Clear and
  Import, cleared when a run starts). Each panel keeps its own columns and
  extra controls. In a Test Sequence step the same panel renders in compact
  editor mode, its header keys portalled into the step's tab row via
  `SweepActionsSlot`.
- **`useRunReporter(name, source, unit)`** produces the vocabulary: a log
  line plus a "started" toast on start, and a log line plus a completion
  **modal** on finish (led by the verdict), stop (warning) or failure (error),
  and a sidebar badge when the operator is on another page. The one-shot TX
  pages (Manual tabs, Debug) stay log-only.
- **`BackendWatch`** raises a standing notice while the backend does not
  answer, and a run the backend lost (restart, crash) is reported as failed
  rather than left "running".

### Test Sequence page

`tests/fullRun/` (page title **Test Sequence**; folder, store and storage key
keep the old `fullRun` name).

- **Library → sequence.** `catalog.ts` lists the steppable tests: LoRa CW,
  LoRa Modulated, LoRa Frequency Accuracy, LTE CW, LTE Modulated, LTE
  Frequency Accuracy, BLE CW. Mode Sweep, Load Pull and (on the page side)
  LoRa Occupied BW are not in the library yet, though the backend has a
  `lora-obw` step type. A test can be added any number of times, each step
  with its own name, note and settings (copied from its page, edited in place
  under the step in Sweep / Measure / Name & test / Results tabs).
- **Grouped by protocol** (LoRa, LTE, BLE) at all times, so a run changes radio
  and re-cables as few times as it can; steps reorder within their protocol
  by drag or ↑/↓, can be duplicated, removed, or switched off to skip.
- **Check course** at the top (`CheckRail`): Sequence, Re-cabling (number of
  pauses, from `suiteVerdict.recablePoints`), Results (with an ETA weighted by
  each step's estimate).
- **Run** sends every enabled step with its wired points to
  `POST /sequence/run`; `RecablePrompt` answers the backend's prompt.
  **Undo** covers remove, Open steps and Clear; **Save steps** / **Open steps**
  write and read the steps as JSON (no results); **Add to report** puts each
  step on its own test's report tab, with a summary.

### Communication shape

- DUT BLE: `[opcode:2][len:2 LE][payload]`. Status byte is `payload[0]`.
  Encoding is pinned by `backend/tests/test_device_encoding.py` (and the LTE
  and BLE siblings).
- Servo: ASCII, 9600 8N1, newline-terminated. `*IDN?` returns SCPI-style
  comma string.
- VISA instruments: SCPI as usual. `*IDN?` used for discovery labels. The
  FSC3 is raw SCPI over TCP (`spectrum/scpi.py`); which link an analyzer
  uses is decided by how its address is written (`spectrum/link.py`).
- VNA markers: stored host-side and interpolated from the swept S11
  array; the on-screen markers are written via raw SCPI as a courtesy.

### React Query defaults

- `staleTime: 30 s`, `gcTime: 5 min`, `retry: 1`,
  `refetchOnWindowFocus: false`. Set in `main.tsx`. Pages override
  `refetchInterval` per query when they want polling.

---

## Testing

- **Backend**: `.venv\Scripts\python.exe -m pytest -q` from the repo root.
  `pyproject.toml` pins `testpaths = backend/tests` so pytest never tries to
  collect a production module whose name happens to start with `test`.
  Coverage is the pure-logic core plus every runner against a fake `Rig`:
  frame pack/parse, DUT command encoding, sweep / Load Pull / sequence runners,
  OBW maths and step, rig safety (`test_rig_safety.py`), the instrument bus,
  the origin guard's rules, exports and reports, and the version strings.
  Hardware drivers are not covered — they need the instruments.
- **Frontend**: `npm test` (vitest) in `frontend/`. Covers the `lib/` helpers
  (txState, expandRows, verdict, pathLoss, ...), each test's plan and CSV, the
  sweep panels (characterisation snapshots), the Test Sequence page against
  `testing/fakeSequence.ts`, and the Load Pull plan/Smith-chart maths.
- **Types**: `npx tsc -b` in `frontend/`. **Lint**: `npx eslint src`, compared
  against its standing baseline (see `CLAUDE.md`).

---

## Running

See `CLAUDE.md` and `README.md`. Run the backend without `--reload` and with
the venv's interpreter spelled out; backend changes need a restart.

## Adding a new test page (quick recipe)

1. Make `frontend/src/tests/<slug>/<Slug>Page.tsx` and a sibling
   `module.ts`. Build the page out of `src/ui/` primitives. A heavy page
   (a large chart or spreadsheet library) loads with `lazyNamed`.
2. Register it in `frontend/src/tests/registry.ts`. Its `protocol`, `group`
   and `root` decide its sidebar section; set `requiresInstruments` if it
   exists only to drive an instrument.
3. **If it is a sweep**, write a `SweepTest` in `tests/<slug>/sweepTest.ts`
   and build the panel from `useAutomationRun` (run half) and
   `AutomationKit` (layout half). On the backend, add a point model to
   `sequence/models.py` (and `TestId`), an executor to `sequence/steps.py`,
   any new hardware call to the `Rig` protocol and to `LiveRig` in
   `api/sequence.py`, and the model to `_POINT_MODELS`. Port any judging
   logic line-for-line and name the counterpart on both sides. To make it a
   Test Sequence step, add it to `fullRun/catalog.ts`.
   **If it is some other multi-point run**, give it a runner on the backend
   behind a `Rig`, call `refuse_if_running` in its start route, add it to
   `active_run()` in `api/runs.py`, to `_release_hardware` in `main.py`, and
   to `emergencyStop()` in `lib/emergencyStop.ts`. Either way, give the page
   a `useRunReporter`, so it announces start and completion like every other
   test.
4. **If it keys the DUT or moves something by hand**, call
   `refuse_if_rig_busy(...)` in the route, and wrap the client call in
   `transmitting` / `stopped` (`lib/txState.ts`) if it puts the DUT on air.
5. If it needs hardware not yet wired:
   - Add a backend driver under `backend/<slug>/` (or extend `hw/`). Route
     every instrument call through `bus(name)`.
   - Add a router under `backend/api/<slug>.py`, wrap driver calls in
     `handle_driver_errors`, and include it in `backend/main.py` (via
     `backend/api/__init__.py`), plus `_API_PREFIXES` for a new GET prefix.
   - Add a vite proxy entry in `frontend/vite.config.ts`.
   - Add a typed client under `frontend/src/api/`.
6. If the page should persist state across nav, add `<slug>PageStore.ts`
   under `frontend/src/store/` using `makePageStore.ts`, and its key to
   `STORAGE_KEYS`.
7. If it logs, add the source to `LogSource` in
   `frontend/src/context/LogContext.tsx`.
8. Add a line under `## [Unreleased]` in `CHANGELOG.md` in the same commit,
   and a section to the user manual (`docs/manual/source/`).
