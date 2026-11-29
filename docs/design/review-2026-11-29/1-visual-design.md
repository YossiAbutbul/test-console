# Visual design review

UI/UX review, 2026-11-29. Read-only: nothing was changed or run on the rig. Dashes the operator sees are written as (em dash) and (en dash).

## TL;DR
- The kit and theme mostly hold up. The worst problems are contrast regressions that came in when the Inspector pass changed fills, plus several places that use the filled accent `#0071E3` as text colour on Mid and Dark cards (about 2.4:1).
- Test Sequence (`tests/fullRun`) is the least consistent page. It skips `TEXT` and the kit's results table, drops below the 12 px floor, shows a failed run in amber as "Blocking", and has two layout-shift problems.
- The docs and the code disagree in places. The check rail was retired on paper but is still on two pages. The "Twelve Floor" is broken in about a dozen places. `tokens.ts` describes a title size it no longer uses.
- The charts lack Y units, and the Spectrum and OBW plots are styled differently even though they show the same kind of picture.
- The ranking inside each group is by severity. I read code only: no app run, no commands that touch hardware.

---

## 1. Colour and status

**1.1 Ticks on the filled check marks are white on bright green and amber**
- **Severity:** high
- **Where:** `frontend/src/ui/CheckRail.tsx:72`. Pages: Test Sequence and the Load Pull rail (BenchCourse).
- **What is wrong:** filled marks set `color: p.actions.connect.fg`. That was near-black once, but `connect` is now `ACCENT_FILL` (`theme.ts:113`, fg `#FFFFFF`). White on Mid `data.ok #4CD26A` is about 2.0:1, and white on Mid `warn #FFB54A` about 1.8:1. Dark is similar. The comment at lines 70-71 still describes the old near-black rule.
- **Why it matters:** the tick or "!" is what tells done from blocking at a glance, and in Mid (the default theme) it nearly disappears. It also fails the 3:1 non-text contrast minimum.
- **Suggested fix:** add a dedicated `onLamp` ink to the palette (near-black in Mid and Dark, white in Light) and use it here.

**1.2 The chosen verdict-tally key is white on bright green or red**
- **Severity:** high
- **Where:** `frontend/src/ui/table.tsx:136`. Pages: every sweep results panel.
- **What is wrong:** the chosen key draws `color: '#FFFFFF'` on `success.main` / `error.main`. That is the same failure as 1.1, about 2:1 on Mid green. It is also a hardcoded colour, against the audit's "every colour from theme.ts".
- **Why it matters:** the "7 fail" count goes unreadable at the moment the operator filters to it.
- **Suggested fix:** use the same `onLamp` ink as 1.1.

**1.3 The filled accent is used as link and label text on dark cards**
- **Severity:** high
- **Where:**
  - `components/BenchInspector.tsx:162` ("How to calibrate")
  - `ui/chart/ChartFrame.tsx:159` ("Reset to defaults")
  - `tests/loraObw/ObwTraceChart.tsx:119` (the live label)
  - `tests/loadPull/smithChart/Pickers.tsx:93`
  - `tests/loadPull/smithChart/SmithTitle.tsx:155`
  - `tests/loadPull/smithChart/AreaPanel.tsx:196`
  - `tests/loadPull/smithChart/StatsCard.tsx:69`
  - `tests/loadPull/TromboneRangesModal.tsx:562`
- **What is wrong:** `primary.main` is `#0071E3` in every mode. `theme.ts:494-497` says that as ink on dark cards it "fell to 2.6:1" and routes text buttons to `sidebar.accent` for that reason. These call sites skip that rule. On Mid paper `#3B3B40` it comes out about 2.4:1.
- **Why it matters:** these are small 12 px links read from a distance, in the default theme.
- **Suggested fix:** use `secondary.main` / `palette.sidebar.accent` for accent text everywhere. Consider a lint rule against `color: 'primary.main'` on text.

**1.4 A failed sequence shows as amber "Blocking"**
- **Severity:** medium
- **Where:** `tests/fullRun/FullRunPage.tsx:370`. Page: Test Sequence.
- **What is wrong:** the Results step uses `state='block'` when any step failed. That draws a filled amber "!" with the accessible word "Blocking" (`CheckRail.tsx:27,53`). Every other verdict in the app is red ✕ FAIL.
- **Why it matters:** a failed DUT reads as a setup problem that stops Run, not as a test verdict. Red should mean FAIL on every page.
- **Suggested fix:** use `error`, or add a `fail` state (red disc with ✕, word "Failed") to `CheckState`.

