# UI/UX review, 2026-11-29: combined summary

Five read-only reviews of the whole app. Nothing was changed, and nothing ran on the rig.

| # | Report | Method |
|---|---|---|
| 1 | [Visual design](1-visual-design.md) | Code: type, colour, spacing, icons, charts |
| 2 | [Behaviour and states](2-behaviour-and-states.md) | Code: run lifecycle, feedback, confirmations, persistence |
| 3 | [Navigation, workflow and wording](3-navigation-workflow-wording.md) | Code: sidebar, task flows, copy, and every on-screen dash |
| 4 | [Accessibility, keyboard and window sizes](4-accessibility-keyboard-sizes.md) | Code: keyboard, screen reader, contrast, narrow windows |
| 5 | [Live walkthrough](5-live-walkthrough.md) | Every page viewed in the browser (sidebar and tabs only) |

## Where several reviews agree

### Safety and state the operator cannot see (reports 2, 3, 4)

- **Nothing shows that the DUT is still transmitting.** After a manual Send, nothing tells you anywhere else in the app. The live-output pills are still published but no longer drawn.
- **E-Stop exists only on Load Pull.** It has no keyboard shortcut. Below 1200 px the inspector covers the toolbar keys.
- **Trombone and RF Switch can be moved during a run.** The backend does not guard the motor routes either.
- **The sidebar DC supply accepts up to 60 V and applies it live.** It takes effect when you leave the field, so typing 36 instead of 3.6 reaches the DUT.
- **A Test Sequence waiting to re-cable is invisible from other pages.** The re-cable prompt's Continue key also has focus, so a stray Enter continues the run.
- **The Test Sequence uses one path-loss table for all three cablings.**

### Runs that end badly (report 2)

- **A backend restart or crash makes a run vanish or look frozen, with no message.**
- **A run that finishes while its page is closed keeps only the rows seen so far.**
- **Stop gives no feedback until the run actually ends.**
- **Run refusals and failed Stops appear only in the log**, which is hidden on narrow windows.

### Losing results (reports 2, 3)

- **Clear, Import and a new Run wipe results** without asking and with no undo.
- **Results are kept in browser storage.** When it fills, every later save fails silently. OBW traces fill it fastest.

### Data (report 5)

- **The LoRa OBW verdict may not reach Product Reports.** The page shows a pass; the report summary shows 0 passed and 0 failed.

### Consistency (reports 1, 3, 5)

- **Blank values are shown seven different ways:** blank, 0.0, an em dash, "not read", "no reading", "sensor off" and "not measured yet".
- **The same setting has different names:** SF / Datarate / DR, Freq / Frequency / Channel, PA mode / PA Mode, HP max / HP Max.
- **Units are written three ways:** (MHz), [MHz], and a hint after the label.
- **The inspector has four names:** Connection, inspector, Bench inspector and Bench.
- **Page headers differ** in where Connect DUT, Modem off and Stop sit.
- **Results toolbars differ:** Graph, Import and Add to report appear on some pages only.
- **Test Sequence is the least consistent page.** It has its own table style, text below the 12 px minimum, a failed run shown in amber, and the results table changes height as it fills or is filtered, which pushes everything below it down.

### Contrast (reports 1, 4)

- **White on bright green or red** (check marks, the PASS/FAIL filter key) is about 2:1 in Mid and Dark.
- **Accent blue used as text** on dark cards is about 2.4:1.
- **The focus ring is 1 px at 60 %.** It is invisible on the blue Run key.

### Dashes (report 3)

- **166 dashes in the front end and about 30 in backend messages reach the operator.** Report 3 lists each one with a suggested replacement.
- **Most come from one DASH placeholder constant**, so a few edits cover them.

## Suggested order of work

1. **Safety:**
   - an indicator that the DUT is transmitting;
   - a global E-Stop with a shortcut;
   - lock the motor and switch during a run;
   - a safe cap on the DC supply;
   - re-cable prompt focus.
2. **Run robustness:** backend-lost detection, catch up on rows after the page was closed, and Stop feedback.
3. **Result safety:** undo or confirm for Clear, Import and Run; move results out of browser storage.
4. **The OBW report count.**
5. **One consistency pass:**
   - a single empty-value style, which also removes most dashes;
   - names and units;
   - page headers;
   - bring Test Sequence onto the shared kit.
6. **Contrast and keyboard:** dark ink on bright fills, focus ring, labels for sweep fields, a live region for run progress.
