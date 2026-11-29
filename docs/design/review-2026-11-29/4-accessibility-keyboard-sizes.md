# Accessibility, keyboard and window sizes review

UI/UX review, 2026-11-29. Read-only: nothing was changed or run on the rig. Dashes the operator sees are written as (em dash) and (en dash).

TL;DR
- The safety path is the weakest part for keyboard and narrow-window users. The app has no keyboard shortcut for E-Stop or Stop. E-Stop sits behind the whole sidebar in tab order. Below 1200 px the floating inspector covers the toolbar where Run, Stop and E-Stop sit.
- The focus ring is 1 px at 60 % alpha. It measures about 2.7:1 in Light, and on the filled blue Run key it can't be seen at all. Run, Remove row and the Delete key all drop focus to the page body.
- Screen-reader support is thin. Sweep-row inputs have no names. Run progress and results have no live region. Charts have no text alternative. Several `aria-label`s replace the visible text instead of adding to it.
- Colour: the selected PASS/FAIL filter key puts white text on the bright green/red, about 2:1 in Mid and Dark. Badges, log lines and some field errors carry their meaning by colour alone.
- The worst window width is 1200 to 1280 px, where both side columns stay docked. A persisted log width can leave the page under 300 px there.

I read code only. Nothing was run, no files were edited, and nothing touched the hardware. Contrast figures are worked out by hand from `theme.ts` hex values. I left out what the audit already fixed or lists as open (sweep rows scrolling sideways at 1280, the Mode Sweep slider thumbs, the non-virtualised tables, the disabled log icons). The SearchBar the audit mentions no longer exists in the source.

## 1. Keyboard

**F1. E-Stop and Stop have no shortcut and are a long Tab away.** Severity: high.
- Where: `App.tsx:485` (Sidebar comes before `main` in the DOM), `App.tsx:528` (header), `ui/controls.tsx:175-218`. The only global key handlers in the app are Escape at `App.tsx:293` and `App.tsx:321`.
- What is wrong: to reach E-Stop by keyboard you tab through the settings key, every sidebar section header and page row, and the DC-supply footer, roughly 25 to 35 stops. There is no skip link, no access key and no global binding.
- Who and when: a keyboard operator during a runaway jog or a transmit they want killed, which is exactly when hunting with Tab is worst.
- Suggested fix:
  - Add a document-level binding that calls the active page's E-Stop handler (or Stop where there is no E-Stop), for example Shift+Escape or F12. It must not fire while a text field is focused.
  - Show the binding in the E-Stop tooltip.
  - Add a "Skip to page controls" link that lands on the toolbar actions.

**F2. Below 1200 px the floating inspector covers Run, Stop and E-Stop.** Severity: high.
- Where: `App.tsx:689`. The drawer paper is `top: 0`, `height: 100vh`, at `zIndex.drawer + 1`, while the header is at `zIndex.appBar` (`App.tsx:528`).
- What is wrong: the inspector is 320 px wide. That covers the rightmost 320 px of the toolbar: the inspector toggle (32) plus Run (176) plus Stop (120) is already 328 px, and E-Stop sits next to them. Clicking where E-Stop was lands on the inspector, not on the key.
- Who and when: anyone on a half-screen or 1024 / 800 px window who opens the Log mid-run. That is common, because the Log is where errors appear.
- Suggested fix: start the floating paper at `top: TOP_BAR_H` (as `ModalShell keepToolbar` already does), or lift the header above the drawer when narrow.

**F3. Starting a run drops focus to the body.** Severity: medium.
- Where: `ui/controls.tsx:113` (Run disables itself while running) and `ui/controls.tsx:126` (Stop is disabled until the run starts).
- What is wrong: the key that had focus becomes disabled, so the browser drops focus to the body. Whether Shift+Tab then lands on Stop depends on the browser's sequential-navigation start point. A screen reader's virtual cursor resets to the top.
- Who and when: a keyboard or screen-reader operator who presses Run and wants to Stop.
- Suggested fix: when `running` becomes true, move focus to Stop. Or keep Run focusable with `aria-disabled` instead of `disabled`.

**F4. Removing a row or step loses focus.** Severity: medium.
- Where:
  - `tests/engine/AutomationKit.tsx:164-171` (Remove row);
  - `tests/fullRun/StepList.tsx:563` (Delete/Backspace on a step row);
  - `tests/fullRun/StepList.tsx:621-629` (Delete key);
  - the context menu Remove at `StepList.tsx:687`.