**1.5 Planned re-cabling is shown in warning amber**
- **Severity:** medium
- **Where:** `tests/fullRun/FullRunPage.tsx:363` (state `warn`) and `tests/fullRun/RecablePrompt.tsx:39` (cable icon in `warning.main`). Page: Test Sequence.
- **What is wrong:** `theme.ts:106-108` reserves `data.warn` for things that want attention. A re-cable pause the operator planned is expected, yet it lights the same lamp as a missing path-loss point.
- **Why it matters:** amber becomes background noise on a sequence that is normal, so it loses its meaning.
- **Suggested fix:** show `ok` or `todo` with the count in the summary ("2 pauses"). Keep amber for the prompt only while it is actually waiting. A neutral icon in the dialog is enough.

**1.6 LoRa's protocol colour is the action accent**
- **Severity:** medium
- **Where:** `tests/fullRun/catalog.ts:32`, used at `StepList.tsx:543-544` (step-number discs) and `TestLibrary.tsx:139,165`. Page: Test Sequence.
- **What is wrong:**
  - LoRa = `series[0]`, which is the system blue (`#0071E3` in Light). So LoRa step numbers, the library's hover "+" and count badges look like selected or actionable items.
  - The live status capsule (`StepList.tsx:723`) and the "new" dot (`:587`) are also accent blue, so on a LoRa row the protocol, live and new cues are one colour.
  - LTE = `series[3]`, a cyan close to the same blue.
- **Why it matters:** `theme.ts:93-96` says blue is for things a person acts on. Here it also encodes a protocol, and the LoRa/LTE groups are told apart by a small hue step.
- **Suggested fix:** take protocol colours from series slots well away from the accent (violet, amber, teal), or make the protocol dot neutral and keep the name.

**1.7 OBW limit lines are always drawn in FAIL red**
- **Severity:** medium
- **Where:** `tests/loraObw/ObwTraceChart.tsx:106,177`. Page: LoRa Occupied BW.
- **What is wrong:** limit lines use `error.main` even when the point passes. `theme.ts:49-53` removed red from chart series precisely so that "a line that happened to land on red looked like a run of FAILs".
- **Why it matters:** every trace has red dashes on it, so a passing screen looks alarmed.
- **Suggested fix:** draw limits in neutral ink (`text.primary` at 0.6, dashed). Turn them red only on a fail verdict, or only the edge that was crossed.

**1.8 Sidebar glyphs are all accent, and blocked items are faded with opacity**
- **Severity:** low
- **Where:** `components/Sidebar.tsx:666` (glyph colour) and `components/Sidebar.tsx:661` (opacity).
- **What is wrong:**
  - Every page glyph is `s.accent`. `theme.ts:93-94` says the accent marks "the selected page's glyph".
  - Instrument-blocked items use `opacity: 0.38`. The audit fixed exactly this for "coming soon" by switching to `text.disabled`.
  - Skipped sequence steps do the same (`StepList.tsx:377,567`, `opacity: 0.45`), which drops secondary text to roughly 2:1.
- **Why it matters:** an all-blue sidebar weakens the "you are here" cue, and faded rows fail contrast.
- **Suggested fix:** draw glyphs in `textDim`, with accent only when selected. Show disabled and skipped rows with `text.disabled` colour, not opacity.

**1.9 The step status capsule relies on colour alone for PASS / FAIL**
- **Severity:** low
- **Where:** `tests/fullRun/StepList.tsx:726-751`.
- **What is wrong:** the capsule shows a coloured word with no ✓ or ✕ glyph. `VerdictMark` (`ui/table.tsx:58`) and the audit's colour-blind rule pair every verdict with a glyph.
- **Suggested fix:** reuse the Check and Close icons in the capsule, at the same size as in `VerdictMark`.

