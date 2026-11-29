# Live walkthrough of every page

UI/UX review, 2026-11-29. Read-only: nothing was changed or run on the rig. Dashes the operator sees are written as (em dash) and (en dash).

## TL;DR
- The app looks clean and consistent at the shell level. The shared kit (Sweep, Measure, Measurement tiles, Results) is reused well, there were no console errors on any page, and the Light, Mid and Dark themes all render without breakage.
- The biggest real issue is a likely data mismatch. The LoRa Occupied BW page shows 1 pass, but the Product Reports summary row for that run says Passed 0, Failed 0, Result "-".
- Empty and disconnected states are inconsistent. Some value tiles show nothing at all, some show "0.0 mA" as if it were a reading, and some show a lone em dash. Only the Frequency Accuracy pages have an empty-results message.
- Sibling pages drift in labels and layout: Datarate vs SF vs DR, Freq vs Frequency vs Channel, a "Modem off" button on only some LTE pages, and a BLE header laid out differently from LoRa and LTE.
- Truncation: LTE Modulated RB labels, the LTE CW Frequency label, the Load Pull "VNA span" select and the Path loss pill (at 1024 px), and the OBW "Limit" column.

Method: I viewed every sidebar page at 1440x900, including both Manual and Automation tabs where they exist, and rechecked LoRa Occupied BW, LoRa Load Pull, LTE Modulated and Spectrum Analyzer at 1024x768. I clicked only sidebar entries, page tabs, the sidebar menu toggle at 1024, the settings gear with its theme items, and the Product Reports sheet tabs (read-only view). I sent no hardware actions. The theme is back to Light and the viewport is back to desktop. Side effects: most test pages are now on the Automation tab (they started on Manual); LTE Modulated is back on Manual. Note that the DC Analyzer and Spectrum Analyzer showed as already Connected.

## LoRa Occupied BW (new page)
- **Medium.** The Measure card shows "20 dB BW max kHz · 125/250" above an input holding 500, while the trace shows a "≤ 500 kHz" limit line. Why it matters: the hint and the value disagree, so the operator can't tell which limit is applied. Fix: make the hint state the default for the selected regime, or drop it when a value is set.
- **Medium.** Results row: the Limit column is cut off as "FCC 15.247(a)(1) · 20 dB B...". The limit is the evidence behind the verdict and is hidden. Fix: wrap it, show a tooltip, or shorten it to "15.247(a)(1) ≤500 kHz".
- **Low.** The Results card is a tall fixed box with one row and a large blank area. Fix: this is acceptable given the no-layout-shift rule, but a faint "0 new rows" or an empty-state line would help it read as intentional.
- **Low.** This page is missing from the Test Sequence library (LoRa lists CW, Modulated and Frequency Accuracy only). It reads like an unfinished integration. Fix: add it, or confirm it is deliberately excluded.
- **Low (at 1024).** Measure stacks full width with three very long inputs, and the trace, which is the key reading, drops below the fold. Fix: keep Measure and Trace side by side down to about 1000 px, or cap the input width.
- **Good:** the trace has clear OBW and 20 dB annotations, the PASS verdict sits top right, and the summary line above the chart is excellent.

## LoRa CW (Manual / Automation)
- **Medium.** The Measured tile (highlighted blue as the key reading) has no value, only "sensor off". Error has no value either ("no reading"). Current shows "0.0 mA at 0.000 V" while the supply is Off. The emphasised tile is empty, and the zeros look like real measurements. Fix: use one placeholder for every unread value (for example a muted "no reading" in the value slot) and never print 0.0 for something that was not read.
- **Low.** An unlabelled "221 ms" sits beside the Read button. Its meaning is unclear. Fix: label it (for example "last read 221 ms") or add a tooltip.
- **Low.** The Automation Results table is empty with no message, while Frequency Accuracy shows "Run the sweep to measure each frequency." Fix: use the same empty-state line on every sweep page.
- **Low.** The disabled analyzer settings (Span, RBW, VBW, Detector) are always shown, greyed out. They take space and attention when the power sensor is selected. Fix: collapse them behind the "Spectrum analyzer" choice, or keep the size but tone them down further.

