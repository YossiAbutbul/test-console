# Behaviour and states review

UI/UX review, 2026-11-29. Read-only: nothing was changed or run on the rig. Dashes the operator sees are written as (em dash) and (en dash).

UX interaction review of test-console frontend (read-only; I edited nothing, ran nothing and touched no hardware)

TL;DR
- The weakest part is how runs are watched. If the backend restarts or stops answering, a run vanishes or looks frozen with no message. A run that ends while its page is closed keeps only partial rows. A Test Sequence waiting at a re-cable prompt is invisible from every other page.
- The top-bar "live output" pills were removed, but three subsystems still publish to them and their comments rely on them. Nothing outside the page now shows that a sweep is running or that the LTE modem is presumed to be transmitting.
- Hardware pages (Trombone, RF Switch, signal generator, DC analyzer) are not gated by an active run on either side, and E-Stop exists only on Load Pull.
- Many failures (Run refused, Stop failed, DUT connect failed, re-cable answer failed) go only to the log, which is hidden by default on narrow screens.
- Destructive result actions (Clear, Import, starting a new Run) have no confirm and no undo. All results persist to localStorage, whose quota errors are swallowed silently.

## A. Run lifecycle and its failure modes

1. **A backend restart or crash ends a run silently**
   - Severity: high.
   - Where: every sweep page and Test Sequence.
     - `frontend/src/lib/useRunStatus.ts:262-270` returns only `.data`, dropping `isError`.
     - `frontend/src/tests/engine/useAutomationRun.ts:147` (`if (!mine) return`) and `:158`.
     - `frontend/src/tests/fullRun/useFullRun.ts:139` ("backend down: keep the last") and `:163-164`.
   - The scenario:
     - The backend is restarted mid-run (CLAUDE.md says every backend change needs one), or it crashes.
     - After the restart the status has a new `started_at` or no steps. Both effects return before the end-of-run branch, so there is no failure modal, no log line and no badge. Run simply re-enables over a half-filled table.
     - While the backend is unreachable, the last "running" status is kept forever. The key reads "Running 12/40", the ETA keeps counting, and Stop fails into the log only.
   - Why it matters: the operator cannot tell "still running", "hung" and "lost" apart. The DUT may still be keyed if the backend died mid-point.
   - Suggested fix:
     - Expose `isError` and `failureCount` from the status query, and show a sticky "Backend not answering since hh:mm:ss" notice.
     - When a watched run's `started_at` changes or disappears, report it as failed ("run lost: backend restarted") instead of returning.

2. **A run that ends while its page is not mounted keeps only partial rows**
   - Severity: high.
   - Where: `useAutomationRun.ts:135-140` and `:157-158`; `useFullRun.ts:120-123` and `:163-164`.
   - The scenario:
     - The operator starts a 40-point LTE CW sweep and closes the tab (the design says this is fine). They reopen it after the run has finished.
     - `watch.current` is null, so the effect returns and the rows measured after the tab closed are never fetched. The table shows what the snapshot held when the tab closed, for example 9 of 40 rows. There is no completion report and no hint that more rows exist.
   - Why it matters: this is exactly the case the backend-run design was built for. It looks like a short run, and Export or Add to report would record it as one.
   - Suggested fix:
     - On mount, if the status belongs to this page and is terminal, and `step.measured` is more than the local rows, fetch the rest.
     - Show a one-time notice: "Run finished while away: 40/40, 3 FAIL".

3. **Stop gives no feedback until the run actually ends**
   - Severity: medium.
   - Where:
     - `AutomationControls` (`useAutomationRun.ts:37-50`) has no `starting` or `stopping` field.
     - `RunControls` supports both (`frontend/src/ui/controls.tsx:60-63` and `:125-127`), but LteCwPage (`tests/lteCw/LteCwPage.tsx:371-377`) and FullRunPage (`tests/fullRun/FullRunPage.tsx:347-355`) never pass them.
     - Mode Sweep does this right (`tests/powerSweep/PowerSweepPage.tsx:401`).
   - The scenario: with a long settle, or the LTE modem cycling, the operator presses Stop. The key stays live and unchanged for seconds, so they press it again, then reach for the modem key or the power switch.
   - Why it matters: a safety control with no acknowledgement reads as broken.
   - Suggested fix: hold `stopping` from the cancel call until the state leaves `running`, as PowerSweepPage does. Pass `starting={runM.isPending}` so the key spins during the preflight and the start request.

