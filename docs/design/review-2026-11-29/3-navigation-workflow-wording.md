# Navigation, workflow and wording review

UI/UX review, 2026-11-29. Read-only: nothing was changed or run on the rig. Dashes the operator sees are written as (em dash) and (en dash).

## TL;DR
- Navigation and page structure are mostly sound. Pages share one header slot for Send/Run, and the Run key names what blocks it. The weak points are naming drift ("Connection" tab vs "Bench inspector" vs "inspector") and a sidebar order that hides its own TX/Other grouping.
- The expensive mistakes are about state the operator cannot see. Nothing on screen says the DUT is still transmitting after a manual Send (the live-output pills are wired but never rendered). Results can be wiped by Run, Import or Clear with no confirmation. The Test Sequence uses one path-loss table across three different cablings.
- The sidebar DC supply takes 0 to 60 V and applies it live when you leave the field. A typo of "36" for "3.6" reaches the DUT.
- Wording is careful, and most errors say what to do next. Still to fix: a handful of capitalisation and unit inconsistencies, developer jargon ("no backend wired yet", "Config"), and 166 front-end string literals with em or en dashes, plus about 30 in back-end strings the operator sees.

I edited nothing and ran nothing that touches the app or hardware. The only commands were two read-only Node scripts in the scratchpad that used the TypeScript parser to list string literals and JSX text.

---

## 1. Navigation

**N1. Sidebar order hides the TX / Other grouping**
- **Severity:** medium.
- **Where:** `components/Sidebar.tsx:61-69` and `:571-581` (groups are flattened into one list); `tests/registry.ts:24-46`.
- **What is wrong:** groups are flattened, so LoRa reads CW, Modulated, Occupied BW, Debug, Frequency Accuracy, Mode Sweep, Load Pull Test. Debug sits in the middle of the qualification tests because of registry order. "CW" appears three times, under LoRa, LTE and BLE, and the only cue is the section header.
- **Why it matters:** an operator scanning from 2 m looks for the test, not the protocol header. A debug page between two qualification tests invites the wrong click.
- **Suggested fix:**
  - Order each protocol's list explicitly (CW, Modulated, Occupied BW, Frequency Accuracy, Mode Sweep, Load Pull, then Debug last), or render a quiet divider between TX and Other.
  - Rename "Debug" to "CW Debug".

**N2. Load Pull's placement contradicts its own documentation**
- **Severity:** low.
- **Where:** `tests/types.ts:23-29` vs `tests/loadPull/module.ts:10` and `tests/loadPull/lteModule.ts:14`.
- **What is wrong:** the `root` doc says Load Pull is "filed at the root because it belongs to the rig". Both Load Pull modules are actually `group: 'Other'` under a protocol and are not root. The page title then reads "LoRa Load Pull Test" and "LTE Load Pull Test".
- **Why it matters:** future edits follow the comment and break placement. It is also unclear whether Load Pull is a rig page or a protocol test.
- **Suggested fix:** decide which it is and update the comment or the module. Drop "Test" from the label (no other page carries it).

**N3. Unclear page names**
- **Severity:** low.
- **Where:** `tests/powerSweep/module.ts:8` ("Mode Sweep"), `tests/loraObw/module.ts:8` ("Occupied BW").
- **What is wrong:**
  - "Mode Sweep" does not say what is swept. The page's own report title calls it "Parameter sweep" (`PowerSweepPage.tsx:497-498`), and the module id is `power-sweep`.
  - "BW" is an abbreviation in a list of otherwise spelled-out names.
- **Why it matters:** three names for one page is a findability problem, especially in Product Reports tabs.
- **Suggested fix:** pick one name ("PA Settings Sweep" or "Power Sweep") and use it in the sidebar, the title and the report. Spell out "Occupied Bandwidth"; it fits at 240 px.

**N4. Runs & Reports and Components**
- **Severity:** low.
- **Where:** `Sidebar.tsx:78`, `tests/fullRun/module.ts:14-16`, `tests/reports/module.ts`.
- **What is wrong:**
  - Test Sequence and Product Reports are declared `protocol: 'LoRa'` and placed by `root`, which works but is a trap.
  - The fold key for Components is the legacy `'root'` (`Sidebar.tsx:73-75`).
  - Settings mixes a DUT setting (scan time) with app preferences (`Sidebar.tsx:371-402`).
- **Why it matters:** mostly maintainability. For the operator, "DUT scan time" is hard to find under a gear icon beside the app name.
- **Suggested fix:**
  - Allow `protocol: null` for root pages.
  - Move "DUT scan time" next to Scan in the Connection tab, as a small field or a tooltip-reachable setting.