**1.10 Colours that bypass `theme.ts`**
- **Severity:** low
- **Where:**
  - `tests/loadPull/AreaFigure.tsx:293,388` and `smithChart/AreaPanel.tsx:22`: the `#F05A28` star, an orange near `data.warn`.
  - `context/NotifyContext.tsx:258`: `${color}1A`, which only works because `color` is hex.
  - `ui/tokens.ts:156`: `TileAccent` still lists teal and purple. It is unused, and contradicts the triad rule.
- **Suggested fix:**
  - Add a `chart.marker` role for the star.
  - Use `alpha()` in the completion modal.
  - Delete `TileAccent`.

## 2. Typography

**2.1 The "Twelve Floor" is broken in many places**
- **Severity:** medium
- **Where:**
  - `tests/fullRun/TestLibrary.tsx:164` (11)
  - `tests/fullRun/StepResults.tsx:33` (11.5, table headings)
  - `components/Sidebar.tsx:443` (10.5)
  - `components/TabBadge.tsx:40` (10.5)
  - `tests/loadPull/SmithGrid.tsx:32` (10.5)
  - `tests/powerSweep/RemeasureSheet.tsx:152` (10)
  - `tests/loadPull/smithChart/StatsCard.tsx:93,95` (11)
  - `tests/loadPull/smithChart/SmithTitle.tsx:24` (11)
  - `tests/loadPull/smithChart/AreaPanel.tsx:55` (11)
  - `tests/loadPull/smithChart/pointList.ts:11` (11.5)
  - `components/pathLossGuide/PathLossGuide.tsx:247` (11.5)
  - `tests/loadPull/smithChart/PointCard.tsx:185-193` (units at 0.6em)
- **What is wrong:** `tokens.ts:71-74` and the redesign summary say nothing is set below 12 px.
- **Why it matters:** several of these are the labels that say what a number means (units, column headings, Smith grid values). That is exactly the "texture, not text" problem the floor was meant to fix.
- **Suggested fix:** raise each to `TEXT.micro` or `TEXT.dense`. Add a simple grep check to CI.

**2.2 Test Sequence ignores the type tokens**
- **Severity:** medium
- **Where:** `tests/fullRun/StepList.tsx:440,446,545,572,576,597,751`, `StepResults.tsx:33-34`, `RecablePrompt.tsx:47`.
- **What is wrong:** sizes are literals (14/600/19px, 12.5/17px, 13, 12). `StepList.tsx:572` copies `CheckRail.tsx:126` by hand.
- **Why it matters:** the next scale change will leave this page behind, which is how the other pages drifted before the redesign.
- **Suggested fix:** add `TEXT.rowTitle` and `TEXT.rowSummary` roles (the 14/19 and 12.5/17 pair are shared by CheckStep and StepList) and use them in both.

**2.3 The type scale has too many half-step sizes**
- **Severity:** medium
- **Where:**
  - `ui/tokens.ts:80-112`: 12, 12.5, 13, 14.5, 15, 17, 20, 24.
  - `theme.ts`:
    - body 14.5 (`:320`)
    - h6 1.1rem (`:321`)
    - subtitle1 0.95rem (`:322`)
    - buttons 13.5 / 12.5 (`:488-489`)
    - input and label 0.875rem = 14 (`:461,551`)
    - toggles and menus 13 (`:567,690`)
  - Pages add 13.5 (`InstrumentsModal.tsx:237`, `Sidebar.tsx:244,672`) and 14.
- **What is wrong:** a field's label (13), its value (14) and the button beside it (13.5) differ by half-pixel steps nobody can see. That reads as inconsistency, not hierarchy.
- **Suggested fix:** collapse to about six steps (12 / 13 / 15 / 17 / 20 / 24, plus readout) and map the MUI defaults onto them.

**2.4 Type documentation has drifted, and heading sizes vary**
- **Severity:** low
- **Where:**
  - `ui/tokens.ts:75-78` says the toolbar page title is 15 px, but `:82` sets 20.
  - `TEXT.section` (17) is used only in `RecablePrompt.tsx:40,44`.
  - Dialog headings are 17 in ModalShell (`ModalShell.tsx:84`) but 18 in the completion modal (`NotifyContext.tsx:265`), and 20 in the Reports empty state (`ReportsPage.tsx:401`).
- **Suggested fix:** fix the comment, retire or adopt `TEXT.section`, and put both modals on `TEXT.dialog`.

## 3. Spacing, density and layout shift