4. **Pressing Run twice logs a false "cancelled", or a 409**
   - Severity: low to medium.
   - Where:
     - `useAutomationRun.ts:221-247` has no pending guard.
     - `tests/engine/useInstrumentPreflight.tsx:85` returns `false` on the second press, which `useAutomationRun.ts:230` logs as "cancelled, instruments not ready". The first press still starts.
     - `useFullRun.ts:215-260` has the same problem.
   - The scenario: a double-click logs a cancellation and then a start. If the second press lands after the preflight's fast path, it logs "A ... run is already in progress".
   - Why it matters: the log contradicts itself at the one moment the operator reads it.
   - Suggested fix: guard with `runM.isPending` (or a ref in `start`), and let the preflight return a distinct "busy" result that callers ignore.

5. **The ETA is wrong after a reload, and on Test Sequence it counts steps rather than time**
   - Severity: medium.
   - Where:
     - `tests/engine/AutomationKit.tsx:272-278`: `RunTiming` gets no `startedAt`, although `mine.started_at` is available and `ui/useRunEta.ts:59-63` supports it.
     - `FullRunPage.tsx:376-382`: the ETA uses `completed = live.index` over `active.length` steps.
   - The scenario:
     - Reloading mid-sweep resets "elapsed" to 0, and "left" is recomputed from scratch.
     - A sequence of a 30 s BLE step followed by a 25 min LTE sweep shows "~30 s left" after step 1.
   - Why it matters: the comments already say a long run looks like a hung one. A wrong ETA makes that worse.
   - Suggested fix: pass the backend's `started_at`. On Test Sequence, compute progress from points done against `totalPoints`, or weight by each step's `estimateMs`.

6. **A Test Sequence paused at a re-cable prompt is invisible from any other page**
   - Severity: high.
   - Where: `FullRunPage.tsx:558-567` renders the prompt only on that page. The pill detail at `useFullRun.ts:106-111` does not change for a prompt, and is not rendered anyway (see 7).
   - The scenario: the operator starts a long sequence and goes to the Spectrum page. Step 4 needs a re-cable, and the run waits indefinitely with nothing on screen saying so.
   - Why it matters: an unattended sequence stalls for hours unseen. It is the one point in the run that needs a human.
   - Suggested fix:
     - Raise the prompt globally (a provider-level modal, or at least a sticky `notify.notice('recable', ...)`).
     - Badge the Test Sequence tab.
     - Optionally set `document.title` so it shows in the taskbar.

## B. Situational awareness: is anything keyed or running?

7. **Live-output pills are published but never rendered**
   - Severity: high.
   - Where:
     - `frontend/src/App.tsx:586-590` ("No live-output pills: the operator removed them").
     - Still publishing: `useAutomationRun.ts:126-133` ("so a sweep left running on this page is visible from every other one"), `tests/lte/useLteModem.tsx:128-142` (LTE TX, "Presumed, not read back"), `useFullRun.ts:106-111`.
     - The only consumer, `useLiveOutputs` (`context/liveOutput.ts:55`), has no caller.
   - The scenario: the operator Sends LTE CW (the default Duration is 200 s, `LteCwPage.tsx:78`) and navigates away. Nothing anywhere says the PA is presumed on. `TopProgress` also hides with its page (`AutomationKit.tsx:338-343`).
   - Why it matters: the only cross-page signals left are "Rig busy" on other Run keys, and a badge once the run has ended.
   - Suggested fix:
     - Bring back a minimal indicator for `kind: 'run' | 'lte' | 'rf'` only, for example a dot on the sidebar entry, or one quiet "TX" lamp, and leave out the DC readout the operator disliked.
     - Otherwise, delete the publishers and fix the comments that promise a pill.

8. **Manual Stop is disabled while the DUT gate is closed, even if the DUT may still be transmitting**
   - Severity: medium.
   - Where: `ui/controls.tsx:272-277` (Stop `disabled={busy || !canStop || gated}`); the gate is defined at `App.tsx:79`.
   - The scenario: during a 200 s LTE CW Send, the BLE status poll (every 10 s, `context/ConnectionContext.tsx:21`) reports `transport_ready=false` once. Stop greys out, while the modem keeps its test running and the presumed-TX state is shown nowhere (see 7).
   - Why it matters: the comment's premise ("With no DUT there is nothing to stop") is false for a timed test that is already on air.
   - Suggested fix:
     - Keep Stop enabled when `modem.getRunning()` (or the BLE tone state) says something is on air.
     - If it cannot be sent, explain on the key why, for example "Link down: TX may continue until hh:mm:ss".