- What is wrong: the focused element unmounts and nothing receives focus. The step Delete key also has no confirmation; Undo exists, but only as a toolbar MiniAction.
- Who and when: keyboard users editing sweep plans or sequences.
- Suggested fix: after a removal, focus the same index (or the previous one) on the Remove key or the first input of the neighbouring row. Announce "Step 3 removed, Undo available" through a polite live region.

**F5. Keyboard reorder in Test Sequence works but can't be discovered, and nothing announces the move.** Severity: medium.
- Where: `tests/fullRun/StepList.tsx:247-251` (the ArrowUp/ArrowDown handler), `:514` (tooltip "Drag to reorder"), `:522` (aria-label "Move step N").
- What is wrong:
  - Nothing tells a keyboard or screen-reader user that the arrow keys move the step.
  - The new position is not announced.
  - Moves are silently refused at group boundaries (`move()` returns without feedback).
  - The library's drag-in has a + key alternative (good), but that key only appends to the end of the sequence.
- Who and when: anyone building a sequence without a mouse.
- Suggested fix:
  - Add `aria-describedby` on the handle with the text "Up and down arrows move the step within its group", and use that same wording in the tooltip.
  - Announce "Step 2 of 5 in LoRa" after each move, and "Already first in LoRa" at the edges.
  - Optionally add Move up and Move down items to the row's context menu.

**F6. The floating sidebar and inspector don't manage focus.** Severity: medium.
- Where: `App.tsx:285-300` and `App.tsx:313-330`. The Drawer at `App.tsx:662` is `variant="persistent"`, and the inspector comes last in the DOM.
- What is wrong:
  - Opening either panel leaves focus on the toggle. For the inspector, focus then has to travel through the whole page to reach the panel.
  - Escape closes the panel but doesn't return focus to its toggle.
  - Tabbing out of the floating sidebar leaves it open over the page, so the next focused controls sit underneath it (WCAG 2.4.11, focus not obscured).
  - The nav's Escape handler (`App.tsx:293`) doesn't defer to an open dialog the way the inspector's does at `App.tsx:322`, so one Escape closes both the dialog and the menu.
- Who and when: keyboard users on any window under 1200 px.
- Suggested fix:
  - On open, focus the panel's first control.
  - On close, return focus to the toggle.
  - Close a floating panel on `focusout` that leaves it.
  - Copy the "modal open" guard into the nav's Escape handler.

**F7. Re-cable prompt: Enter means continue, and screen readers lose the toolbar.** Severity: medium.
- Where: `tests/fullRun/RecablePrompt.tsx:34` (`autoFocus` on the continue key), `ui/ModalShell.tsx:66-70` (keepToolbar).
- What is wrong:
  - The key that resumes transmitting gets focus the moment the prompt opens, so a stray Enter or Space from the previous action continues the run.
  - `keepToolbar` turns off the focus trap, but MUI's Modal still sets `aria-hidden` on the app root. Stop and E-Stop stay visible and clickable but are hidden from assistive tech.
  - The dialog is portalled last in the DOM, so a keyboard user leaving it needs many Shift+Tabs to get back to the toolbar.
- Who and when: every sequence run that changes setup; screen-reader users in any keepToolbar dialog (attenuator prompt, modem boot, Smith chart).
- Suggested fix:
  - Autofocus the dialog body or "Stop run", not the continue key.
  - For keepToolbar dialogs, render without the Modal's `aria-hidden` (for example `disablePortal` inside a container that excludes the header), or give them a "Stop run" key of their own.

**F8. The JogPad gives a screen reader no state, and pressing Escape doesn't stop the jog.** Severity: medium.
- Where: `ui/JogPad.tsx:33-41` and `:78`; `tests/loadPull/useTromboneJog.ts:126-138`.
- What is wrong:
  - The group's label is static. The changing "Hold to jog" / "Jogging" text is not a live region, and the direction is shown only by which arrow turns `primary.main`.
  - Only key-up on the arrows and blur stop the motor. Escape and Space do nothing, though an operator under stress will reach for them.
  - Clicking an arrow while the pad already has focus moves focus from the group to the button. The group's `onBlur` (`JogPad.tsx:41`) then fires right after `onMouseDown`'s `onStart`, which may stop the jog the moment it starts. This needs a bench check.