**3.1 The step results table changes height as it fills or filters**
- **Severity:** high
- **Where:** `tests/fullRun/StepResults.tsx:121-128` (`maxHeight`, measured from the rows present) and `:223-228` (48 px "no failed" row). `StepDetail.tsx:64,120` (`BODY_MIN_H = 56`). Page: Test Sequence.
- **What is wrong:**
  - During a live step the table grows from 0 to 4 rows.
  - Problems / All changes the row count.
  - Switching Sweep to Results grows the open step.
  - Each of these pushes every step row below it down the list.
- **Why it matters:** this breaks the operator's no-layout-shift rule directly, during a run, in the list that doubles as run progress.
- **Suggested fix:** give the results box a fixed `height` of 4 rows plus the head, as `RESULTS_H` does elsewhere. Give every tab one fixed body height, or at least the Results height.

**3.2 Hovering a row hides its clickable status capsule**
- **Severity:** medium
- **Where:** `tests/fullRun/StepList.tsx:498-506,610-631`. Page: Test Sequence.
- **What is wrong:** when not running, hovering a row cross-fades the status capsule into Duplicate and Delete. The capsule is a button ("see the points", `:735`), so after a run the mouse can never reach it. The verdict also vanishes under the pointer.
- **Why it matters:** the operator loses the result exactly when pointing at it, and the capsule looks clickable but is not.
- **Suggested fix:** put Duplicate and Delete in their own lane, or show them only on the right-click menu and in the Name & test tab (both exist already). Keep the capsule always visible.

**3.3 The Test Sequence layout fails at laptop widths**
- **Severity:** medium
- **Where:** `tests/fullRun/FullRunPage.tsx:76-77` (`LIBRARY_W 264`, `TWO_COL_MIN 980`), `:392` (rows `auto minmax(0,1fr)`), `:509` (`minWidth: 680`).
- **What is wrong:**
  - Right at the two-column breakpoint the sequence column is about 980 - 264 - 12 - 32 ≈ 670 px. That is under its own 680 minimum, so it scrolls sideways.
  - Below the breakpoint (likely at 1280 px with the inspector docked, by arithmetic) the library stacks on top at its full height and squeezes the sequence into whatever is left.
- **Why it matters:** the sequence list is the run's progress display, and it is the part that gets squeezed.
- **Suggested fix:**
  - Drop the 680 minimum to what the row needs (the status slot is fixed at 112).
  - Below two columns, make the library a collapsible strip or a fixed-height scroller.
  - Raise `TWO_COL_MIN` to match the actual minimum.

**3.4 The selected sidebar row changes weight**
- **Severity:** low
- **Where:** `components/Sidebar.tsx:672` (`fontWeight: sel ? 600 : 400`).
- **What is wrong:** the label widens when selected. `noWrap` prevents reflow, but the text visibly jumps, and a long label can start to truncate only when selected.
- **Suggested fix:** use 500 for both and show selection with the tint, or reserve the bold width with a hidden pseudo-element.

**3.5 Corner radii are scattered**
- **Severity:** low
- **Where:** 6, 7, 8, 10, 12, 14 and 16 px all appear.
  - `TestLibrary.tsx:29` and `StepResults.tsx:175` use 10.
  - `StepList.tsx:363,400` use 12.
  - `TromboneRangesModal.tsx:223` has `borderRadius: 2`, which is 16 px through the theme multiplier, larger than `CARD_RADIUS`.
  - `smithChart/Pickers.tsx:136` uses 12 for a popover, where the theme uses 10.
- **Suggested fix:** add `RADIUS = { control: 8, inner: 10, card: 12, sheet: 14 }` to tokens and use it.

## 4. Card and section structure, consistency between pages

**4.1 The check rail is still used, contradicting the Inspector pass**
- **Severity:** medium
- **Where:** `tests/fullRun/FullRunPage.tsx:360-387` and `components/BenchCourse.tsx:118` (Load Pull).
- **What is wrong:** `redesign-summary.md` says "no check course; Load Pull keeps a compact 'N of 6 connected' checklist". In the code, two pages carry a full `CheckRail` and the other run pages have none.
- **Why it matters:** the operator learns a status grammar on two pages that no other page uses.
- **Suggested fix:** decide. Either bring the rail back as the template for every run page, or move Test Sequence's three facts into its Run key, blocker and section headers. Then update the doc.