9. **A dropped DUT link gets no announcement**
   - Severity: medium.
   - Where: `ConnectionContext.tsx:18-23` polls every 10 s. Nothing logs or toasts the move from connected to disconnected. `DutLinkContext.tsx:424, 435, 449` log scan, connect and disconnect failures only.
   - The scenario: the link drops between runs. The only change is Send and Run quietly turning into "Needs DUT", up to 10 s later. A failed Connect leaves the key looking as if nothing happened.
   - Why it matters: the operator learns of a drop by pressing a dead key.
   - Suggested fix: watch for that edge in ConnectionProvider, raise a notice ("DUT link lost at hh:mm:ss"), and clear it on reconnect. Route connect and disconnect failures through `useDutToast().failed`.

## C. Dangerous actions and confirmation

10. **Hardware pages ignore an active run, and the backend does not guard them either**
    - Severity: high.
    - Where:
      - `useActiveRun` is read only in `ui/controls.tsx` and `useAutomationRun.ts`.
      - Trombone: Move at `tests/trombone/TrombonePage.tsx:296-300`, steps and jog at `:343-379`.
      - RF Switch: `tests/switch/SwitchPage.tsx:247-323`.
      - Backend: `refuse_if_rig_busy` (`backend/api/runs.py:56-61`) is never called from `backend/api/motor.py:84-131`.
    - The scenario:
      - During a Load Pull run, the operator opens Trombone and presses Go max, or holds a jog.
      - During a sequence step, they move the RF switch to "VNA".
      - Both go straight to hardware the run is using.
    - Why it matters: this corrupts the run's data and moves a physical axis under an automated sequence. It also contradicts the "instrument sessions are exclusive" rule.
    - Suggested fix: disable the motion and output keys with "Rig busy: Load Pull is running" (the same pattern as SendStopControls). Add the guard on the backend move, goto, jog, save and output routes, and leave stop and off unguarded.

11. **E-Stop exists only on Load Pull, but other modals claim it is in reach**
    - Severity: medium.
    - Where:
      - `EmergencyStop` (`ui/controls.tsx:175`) is rendered only by `tests/loadPull/*`.
      - `tests/fullRun/RecablePrompt.tsx:5-6` and `tests/lte/ModemBootDialog.tsx:12` say "Stop and E-STOP stay in reach".
      - The Trombone page has only a Stop, which is disabled whenever the status says disconnected (`TrombonePage.tsx:194`).
    - The scenario: the motor is travelling from the Trombone page and a status poll fails or shows disconnected. Stop greys out. A sequence running an LTE step has no "stop motor, run and RF" key at all.
    - Suggested fix: put one global E-Stop in the top bar's action slot (motor stop, sequence cancel, DUT stop, modem off, each caught on its own, as Load Pull already does at `LoadPullPage.tsx:959-979`). Never disable the Trombone Stop because of a stale status.

12. **"Store as VNA / PCB" overwrites a calibrated preset with no confirm and no visible result**
    - Severity: medium.
    - Where: `SwitchPage.tsx:129-133` (success goes to the log only) and `:310-325`. The comment admits it "overwrites a preset on the Arduino".
    - The scenario: a mis-click next to Move replaces the PCB position. Nothing on screen confirms or reports it.
    - Suggested fix: a confirm that shows the old and new angle, and a success toast.

13. **The LTE manual "Turning on modem" dialog covers the header and has no progress**
    - Severity: low.
    - Where: `LteCwPage.tsx:486` renders `modem.dialog` without `keepToolbar` (`ModemBootDialog.tsx:272-279`).
    - The scenario: a manual Send powers the modem up. For up to 10 s (the backend timeout) the full-window scrim hides Stop and the modem key, with no elapsed time and no timeout shown.
    - Suggested fix: use `keepToolbar`, and show an elapsed or "up to 10 s" bar as the preflight dialog does.

## D. Feedback channels

14. **Run refusals and failed control actions appear only in the log**
    - Severity: medium to high.
    - Where:
      - `useAutomationRun.ts:250` (start refused: 409, bad point, backend down) and `:259` (Stop failed).
      - `useFullRun.ts:224-232` (step problem or unknown test), `:252` (409), `:265` (Stop failed), `:277` (re-cable answer failed).
      - Trombone `onErr` at `TrombonePage.tsx:115`; Switch `onErr` at `SwitchPage.tsx:92`.
    - The scenario: the inspector is closed (the default below 1200 px). The operator presses Run, the backend returns 409 or rejects a point, and the key just returns to "Run".
    - Why it matters: it looks like a press that did nothing. Stop and re-cable failures are the worst ones to hide.
    - Suggested fix: send `level: 'error'` (and refusals) to a sticky toast as well, and add an unread-error dot on the inspector toggle and the Log tab.