**N5. The manual and design docs no longer describe the app**
- **Severity:** medium.
- **Where:**
  - `docs/manual/source/03-using-the-console.md` §3.1: page list missing Occupied BW, Frequency Accuracy, LTE Frequency Accuracy, LTE Load Pull, BLE, Test Sequence and Product Reports; inspector tab called "Bench".
  - `docs/design/shape-brief.md`: check course on every page.
  - The check course (`components/BenchCourse.tsx`) is used only by Load Pull (`LoadPullPage.tsx:22`). The Test Sequence uses its own `CheckRail` (`FullRunPage.tsx:360`).
- **Why it matters:** a new operator following the manual looks for a "Bench" tab that is labelled "Connection".
- **Suggested fix:** regenerate §3.1, and mark shape-brief as superseded by the inspector pass.

## 2. Page structure

**P1. Nothing shows that the DUT is still on air**
- **Severity:** high.
- **Where:**
  - `context/liveOutput.ts` and `context/LiveOutputContext.tsx`: the provider is mounted in `main.tsx:52`, but there is no publisher and no consumer anywhere.
  - `ui/controls.tsx:123-131`: the Run/Stop Stop key is disabled unless an automation run is going.
- **What is wrong:** after Send on a Manual tab (LoRa CW, Modulated, LTE CW), nothing says the DUT is transmitting:
  - Pages stay mounted, so navigating away leaves the carrier up with no sign anywhere.
  - Switching to the Automation tab replaces Send/Stop with Run/Stop, and that Stop is disabled, so the visible Stop cannot end the manual transmission.
- **Why it matters:** the PA can be left keyed into the sensor or into a re-cabling hand. CLAUDE.md treats keying the PA as a real-world action.
- **Suggested fix:**
  - Revive the live-output pill (one "RF ON · LoRa CW 902.3 MHz" lamp in the toolbar; clicking it returns to the page) and have each Send publish to it.
  - On the Automation tab, keep Stop enabled while a manual transmission is believed live.

**P2. Primary actions live in two places on Load Pull**
- **Severity:** medium.
- **Where:** `LoadPullPage.tsx:993-997` (Run in the toolbar), `:1437` (Continue in the Results panel).
- **What is wrong:** Run is in the toolbar, but Continue (resume) sits in the Results panel header. Run silently starts over (see T2), so the two adjacent decisions are a screen apart.
- **Why it matters:** an operator who wants to resume after a stop presses the obvious Run and loses the partial run.
- **Suggested fix:** put Continue beside Run in the toolbar when `canResume`, or make Run ask "Start over or continue from point N?" when resumable rows exist.

**P3. Tabs are inconsistent across test pages**
- **Severity:** low.
- **What is wrong:**
  - Manual/Automation exists on CW, Modulated, Frequency Accuracy and BLE CW. Occupied BW, Mode Sweep, Debug and Load Pull have no tabs.
  - In the Test Sequence step editor the equivalent tab is called "Sweep" (`fullRun/StepDetail.tsx:77`), and the Automation panel's section is also "Sweep" (`engine/AutomationKit.tsx:345`).
- **Why it matters:** "Automation" and "Sweep" name the same thing in different places.
- **Suggested fix:** use "Sweep" for the tab too, or "Automation" everywhere.

**P4. E-Stop is missing on pages that drive power**
- **Severity:** low.
- **Where:** `ui/controls.tsx:175`; used only in `LoadPullPage.tsx` and `TromboneRangesModal.tsx`.
- **What is wrong:** the Trombone page has a Stop but no E-Stop. The DC Analyzer and Signal Generator pages have none either, though they drive RF and power.
- **Why it matters:** the operator learns that E-Stop exists on one page and may look for it elsewhere.
- **Suggested fix:** either state the rule (E-Stop only where something moves) or add it to Trombone.

## 3. Task flows

**First connection and calibration (DUT, instruments, path loss): about 12 actions and 3 context switches**
1. Open the inspector. Below 1200 px it is closed, and the "Connect DUT" pill appears only on DUT pages (`App.tsx:596-605`).
2. Connection tab: Device type, Scan, pick the unit, Connect.
3. Instruments row "Manage": open the panel, address or Re-scan, Connect all.
4. Path loss: "How to calibrate" guide (3 physical steps), then the per-frequency table button, then Add row, type frequency and loss, Save.

**T1. Two calibration methods, and the guide teaches only the manual one**
- **Severity:** medium.
- **Where:**
  - `components/pathLossGuide/PathLossGuide.tsx:45-57`: signal generator plus meter; the result is typed by hand.
  - `tests/networkAnalyzer/NetworkAnalyzerPage.tsx:175-183` and `:490` ("To path loss"), with `PathLossReplaceDialog.tsx`: VNA S21 writes the table directly.
- **What is wrong:** the VNA path is on a Components page with no link from the Path loss group, and the guide never mentions it.
- **Why it matters:** hand-typed losses are where transcription errors come from.
- **Suggested fix:** add a second guide track, "Using the network analyzer", with a button that opens that page.