**4.2 Step results are a third table style**
- **Severity:** medium
- **Where:** `tests/fullRun/StepResults.tsx:33-39,161-168,181-185,197,203`.
- **What is wrong:** compared with the kit (`HeadCell`, `NUM_CELL_SX`, `FAIL_ROW_SX`, `VerdictTally`), this table:
  - right-aligns numbers (the kit is left-aligned, `tableFormat.ts:7`, which the operator asked for);
  - sets numbers in the proportional face, not mono;
  - shows units without `[brackets]`;
  - uses 11.5 px headings;
  - is the only zebra-striped table in the app;
  - uses a 7 % FAIL wash with `!important` where the audit tuned 6 %;
  - filters with Problems / All instead of the PASS / FAIL tally keys.
- **Why it matters:** the same LoRa CW result looks and filters differently on its own page and inside a sequence.
- **Suggested fix:** compose it from `HeadCell`, `NUM_CELL_SX`, `FAIL_ROW_SX` and `VerdictTally` with a fixed height. If a Problems filter is wanted, add it to `VerdictTally` so every page gets it.

**4.3 The Sequence header mixes file and results actions**
- **Severity:** medium
- **Where:** `tests/fullRun/FullRunPage.tsx:435-496`, with the names at `:361` and `:429`.
- **What is wrong:**
  - The header holds five keys in three clusters: Undo | Open steps, Save steps | Add to report, Clear.
  - Step-file actions and results actions share one strip, against the documented single order ("Graph · Export · Import | Clear").
  - "Sequence" appears as the rail step and the section title, under a toolbar that says "Test Sequence".
- **Why it matters:** with seven labels in a row, Clear (which discards results) sits next to Add to report.
- **Suggested fix:**
  - Move Open and Save to an overflow menu, or put them on the Tests panel.
  - Keep Add to report | Clear as the results pair.
  - Rename the rail step "Plan" or drop it.

**4.4 Two styles for one protocol heading**
- **Severity:** low
- **Where:** `tests/fullRun/TestLibrary.tsx:58-59` (7 px dot, 12/600) and `StepList.tsx:439-440` (8 px dot, 13/600).
- **What is wrong:** the same "LoRa / LTE / BLE" group heading is drawn two ways, side by side on one page.
- **Suggested fix:** make one small `GroupHeading` in `ui/`.

**4.5 Popovers and the completion modal bypass the theme**
- **Severity:** low
- **Where:** `tests/loadPull/smithChart/Pickers.tsx:136` and `SmithTitle.tsx:142` (border back on, a light-only shadow, 12 px radius). `context/NotifyContext.tsx:249` (raw `Dialog`, not `ModalShell`; `minWidth: 140`, not `ACTION_W`).
- **What is wrong:** in Dark these popovers lose the hairline ring that `floatShadow` adds (`theme.ts:290-292`).
- **Suggested fix:** delete the overrides, and build the completion modal on `ModalShell`.

**4.6 The re-cable prompt promises an E-STOP the page lacks**
- **Severity:** low
- **Where:** `tests/fullRun/RecablePrompt.tsx:6,33` and `FullRunPage.tsx:347`.
- **What is wrong:** the comment says the header's Stop and E-STOP stay in reach, but Test Sequence has only `RunControls`. `EmergencyStop` is used on Load Pull alone. The dialog's own "Stop run" is a plain text button, unlike the kit's Stop key.
- **Suggested fix:** either add `EmergencyStop` to sequence headers (a decision for the operator) or correct the comment. Give the dialog's Stop the kit's Stop styling.

## 5. Icons

**5.1 Duplicate and misleading page icons**
- **Severity:** medium
- **Where:**
  - `TrackChangesIcon` is used for Frequency Accuracy (`freqAccuracy/module.ts:11`, `lteModule.ts:12`) and Load Pull (`loadPull/module.ts:11`, `lteModule.ts:15`), so the same glyph appears twice in each protocol tree.
  - `BoltIcon` is used for all three CW pages (`power/module.ts:11`, `lteCw/module.ts:11`, `bleCw/module.ts:11`).
  - Occupied BW uses `SettingsEthernetIcon` (`loraObw/module.ts:11`), a network-port glyph.