15. **Sticky warnings stack without limit, and a second completion replaces the first**
    - Severity: low to medium.
    - Where:
      - `context/NotifyContext.tsx:86-91` (warning and error toasts are sticky) and `:313-319` (no cap, no "dismiss all").
      - `context/dutToast.ts:26`: every refused DUT command is a sticky warning.
      - `NotifyContext.tsx:328`: `complete` overwrites any completion modal still open, which has only "Done" (`:272-276`) and no "Go to results".
    - The scenario:
      - Five refused Sends leave five stacked cards covering the bottom right of the results table.
      - A sweep's FAIL modal is replaced unseen by a later Mode Sweep modal.
    - Suggested fix:
      - Collapse identical toasts with a count, cap the stack, and add "Clear all".
      - Queue completions, and add a "View results" action that navigates to the page that reported.

16. **The log is short-lived and has no dates**
    - Severity: low.
    - Where: `context/LogContext.tsx:44` (500 lines), `:49` (`sessionStorage`), `:70` (time of day only).
    - The scenario: a long sequence writes per-point notes, and the 409 or first failure at the start scrolls out of the 500 lines. Reopening the browser loses the log of an overnight run.
    - Suggested fix: keep errors in a separate pinned buffer, add the date to the timestamp (or a day separator), and consider asking the backend for run notes on demand.

## E. Data safety and persistence

17. **Results are wiped with no confirm and no undo**
    - Severity: medium.
    - Where:
      - Clear: `AutomationKit.tsx:441-448`; Test Sequence `FullRunPage.tsx:488-495`.
      - A new Run silently clears the last results: `useAutomationRun.ts:244`, `FullRunPage.tsx:134` (`setResults({})`).
      - Import replaces the table outright: `useAutomationRun.ts:200-203`.
    - The scenario: the operator ran 600 points, has not added them to a report, presses Run again to retry one channel, and the previous table is gone.
    - Why it matters: there is one copy, and it lives in the browser.
    - Suggested fix:
      - Add Undo for Clear and Import, as Test Sequence already has for steps.
      - On Run, warn once when the current results were never exported or added to a report.

18. **localStorage quota failures are silent, and the biggest payloads are new**
    - Severity: high.
    - Where:
      - `store/persistent.ts:375-381` swallows the quota error; `store/makePageStore.ts:340-343` writes the whole snapshot under one key.
      - `store/obwPageStore.ts:96-100` stores a full `trace_dbm` array per result row.
      - `store/fullRunStore.ts:333-336` stores every step's `rows`.
    - The scenario:
      - A few OBW sweeps, or a Test Sequence with an OBW step, push the origin past about 5 MB.
      - From then on, every `storage.set` on any key fails silently: plan edits, path loss, theme, and the Test Sequence's own steps, because steps and results share one key.
      - A reload brings back an older state with no warning.
    - Suggested fix:
      - Keep results (and traces especially) out of localStorage. Use IndexedDB, or let the backend's run rows be the source of truth.
      - Split steps from results.
      - Surface a one-time "Couldn't save settings: storage full" notice.

19. **The `makePageStore` comment misdescribes persistence**
    - Severity: low.
    - Where: `makePageStore.ts:319-321` says the store is "cleared on hard refresh (fresh JS bundle)". It is localStorage and survives restarts.
    - Why it matters: people reason about "what survives a reload" from these comments.
    - Suggested fix: correct the comment.

20. **The Delete key removes a sequence step, and Undo covers only one step**
    - Severity: low to medium.
    - Where: `tests/fullRun/StepList.tsx:563`; `FullRunPage.tsx:212` and `:255`.
    - The scenario: focus is on a step row and the operator presses Backspace (thinking a text field has focus) twice. The first removed step cannot be recovered.
    - Suggested fix: a multi-level undo stack, or Delete only through the menu.

21. **Add to report can file the same run twice**
    - Severity: low.
    - Where: `components/reports/AddToReport.tsx:97` and `:168-177`.
    - The scenario: a second click adds a duplicate entry, and the button shows no "Added" state.
    - Suggested fix: remember the run's `started_at` (or a hash) per report, and show "Added to X" with an option to add again.

## F. Editing while a run goes, and shared state

22. **The LTE channel unit and bands can be changed mid-run, which rewrites the running page's rows**
    - Severity: medium.
    - Where:
      - The manual tab's unit toggle and Bands key are not disabled while `autoRunning` (`LteCwPage.tsx:400-412`).
      - The unit is rig-wide, so LTE Modulated can change it too.
      - The panel converts rows on every unit change, even while running (`tests/lteCw/LteAutomationPanel.tsx:182-186`).
    - The scenario:
      - During an LTE CW sweep, the operator flips MHz to EARFCN on the Manual tab or on the LTE Modulated page.
      - The disabled sweep rows are rewritten (possibly lossily, through `convertSpec`) under a running plan.
      - Afterwards the plan no longer matches the results, and an ambiguous MHz value may have become blank.
    - Why it matters: "the operator edits a sweep row while a run is going" is blocked only for direct edits.
    - Suggested fix: disable the unit and Bands controls everywhere while any LTE run is active, or defer the conversion until the run ends.