## LoRa Modulated
- **Medium.** The SF field is called "Datarate 6(en dash)12" on Manual, "Datarate" (no range) on Automation, and "DR" in Results, while Occupied BW calls the same thing "SF 6(en dash)12". Same concept, three names. Fix: pick one (SF) everywhere.
- **Low.** Manual has no "Measure power / Measure CC" checkboxes, while CW and Debug do. Fix: align, or explain the difference.
- **Low.** The Results "BW" column has no unit, while its neighbours show [MHz] and [dBm].

## LoRa Debug
- **Low.** "PA duty cycle 1(en dash)7" and "HP max 1(en dash)7" sit on a second row that leaves a two-thirds-empty band. Otherwise it matches CW. Fine.

## LoRa Frequency Accuracy
- **Medium.** The Measurement panel has four tiles. Three of them (Frequency error, Error in ppm, Level at analyzer) are completely blank with no caption, and only Measured says "not measured yet". The panel also has no Read button or path-loss line, unlike every other Measurement panel. Why it matters: the primary action is not discoverable on Manual. Fix: give the panel the same header action as CW, and caption every tile.
- **Low.** Tolerance appears twice on Automation (per-frequency "Tolerance ± ppm" and per-stage "Tolerance ± ppm"), which is confusing. Fix: rename one (for example "Stage gate ± ppm") or add a one-line explanation.
- **Low.** The stage inputs show unit hints inconsistently ("1 MHz" on row 1, "300 Hz" and "10 Hz" on later rows). That is fine, but the hint position inside the field crowds short values.
- **Low.** On scroll, the card title "Transmit" peeks out under the sticky Manual/Automation tab strip, which has no background band. Fix: give the sticky strip the page background colour.
- **Low.** Automation Results has no Import or Graph, while the other sweep pages do.

## LoRa Mode Sweep
- **Low.** "PA Mode" (capital M) here vs "PA mode" elsewhere; "HP max" in the form vs "HP Max" in Results; the row label "Power [dBm]" uses brackets where other forms use "Power dBm".
- **Low.** "Measure CC" moved into the "Last measured row" header instead of the Measure card. The TX power and Current tiles are blank.
- **Low.** The Common settings card has a large empty bottom half next to the taller Sweep ranges card.

## LoRa Load Pull Test
- **Medium.** The status strip says "Instruments: 4 not connected", while Connections says "1 of 6 connected" (5 orange chips). The numbers don't reconcile. Fix: use the same denominator, or say "4 instruments plus DUT not connected".
- **Medium.** Two different "Stop" controls appear near E-Stop: the header Stop, and Controls > Go to > "Stop >|" (the trombone end position). They are easy to confuse on a page with a red E-Stop. Fix: rename the position buttons to "Start pos" and "End pos", or "Go to start" and "Go to end".
- **Medium.** The "VNA span" select is truncated to "902.3 M..." at 1440 and "902...." at 1024. The Path loss pill truncates to "902.3 MHz on default ..." at 1024. Fix: widen the select or shorten the option text, and let the pill wrap.
- **Low.** The large Results table has no empty-state message and no pass/fail chips (fine, since there is no verdict). Att values shows the placeholder "0-20" in grey that looks like a value.

## LTE CW
- **Medium.** The Frequency label is truncated to "EARFCN 18900 · Ba..." (on Modulated it fits). Fix: give that column more room, or move "Band 2" under the field.
- **Low.** Automation rows show "18900 / 1 point" stacked on two lines in the hint column, which makes rows taller than on LoRa. The helper text starts "MHz / Power:" where LoRa says "Freq / Power:".
- **Low.** The unlabelled filter icon next to the MHz/EARFCN toggle has an unclear purpose. Fix: add a tooltip or label ("Bands").

## LTE Modulated
- **Medium.** "Number of RB allocation..." and "Position of RB allocation..." are truncated at both 1440 and 1024, hiding the "1(en dash)25" and "0(en dash)19" range hints. Fix: shorten them to "RB count" and "RB offset".
- **Low.** Automation exposes only "RB", with no position and no range hint, so the Manual and Automation parameter sets differ silently. Results uses a combined "Signal" column, while LoRa Modulated uses separate Modem, BW and DR columns.
- **Low.** The Transmit grid stops at about 75% width, leaving a right-hand gutter, unlike the LoRa forms.