- **Why it matters:** the operator scans the sidebar by glyph, and two identical glyphs in one tree slow that down.
- **Suggested fix:** give Load Pull a Smith-like or target glyph that differs from Frequency Accuracy, and use a bandwidth-style glyph (for example `SettingsEthernet` replaced by `Expand`/`WidthNormal`-like) for OBW.

**5.2 Icon style and size mix**
- **Severity:** low
- **Where:** `tests/fullRun/FullRunPage.tsx:18` (`SaveOutlined`) and `ui/FollowLatest.tsx:3` (filled `ArrowDownward`), against 180 Rounded imports. Duplicate and Delete are 16/17 px in the row and 17/18 px in the menu (`StepList.tsx:617,628,684,688`).
- **Suggested fix:** use the Rounded variants, and one icon size per context (16 in `sm` keys, 18 in menus).

## 6. Charts

**6.1 The analyzer plots have no Y unit**
- **Severity:** medium
- **Where:** `tests/spectrum/SpectrumPage.tsx:884-894` and `tests/loraObw/ObwTraceChart.tsx:140-144`.
- **What is wrong:** X is labelled ("MHz", "kHz from centre"); Y is bare numbers.
- **Why it matters:** in a screenshot or exported PNG (`exportPng`), dBm and dB are ambiguous, especially with a reference offset.
- **Suggested fix:** add `label={{ value: 'dBm', angle: -90, ... }}` or put the unit at the top-left of the axis.

**6.2 Two spectrum-like plots, two styles**
- **Severity:** low
- **Where:** `SpectrumPage.tsx:863,876,889,893` and `ObwTraceChart.tsx:125,137,142,141`.
- **What is wrong:**
  - Spectrum ticks are 600 weight, OBW ticks normal weight.
  - Y precision is 0.1 against 0.
  - Axis width is 52 against 44.
  - The plot background differs. Spectrum's comment says `background.default` vanishes in Mid and Dark and switches to `logBg`, but OBW uses `background.default` in every mode.
- **Suggested fix:** move the trace well, axis and tick settings into a kit `TraceChart` used by both.

**6.3 Smith chart labels and ramp end**
- **Severity:** low
- **Where:** `tests/loadPull/SmithGrid.tsx:32` (10.5 px grid labels) and `tests/loadPull/smith.ts:40` (the ramp ends at `#fde725`).
- **What is wrong:** the labels are under the floor. The yellow top of the ramp, which marks the best efficiency, has very low contrast on Light paper unless the dot stroke carries it (I did not confirm this in `Dot.tsx`).
- **Suggested fix:** 12 px labels. Check the top two ramp bands on Light, and add an ink stroke if needed.

---

## What is already good and should be kept
- **Tokens:** `CONTROL_H`, `ACTION_W` and `actionSx` give every header key a fixed width and height. Run, Stop and progress labels never move their neighbours.
- **Theme:** one source for colour, with a stated meaning for each role. The red/amber/green triad keeps its hue across modes, and red and green are removed from chart series. The careful contrast fixes from the audit are mostly intact.
- **Kit patterns:** `VerdictMark`, `HeadCell`, `FAIL_ROW_SX` and `NUM_CELL_SX` are a clear results grammar. Every page except Test Sequence uses it.
- **Comments:** they record why each choice was made (for example the fixed line box in `CheckStep.tsx:135-138`, and the spectrum well background). Keep them.
- **Test Sequence craft:** fixed status slot, reserved scrollbar lanes, group headings held still during drag, reduced-motion handled throughout.
- **Smith chart:** the lightness-ordered efficiency ramp, and the Spectrum page's reasoning for avoiding success green on the trace.
- **Theme behaviour:** reduced motion and reduced transparency are honoured globally, and the focus ring is drawn as an outline that never changes a control's size.

Files most worth touching first: `frontend/src/ui/CheckRail.tsx`, `frontend/src/ui/table.tsx`, `frontend/src/theme.ts`, `frontend/src/tests/fullRun/StepResults.tsx`, `frontend/src/tests/fullRun/StepList.tsx`, `frontend/src/tests/fullRun/FullRunPage.tsx`, `frontend/src/ui/tokens.ts`.