- Who and when: Load Pull, Trombone and the ranges dialog.
- Suggested fix:
  - Stop on Escape and Space in `onJogKeyDown`.
  - Add `aria-live="polite"` on the state text, and include the direction in it ("Jogging toward end").
  - Ignore blur when the newly focused element (`relatedTarget`) is inside the pad, or call `preventDefault` on mousedown so the arrows never take focus.

**F9. Focus rings are too faint and missing in places.** Severity: high.
- Where: `ui/feel.ts:17-19` and `theme.ts:272` (`0 0 0 1px` of the accent at 60 % in Light, 70 % in Mid and Dark). Applied at `theme.ts:441`. Separately, `components/Sidebar.tsx:617` shows focus on a section header only as a hover tint.
- What is wrong:
  - In Light the ring blends to about #66A3E0, roughly 2.7:1 against white, below the 3:1 that WCAG 1.4.11 asks of a focus indicator. In Mid it is about 3.0:1.
  - On the filled #0071E3 Run and Send keys the ring is the same blue as the fill, so focusing Run just makes it 1 px wider.
  - On the E-Stop red wash and the VerdictTally fills it is barely visible.
  - Sidebar section headers show only the `s.hover` tint.
- Who and when: every keyboard user, worst on the primary key in Light.
- Suggested fix: use a 2 px ring with a 2 px gap in the page background, for example `0 0 0 2px bg, 0 0 0 3.5px accent`. That keeps the no-size-change property and survives any fill. Give the Sidebar header the same ring. (The operator found 2 px and 3 px rings too heavy, so try a full-opacity 1.5 px ring with the gap first.)

**F10. The inspector resize handle works with the mouse only.** Severity: low.
- Where: `App.tsx:698-712`.
- What is wrong: a plain `Box` with `onPointerDown`. No `role="separator"`, no `tabIndex`, no arrow keys. Because the width is persisted, a mouse slip leaves it changed for good.
- Suggested fix: `role="separator" aria-orientation="vertical" aria-valuenow={logW}`, `tabIndex=0`, and ArrowLeft/Right in 16 px steps, Home to reset.

## 2. Screen-reader semantics

**F11. Sweep-row inputs have no accessible names.** Severity: high.
- Where: for example `tests/loraObw/ObwPanel.tsx:284-316` (freq, power, bandwidth, SF) and `tests/bleCw/BleAutomationPanel.tsx:308-315`. The column heads are a separate visual grid (`tests/engine/AutomationKit.tsx:236-241`, `ColHead` at `:44`).
- What is wrong: each field has only a placeholder such as "915 or 902.3,915" or "14", or nothing at all (the select, the SF field). A screen reader hears "edit text, 14" with no column and no row.
- Who and when: screen-reader users on every sweep page and in sequence steps.
- Suggested fix: have `SweepRowShell` pass a `label(col)` helper, or pass the column names in, so each field gets `aria-label={`${col}, row ${i+1}`}`. Alternatively give the grid `role="grid"` with `columnheader` cells.

**F12. Run progress, results and completion are silent.** Severity: high.
- Where:
  - `components/TopProgress.tsx:31-76` (no `role="progressbar"`);
  - `ui/controls.tsx:119` (progress shown only on the disabled Run label);
  - `ui/RunTiming.tsx:17`;
  - `tests/engine/AutomationKit.tsx:480-495` (rows appended);
  - `components/LogPanel.tsx:54-87` (no `role="log"`).
- What is wrong: no live region anywhere announces "point 12 of 40", a FAIL, run finished, or run error. The only live regions in the app are `TabBadge`, the validation bubble, two status lines and two Load Pull spots.
- Who and when: screen-reader users, and anyone looking away from the screen during a long run.
- Suggested fix:
  - Make TopProgress a progressbar with `aria-valuenow` and `aria-valuetext` ("12 of 40, 3 min left").
  - Add one polite region per page, fed by `useRunReporter`, for run start, end and FAIL counts (throttled).
  - Give the log `role="log"` plus `aria-live="polite"`, limited to error and warn entries.