**T2. "Save" means two things in the path-loss dialog**
- **Severity:** medium.
- **Where:** `components/PathLossModal.tsx:110`, `:145`, `:155`, `:175`.
- **What is wrong:** "Load…" puts a file in the table and then asks "Save to apply". "Save as…" writes a file. "Save" applies the table.
- **Suggested fix:** rename "Save" to "Apply", "Save as…" to "Export…" and "Load…" to "Import…".

**T3. Clearing the default path loss silently sets 0 dB**
- **Severity:** medium.
- **Where:** `components/ConnectionPanel.tsx:441`, `onChange={(e) => setPathLossDb(Number(e.target.value) || 0)}`.
- **What is wrong:** clearing the field, or typing "-" on the way to a negative number, sets 0 dB at once and persists it.
- **Why it matters:** the next measurement is off by the whole loss, without warning.
- **Suggested fix:** use the kit's `NumberField` draft pattern (commit on blur or Enter, revert when empty).

**Single measurement (LoRa CW Manual): 5 to 6 actions, 0 to 1 context switches**
- Steps: pick the page, set Frequency, Power and PA mode, optionally change Measure and "Power from", press Send, accept the preflight dialog if instruments are down, read the card, press Stop.
- This flow is good. The risk is P1: forgetting Stop.

**T4. Uncalibrated path loss is only a warning after the run starts**
- **Severity:** medium.
- **Where:** `LoadPullPage.tsx:850-856`, `PowerSweepPage.tsx:317-318`, `backend/sequence/runner.py:376`.
- **What is wrong:** an uncalibrated frequency is noted in the log once the run is under way. The Manual card does better: it shows "uncalibrated" (`MeasurementCard.tsx:268-276`).
- **Why it matters:** a two-hour sweep at uncalibrated frequencies produces data that looks valid.
- **Suggested fix:** add a preflight line, "Path loss not calibrated at 915, 927.5 MHz (default 20 dB used). Run anyway?", using the same dialog shape as the instrument preflight (`components/PreflightDialog.tsx`).

**Sweep (any Automation tab): about 6 actions**
- Steps: build rows, open "Sweep settings" (settle and so on, behind an icon), Run, preflight, watch, then Export, Graph or Add to report.

**T5. Results are thrown away with no confirmation and no undo**
- **Severity:** high.
- **Where:**
  - Clear: `engine/AutomationKit.tsx:441-448`, `fullRun/FullRunPage.tsx:488-495`, `loadPull/LoadPullPage.tsx:1470`.
  - Import replaces the table: `engine/useAutomationRun.ts:201-203`. Import stays enabled while results exist.
  - Run replaces the table: `LoadPullPage.tsx:877`.
- **What is wrong:** the Test Sequence's Undo covers removing steps but not Clear (`FullRunPage.tsx:212-258`). Nothing tracks whether the results were exported or added to a report.
- **Why it matters:** one click discards an hour of bench time. Import sits next to Add to report.
- **Suggested fix:**
  - Track an "unsaved" flag, cleared by Export or Add to report.
  - When it is set, confirm Clear, Import and a fresh Run ("12 of 40 points have not been exported or added to a report").
  - Or give Clear the one-step Undo the sequence already has.

**Load Pull: 15 or more actions and 4 context switches**
- Steps: 6 connections, Confirm path (plus View setup), test point (frequency, power, PA mode, settle, attenuator), capture the trombone range per frequency in a modal, Delta X, Run, attenuator prompts mid-run, then Smith chart or Export.
- The rail plus the named blockers is the best guidance in the app.

**T6. Load Pull blocker text has grammar and jargon problems**
- **Severity:** medium.
- **Where:** `LoadPullPage.tsx:732-756`, `:772`; `ui/controls.tsx:104`, `:140`.
- **What is wrong:**
  - The resume tooltip produces "Continue from point 5 of 40 once connect the DUT over BLE".
  - Blockers are imperative fragments joined after "once".
  - `${protocol} has no backend wired up` is developer language.
  - RunControls' fallback tooltip "Run is blocked until the setup step is done" refers to steps that no longer exist on most pages.
- **Suggested fix:**
  - Write blockers as states ("DUT not connected", "RF path not confirmed") and build "Continue from point 5 of 40. Blocked: DUT not connected."
  - Change the fallback to "Run is blocked: {reason}".

**T7. Load Pull results cannot go into Product Reports**
- **Severity:** medium.
- **Where:** `AddToReport` is used in `engine/AutomationKit.tsx:430` and `fullRun/FullRunPage.tsx:487`, but not in `LoadPullPage.tsx` (its results bar is Continue, Smith chart, Export, Import, Clear).
- **Why it matters:** this is the one test whose results bypass the product report.
- **Suggested fix:** add "Add to report", or state in the Reports empty state which tests are not included.

**Adding to Product Reports: 5 actions in the dialog, plus a page switch to export**