23. **On Test Sequence, starting a run forces the open step to its Results tab**
    - Severity: low.
    - Where: `tests/fullRun/StepDetail.tsx:73`.
    - The scenario: the operator is reading a step's Sweep tab and presses Run. The panel swaps to a different view, usually a different height, under the pointer.
    - Why it matters: it conflicts with the no-layout-shift rule.
    - Suggested fix: keep the tab the operator chose and make it read-only, or switch only when this step goes live.

## G. Input validation (NumberField and friends)

24. **An emptied `NumberField` looks blank but still drives the run, then silently reverts**
    - Severity: low to medium.
    - Where: `ui/numberDraft.ts:37-53`; Settle at `AutomationKit.tsx:92-99`.
    - The scenario:
      - The operator clears Settle. The box is empty, but the estimate and point counts still show the old value.
      - On blur the old value pops back with no cue. An operator who meant "0 dB" or "default" in the path loss field (`components/ConnectionPanel.tsx:441`) sees their clear undone.
    - Suggested fix: while empty, mark the field invalid (red outline, "Enter a value", as LabeledField does), dim the estimate, and block Run until it is filled.

25. **Clamping differs between fields: some clamp on every keystroke, others on blur**
    - Severity: low.
    - Where:
      - Per keystroke: `components/Sidebar.tsx:299` (1 to 30), `TrombonePage.tsx:231` (0 to 15), `tests/loadPull/LoadPullPage.tsx:1411`, `tests/loraObw/ObwPanel.tsx:311` (`Math.round`).
      - On blur: Settle (`AutomationKit.tsx:96-98`).
    - The scenario: typing "45" into scan time shows 30 before the operator has finished typing.
    - Suggested fix: one rule across the app, preferably clamp on blur with a hint, which is the pattern Settle already argues for.

## H. Polling and timing

26. **Poll gaps and duplicate polling**
    - Severity: low to medium.
    - Where:
      - `tests/powerSweep/PowerSweepPage.tsx:248` polls only while the data says `running`, so a Mode Sweep started from another tab or before an idle first fetch is not seen until window focus.
      - `useFullRun.ts:138-146` runs its own `setInterval` against `/sequence/status`, beside the shared query (`useRunStatus.ts:262-270`).
      - During a sequence this means about three status requests per second, plus OBW live at 2 Hz.
      - DUT status is polled every 10 s, run state every 4 s when idle.
    - Suggested fix:
      - Give Mode Sweep an idle interval (as `useSequenceStatus` has).
      - Make useFullRun read the shared query.
      - Consider a faster DUT status poll (2 to 3 s) while a manual TX or tone is believed to be on air.

27. **"Rig busy" flickers at the end of a run**
    - Severity: low.
    - Where: `useAutomationRun.ts:216-219` invalidates `['runs','active']` only on start and stop. A natural end is seen by the sequence-status poll first.
    - The scenario: for up to a second after "Finished", the page's own key reads "Rig busy".
    - Suggested fix: invalidate `runs/active` whenever a watched run leaves `running`.

## What is already good
- Runs belong to the backend and are picked back up on reload. The design states its own reasons well.
- The preflight guards against a second press (`useInstrumentPreflight.tsx:65-86`), connects devices one at a time, and shows a timeout progress bar.
- SendStopControls never holds back Stop because of the rig being busy, and the device API deliberately gives `stop` and `lteModemOff` no abort signal.
- The LTE modem's power is honestly modelled as a belief (a refused MODEM_ON leaves the key on), and BLE never offers a Stop it cannot honour.
- Toasts pause on hover and focus, standing notices dedupe by key, and problems stay until dismissed.
- Keys keep a fixed width across states. Run shows "Needs DUT", "Rig busy" or "Not ready" with tooltips, and the results table is laid out before its first row.
- The Re-cable prompt and the Load Pull modals stop below the toolbar, and the Load Pull E-Stop halts each subsystem independently.
- Reports delete and remove-run have confirm dialogs, and Test Sequence's "Open steps" has Undo.
- NumberField fixes the "05" and the "cannot clear a floored field" problems it set out to fix.
- Every state carries a glyph or word as well as colour, as audit.md records.