**F13. Charts have no text alternative.** Severity: medium.
- Where: `ui/chart/ChartFrame.tsx:41-48`; the Recharts uses in `tests/power/ResultsGraphModal.tsx`, `tests/powerSweep/SweepResultsModal.tsx`, `tests/spectrum/SpectrumPage.tsx` and `tests/loraObw/ObwTraceChart.tsx`.
- What is wrong: an SVG with no role and no name. The spectrum trace and the OBW chart, where the result is visual, give no summary such as peak, OBW or marker values.
- Suggested fix:
  - Give `ChartFrame` a required `summary` prop, rendered as `role="img" aria-label` or a visually hidden caption.
  - For spectrum and OBW, state the peak frequency and level and the measured OBW in text next to the chart.
  - The sweep graphs already have their tables, so a "Data in the Results table" note is enough there.

**F14. `aria-label` replaces the visible text.** Severity: medium.
- Where:
  - `ui/CheckRail.tsx:101` (the CheckStep label is "DUT: blocked", so the summary such as "Sonata 2 IL" or what is missing is never read);
  - `tests/fullRun/StepList.tsx:556` ("Edit step 3": drops the test name, points, estimate and problem);
  - `StepList.tsx:406` (listitem label);
  - `ui/controls.tsx:188` (visible "E-Stop", name "Emergency stop", which fails WCAG 2.5.3 label-in-name for voice control).
- Suggested fix:
  - Use `aria-describedby` for the summary instead of replacing it.
  - Make the step button's name "Edit step 3, LoRa CW", with the status as its description.
  - Make E-Stop's name start with "E-Stop" ("E-Stop: stops motor, run and RF").

**F15. Section titles are not headings, and a collapsible header can wrap buttons.** Severity: low.
- Where: `ui/Section.tsx:120-131` (title is a `Typography`, rendered as a `p`) and `ui/Section.tsx:76-133` (with `collapsible`, the whole row is `role="button"` and `{action}` sits inside it).
- What is wrong: heading navigation finds only the page `h1` and the dialog `h2`s, not "Sweep", "Results" or "Connections". A collapsible Section given an `action` nests real buttons inside a button, and a click on the action also toggles the section.
- Suggested fix: render the title as `component="h2"` (or h3); put `role="button"` on the title plus chevron only, and keep `action` outside it.

**F16. Validation bubble uses `role="alert"` without a link to its field.** Severity: low.
- Where: `components/ValidationAdornment.tsx:85`.
- What is wrong: it appears and disappears as you type, so it interrupts assertively. The field doesn't reference it through `aria-describedby`, and leaving and returning to the field announces only "invalid".
- Suggested fix: `role="status"` (polite), an `id`, and `aria-describedby` on the input.

## 3. Colour and motion

**F17. The selected PASS/FAIL filter key fails contrast in Mid and Dark.** Severity: medium.
- Where: `ui/table.tsx:133-136`.
- What is wrong: `color: '#FFFFFF'` on `success.main` or `error.main`. In Mid that is about 2.0:1 on #4CD26A and about 2.2:1 on #FF8F88; Dark is similar. `CheckMark` (`ui/CheckRail.tsx:73-74`) already knew this and uses `actions.connect.fg`.
- Who and when: anyone filtering results in the default Mid theme.
- Suggested fix: use the same near-black ink as `CheckMark`, or `getContrastText`.

**F18. Some states are shown by colour alone.** Severity: medium.
- Where:
  - `components/TabBadge.tsx:12-17` (only the count is visible; error, attention, success and info differ only by fill, and the `title` never shows because of `pointerEvents: 'none'` at `:44`);
  - `components/LogPanel.tsx:79-80` (error and warn lines are only red or amber);
  - `tests/loraObw/ObwPanel.tsx:300` (the power field turns red with no message, unlike freq);
  - `ui/JogPad.tsx:67,88` (jog direction).
- Who and when: colour-blind operators, who are explicitly in scope per PRODUCT.md as the audit cites it.
- Suggested fix:
  - Add a glyph to the badge for error and attention (! or x).
  - Prefix log lines with ERR or WARN.
  - Give every `error` field a `ValidationAdornment`.
  - Put the direction in the JogPad text.

**F19. Reduced motion is read once and misses a few spots.** Severity: low.
- Where:
  - `theme.ts:256-257` (`matchMedia` read when the theme is built, with no change listener, unlike the colour-scheme one in `ThemeModeContext.tsx:31-33`);
  - `components/Sidebar.tsx:624` (chevron `transition: transform .18s`, unguarded);
  - `components/TopProgress.tsx:70` (`width 0.25s`, unguarded).
- Suggested fix: subscribe to the media query in `ThemeModeContext` and rebuild the theme on change; wrap these two transitions in `REDUCED_MOTION`.