## LTE Frequency Accuracy
- **Medium.** There is no "Modem off" header button here, although LTE CW and LTE Modulated have one. If the modem state matters on those pages, it matters here too.
- **Low.** The Automation sweep rows don't show the EARFCN hint (LTE CW does). The Results column order puts EARFCN after Power, while LTE CW puts it first.

## LTE Load Pull Test
- **Low.** The field is called "Channel MHz" where LoRa says "Frequency". "Edit bands" floats alone at the bottom right of a mostly empty Test point card, with "Att values" orphaned on the second row. The other Load Pull findings above apply here too.

## BLE CW
- **Medium.** The header layout differs from LoRa and LTE. "Connect DUT" is a lighter pill placed about 120 px further left, followed by a "No DUT" status chip, so the main action moves between sibling pages. Fix: use one header component with the same slots.
- **Medium.** "Power param" and "Offset from centre raw" are jargon, not units, and the operator gets no physical meaning. The Measurement panel has only TX power and Current, while LoRa and LTE have Target, Measured, Error and Current. Fix: add a unit or a tooltip for "param" (6(en dash)31 PA index), and show the Target tile even if it is in param units.
- **Low.** The unit toggle order is "Channel | MHz", while LTE has "MHz | EARFCN" with the physical unit first. The Automation Min/Max placeholders are an em dash. There is no Graph button, unlike the LoRa/LTE CW pages.

## Test Sequence
- **Low.** In the empty state the status strip shows an orange warning icon for "Add a test from the library". Using warning colour for a normal starting state is alarmist. Fix: use a neutral or info icon until a run actually fails a precondition.
- **Low.** The drop zone is short, with a large blank card below it. Fix: make the drop zone fill the card in the empty state.
- **Low.** The library omits Occupied BW, Mode Sweep, Load Pull and Debug. If that is intentional, a "not sequenceable" note would help.

## Product Reports
- **High.** The Summary row for Run 5 (LoRa Occupied BW, D5A9275B76AF, CATM2) shows Points 1, Passed 0, Failed 0, Result "-". The OBW page shows that same point as PASS. Why it matters: the report understates passes, so the OBW verdict is probably not being counted by the summary. Fix: check how the summary derives Passed/Result for the new OBW sheet.
- **Low.** Run 4 (LoRa CW) has a blank MAC and blank Unit. The Unit column mixes "Bench 3" and "CATM2", which look like different kinds of value.
- **Low.** The A1 title is clipped by the selected-cell border ("Demo prod|uct"). This is cosmetic, from default selection on load.

## Components
- **Trombone, medium.** The Move, ±8 mm, Go min, Go max and speed buttons are disabled (checked in the DOM) but look enabled: dark text on grey, unlike the visibly faded "Hold to jog". On a motion page, disabled controls must look disabled. The Position tile is blank with no caption. The header Stop is also disabled but looks the same as enabled.
- **Switch, low.** "Selected: not connected" is captioned, while the Trombone Position tile is not. The header has no Stop, while Trombone has one.
- **Network Analyzer, low.** A lone em dash sits beside the S11/S21 toggle in the Marker readings header, with no meaning given. The summary tiles (Start, Stop, Points, IF bandwidth, Source) are blank, and the readings table has no empty message.
- **Power Meter, low.** A lone em dash is centred in the "Reading" header. The Correction tile shows "0.0 dB" in large type next to "sensor off" tiles, so the zero looks like a reading.
- **Signal Generator, low.** "Not configured (em dash) open Config" is good guidance, but the Config button is not emphasised although it is the only next step. Make it the primary button while unconfigured.
- **DC Analyzer, low.** It is connected, yet for about 1 to 3 s after opening, the Instrument and Readings tiles are blank (only the "measured" captions show) before values appear. Fix: show a loading state.
- **Spectrum Analyzer, low.** The Trace Mode (5 options) and Detector (5 options) segmented controls wrap 3+2, leaving orphan rows. The left settings column scrolls separately with its own scrollbar. The empty state "Press Go live, or Sweep once." is good.
- **Sidebar, medium.** At 1440x900 the sidebar must be scrolled to reach Signal Generator, DC Analyzer and Spectrum Analyzer. Fix: tighten the row height or make the group headers collapsible.