**T8. The Add to report dialog defaults can misfile a run**
- **Severity:** medium.
- **Where:** `components/reports/AddToReport.tsx:133`, `:138`, `:145`, `:229`.
- **What is wrong:**
  - Product defaults silently to the last one used.
  - DUT MAC falls back to "the DUT connected now" when the measuring unit is unknown (after a reload, or after swapping units). The hint shows the source, which is good but small.
  - The Add key stays live after a successful add, and nothing guards against duplicates.
  - Nouns drift: "Product" and "New product…" in the dialog, "New report…", "Rename report" and "Delete report…" on the page (`tests/reports/ReportsPage.tsx:199-219`). Runs are called entries, runs or results.
- **Why it matters:** results attributed to the wrong unit or product are expensive to find later.
- **Suggested fix:**
  - When the source is "the DUT connected now", show it as a warning line.
  - Grey out or label a second add of the same fingerprint ("Already added to X").
  - Pick one noun pair (product report, run) and use it everywhere.

**Test Sequence (work in progress): about 4 actions per step to build, 1 to run, re-cable pauses, 1 dialog to report**

**T9. One path-loss table for three cablings**
- **Severity:** high.
- **Where:** `tests/fullRun/setups.ts:13-26` (Main, BLE and Load Pull, where Load Pull adds switch and tuner), `RecablePrompt.tsx:46-53`, `backend/sequence/models.py:183`, `backend/sequence/runner.py:300`.
- **What is wrong:** one `path_loss` is used for every step. The re-cable prompt does not mention that the loss changes with the cabling.
- **Why it matters:** BLE and Load Pull steps are reported against the Main path's loss.
- **Suggested fix:** store path loss per setup, or at least show "Path loss: Main table (20 dB default)" in each re-cable prompt with a way to check it, and block the run when a setup has no calibration.

**T10. Re-cable prompt continues on a reflex Enter**
- **Severity:** medium.
- **Where:** `RecablePrompt.tsx:34` (autoFocus on "Cabled (em dash) continue").
- **Why it matters:** a reflex Enter skips the physical re-cable, and the next step keys the PA into the wrong path.
- **Suggested fix:** drop autoFocus from the primary, or focus Stop. Label the primary "Continue run".

**T11. Steps silently copy the current page's settings**
- **Severity:** medium.
- **Where:** `FullRunPage.tsx:221` (`settings: t.fromPage()`).
- **What is wrong:** adding a test copies whatever is on that test's page right now, which may be a leftover experiment.
- **Suggested fix:** say so on the library card ("Uses the CW page's current settings") or open the new step's editor at once.