**F20. Text and badges below the 12 px floor; disabled pages faded by opacity.** Severity: low.
- Where: `components/TabBadge.tsx:40` (10.5 px), `tests/fullRun/TestLibrary.tsx:163` (11 px), `components/Sidebar.tsx:661` (disabled pages at `opacity: 0.38`, which contradicts the audit's "quiet by colour" fix). The disabled row's tooltip (the reason it is blocked) can't be reached by keyboard, because disabled items are skipped.
- Suggested fix: 12 px minimum. For blocked pages, use `aria-disabled` and keep them focusable so the reason can be read (and give the reason as `aria-describedby`).

## 4. Window sizes

**F21. 1200 to 1280 px is the squeeze zone, and a persisted log width can starve the page.** Severity: medium.
- Where: `ui/tokens.ts:29` (`SHELL_NARROW_W = 1200`), `App.tsx:34-36` (`LOG_MAX_W = 720`, persisted), the drawer width at `App.tsx:676`.
- What is wrong: at 1200 px with both columns docked, the content box is 1200 − 240 − 320 − 48 = 592 px. That is narrower than at 1024 px (about 992 px, because both panels float). If the log was once dragged to 720 px, a 1280 window leaves about 272 px for the page. Nothing caps the docked log against the window.
- What breaks at each width:
  - 1280: the Load Pull `ResultsTable` needs `minWidth: 780` (`tests/loadPull/ResultsTable.tsx:85`), Modulated 784 and LTE Modulated 756, so all scroll sideways.
  - 1024: fine, with both panels floating.
  - 800: the content box is about 768 px. Load Pull results and Modulated rows still scroll. The toolbar title shrinks to about 100 px once "Connect DUT" appears (`App.tsx:589-603`).
- Suggested fix: clamp the docked log to `min(logW, window − sidebar − 640)`, or switch to floating whenever the content box would drop under about 640 px. That decides off the content box rather than off the window alone.

**F22. The main column hides its scrollbar.** Severity: low.
- Where: `App.tsx:516-519` (`scrollbarWidth: 'none'`).
- What is wrong: on short windows (a laptop with a docked taskbar, or 200 % zoom) the page can scroll but shows no sign of it. Keyboard scrolling also needs focus inside `main`.
- Suggested fix: an overlay-style thin scrollbar or a bottom fade when there is overflow. `scrollbarGutter: stable` would avoid the shift that motivated hiding it.

## 5. Hit targets and density

**F23. Small or crowded targets in the sequence rows and sweep rows.** Severity: low.
- Where:
  - `tests/fullRun/StepList.tsx:531` (drag handle 22 × 28);
  - `StepList.tsx:614-630` (Duplicate and Delete, 28 px each, 2 px apart, destructive next to benign);
  - `components/Sidebar.tsx:595-605` (section header 26 px tall);
  - `tests/engine/AutomationKit.tsx:104` (Settle field at 28 px beside 32 px row fields).
- Suggested fix: handle at least 24 × 28; 8 px between Duplicate and Delete, or move Delete behind the context menu with Duplicate as the only inline key; section header 28 px.

## What is already good
- Keyboard reorder exists in Test Sequence (arrow keys on the handle, focus kept on the moved row: `StepList.tsx:169-175`), and the library has a + key as a drag alternative.
- E-Stop is never disabled and has a clear word label. `keepToolbar` dialogs deliberately leave Stop and E-Stop clickable.
- Icon keys are consistently labelled: Remove row N, Move, Duplicate and Delete step N, Close, Show/Hide inspector with `aria-pressed`, and the chart toolbar.
- Verdicts carry a glyph and a word (`VerdictMark`, `VerdictTally`, `CheckMark` with `role="img"`). `CheckMark` already uses dark ink for Mid and Dark contrast.
- Most motion is guarded: the theme turns off all MUI transitions, `PRESS_SX`, `scrollBehavior()`, the StepList and TestLibrary animations and the Section chevron all respect `REDUCED_MOTION`. `prefers-reduced-transparency` is honoured on the toolbar.
- Fixed control widths and `CONTROL_H` keep targets at 28 to 32 px and stop layout shift. The pages use container queries (`PageBody`, `TwoCol`, `CheckRail`), so panels reflow with the dock, not just the window.
- `InstrumentError` uses `role="alert"`, `ModalShell` wires `aria-labelledby`, and the menu toggle has `aria-expanded`.