## 1024x768
- The sidebar auto-hides. A "Menu hidden - click to show" tooltip lingered over the instrument card. When the menu was opened, the "Hide menu" tooltip covered the active "Occupied BW" item. The overlay menu has no backdrop or scrim. (Low)
- Truncation gets worse on Load Pull (VNA span, Path loss) and on the LTE Modulated RB labels. The other dense pages reflow acceptably.

## Themes
- Light (the original), Mid and Dark all render correctly, including the OBW trace. Mid is very close to Dark. In Dark, the inverted "Connect DUT" pill becomes the brightest element on screen, which is a different emphasis from Light. The disabled analyzer fields are close to invisible in Dark. The theme is restored to Light.

## Cross-page issues
1. There is no single empty-value convention: blank, "0.0", an em dash, "not read", "no reading", "sensor off" and "not measured yet" are all used.
2. The page header differs from page to page (Connect DUT position and style, Modem off on only 2 of 4 LTE pages, Stop present or absent on component pages).
3. The same quantity has different names: SF / Datarate / DR; Freq / Frequency / Channel; PA mode / PA Mode; HP max / HP Max; "Freq / Power:" vs "MHz / Power:".
4. Results toolbars differ (Graph, Import, Add to report present on some pages and absent on others) with no visible reason.
5. Screenshots taken right after navigating caught the previous sidebar item and tab still highlighted. This is only the transition animation (the DOM was correct), but the transition is slow enough to notice.

## Dash sightings (on screen)
- En dash: "SF 6(en dash)12" (Occupied BW sweep header); "Datarate 6(en dash)12" (LoRa Modulated Manual); "PA duty cycle 1(en dash)7" and "HP max 1(en dash)7" (Debug); "Att values dB · 0(en dash)20" (both Load Pull pages); "MCS 0(en dash)28" and the RB "1(en dash)25" and "0(en dash)19" hints (LTE Modulated); "Channel 0(en dash)39" and "Power: param 6(en dash)31" (BLE Automation); "Voltage V · 0(en dash)60" and "Current limit A · 0(en dash)10" (DC Analyzer); "917.05 MHz (en dash) 917.55 MHz" (Spectrum Analyzer screen header); "Period 2026-11-15 (en dash) 2026-11-29" (Product Reports sheet).
- Em dash: placeholders in the OBW "20 dB BW max" and "6 dB BW min" inputs and in the BLE Automation Min/Max; "Steps of 8 mm. No soft limits set (em dash) travel is not bounded." (Trombone); "Not configured (em dash) open Config" (Signal Generator); the lone dash in the Network Analyzer Marker readings header and in the Power Meter Reading header; "Demo product (editor check) (em dash) test report" (Product Reports cell A1).
- Other: the tooltip "Menu hidden - click to show" uses a spaced hyphen.

## Console
- No errors on any page. The only warnings were two Recharts messages, "width(0) and height(0) of chart should be greater than 0", most likely from charts mounted on hidden pages (all pages stay mounted).

## What looks good
- Strong shared kit: the Sweep table with "N points" and the time estimate ("≈ 27s", "plus ~10 s to restart the modem"), the inline syntax hints, and the consistent Measure card.
- The OBW trace is excellent: clear shaded 99% band, a labelled -20 dB line, the limit marker, and an at-a-glance PASS.
- The Load Pull status strip and the coloured connection chips make readiness obvious, and E-Stop stands out properly.
- The "Needs DUT" / "Needs VNA" disabled run buttons explain why they are disabled.
- Fixed-size panels and tables avoid layout shift, as intended.
- Typography and spacing are calm and consistent, numerals are monospaced in readouts, and units are styled consistently as a muted suffix.