**T12. Smaller Test Sequence issues**
- **Severity:** low.
- **Where:** `fullRun/StepList.tsx:620` ("Delete") vs `:689` and `StepDetail.tsx:158` ("Remove"); `FullRunPage.tsx:352`; `power/AutomationPanel.tsx:200`.
- **What is wrong:**
  - The same action is called "Delete" and "Remove".
  - The blocked Run key reads "Needs a step" or "Needs settings".
  - The stale `'these are a Full Run step settings'` remains (the engine's own text, `engine/useAutomationRun.ts:224`, already says "Test Sequence").
- **Suggested fix:** use "Remove" everywhere, change "Needs settings" to "Fix step N", and delete the stale string.

**T13. The DC supply footer applies voltage live up to 60 V**
- **Severity:** high.
- **Where:** `components/Sidebar.tsx:184-189` and `:270` (max 60, applied on blur when On).
- **What is wrong:** a typo of "36" for "3.6", or a stray click away, re-programs a live supply.
- **Suggested fix:** cap the footer to a DUT-safe ceiling (a setting, default about 5 V). Do not apply while On; show "Apply 36 V?" or require Off to change it.

## 4. Wording

**W1. The inspector has four names**
- **Severity:** medium.
- **Where:** the tab is "Connection" (`App.tsx:475`), the toggle is "Show inspector" (`App.tsx:609`), `MeasurementCard.tsx:270` says "Add it to the path-loss table in the Bench inspector.", and the manual says "Bench".
- **Suggested fix:** choose one name (for example "Bench") for the tab, the tooltip ("Show bench") and every reference.

**W2. Capitalisation and term drift**
- **Severity:** low.
- **Where and what:**
  - `powerSweep/PowerSweepPage.tsx:811` "PA Mode" vs "PA mode" everywhere else.
  - `Sidebar.tsx:209` "DC Supply" vs "DC supply" (InstrumentsModal group, manual).
  - "HP Max" (`PowerSweepPage.tsx:505`, `:706`) vs "HP max" (`:780`).
  - "PA DC" (`:504`, `:705`) vs "PA duty cycle" (`:778`).
  - "MAC Address" (`ConnectionPanel.tsx:177`) vs "DUT MAC" (`AddToReport.tsx:244`).
  - Instrument status: "Disconnected" and "Connect failed" (`ui/InstrumentBar.tsx:72-77`) vs "Not connected" and "Error" (`BenchInspector.tsx:102-105`, `InstrumentsModal.tsx:50-53`).
- **Suggested fix:** sentence case for field labels ("PA mode", "HP max", "DC supply"); one status vocabulary (Connected, Connecting…, Not connected, Error).

**W3. Units are written three ways**
- **Severity:** low.
- **Where:**
  - Parentheses: "Freq (MHz)" in `PowerPage.tsx:66`, `LteCwPage.tsx:122`, `LoadPullPage.tsx:433-442`, `PowerSweepPage.tsx:503-507`; "Frequency (MHz)" in `PathLossModal.tsx:219`.
  - Brackets: "Freq [MHz]" in `power/csv.ts:36` and `fullRun/StepResults.tsx:81`.
  - Hint after the label: "ms · min 400".
  - "Duration (sec)" in `ConnectionPanel.tsx:133` vs "s" in Settings.
- **Suggested fix:** use brackets everywhere, as the redesign summary decided, and "s" for seconds.

**W4. Developer jargon in operator text**
- **Severity:** low.
- **Where:**
  - "no backend wired yet": `PowerPage.tsx:80`, `PowerSweepPage.tsx:275`.
  - "not a run of this backend": `PowerSweepPage.tsx:394`.
  - "Not configured (em dash) open Config": `ui/InstrumentBar.tsx:121`.
  - "Seconds, 0(en dash)4294967" and "Whole number, ±2147483647": `LteCwPage.tsx:434`, `:439`; `LteModulatedPage.tsx:455`.
  - "CC" without expansion in tables: `power/AutomationPanel.tsx:348`.
  - "Needs VNA" on a page titled "Network Analyzer": `NetworkAnalyzerPage.tsx:240`.
  - "Unconfirm": `LoadPullPage.tsx:1070`.
- **Suggested fix:**
  - "not available for this radio yet".
  - "Not set up. Open Config to enter the address".
  - State real limits ("0 to 49 days").
  - "CC" becomes "Current [mA]".
  - "Needs analyzer".
  - "Unconfirm" becomes "Change".

**W5. "Instruments not ready" does not say what to do**
- **Severity:** medium.
- **Where:** `'Send cancelled (em dash) instruments not ready'` and `'cancelled (em dash) instruments not ready'` (11 sites, listed in the inventory).
- **Suggested fix:** "Send cancelled: instruments not connected. Connect them from Instruments, or choose Send anyway."

**W6. Errors that already say what to do next (keep these)**
- `lib/instrumentError.ts:45-78`: every failure has a title plus a next step.
- `PreflightDialog.tsx:43-50` "Run anyway" and the consequence line.
- `RecablePrompt.tsx:52` "Nothing transmits until you continue".

---

## Dash inventory (operator-visible)

Found by parsing every non-test `.ts`/`.tsx` under `frontend/src` with the TypeScript parser and keeping only string literals, template parts and JSX text, so comments are excluded. There are 166 occurrences. Snapshots and tests that assert "(em dash)" (`FullRunPage.test.tsx`, `lib/*.test.ts`, the `__snapshots__`) will need updating alongside.

### A. Empty-value placeholders ("(em dash)")

The single fix is to change `DASH` and its copies to one new token: blank text in table cells, "Not read" in readouts, "n/a" where not applicable. `ui/StatTile.tsx:46` tests `value === DASH` to style blanks, so change it in step. In `backend/api/test.py:350` the code compares the MAC to "(em dash)", so keep the two sides in sync.

| Where | Shown | Suggested |
|---|---|---|
| `lib/format.ts:10` (`DASH`, used by DcAnalyzer, NetworkAnalyzer, PathLossReplaceDialog, PowerMeter, SignalGenerator, Spectrum incl. `placeholder={DASH}` at `SpectrumPage.tsx:255`, Switch, Trombone, RemeasureDialog) | (em dash) | "n/a" or blank (one edit covers every importer) |
| `ui/StatTile.tsx:6` (own `DASH` copy) | (em dash) | import from `lib/format.ts`; "Not read" |
| `ui/tableFormat.ts:24` | (em dash) | blank cell |
| `components/ConnectionPanel.tsx:287` (RSSI) | (em dash) dBm | "? dBm" or omit |
| `components/MeasurementCard.tsx:66, 327, 354, 374` | (em dash) | "Not read" |
| `components/MeterInfoModal.tsx:209, 211, 222, 223, 227` | (em dash) | "Not reported" |
| `components/ProgressRow.tsx:17, 173, 179, 183, 186, 191, 194` | (em dash) | component is unused (no importer); delete or blank |
| `tests/ble/frame.ts:16, 17, 18` (Last frame rx/opcode/payload) | (em dash) | "none" |
| `tests/bleCw/BleAutomationPanel.tsx:54, 79, 302, 315, 316` | (em dash) | blank / "no limit" |
| `tests/freqAccuracy/ManualPanel.tsx:116, 119, 123, 128` | (em dash) | "Not read" |
| `tests/fullRun/StepResults.tsx:53` | (em dash) | blank |
| `tests/loadPull/TromboneRangesModal.tsx:239, 480` | (em dash) | "not set" |
| `tests/loadPull/smith.ts:112` (VSWR) | (em dash) | "n/a" |
| `tests/loadPull/smithChart/ListRow.tsx:43, 50, 54, 57` | (em dash) | blank |
| `tests/loadPull/smithChart/StatsCard.tsx:60, 141` | (em dash) | "n/a" |
| `tests/loadPull/smithChart/model.ts:24` | (em dash) | "n/a" |
| `tests/loraObw/ObwPanel.tsx:89` (placeholder), `237, 248` | (em dash) | placeholder "none"; values blank |
| `tests/loraObw/ObwTraceChart.tsx:116` | (em dash) | blank |
| `tests/lteCw/LteAutomationPanel.tsx:99, 333`; `391` (tolerance placeholder) | (em dash) | blank; placeholder "none" |
| `tests/lteModulated/AutomationPanel.tsx:118, 365`; `480` (placeholder) | (em dash) | blank; placeholder "none" |
| `tests/modulated/AutomationPanel.tsx:78, 100`; `363` (placeholder) | (em dash) | blank; placeholder "none" |
| `tests/power/AutomationPanel.tsx:91`; `297` (placeholder) | (em dash) | blank; placeholder "none" |
| `tests/power/graphSeries.ts:120` | (em dash) | "n/a" |
| `tests/powerSweep/SweepResultsModal.tsx:218, 288, 296` | (em dash) | blank |
| `tests/powerSweep/SweepResultsTable.tsx:35` | (em dash) | blank |

### B. Ranges written with an en dash ("0(en dash)39", "a (en dash) b")

Suggested replacement: "to" in prose ("0 to 39", "902.3 to 915 MHz"). A plain hyphen also works and matches the input syntax ("0-39:3") the hints already teach.

| Where | Shown | Suggested |
|---|---|---|
| `tests/bleCw/BleAutomationPanel.tsx:196, 201, 202` | "Power: tone param 6(en dash)31" | "6 to 31" |
| `tests/bleCw/BleAutomationPanel.tsx:55` | "min (en dash) max" | "min to max" |
| `tests/bleCw/BleAutomationPanel.tsx:240` | "whole seconds X(en dash)Y" | "X to Y" |
| `tests/bleCw/BleAutomationPanel.tsx:252` | "0(en dash)39" | "0 to 39" |
| `tests/bleCw/BleCwPage.tsx:161, 300 (×2), 308, 316, 324` | "Channels are 0(en dash)39", "2402(en dash)2480 MHz, even", "Whole number, 0(en dash)255" | "0 to 39", "2402 to 2480 MHz, even", "0 to 255" |
| `tests/bleCw/plan.ts:65 (×2), 71` | "Channels are 0(en dash)39", "Power params are 6(en dash)31, whole" | "to" |
| `tests/cwDebug/CwDebugPage.tsx:133, 178, 182, 184, 188` | "must be 1(en dash)7", "Allowed range: 1(en dash)7" | "1 to 7" |
| `tests/dcAnalyzer/DcAnalyzerPage.tsx:359, 367` | "V · 0(en dash)X", "A · 0(en dash)X" | "V · 0 to X" |
| `tests/freqAccuracy/FreqAccuracyPage.tsx:163, 175 (×2)` | "X(en dash)10000 ms", "Power must be 0(en dash)X" | "to" |
| `tests/freqAccuracy/sweepTest.ts:106` | "settle must be 400(en dash)10000 ms" | "400 to 10000 ms" |
| `tests/loadPull/LoadPullPage.tsx:749, 756` | "keep power within 0(en dash)X dBm", "whole dB, 0(en dash)X" | "0 to X" |
| `tests/loadPull/LoadPullPage.tsx:1361, 1367, 1387, 1392` | "a (en dash) b mm", JSX separators "(en dash)" | "a to b mm" |
| `tests/loadPull/TestPointSection.tsx:181` | "dB · 0(en dash)X" | "dB · 0 to X" |
| `tests/loraObw/ObwAnalyzerModal.tsx:81`; `ObwPanel.tsx:268` | "lo(en dash)hi" | "lo to hi" |
| `tests/loraObw/limits.ts:148, 181, 195` | "sub-band lo(en dash)hi MHz" | "lo to hi MHz" |
| `tests/loraObw/sweepTest.ts:94 (×2), 200, 206` | "RBW must be 1(en dash)3 % of the …" | "1 to 3 %" |
| `tests/lte/BandsModal.tsx:62, 144` | "both cover lo(en dash)hi MHz" | "lo to hi MHz" |
| `tests/lteCw/LteCwPage.tsx:428, 434` | "Allowed range: 0(en dash)X", "Seconds, 0(en dash)4294967" | "0 to X"; see W4 |
| `tests/lteModulated/AutomationPanel.tsx:310, 449, 467` | "0(en dash)X", "1(en dash)X" | "to" |
| `tests/lteModulated/LteModulatedPage.tsx:449, 455, 469, 471, 475, 477, 486` | "Allowed range: 0(en dash)X", "1(en dash)X" | "to" |
| `tests/modulated/ModulatedPage.tsx:242` | "lo(en dash)hi" | "lo to hi" |
| `tests/powerSweep/blocks.ts:102, 113` | "Row N: X must be within a(en dash)b." | "a to b" |
| `tests/spectrum/SpectrumPage.tsx:511` | "start (en dash) stop" | "start to stop" |

### C. Em dashes in messages, labels and hints

| Where | Shown | Suggested |
|---|---|---|
| `components/InstrumentsModal.tsx:40` | "Serial (em dash) e.g., MY50000200" | "Serial, e.g. MY50000200" |
| `components/InstrumentsModal.tsx:41` | "COM port (em dash) the USB-serial one, e.g. COM4" | "COM port of the USB-serial adapter, e.g. COM4" |
| `components/InstrumentsModal.tsx:42` | "Device index (em dash) 0" | "Device index, e.g. 0" |
| `components/InstrumentsModal.tsx:45` | "VISA (em dash) USB0::0x...::INSTR" | "VISA address, e.g. USB0::0x...::INSTR" |
| `tests/power/PowerPage.tsx:92`, `modulated/ModulatedPage.tsx:103`, `cwDebug/CwDebugPage.tsx:74`, `bleCw/BleCwPage.tsx:174`, `lteCw/LteCwPage.tsx:272`, `lteModulated/LteModulatedPage.tsx:290` | "Send cancelled (em dash) instruments not ready" | "Send cancelled: instruments not connected. Connect them, or choose Send anyway." |
| `tests/engine/useAutomationRun.ts:230`, `fullRun/useFullRun.ts:237`, `loadPull/LoadPullPage.tsx:844`, `powerSweep/PowerSweepPage.tsx:422, 434` | "cancelled (em dash) instruments not ready" | "Run cancelled: instruments not connected" |
| `tests/engine/useRunReporter.ts:94` | "Started (em dash) N points" | "Started: N points" |
| `tests/engine/useRunReporter.ts:104` | "Finished (em dash) …" | "Finished: …" |
| `tests/engine/useRunReporter.ts:153` | "Stopped by user (em dash) …" | "Stopped by user: …" |
| `tests/engine/useRunReporter.ts:166` | "Failed (em dash) …" | "Failed: …" |
| `tests/engine/useRunReporter.ts:218` | "Name (em dash) detail" | "Name: detail" |
| `tests/engine/useRunReporter.ts:226` | "Name ok (em dash) detail" | "Name ok: detail" |
| `tests/dcAnalyzer/DcAnalyzerPage.tsx:181`, `signalGenerator/SignalGeneratorPage.tsx:196` | "X (em dash) instrument says Y" | "X. Instrument says: Y" |
| `tests/spectrum/SpectrumPage.tsx:343` | "X (em dash) analyzer rejected: Y" | "X. Analyzer rejected it: Y" |
| `tests/spectrum/SpectrumPage.tsx:443` | "Disconnected (em dash) settings left as they are" | "Disconnected. Settings left as they are." |
| `tests/networkAnalyzer/NetworkAnalyzerPage.tsx:332` | "Not applied (em dash) the instrument still has the range above." | "Not applied. The instrument still has the range above." |
| `tests/fullRun/RecablePrompt.tsx:34` | "Cabled (em dash) continue" | "Continue run" |
| `tests/fullRun/StepList.tsx:736` (title) | "… (em dash) see the points" | "…. Click to see the points" |
| `tests/loadPull/LoadPullPage.tsx:979` (log) | "EMERGENCY STOP (em dash) run aborted, motor halted" | "EMERGENCY STOP: run aborted, motor halted" |
| `tests/loadPull/SmithChartModal.tsx:724` | "not computable (em dash) needs power and current" | "not computable: needs power and current" |
| `tests/loraObw/ObwTraceChart.tsx:114` (title) | "summary (em dash) limit" | "summary · limit" |
| `tests/lte/BandsModal.tsx:85` | "…is available (em dash) nothing to enter by hand." | "…is available. Nothing to enter by hand." |
| `tests/power/ResultsGraphModal.tsx:133` | "Line width (em dash) 2px" | "Line width: 2 px" |
| `tests/power/ResultsGraphModal.tsx:142` | "Dot size (em dash) 4px" | "Dot size: 4 px" |
| `tests/reports/sheetView.ts:142 (×2)` | "Product (em dash) test report" | "Product test report" (match `backend/reports/sheets.py:215`) |
| `tests/trombone/TrombonePage.tsx:339` | "No soft limits set (em dash) travel is not bounded." | "No soft limits set, so travel is not bounded." |
| `tests/ble/radio.ts:84` | "…s) (em dash) not recorded as the tone's power; …" | "…s), so it was not recorded as the tone's power. …" |
| `tests/ble/useBleLink.tsx:181` | "tone power N not acknowledged (em dash) reason" | "tone power N not acknowledged: reason" |
| `ui/InstrumentBar.tsx:121` | "Not configured (em dash) open Config" | "Not set up. Open Config to enter the address." |
| `ui/InstrumentBar.tsx:172` | "Connected (em dash) disconnect to change these." | "Connected. Disconnect to change these." |
| `ui/JogPad.tsx:35` (aria-label) | "Jog trombone (em dash) hold the arrow keys" | "Jog trombone: hold the arrow keys" |
| `ui/MeasureOptions.tsx:46` | "Send transmits only (em dash) no instruments are connected or read." | "Send transmits only. No instruments are connected or read." |

### D. Back-end strings that reach the operator (log, toasts, Meter info, Instruments, exported workbooks)

From a single-line scan of non-test `backend/**/*.py`, excluding comments and docstrings. `backend/api/instruments/__init__.py:260` goes to the server log only and is left out.

| Where | Shown | Suggested |
|---|---|---|
| `backend/api/instruments/__init__.py:162` | "no signal at power sensor (x dBm) (em dash) check the RF path, …" | "…: check the RF path, …" |
| `backend/sequence/ble_link.py:56` | "tone power N not acknowledged (em dash) …" | "…: …" |
| `backend/sequence/judge.py:92` | "…s) (em dash) not recorded as the tone's power; …" | "…s), so it was not recorded …" |
| `backend/sequence/runner.py:315, 348, 362, 365` | "step (em dash) started / error / stopped after / finished" | "step: started …" |
| `backend/sequence/runner.py:376` | "…at X MHz (em dash) those points used the default …" | "…at X MHz. Those points used the default …" |
| `backend/sequence/steps.py:533` | "tone power N (em dash) resetting the DUT" | "tone power N: resetting the DUT" |
| `backend/sequence/steps.py:612` | "stopping (em dash) the tone on air cannot be cut short; …" | "Stopping. The tone on air cannot be cut short; …" |
| `backend/servo/manager.py:96` (candidate label) | "label (em dash) manufacturer" | "label (manufacturer)" |
| `backend/device/info.py:227` (Meter info value) | (em dash) | match the front-end token |
| `backend/workbook.py:183, 188, 206, 207, 227` | (em dash) (empty cells) | blank cell |
| `backend/sweep/export.py:279` | "0(en dash)7 (8 values)" | "0 to 7 (8 values)" |
| `backend/sweep/export.py:323, 362, 363` | (em dash) | blank |
| `backend/loadpull/export.py:251, 257, 261, 263, 264, 266` | (em dash) | blank |
| `backend/reports/sheets.py:158, 159` | (em dash) and "date (en dash) date" | blank; "date to date" |
| `backend/reports/sheets.py:215` | "Product (em dash) test report" | "Product test report" |
| `backend/api/test.py:350` | compares MAC to "(em dash)" | update together with the placeholder |

---

## What is already good
- **One header slot.** Send/Stop and Run/Stop share a fixed-width slot, so switching tabs never moves a key (`ui/controls.tsx:240-246`). Run names its blocker ("Needs DUT", "Rig busy") instead of just greying out.
- **Preflight.** Before a test it says what is missing and what "Run anyway" costs ("leaves their readings blank for every point").
- **Instrument errors.** `lib/instrumentError.ts` gives each failure a title plus a concrete next step. This is the model the rest of the error text should follow.
- **Load Pull checklist.**
  - Its blocker list and rail are the clearest pre-run guidance in the app.
  - RF path confirmation is deliberately not persisted (`store/loadPullPageStore.ts:92`).
  - E-Stop is never disabled, and its comment says why.
- **DC supply safety.** The supply always loads Off, and connecting the analyzer never powers the DUT (`Sidebar.tsx:140-152`).
- **Path loss.** The Connection tab lists each calibrated frequency with its loss rather than a count. The Manual card flags "uncalibrated" in place.
- **Test Sequence.**
  - The re-cable prompt states the safety fact ("Nothing transmits until you continue").
  - "Open steps" and "Save steps" have tooltips that separate them from results.
  - Removing or replacing steps has one-step Undo.
- **Reports.** Destructive actions confirm, say they cannot be undone, and say what is not affected ("Workbooks already exported are not affected"). The Add dialog shows where the DUT MAC came from.
- **Code comments.** Comments throughout record the specific failure that shaped each decision, which made this review possible from code alone.
