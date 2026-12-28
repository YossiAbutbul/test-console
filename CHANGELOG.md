# Changelog

All notable changes to the Test Console. Versions follow
[semantic versioning](https://semver.org): **major** for a change that breaks
how the rig is driven or how results are read, **minor** for a new page,
test or capability, **patch** for fixes and polish.

New entries go under **Unreleased** as work lands; `scripts/release.ps1`
turns that heading into the version and date.

## [Unreleased]

### Fixed

- Release script: the downloads are built from a clean copy of the tag outside
  OneDrive, and a failed build stops the release. A locked file could leave an
  older version's zip to be published under the new name.

## [1.17.1] - 2026-12-27

### Changed

- The release page has the user guide's PDF among its downloads.
- Test Sequence: the library's step counts line up at the right, before the +.

### Fixed

- Product Reports: BLE CW and BLE Voltage Sweep runs are placed in the
  ATP: power param 25 in its 0 dBm table, 31 in its 6 dBm one. The param was
  read as dBm, so they were left out, and a run at param 6 went into the
  6 dBm table by mistake.
- Test Sequence: the status strip at the top keeps its height; a long list or
  an open step squeezed it and cut its text.

## [1.17.0] - 2026-12-27

### Added

- Expand key on Product Reports, at the right of the report's line: the sheet
  takes the room of the menu and the Connection panel. The toolbar, E-Stop
  included, stays. Press it again, or open another page, to bring them back.
- Product Reports: a sheet no longer ends a few columns after its last one.
  More columns and rows come as you scroll or move to the edge, in the ATP
  view too; what is typed there is kept and exported.

### Changed

- User Guide: the Expand key and the growing sheets, and new pages for LTE and BLE Occupied BW, BLE Modulated,
  results and reruns, Add to report, the ATP template and Average spectrum;
  updating, the Measure options and Product Reports brought up to date. BLE CW
  no longer says to press Stop, which that page cannot do.

## [1.16.0] - 2026-12-27

### Added

- ATP template for product reports (optional). Upload the lab's ATP workbook
  once (Reports > ATP template…). While it is uploaded, every report is
  shown on the Reports page in that workbook and exported as it ("Export
  ATP"); removing the template brings the app's own sheets back. Runs are written into the test sheets by
  temperature, battery voltage, channel, power setting and unit, and the
  workbook's own formulas give Pass / Fail. A Placement panel lists readings
  that found no row, and why. Report details (HW / PCBA / FW version) are
  typed on the page. Filled today: Tx power & current (BLE / LTE / LoRa CW
  and voltage sweeps), LoRa and LTE frequency accuracy ("at start" only),
  LoRa, LTE and BLE occupied bandwidth. Spurious emissions are left for manual entry.
- Temperature on "Add to report": -20 / +25 / +70 °C or a custom value,
  remembered between runs. Shown as a "Temp [°C]" column on a test's sheet
  once any of its runs has one.
- Rerun in the Test Sequence. On a step's Results tab, measure one point
  again (the key beside its number), every failed point, or the whole test;
  right-click a step for the same. Only those rows change: the rest of the
  table and the other steps keep their results. Stop during a rerun keeps
  the readings that were there.
- Occupied BW for LTE and BLE, each as a page and as a Test Sequence step:
  the Modulated test's signal under a max hold, with the x % power and x dB
  bandwidths judged against limits. They open on the ATP template's
  channels and limits (BLE at least 500 kHz, LTE at most 1.2 MHz, 99 %).
- Each test in a Test Sequence keeps the MAC of the unit it ran on and has
  its own temperature in "Add to report", editable test by test or for all
  at once.
- Average spectrum in product reports. "Add to report" keeps the spectrum of
  each point measured with the spectrum analyzer, as values: occupied
  bandwidth, CW, modulated, Voltage Sweep, Mode Sweep (in a Test Sequence),
  Load Pull, and Frequency Accuracy's first stage. Points read by the power
  sensor keep none. The report then has a "Spectrum graphs" tab after the
  results, a section per test with a graph per point: every unit's trace and
  their average in dBm, as the analyzer draws it -- on the page, and as Excel
  charts in both Export ATP and Export Excel, with the values on a
  "Spectrum data" sheet. A marker on each graph is at the tested frequency
  and gives the power measured there, averaged over the units (an occupied
  bandwidth's channel power). The Average spectrum key shows them larger, with
  each unit's figures. Averaged in power, over one reading per unit (its
  latest), and only traces of the same signal, capture settings and
  temperature. A test with over 150 points (a full Mode Sweep, a Load Pull)
  has its spectra in the dialog only, not as graphs in the workbook.
  Results measured before this have no spectrum.
- Product Reports: "Remove test results" says what each run is -- its test,
  unit, frequencies, power, temperature, note, and the settings it differs
  from the test's other runs by. With an ATP template in use it was a MAC and
  a time.
- Product Reports: the ATP view can be edited. What is typed or coloured in a
  cell is kept with the report, stays when runs are added, and goes into
  "Export ATP"; Pass / Fail follows as you type. A reading measured after a
  cell was typed over replaces what was typed. The template's rows, columns
  and merged cells stay as they are. "Undo all edits…" works there too.

### Changed

- Product Reports: a new spreadsheet, Univer in place of FortuneSheet, closer
  to Excel: Tab and Enter while typing, formulas pointed at with the mouse,
  fill by dragging, sort, filter, find and replace, undo. Reports edited
  before open with their edits.
- Product Reports: one line above the sheet instead of two, and the
  spreadsheet's own tabs in its toolbar's line, so more rows show. "Remove
  results", "Report details" and "ATP template" are in the report's menu,
  beside its name.

### Fixed

- Product Reports: with an ATP template, a removed run's readings and graphs
  stayed on screen for the seconds the template took to fill again, then the
  grid jumped to its first sheet. They go at once, and the open sheet stays.
- Add to report after a Test Sequence lost the DUT's MAC when a step was
  switched off or skipped.
- The report grids scroll by pixels, as a page does. The wheel moved one row
  per notch and dropped notches, so scrolling back up a long sheet looked
  like it did not work.
- "Export Excel" writes the borders and fonts set on the page.
- Links in the ATP template (a result on the Overview to its test sheet,
  "Back to Overview") open the sheet when clicked; they did nothing.

## [1.15.1] - 2026-12-15

### Fixed

- Install in an unzipped copy (the Rig or DUT-only zip) closed the app and
  never updated it. The step that swaps the new files in was started in a
  way Windows PowerShell quietly ignores; it now runs and reopens the app
  on the new version. Copies on 1.15.0 or older need this one update done
  by hand.

## [1.15.0] - 2026-12-15

### Added

- Settings > Updates (and the "Update available" notice) now updates a copy
  run from source too: it pulls `main` from GitHub (fast-forward only;
  refused over local changes or on another branch), installs the Python or
  npm packages if their lists changed, and restarts the backend in the
  "Test Console.bat" window, which rebuilds the UI first. The page reloads
  itself once the new version answers. Started any other way, it pulls and
  says to restart the backend.

### Changed

- The Settings panel is narrower (268 px from 312) and its details wrap
  rather than being cut off. Theme is one sliding Dark / Mid / Light /
  System switch instead of four rows, and leaves the panel open. The
  sections slide in one after another when the panel opens.

### Fixed

- On a narrow window the "On air" badge cut its own key short ("Modem"
  with no "off"). The detail and then the words give way first; the
  key stays whole.
- With the sidebar folded on a small screen, a click inside the Settings
  panel closed the sidebar under it. Clicks in what the sidebar opens now
  count as inside it, as they already did for the Connection panel.

## [1.14.2] - 2026-12-15

### Fixed

- LoRa Modulated sent the modem and the bandwidth in each other's places:
  the DUT was asked for FSK with bandwidth 1 when LoRa 125 kHz was chosen.
  The frame now matches the vendor tool's byte for byte (two captured frames
  are pinned in the tests).
- A report's Excel export now carries each run's note (the Note from Add to
  report, as for a Test Sequence run) in a Note column on the Summary sheet;
  it had none anywhere.
- Edits on the Product Reports page's spreadsheet were a scratch pad: gone
  on the next visit and never in the export. Each edited sheet is now kept
  with the report as it is left (values, formulas, colours, fonts, widths,
  inserted rows, merges) and "Export Excel" writes it as shown. A sheet
  whose runs change afterwards is built afresh so the new run shows; the
  report's menu has "Undo all edits…".

## [1.14.1] - 2026-12-15

### Changed

- Switching a page's tabs (Manual / Automation and the like), and every
  segmented switch (Power from, units, panes), slides the raised piece
  across to the new choice rather than jumping; still with reduced motion.

## [1.14.0] - 2026-12-15

### Changed

- A copy unzipped from a release zip (Rig or DUT-only) now updates itself
  from Settings > Updates and the "Update available" notice, like an
  installed one: it downloads its own flavour's zip, checks it, and swaps the
  files in place when the app closes, then reopens it. Same folder, same
  shortcut. Before, it could only open the release page. If the swap fails
  the old version is put back (`update.log` in the data folder says why).

## [1.13.0] - 2026-12-14

### Fixed

- Test Sequence: moving from an LTE step to a BLE step no longer takes the
  LTE modem down. The BLE step reset the DUT (a reboot) at its first point
  even when the DUT was already on the step's tone power; it now reads the
  power back and resets only if it differs, as the BLE pages do.

## [1.12.1] - 2026-12-14

### Fixed

- BLE CW and Modulated readings, on the page and in a sequence, no longer
  land after the tone. Starting a tone drops the BLE link, and the send and
  the release after it waited on Windows to give up on the dead link (~17 s
  in all) rather than for their 3 s and 5 s limits, so a 10 s tone was over
  before the reading started: refused as "reading finished 8.4 s after the
  tone ended", or read as the advertising DUT (about -2 dBm, 1 mA). Both now
  give up at their limit, and the release is 1 s. The backend logs how long
  each took.
- Product Reports: the sheet tabs use the whole bar, so a report's last tab
  is no longer cut off ("Bl...") beside the zoom.
- `scripts/release.ps1` reads the files it bumps as UTF-8. Under Windows
  PowerShell 5.1 it read them as ANSI and wrote them back as UTF-8, garbling
  every em dash in `backend/main.py` and the changelog.

## [1.12.0] - 2026-12-14

### Added

- The app checks for a newer release once, a few seconds after it starts,
  and if this installed copy can take it, shows "Update available" with an
  Install key: the in-place update Settings > Updates already did (same
  folder, same shortcut, drivers untouched). Nothing installs unless
  pressed, and it stays quiet offline or on a copy that cannot update itself.
- CW Automation tabs (LoRa, LTE, BLE) and their Test Sequence steps: the
  same optional "Set supply voltage". The run sets it on the DC analyzer
  before the step's first point, reads it back and stops the step if the
  analyzer did not take it. The sidebar's DC Supply reads the analyzer back
  when a run ends.
- CW pages (LoRa, LTE, BLE), Manual tab: an optional "Set supply voltage"
  in Measure. Ticked, Send sets the DC analyzer to 3.24, 3.6 or 3.96 V, or a
  typed value up to 5 V, before the radio is keyed; the output is left as it
  is. Unticked, the analyzer is left alone, as before.
- The sidebar's DC Supply reads the analyzer back: on connect, after its
  own On/Off or voltage change, and after a CW page or the DC Analyzer page
  sets the supply. It shows the analyzer's real setpoint and output state,
  and flags a change the analyzer did not take. A CW Send likewise checks
  the setpoint it reads back before keying the radio.
- BLE > Modulated page: sends modulated test packets (`12 21`,
  HWTP_BleTxTestParams_t: channel, data length, payload pattern, PHY,
  duration) at a tone power, then measures them, using the BLE CW page's
  flow: the power is set only if it differs, the DUT is off the link for the
  duration, and the page relinks after it. Pattern and PHY are sent as raw
  firmware values. Its Automation tab is the BLE CW sweep (channel and power
  rows, limits, auto duration, CSV, graph, Add to report) with run-wide
  packet fields, and it is a Test Sequence step (`ble-modulated`).
- Release files: `release.ps1 -Push -RigBundle` (or `publish-release.ps1
  -RigBundle`) builds the full rig app and attaches it as
  `TestConsole-Rig-<version>.zip`, for a rig PC where the installer cannot
  run without admin rights. The release notes' Downloads section describes it.
- The release scripts find a portable GitHub CLI unzipped to
  `%LOCALAPPDATA%\gh-cli`, which needs no admin rights to set up.

### Fixed

- On a narrow window the page's link status ("On air · 148 s · ch 22") ran
  over the toolbar's keys. The title now gives way first, then the status
  ends in an ellipsis (the seconds kept first); Test setup drops to its icon
  below 1000 px.
- "Backend not answering" showed again every few seconds when the app was
  opened with the backend already down, and came back after being dismissed.
  It now shows once when the backend stops answering, and stays until it
  answers or is dismissed.
- The launcher (`Test Console.bat`) sat on a blank window for about 45 s
  before printing anything, so it looked hung. Its check for a stale UI
  searched all of `frontend\node_modules` for files named like
  `package.json`; it now takes about 0.1 s. It says it is starting straight
  away, shows a spinner with the elapsed time while the UI builds, and no
  longer rebuilds the UI just because a test run rewrote its snapshots.

### Changed

- Test Sequence keeps the test library beside the sequence on a laptop
  (down to about 750 px wide, was 1010), narrowing the library first; the
  Sequence panel's keys drop to icons when it is narrow.
- Test Sequence marks the step in flight: a filled, pulsing number, an
  accent edge, a progress bar of its points along the row, and the list
  scrolls to keep it in view.


## [1.11.0] - 2026-12-08

### Changed

- LoRa and LTE Modulated pages: the Manual tab now has the same **Measure
  power** and **Measure CC** checkboxes as the CW pages. Clear either to skip
  that instrument, or both to just transmit with no preflight or readings.
  The choice is remembered per page.
- User Guide PDF: the build names it with the version
  (`Test-Console-User-Guide-v<version>.pdf`), removes the previous guide and
  points the README link at the new one.
- Release files: the DUT-only zip is attached as
  `TestConsole-DUT-only-<version>.zip`, and the release notes end with a
  Downloads section saying which file is for which PC. The plain
  `TestConsole-<version>.zip` was taken for the full app.
- User Guide: new pages on installing on a new PC (which file for which PC),
  the hardware steps after installing, and updating from Settings; starting
  the app now leads with the Start menu shortcut.

## [1.10.0] - 2026-12-07

### Added

- Rig installer: `scripts\build-installer.ps1` builds a single
  `TestConsole-Setup-<version>.exe` (Inno Setup) that installs the full app
  with no Python, Node or Git needed, adds the FTDI and Arcus drivers, runs
  or points to the Keysight IO Libraries installer, and ends on the hardware
  steps to do by hand. `scripts\stage-drivers.ps1` collects the drivers from
  a working rig PC; `build-app.ps1 -Rig` builds the full bundle on its own.
- Settings > App > Updates: checks GitHub for a newer release and, on a
  copy installed with the installer, downloads it, verifies its checksum,
  closes the app, installs it and reopens it. From source or an unzipped
  copy it says so and links to the release instead. Releases carry the
  driver-less `TestConsole-Update-<version>.exe` for this
  (`release.ps1 -Push -Installer`).

### Fixed

- User Guide: the PDF cover and page footers read v1.9.0; the copy released
  with 1.9.0 was built before the bump and said v1.8.1.
- User Guide: section 7.4 covers Compare Units (adding runs, the overview,
  the graph, the exports), and 7.3 points to Compare runs.

## [1.9.0] - 2026-12-01

### Added

- Go to page: Ctrl+Shift+K (Cmd+Shift+K on a Mac), or the search key beside
  Settings, opens a Spotlight-style switcher. Type part of a section and page
  ("lte cw", "volt"), arrows to move, Enter to go. Results sit under their
  section (LoRa, LTE and BLE with their colour dots), in sidebar order, with
  greyed-out pages as the sidebar has them. Not Ctrl+K, which Chrome keeps.
- Switching pages: the new page settles in with a 200 ms fade and a 4 px rise,
  no overshoot. The old one goes at once, input is never held, and with
  reduced motion it is a shorter fade only.
- Test setup for every page: a "Test setup" button in the toolbar opens a
  drawing of how the bench is cabled for that page (Main, BLE, Load Pull, or
  the signal generator's bench check), with a numbered cabling checklist
  beside it; pointing at a step lights its cable. Only the instrument the
  page measures power with ("Measure power from") is drawn; idle parts that
  stay cabled are faded. Main and BLE are DUT -> attenuator (~20 dB) ->
  power sensor or spectrum analyzer. On Load Pull, power is read on the
  coupler's CPL IN and CPL OUT is terminated in 50 ohm. Test Sequence can
  switch between its setups. Follows dark mode, and replaces Load Pull's old
  setup picture and its View setup button. The checklist is short
  from -> to steps in one grouped list. The button is available on every
  page, DUT connected or not. The window fits the screen and never scrolls:
  the drawing scales down on a short window.

- Test Sequence: Remove all empties the step list in one press (their
  results go too); Undo brings it back. Clear still removes results only.
- Test Sequence: Continue picks a stopped run up where it stopped. The steps
  it finished are kept as they were (nothing keyed for them, no re-cable),
  the step it stopped in goes on from its next point, and the rest run as
  usual. Offered while the steps' settings are those the results were taken
  with; the power source is not asked again.
- Test Sequence: while running, the time left follows the points done within
  the step in hand (not only whole steps), counts from the backend's start
  after a reload, and says when the run should end ("ends ~14:05").
- Product Reports: Compare runs lines up several units' runs of one test,
  point by point, on one graph and in one table: each run against the
  average, the median, or one unit as the reference, with its difference
  beside each value, the spread per point and each unit's worst difference.
  Values or Difference on the graph, runs switched on and off, a choice of
  the column compared and of the settings shown, PNG and CSV export.
- Compare Units page (Runs & Reports): its own list of runs to compare,
  apart from any report. Runs come in from "Add to comparison" on each test
  page (beside Add to report), from a product report (Add from report, run
  by run), or from a file of earlier results (a report's Excel export, read
  back run by run; a test page's CSV; any results sheet), matched to its
  test by its columns. The runs list sits on the left, grouped by test,
  each run dotted in its graph colour, and stays still while the rest of
  the page scrolls. An overview gives every test type's average, min,
  max and spread per unit and over all units, with each unit's worst
  difference from the average; below it, one test at a time, the graph and
  point table as in Compare runs. Export Excel writes the overview and a
  sheet per compared test with its points and a native Excel chart; the
  graph also exports as PNG and the point table as CSV.

### Changed

- Test Sequence: the bench setups are Main and BLE. Load Pull is no longer a
  setup a sequence offers (path loss, re-cable, its Test setup drawing): it
  is not a sequence step and runs on its own page.
- User Guide: every test has a page of its own (LoRa CW added as 4.1), each
  followed by a page with its test setup drawing; screenshots show the Test
  setup button. Each chapter opens on a page of its own, the red step
  numbers sit centred on their line, and the cover picture has no marks.
  The cover shows the app logo, the author (Yossi Abutbul) and a link to the
  GitHub repository.
- User Guide: section 3.3 shows the new "Measure power from" window (the two
  choices, Edit analyzer settings, Start Run), and the cover text is shorter.
- Test Sequence's default re-cable text for Main and BLE says attenuator and
  power sensor or spectrum analyzer, not coupler, matching the bench.

## [1.8.1] - 2026-11-30

### Changed

- "Measure power from" is two compact choices side by side, Power sensor and
  Spectrum analyzer (with its settings in a line), that set every test at
  once. The
  analyzer's fields and a choice per test wait behind "Edit per test"
  ("Edit analyzer settings" on a page's own run), which open a grouped list,
  a row per test.
  The dialog keeps one width as the details open, and opens them with a
  smooth ease rather than growing sideways and down at once.
  It now dims the whole window, top bar included, like every other dialog
  that comes up before a run.
- Test Sequence library: the + key turns the protocol's colour on hover,
  with no filled disc behind it; its press area is unchanged.
- Docs: a short operator user guide (docs/user-guide, Markdown and PDF,
  with marked screenshots) replaces the old testing guide; README points to
  it.

### Added

- User Guide (`docs/user-guide/User-Guide.md`): a short, standalone guide for
  the operator, covering daily setup and every test page, with screenshots
  whose buttons are numbered in red, also as a styled PDF
  (`Test-Console-User-Guide.pdf`, built by `tools/build-pdf.cjs`).
  `docs/user-guide/tools/capture.cjs` retakes the pictures; it blocks every
  request but status reads, so it cannot drive the rig.

### Removed

- The old Testing Guide (`docs/manual/testing-guide/`, its .docx and the
  `--guide` build option), replaced by the User Guide.

## [1.8.0] - 2026-11-30

### Added

- LTE and BLE Voltage Sweep pages have a results graph, one line per
  supply voltage, as the LoRa one has.
- "Measure power from" is asked as Run is pressed, on every automation
  page that measures power (LoRa, LTE and BLE CW and Modulated, the three
  Voltage Sweeps, Mode Sweep, Load Pull) and for a Test Sequence, one row
  per step with a key that sets them all. Starting with another source
  writes it back to the page or step.

### Changed

- Sidebar: each section's pages hang off a tree line from its heading,
  indented under it, so the three protocols' same-named pages are easier
  to tell apart.
- Excel exports and the in-app report sheet have a finished look: a dark
  header row, hairline rules and banded rows with no gridlines, pass in
  green beside fail in red, MAC, unit, run and date in grey, padding
  between columns, and landscape one-page-wide printing with the header on
  every page. Readings imported as text are written as numbers.
- Export Excel on Product Reports carries Excel's mark, in one colour.
- Every sweep's settings (Channel, Bands, Settle, tone and the like) sit
  behind one gear, "Sweep settings", as labelled rows, on the pages and in
  Test Sequence steps alike, LTE Frequency Accuracy included. Bands names
  the ticked bands ("B2, B4, B12 +1 more"). On the Manual tabs the Bands
  key is a named "Bands" key in place of the filter glyph.
- Frequency Accuracy's Settle moved into a "Measure settings" gear on the
  Measure card, like the sweeps' settings.
- One Results height on every test page: 320 px, as Occupied BW had, and
  the page scrolls past it. The CW and Modulated Automation tabs now scroll,
  LoRa Frequency Accuracy's table is no longer squeezed, and Mode Sweep and
  Load Pull's tables fill that card rather than a fixed 240 px.
- Bands: the overlapping-bands warning is down to one line per clash.
- Sidebar counts are a soft tinted capsule centred at the end of the row,
  in place of a solid circle pinned to the row's top corner.
- "Backend not answering" says it in one line.
- Notices (toasts) are all one width, so a stack of them lines up.

### Fixed

- Frequency Accuracy: every other point failed with the spectrum analyzer
  refusing stage 1's span ("Span[0] out of range"). The 1 MHz span was sent
  while the previous point's narrow RBW was still in, which the FSC3
  refuses. The span is now sent again once the RBW is set, in every analyzer
  setup (Occupied BW and power on the analyzer too), so a step after a
  Frequency Accuracy step does not hit it either.
- LTE CW and LTE Modulated: a MHz value in two selected bands (707.5 MHz in
  bands 12 and 28) was flagged in its field but dropped from the run, and a
  Test Sequence step still read Ready. It now holds the run until one band
  is kept, and the field says "keep one".
  Its red mark opens Bands directly (an "Edit Bands" tooltip on hover), on
  LTE CW, LTE Modulated and LTE Frequency Accuracy, Manual and Automation,
  and in a Test Sequence step. LTE Frequency Accuracy's channel field shows
  the same bubble as the others in place of a browser tooltip, and the
  bubble now draws over a step's tab row.

## [1.7.0] - 2026-11-30

### Added

- LoRa Voltage Sweep page: the LoRa CW sweep run at the nominal supply and
  nominal ± a swing (3.24, 3.6 and 3.96 V for 3.6 V ± 10 %), reading power
  and current at each. The backend moves the DC analyzer's output between
  voltages with the DUT keyed down and puts it back at the end however the
  run ended. Voltages are held to the DC supply limit. Also a Test Sequence
  step, with its own report sheet.
- LTE and BLE Voltage Sweep pages: the same supply stepping around each
  radio's own CW sweep (its rows, channel unit, bands or tone as on its CW
  page). Both are Test Sequence steps too, BLE on the BLE bench setup.
- Settings has a DC supply limit: the highest voltage the sidebar DC Supply
  sets (5 V by default, up to 60 V). Lowering it below the kept voltage
  blocks On until a lower voltage is set; a supply already on is left alone.

### Changed

- Sweep tables no longer number their rows (1. 2. 3.); results tables keep
  their # column, which the log's point numbers refer to.
- Load Pull's Frequency / Channel field is two columns wide, so a list of
  values shows more than two of them.
- Every page that fills the window ends 24 px above its bottom, the shell's
  gutter: Frequency Accuracy, Mode Sweep and Load Pull ended at 40 px, and
  Frequency Accuracy's Automation results card now fills the page.
- The sidebar DC Supply cannot be switched on or changed while a run holds
  the rig (409); switching it off always works.
- Settings is grouped into DUT, Editing and Theme, every setting on one row
  layout (name and a line on what it does, control at the right). The scan
  time says why it is locked while a DUT is connected.

## [1.6.0] - 2026-11-30

### Added
- Test Sequence: each bench setup (Main, BLE, Load Pull) has its own path
  loss table, edited under Setups; Main can use the app's table. Run is
  blocked while a step's setup has no calibration, and the re-cable prompt
  shows the table the next steps use.
- Test Sequence: Occupied BW (LoRa) and Mode Sweep are steps, run by the
  backend sequence runner. Mode Sweep is corrected per point by its setup's
  path loss.
- A run whose plan includes frequencies with no calibrated path loss point
  asks before it starts (Run anyway / Cancel), on the sweep pages, Load Pull
  and Mode Sweep.
- "Add to report" on the Load Pull results bar (the export's columns; no
  verdict, so the summary shows "-").
- Frequency Accuracy results have Graph (error vs frequency), Import and
  Undo; BLE CW results have a Graph (power as the 6 to 31 param).
- LTE Frequency Accuracy has the Modem key the other LTE transmit pages have.
- "Store as VNA / PCB" on the Switch page asks first, showing the old and
  new angle, and confirms with a toast.
- A test that fails on any font size under 12 px in frontend/src.
- LoRa Occupied BW page (LoRa → TX): keys LoRa modulation per row (frequency,
  power, bandwidth, SF), max-holds it on the spectrum analyzer with the peak
  detector (125 kHz: 500 kHz span, RBW 3 kHz, 10 s hold, as the bench's
  existing OBW script), and works out the 99 % power bandwidth and the x dB bandwidth
  from the trace itself (interpolated between bins, independent of the point
  count). Judged by a chosen standard: FCC 15.247 (20 dB BW for 125/250 kHz,
  6 dB BW for 500 kHz), ETSI EN 300 220-1 (99 % inside the operating
  channel, fc ± OCW/2, held in the sub-band; measured its own way: RMS
  detector, RBW 1–3 % of the channel, so 3 kHz at 250 kHz), custom
  limits, or report only. The trace is drawn live, twice a second, as the
  max hold fills in; afterwards the picked row's trace shows the occupied band
  shaded with its edges and limits; results export and go to a report as the
  other sweeps'. Analyzer only.
- Test Sequence page (sidebar, Runs & Reports): chains the LoRa CW, LoRa
  modulated, LTE CW, LTE modulated and BLE CW sweeps into one run. Tests come
  from a library grouped by protocol (click +, double-click, or drag one
  anywhere onto the sequence). A test can be added more than once, each step
  with its own name, note and settings (copied from its page, then edited in
  place under the step in Sweep / Measure / Name & test tabs); a step's test
  can be swapped, and a step switched off to skip it without removing it.
  The sequence is always grouped by protocol (LoRa, LTE, BLE), a heading
  each; steps reorder within their protocol by drag or ↑/↓, and the sequence
  is kept across reloads. The run pauses with a re-cable prompt wherever the
  next step needs a different bench setup (Main, BLE, Load Pull). A step's
  measured points can be opened during the run without stopping it, failed
  and errored points first. One Stop ends it all, and however a run ends it
  leaves the rig idle (LoRa TX stopped, the LTE modem powered off, BLE back
  on the link). Save steps writes the sequence's steps and settings (no
  results) to a file, and Open steps brings such a file back (Undo restores
  the sequence it replaced); Add to report puts each step on its own test's
  tab (LoRa CW, BLE CW, ...), titled with its step number.
- The Test Sequence and the five sweep pages (LoRa CW, LoRa modulated, LTE
  CW, LTE modulated, BLE CW) now run on the backend (`/sequence/*`) rather
  than in the browser: a closed or reloaded tab no longer ends a run
  mid-point, and the page picks the run back up, rows and any re-cable prompt
  included, when it is opened again. A re-cable prompt with no page open
  waits until it is answered or the run is stopped. A sweep page's run is a
  one-step sequence; the planning and editors are unchanged.
- Test Sequence: Frequency accuracy (LoRa and LTE) can be a step. It runs the
  page's zoom on the backend point by point (key the CW carrier, narrow the
  analyzer stage by stage, judge the error in ppm per point and per stage,
  key down), edited in the step with the page's own plan and stage tables;
  its results go to the Frequency accuracy page's report tab.
- One run at a time across the whole rig: a sequence or sweep is refused
  while Mode Sweep, Load Pull or Frequency Accuracy runs and the other way
  round, and while any of them runs the DUT refuses manual commands (409)
  except Stop / TX off, an LTE abort, modem off and a tone-power read. Run
  keys show "Rig busy" and Send greys out, naming the run on hover.

### Changed
- Results tables (sweep pages, LoRa OBW with its traces, Load Pull, Test
  Sequence step rows) are kept in IndexedDB instead of localStorage, so they
  can no longer fill the browser's 5 MB and stop settings being saved.
  Existing results are moved over once. The Test Sequence plan is stored
  apart from its results.
- The sidebar DC supply no longer applies a changed voltage when you leave
  the field while it is on: Enter or the field's Apply key applies it, and
  leaving restores the applied value and says so.
- The LTE channel unit and Bands are locked while any run is active,
  including on LTE Load Pull; a sweep's rows are converted after it ends.
- Sidebar: each protocol lists CW, Modulated, Occupied BW, Frequency
  Accuracy, Mode Sweep, Load Pull Test, then Debug last; tighter rows so it
  fits at 1440x900; Load Pull and Occupied BW have their own icons; only the
  page you are on has a blue glyph; one label weight; blocked pages are
  quiet by colour, not opacity.
- One page header layout (BLE CW's link status moved to the title, so
  Connect DUT, E-Stop and Send/Stop sit where they do on LoRa and LTE) and
  one results toolbar order: Graph, Export, Add to report, Import | Undo,
  Clear.
- Spectrum and Occupied BW traces share one well, axis and tick style and
  label their Y axis in dBm. Type sizes under 12 px raised and half steps
  collapsed onto 12/13/15/17/20/24. RADIUS tokens.
- Test Sequence step results use the shared table kit, with the PASS/FAIL
  tally as the filter; protocol colours no longer use the action blue.
- Tables, app-wide: clicking a row whose text is cut off ("...") opens it to
  full height so every cell reads whole; a second click closes it. A row
  with nothing cut off, or a click on a control in the row, is left alone.
- Wording: no em or en dashes on screen or in exported workbooks. Empty
  values are blank in tables and "Not read" in readout tiles; ranges read
  "0 to 39"; messages use a colon. One name per quantity (SF, "PA mode",
  "HP max", one instrument status vocabulary), units in brackets in column
  heads ("Current [mA]" for CC), plain words for developer jargon, and the
  inspector is "the Connection panel" everywhere. CSV headers that import
  reads back are unchanged.
- Sidebar headers use a capital on every word: Frequency Accuracy, Product
  Reports, DC Supply (and the matching page titles).
- Sidebar: Product reports' section is now Runs & Reports, with the Test
  Sequence above it.
- The sweeps' planning moved out of their panels into one module per test
  (`tests/<id>/sweepTest.ts`), shared by the panel and the Test Sequence; the
  runs themselves are the backend's (see Added).
- The frontend build no longer warns about chunk size: the limit is 3 MB
  (from 500 kB), just above the Reports page, which loads on demand.
- The app sidebar's scrollbar shows only while the pointer is over it.

### Fixed
- BLE and Load Pull steps in a Test Sequence were corrected by the Main
  cabling's path loss.
- Unknown GETs under /sequence, /runs and /reports answer 404 instead of
  the app page.
- Smith chart popovers use the theme's corner, shadow and Dark-mode ring.
- The Current tile says "supply off (0 V)" instead of "0.0 mA at 0.000 V"
  when the supply output is off. Clear on Load Pull and Test Sequence can be
  undone, as on the sweep pages.
- Runs: a run the backend lost (restarted or crashed mid-run) is reported as
  failed instead of the page going quiet; a standing notice says when the
  backend stops answering. A run that ended while its page was closed has
  its remaining rows fetched on reopening. Stop and Run show that they took
  the press, a second Run press is ignored, refusals and failed Stops appear
  on screen (not only in the log), elapsed time survives a reload, and the
  Test Sequence ETA is weighted by each step's estimate.
- Results: Clear and Import on the sweep pages can be undone, and Run asks
  before replacing results that were never exported or added to a report. A
  notice says when browser storage is full instead of saves failing silently.
- Contrast and keyboard: dark ink on bright check marks and the chosen
  PASS/FAIL key in Mid and Dark; a stronger focus ring that shows on the
  filled Run key; accent text uses the readable accent ink on dark cards.
  Focus moves to Stop when Run starts; Esc or Space stops a jog; sweep-row
  fields are named after their column; section titles are headings; the run
  progress bar is announced.
- Test Sequence: a failed sequence shows red "Failed", not amber "Blocking";
  each step's results table keeps one height while it fills; a step's result
  stays visible on hover. OBW limit lines are neutral unless the point fails.
- Safety: an "On air" indicator in the toolbar after any manual Send (LoRa,
  LTE, BLE), on every page, with its own Stop; it says "Maybe on air" when the
  command got no answer. A run going on another page shows as "Running".
- Safety: E-Stop on every page (Load Pull keeps its own), and Shift+Esc fires
  it from anywhere. It halts the motor, cancels every run, stops the DUT,
  powers an LTE modem down if an LTE test is on air, and turns the signal
  generator's RF off.
- Safety: the trombone and the RF switch refuse manual moves while a run holds
  the rig (409 on the backend, keys disabled on their pages). Their Stop is
  never held back.
- Safety: the sidebar DC supply refuses more than 5 V (the analyzer allows 60);
  higher voltages are set on the DC Analyzer page.
- Safety: the re-cable prompt focuses Stop, not Continue, so a stray Enter
  cannot resume the run. Manual Stop stays live while the DUT is on air even
  if the link status says it is down. The floating inspector no longer covers
  the toolbar keys below 1200 px.
- Run on the sweep pages answered "HTTP 404" under `npm run dev`: the dev
  server did not forward `/sequence` and `/runs` to the backend.
- An FSC3 whose data format is set to binary (REAL) no longer breaks trace
  reads: TRAC:DATA? is read as a length-prefixed block and decoded, rather
  than as a text line that failed to parse and, at a newline byte inside the
  data, left the rest of the block answering the session's later queries.
- Errors left in the spectrum analyzer's error queue (it keeps them across a
  reconnect) are cleared on connect and before an OBW setup, instead of
  being reported as refusals of the next commands sent.
- Opening a Test Sequence step froze the page for about half a second: every
  text field mounted its own copy of MUI's autofill keyframes, and with every
  page mounted each one restyled the whole app. They are added once now,
  which also speeds up any page that shows or hides fields.

## [1.5.0] - 2026-11-23

### Changed
- Sidebar: the Reports section comes before Components.
- Only one backend-driven run at a time: Mode Sweep, Load Pull and Frequency
  Accuracy each refuse to start (409, naming the run to stop) while another
  is in flight, since they key the same DUT and share the analyzer.
- The API refuses requests from web pages on other sites (403). CORS no longer
  allows `*`; the bundled app and the Vite dev server are unaffected.
- Faster start-up: the Reports page (FortuneSheet), the Spectrum page and the
  results graphs (recharts) load on demand. The start-up bundle is 1.2 MB,
  down from 4.4 MB (gzip 369 kB, down from 1,067 kB).
- Background polls (instrument status, chat status) pause while the window
  is hidden and refresh as soon as it shows again.
- The Trombone page polls the motor every 2 s at rest, and every 500 ms only
  while it moves or a command or jog is under way.
- The five sweep panels (LoRa CW / modulated, LTE CW / modulated, BLE CW)
  share one run hook (`tests/engine/useAutomationRun`) and one layout kit
  (`tests/engine/AutomationKit`): 5,317 lines become 3,217 in the panels plus
  775 shared, about 1,300 fewer in all, and a fix now lands once. Each
  has a component test that pins what a run sends the DUT and the
  instruments. No behaviour change.
- Load Pull: `SmithChartModal` (2,069 → 788 lines) and `LoadPullPage`
  (1,929 → 1,576) are split into smaller files; page fields persist through
  a shared `useSnapshotState` hook. No behaviour change.

### Fixed
- Mode Sweep reads the power sensor and DC analyzer on their instrument bus,
  so they no longer collide with `/instruments/measure` or the DC page's poll
  on the same session.
- A relative trombone move or a jog is refused when the motor position cannot
  be read, instead of checking the soft limits against position 0. Motor
  disconnect waits for any move in progress on the motor's interface.
- Shutdown now stops a running Frequency Accuracy run (keying the DUT down)
  and closes the signal generator's COM port. Every instrument closes on its
  own bus.
- Power-sensor connect, disconnect and discover run on its bus, so a
  disconnect cannot close the sensor mid-read.
- The origin check accepts any page served from this machine, so the Vite dev
  server works on whatever port it gets (it was refused on 5174). It also
  refuses requests addressed to the API under another host name (DNS
  rebinding).
- `http()` keeps its JSON `Content-Type` when a caller adds headers, and sends
  none on a request without a body.
- Number fields can be emptied while typing a new value; clearing one no
  longer puts a 0 (or 1) in the box. Leaving a field empty restores its last
  value. Shared as `ui/NumberField`, and built into `LabeledField`.
- The Spectrum chart draws a long trace thinned to 2,000 points, keeping each
  stretch's highest and lowest value so no spur or notch drops out. Markers
  and readouts still use the full trace.
- The chat panel's icon buttons (attach, clear, close, copy, send) have
  screen-reader labels, and a message's Copy button shows when tabbed to.

## [1.4.0] - 2026-11-22

### Added
- Product reports show and export as Excel: one sheet per test type, one
  table each. Runs of the same test type share a table, with the unit's MAC,
  its nickname, the run number, date and the run's settings (Settle left out)
  as columns in front of the results, so rows from different units or
  settings sit side by side. A Summary sheet lists the product, units and
  each run with its result. The page draws the sheets in a spreadsheet
  (FortuneSheet) that works like Excel: Calibri, formula bar, sheet tabs,
  toolbar, sort and filter, formulas; changes there are not saved. "Export
  Excel" writes the same sheets to .xlsx.
- "Add to report" remembers the DUT each test's results were measured on,
  so a run added after the DUT is disconnected (or another unit connected)
  still carries its MAC. The MAC can be corrected in the dialog.
- "Remove results" on the report page: every run listed under its test
  sheet, each removable from the report.
- Sidebar tab badges: a circle at a tab's top right counts what happened on
  that page while another was open (up to 99, then "99+"), coloured by the
  worst of it: red for a FAIL or a failed run, amber for a run waiting on
  the operator, finished with errors or stopped, green for a clean finish,
  blue for something new (a run added to a report). Opening the tab clears
  it; a folded sidebar section shows its pages' badges added up.
- A short toast for each command sent to the DUT by hand, which before
  answered only in the log: Send and Stop on LoRa CW, Modulated and CW
  debug, LTE CW and Modulated, the LTE modem switch, and BLE CW. A command
  the DUT took shows what was sent and clears after 2.5 s; one it refused
  (with its status) or that failed stays until dismissed. Automation runs
  are unchanged and report through their own progress.

### Changed
- The Word report (document editor, Word export) is replaced by the Excel
  view and export above. A report's stored layout is kept in its file but no
  longer shown.

### Fixed
- Load Pull: the "Set the attenuator" prompt could open under the Smith
  chart when a cycle ended with the chart open. The run waited on an answer
  that could not be given, and neither dialog could be closed, so the only
  way out was reloading the frontend and restarting the backend. The prompt
  now always opens above every other dialog.

## [1.3.0] - 2026-11-17

### Added
- BLE CW: a BLE section in the sidebar with a CW page, Manual and
  Automation, laid out like LTE CW. The DUT's BLE radio is the one carrying
  the link, so both of its test commands drop it, and the page sequences the
  reconnects: a power change is set (`31 00`), save-and-reset, reconnect,
  then read back (`30 00`) to confirm it took; a tone (`10 21`: channel,
  offset, duration) is measured while on air, waited out (it cannot be
  stopped -- the Stop key stays greyed and a status beside it counts the
  tone down), then the DUT is reconnected. Send reads the power first and
  resets only if it differs. Automation sweeps channel and power specs (in
  channel numbers or MHz) with optional Min/Max dBm limits, grouped by
  power so each power costs one reset, with a run-wide settle. The tone
  length is auto by default: sized per point from how long the readings
  actually take (typically ~3 s), so the run is not left waiting out a long
  tone; a number fixes it. A reading that finishes after its tone has ended
  is shown but not judged. Each row appears as soon as it is measured, ahead
  of the reconnect, and the log times every reconnect. A DUT that does not
  come back ends the run. Export, Import and Add to report as on the LTE
  page. Power is the firmware param (6-31) throughout, never dBm; tone
  duration is capped at 255 s until a frame shows whether its field is one
  byte or two. New routes
  `/device/ble/tx-power` (GET/POST), `/device/ble/tone` and `/ble/relink`.
- Path loss: Loadâ€¦ and Save asâ€¦ in the Path loss dialog. Save as writes the
  table as shown (default and per-frequency points) to a .json file; Load
  fills the dialog from one, to review and apply with Save (Cancel still
  discards it). A file that is not a path loss table, or has a bad or
  repeated frequency, is refused whole, with the reason. A bare list of
  `{"freq_mhz", "db"}` points loads too.
- Load Pull: trombone range per frequency. Zero/End leave the Sweep
  bounds card for one Range row (the extent swept, and how many frequencies
  have their own range) with Set/Edit, which opens a dialog laid out like
  Path loss: the trombone's live position, press-and-hold jog with its
  speed, and Go to Lowest start / Highest end on top; below, an All
  frequencies row (the former Zero/End, carried over) and a row per test
  frequency, each with Start and Stop captured from where the carriage is
  (Recapture, go back to a captured end, clear the row). Each capture is
  saved as it is taken, one end alone included, so closing the dialog
  midway loses nothing; Run stays blocked until every range in use has both
  ends.
  The run sweeps a frequency over its own range, or All frequencies when it
  has none, on one shared grid of Delta X steps (anchored on the All
  frequencies Start when it is used), so frequencies share positions instead
  of each stepping from its own hand-captured Start -- a 7-frequency run went
  from 124 positions per attenuator step to 34. Each position is visited
  once, skipping the frequencies it is not in; the VNA reads only those planned there, and the
  workbook's Run sheet lists each range. Go to on the Controls card is now
  Start / Stop of the frequency picked under VNA span. Travel limits follow
  the extent of the captured ranges, and are lifted while the dialog is open
  so new ends can be reached. Nothing moves except on a key press.
  The dialog dims the whole window, toolbar included, and carries its own
  E-Stop; a VNA column puts the analyzer on a row's span and marker ("Show",
  then "On VNA" on the row it is showing), so ends can be chosen watching
  the Smith chart.
  The Range row on the card is one line: how many ranges and where they
  span, each frequency's figures on hover. The dialog draws them: a Sweep
  column with each row's range on one shared scale (own blue, All
  frequencies grey, one captured end an amber dot) and the carriage's live
  position as a line across every row, so jogging toward an end shows where
  it is against every range.
- Power sensor dynamic range, a setting (default -30 to +20 dBm) in the
  power sensor's settings on the Power Meter page. A raw reading outside it
  is flagged: "outside dynamic range" in amber on the Power Meter's At
  sensor tile and on the CW/Modulated measurement card, and in red, with
  the reason on hover, in the Load Pull results (which used a fixed -25 to
  +15 dBm before).
- LTE Load Pull: the "Turning on modem" notice LTE CW shows, while a run's
  first step cycles the modem; below the toolbar, so Stop and E-STOP stay
  in reach.
- Smith chart: Colour by Pout, beside Efficiency and Att (Att offered only
  when the run swept the attenuator). The legend, the copied chart and the
  hovered point's card follow the choice.
- Load Pull run: the RF switch moves once per position instead of twice.
  Positions alternate VNA-first and PCB-first, so the switch is already
  where the next position starts; a PCB-first position's rows are published
  once its VNA read has filled in R/X, and a Stop part-way through one keeps
  none of it (Continue measures it again).
- LTE Load Pull: an MHz / EARFCN switch on the Test point card, so the
  channel unit can be set there rather than only on the other LTE pages.
  It is the setting every LTE page shares, and switching rewrites the
  channels already typed into the new unit.
- Product reports (phase 1). A report collects the runs kept for one
  product model, from any number of units. "Add to report" beside Export on
  the CW and Modulated automation tabs (LoRa and LTE) and on Frequency
  accuracy (LoRa and LTE) adds the run's results table, exactly as Export
  writes it, with its settings, the unit (MAC, BLE name, nickname), the
  operator and a note; the last product used is preselected. A new
  "Product reports" page, in its own Reports section of the sidebar, is a
  document editor: the report drawn as the paper it prints on, built from
  components (cover, heading, text, summary table, one test run, all runs,
  page break, picture). Text edits in place, and so does every other word
  and value on the page -- the cover's title, subtitle and fields, a run's
  title, details and result lines and note, every header and cell of the
  Settings, Results and Summary tables, the unit IDs -- per block, emptied
  back to the measured value, an edited value underlined on screen only.
  A run in "All runs" opens as a block of its own ("Edit on its own").
  Pictures come from the clipboard (Ctrl+V: after the block holding the
  cursor, else the block last clicked; a click into a block's text selects
  that block), a file
  dropped on the page, or the file picker; sized S/M/L/full width with a
  caption, converted to PNG/JPEG and capped at 2400 px for Word, kept under
  `reports/images` and shared by id so a template can carry a logo. The
  report's name in the toolbar switches reports. A block moves by dragging its handle
  (it follows the pointer, the others make room, it settles into its slot)
  or with its up/down keys; + between blocks or Add inserts one; a run's
  block can hide its settings or note. A layout saves as a template (its
  runs become an All runs component) to start or restyle another product's
  report. Changes save automatically; add, move, remove and template
  changes can be undone. Export Word prints the layout in order, runs
  numbered as they appear, failed rows shaded, in the lab's RF report style
  (taken from its SW2233 report): A4 portrait, Calibri with navy headings, a
  cover page (logo, the product in large navy type, subtitle, photo, Tested
  By, Date), the logo in the header and a blue page number on the pages
  after it, tables with a light blue header row and black rules. The editor
  draws the same pages, as Word's print layout does: A4 sheets (794 x 1123
  px at 96 dpi) one below the other, the blocks flowing onto the next sheet
  when they no longer fit (a heading going with the block it introduces, as
  Word's keep-with-next does), the cover and page breaks starting a new one,
  and each sheet after the cover with the header logo and its page number.
  Every component resizes by dragging its edge -- pictures and the cover
  photo from both edges, tables, runs, headings and text from the right --
  following the pointer with a live percentage, settling on 25/33/50/66/75/
  100 % as it passes, resisting past its limits; one undo step per drag.
  Word prints the width: a picture's size, a table's column widths scaled,
  a paragraph's right indent. New reports start from that report's intro: Test
  Setup, Scope of Testing, Test Parameters (an editable Parameter / Value
  table) and Unit IDs (filled from the runs), then the results and Notes.
  The logo is a report setting (Templates menu), kept with the report data
  rather than the code. Stored as one JSON
  file per product under
  `reports/` (git-ignored; `%LOCALAPPDATA%\TestConsole\reports` in the exe).
  Backend: `/reports` routes (backend/api/reports.py), new dependency
  `python-docx`.
- Charts in product reports. A Chart component plots one run's results:
  pick the run, the column across (frequency or channel to start with), the
  columns plotted (the measured value to start with) and line, points or
  bars, with a title. Drawn in the report's style (navy title, legend,
  light grid, round axis steps, Office's chart colours from the report's
  navy) and resized from both edges like a picture. The chart's settings
  float under it while it is selected, so choosing one never moves the
  page. Word gets a real Word chart of the same numbers, in the same style
  (an XY chart for line and points over frequency, so points sit at their
  true frequency): it restyles with Word's Chart Design tools and its data
  opens with Edit Data from a workbook embedded with it. A template keeps a
  chart's form but not its run; removing a run leaves its chart empty, to
  be pointed at another.
- Formatting in product reports. Any words on a report page -- text,
  headings, labels, table cells, parameter rows -- can be made bold,
  italic, underlined or coloured: select them and a format bar floats over
  them (Bold, Italic, Underline -- Ctrl+B, Ctrl+I, Ctrl+U too -- nine text
  colours and any other, Clear formatting); the colours open from one key
  as a small panel, keeping the bar compact. With the cursor in a table, the
  bar also fills the row: six light tints, No fill (which takes off a failed
  row's red and the header's blue too) or Automatic (the table's own), the
  header row included. A block's own keys now float just above it rather
  than over its first line. Word prints the same. Formatting is kept in the
  value itself as a few tags; values without it read exactly as before.
  Pasted text comes in as plain words.
- The format bar's "Other colourâ€¦" and "Other fillâ€¦" open its own colour
  picker -- a saturation and brightness square, a hue strip, the hex code
  and the colour before and after -- in place of the system dialog, and
  the custom colours used last are kept under the swatches as Recent.
  The bar follows its words while the page scrolls, on the same side of
  them, and steps out of the way when they scroll under the toolbar or out
  of view.

### Changed
- Measure reads the power (sensor or analyzer) and the DC analyzer at the
  same time rather than one after the other, so a point's reading is
  shorter and its power and current come from the same moment.
- Smith chart: switching to Working area no longer waits. The area is
  worked out (and its figure mounted) in the background as soon as the
  dialog opens and whenever its data changes, instead of only once the tab
  was opened, and the tab control answers the click at once while the
  content follows.
- The report's editable words run on TipTap (MIT) instead of the browser's
  deprecated editing commands. Formatting is applied and read the same way
  in every browser, undo works per field, a paste is cut down to plain words
  in the formatting where it lands, and Bold in a heading or table head
  turns the place's own bold off and on. Reports are stored exactly as
  before, so existing reports and the Word export are unchanged.

### Fixed
- Backend start: the DC analyzer (and any VISA instrument) no longer fails
  to connect with `VI_ERROR_LIBRARY_NFOUND` until the backend is restarted
  once or twice. VISA and the power sensor's .NET runtime were loaded on
  their first connects, on two threads at once when the page connected both
  together; they are now loaded at startup, in order, before the first
  request.
- Measurement reads (every TX page's Measure, and the automations) no
  longer fail with "dc-analyzer is not responding to a previous command"
  when they land on the DC control panel's once-a-second poll, or on
  another page's read of the power sensor. They wait their turn, up to 4 s,
  as the analyzer's own commands already did.
- Measurement card: the read after a Send no longer goes missing when the
  page redraws during the settle. Any redraw in those 400 ms cancelled the
  pending read for good, leaving "not read yet" while the DUT transmitted;
  only a newer Send now cancels it.
- A Load Pull page opened or reloaded during a run could reset the
  trombone's travel limits from its own ranges before it had learned a run
  was going, and the run's moves outside them then failed "outside soft
  limits" for the rest of it. A page now leaves the limits alone until its
  first look at the run has answered, and the run sets its own limits
  again before every trombone move, so nothing changed in between can
  refuse its positions.
- A short click on a trombone jog arrow could leave the motor jogging: start
  and stop went out together, the stop reached the backend while the start
  was still waiting for the motor to idle, and the jog that followed was never
  stopped. It ran to the soft limit, or with none set (the range dialog lifts
  them) kept going. A jog's stop is now sent only after its start has
  answered, and the backend stops any jog whose keepalives (sent every 250 ms
  while the key is held) stop for a second. Load Pull and Trombone pages.
- `publish-release.ps1` stopped before doing anything under Windows
  PowerShell 5.1: its quiet checks (`gh auth status`, the tag on origin,
  "does this release exist") write to stderr, which 5.1 turned into a fatal
  error. They now run for their exit code alone.

## [1.2.0] - 2026-11-15

### Added
- The launcher's window says not to close it: its title reads "TEST
  CONSOLE - RUNNING - DO NOT CLOSE (Ctrl+C to stop)", which stays in the
  title bar, tab and taskbar while the log scrolls, and a banner at start
  explains why and how to stop it properly.
- App icon as `frontend/public/favicon.ico` (the favicon's flask, 16 to 256
  px). The desktop shortcut to `Test Console.bat` uses it, and the next
  `build-app.ps1` gives `TestConsole.exe` it too: the spec already looked for
  this file, which did not exist.
- LTE Frequency accuracy, the LoRa page's twin under LTE: the same zoom,
  stages, per-stage and per-row tolerances and tables, keyed with the LTE CW
  page's command (EARFCN, power up to 23 dBm, no offset). Channels are typed
  as EARFCNs or MHz in the selected bands, like every LTE page, and convert
  when the unit is switched. The backend run takes `radio: "LTE"`: it powers
  the modem off and on before the first point, aborts each point's test
  after it, and powers the modem off at the end. No PA mode.
- Path loss calibration guide: "How to calibrate" in the Bench pane's path
  loss heading opens a floating sheet (not modal, the page stays usable)
  with three animated steps -- reference cable, set 0 dBm at the meter, connect
  the chain and read the loss -- for the power sensor or the spectrum analyzer.
  It docks in the bottom-right corner, over the pane, and can be dragged anywhere by its
  header (remembered; double-click the header to dock it again).
- LoRa Frequency accuracy test (spectrum analyzer only). Keys a plain CW
  carrier (the CW page's command: frequency, power, PA mode) and
  zooms in on it in stages with the carrier kept on throughout: set span, RBW
  and VBW, settle, sweep, marker to peak, marker to centre frequency, then the
  next, narrower stage. Defaults 1 MHz / 20 kHz / 1 kHz,
  ending at about a hertz per trace bin. Reports the measured frequency, the
  error in Hz and ppm, and each stage's peak; flags a peak at the edge of a
  span. Manual and Automation tabs: Automation measures a plan of
  frequencies across bands ("868.1, 902.3-927.5:0.2" per row, with its own
  powers, "0,16,30", PA mode and Ã‚Â± ppm tolerance; blank = no verdict),
  judges each point against its row's tolerance, and exports CSV. Its plan
  and the zoom stages use the Sweep table's layout from the power page
  (numbered rows, settle in the heading); the stages show three rows and
  scroll past that. Each stage has its own Ã‚Â± ppm tolerance for its peak
  (default 30 ppm, as for a sweep row); on Automation a point passes only
  when its row's tolerance and every judged stage do, on Manual when every
  judged stage does. Stages measured shows each stage's error in ppm and
  verdict. The
  DUT is stopped after every point, and one failed point does not end the run.
- R&S FSV3004 signal and spectrum analyzer over GPIB (GPIB-to-USB adapter),
  beside the FSC3 on LAN. Same driver and SCPI; the address picks the link:
  "host:port" is the FSC3 socket, a VISA resource such as
  "GPIB0::20::INSTR" goes over VISA. Discovery lists R&S analyzers VISA can
  see ahead of the FSC3's LAN address, the Instruments panel and the
  Spectrum page name the connected model and link, and a Mode Sweep that
  opens the analyzer itself does so at that address. The FSV is set to
  ASCII trace data on connect and handed back to local on disconnect. Needs
  the adapter's GPIB driver (NI-488.2 or Keysight IO Libraries) on the PC.
- Mode Sweep: Paste table, beside Add range in the advanced ranges. Paste a
  configuration table copied from Excel (Target, PA mode, Power (Set),
  PA DC, HP Max, with or without the measured P/I/error/Status columns,
  which are ignored) and each row becomes a one-step range with its own PA
  mode, so the table reruns as written: PA off and PA on rows in one run.
  The sheet shows what was read and flags any bad row before it replaces
  the ranges. The range editor gained a PA mode choice ("Run's" follows
  the page's PA mode). Backend: optional `pa_mode` per `SweepBlock`; each
  result row records the PA mode it was sent with.
- Mode Sweep: Remeasure, beside Run sweep. After a run or an imported
  workbook, pick a span of measured power -- whole tabs, grouped exactly as
  the export's per-level sheets -- and rerun just those configurations,
  with the PA mode chosen for the rerun (On by default), e.g. what measured
  0-10 dBm with the PA off, again with it on. The Run sheet records the
  source, the tabs and the configuration count.
- Spectrum analyzer as the power source on every test that measures power:
  LoRa CW, Debug and Modulated, LTE CW and Modulated (manual and automation
  tabs), and Load Pull (LoRa and LTE). Each test's Measure section has a
  Power from switch and its own span, RBW, VBW and detector, saved with the
  page; the analyzer is centred on each step's frequency and handed back
  free-running. Only settings that changed since the last read are sent
  (about a second saved per reading); anything else that changes the
  analyzer -- the Spectrum page, a reconnect, a Mode Sweep, a failed read --
  makes the next read set it all again. Mode Sweep uses the same control.
  Backend: `source=spectrum` on `/instruments/measure`, and `power_source`
  / `spectrum` on the Load Pull run config.
- When the spectrum analyzer reads power, its reference level is set from
  the requested power: the level expected at its input (requested power
  less path loss) plus 5 dB, rounded up to a whole dB and kept within
  -80 to +30 dBm, with input attenuation on auto so it follows. Per read on
  the test pages and Load Pull, per step in Mode Sweep.
- The sidebar shows the app's version (v1.1.0) at the end of the credit
  line, read from package.json, so it follows each release. It links to that
  version's release notes on GitHub.
- Load Pull Smith chart: a Working area tab. Set min/max limits on Pout,
  Icc and efficiency, and the chart fills the loads that meet all of them,
  interpolated linearly between the measured points and coloured by
  efficiency. With all frequencies selected, a load counts only where it
  passes at every one, and its readings are the worst of them. It stars the
  best-efficiency load in the area and reads the interpolated values under
  the cursor.
- Load Pull Smith chart: an Electrical delay field (ps), in the working
  area's settings, moves the VNA's reading to the PA, Z_PA = 50Ã‚Â·(Z_VNA + j50Ã‚Â·tan ÃŽÂ¸)/(50 + jÃ‚Â·Z_VNAÃ‚Â·tan ÃŽÂ¸) with
  ÃŽÂ¸ = 2Ãâ‚¬Ã‚Â·fÃ‚Â·Ãâ€ž, each point at its own frequency. Points, list, statistics
  and working area all follow it; the results table keeps the measured
  values.
- The working area is drawn as a report figure: title, labelled Smith grid,
  efficiency in bands with a colour bar, Pout contours per frequency at the
  Pout limits (dotted min, dashed middle, solid max), the measured boundary,
  the starred optimum and legends. Copy chart copies the whole figure.
  Limits, frequencies and delay apply with an Apply key that shows a
  spinner while the area is worked out in a background worker; both tabs
  stay mounted, and returning to the area with nothing changed does not
  work it out again. While it works -- on Apply and on first load -- a
  frosted "Working out the areaÃ¢â‚¬Â¦" capsule takes the figure's title, which
  steps aside, while the figure softens behind it, and Apply carries a new activity indicator (in the UI kit);
  both show at once and stay at least 450 ms, so a quick result is still
  seen to have happened -- for every change the operator makes (Apply,
  Frequencies, Contours, Colour), cached answers included. The Frequencies
  switch applies at once; the limits and the delay wait for Apply.
- Working area: Contours and Colour choices (Pout, Icc or Efficiency) in
  the dialog's strip. The contours trace the chosen quantity at its limits,
  the region is coloured by the chosen one (worst case across frequencies),
  and the colour bar, legends and title follow.
- The Smith chart's Points tab is drawn like the working area: the labelled
  grid (shared by both), hairline paths, and efficiency in the same bands,
  with a banded scale under the chart.

### Changed
- Faster UI. On the Smith chart, hovering a point redraws only that dot, its
  row and the point card (it redrew the whole dialog), and the title bar,
  point card and pickers no longer redraw for changes that are not theirs.
  Working-area results are cached by content, so reopening the dialog or
  going back to recent inputs shows them at once; the worker keeps its last
  two grid sets. App-wide, the log is split so a log line re-renders only
  the log panel rather than every page, and saves itself once lines pause;
  and at start-up the page on screen mounts first, the rest one at a time
  when the browser is idle.
- Pages publish to the assistant through a registration-only context, and a
  chat status poll that finds nothing new changes nothing: each poll (every
  20 s, 2 s while cooling) and each page mounting used to re-render every
  page. Trombone, switch and VNA status is polled only while a page that
  shows it is on screen (the Load Pull pages also mid-run), not twice a
  second from hidden pages.
- The assistant is switched off until it is built out (one flag in
  ChatContext): no /chat/status polling and no page data gathered for it.
- The trombone's identity in the Instruments dialog no longer carries its
  position: it changed every refresh while the trombone moved, re-rendering
  every page every 5 s through a run.
- LTE channel fields (LTE CW and LTE Modulated, single channel and sweep rows)
  name the value that does not resolve and its bands instead of a bare "In
  more than one selected band": "707.5: in bands 12, 17, 28 +2 more", or
  "1880: band 2 or 25, not selected". Load Pull's channel line uses the same
  wording, now shared (`channelIssues` in lib/earfcn).

## [1.1.0] - 2026-11-03

### Added
- Load Pull: remeasure a point. Double-click a dot on the Smith chart (or its
  row in the point list) for a Remeasure dialog with the point's settings and
  saved reading. Remeasure takes it again at those settings (position,
  frequency or channel, power, attenuator) as a one-point backend run, so Stop,
  E-STOP and the attenuator prompt work as in a run; the new reading shows
  beside the saved one and replaces it only on Use new. Go to position moves
  the trombone there without measuring. `ModalShell` gains `keepToolbar`.
- Load Pull Smith chart: a Statistics card under the point card with the min,
  average and max of Pout, efficiency or current (one at a time, picked on
  the card), for everything shown and per attenuator setting. Each row has a
  min-to-max bar with a tick at the average, on one scale across the rows,
  in the setting's colour when the chart is coloured by Att. A min or max,
  hovered, names its point and lights its dot. It follows the dialog's
  filters and updates live; failed rows are left out.
- Load Pull: the attenuator prompt takes the setting you actually dial in.
  The value is a field (Enter confirms), with the sweep's next settings as
  chips under it and a line saying what the value does. A later setting of
  the sweep jumps to it, skipping the cycles between (counted as done, never
  measured); any other value runs this cycle only, its rows recording it, and
  the sweep carries on. Continue is refused after either, as where to resume
  is no longer known.
- Load Pull Smith chart: an Att filter beside Freq and Power, for a run that
  swept the attenuator. A checklist of the settings, with Show all and Hide
  all, so one setting ("4") or a few can be compared without the rest of the
  trajectories over them. All are shown by default, and a setting the run
  reaches after the filter was set is shown too.
- Load Pull Smith chart: Graph options (the sliders key in its title) turn
  the connecting lines and the grid off, set the dot size, and colour the
  points by attenuator setting instead of efficiency, with a legend to match
  in the dialog and in Copy chart. Kept between sessions; Reset restores them.
- Load Pull (LoRa and LTE): VNA span (Controls card) picks one of the plan's
  frequencies, or takes any typed one, and Apply (or Enter) puts the analyzer on the span and marker the run
  reads it on (Ã‚Â±0.5 %, 897.79-906.81 MHz for 902.3), so what a point
  measures can be seen on the VNA before running. It leaves the RF switch
  where it is.
- Network Analyzer: "To path loss" (Marker readings, S21 tab) writes the last
  S21 sweep's markers into the path loss table, one row per marker at its
  frequency with the loss as a positive dB (S21 Ã¢Ë†â€™20.5 dB Ã¢â€ â€™ 20.5). A table
  that already has points asks first, showing the table as it is beside what
  replaces it, a row per frequency marked changed, added or removed; the
  default loss is kept. The path loss table opens afterwards.
- Load Pull: Continue (Results header) resumes a run that was stopped or cut
  short by a crash, running only the points after the saved rows and
  appending to them. Rows are saved the moment each is taken during a run,
  and with the plan they belong to; Continue refuses if the settings that
  decide the points have changed. The first resumed point re-drives the
  trombone, re-reads the VNA, asks for the attenuator again and (LTE)
  restarts the modem. Works after Stop as well as after a crash.
- Load Pull refuses a plan whose rows would not fit in browser storage (4 M
  characters of Chrome's ~5 MB, less whatever else is saved, at 350 per row:
  ~11 400 points with nothing else stored), so no row is ever lost to
  Continue.
- LTE Load Pull Test (LTE Ã¢â€ â€™ Load Pull Test): the Load Pull run keyed with LTE
  CW instead of LoRa. Channels in the LTE pages' unit (EARFCN or MHz, within
  the selected bands), 0Ã¢â‚¬â€œ23 dBm, no PA mode. The modem is turned on at the
  start of the run (off, then on) and off once every cycle is done, or the
  run is stopped or fails; each point is a CW START, settle, read and ABORT. Same page as
  LoRa's with its own saved settings. The workbook's Run sheet names the
  radio, and LTE files are named `Ã¢â‚¬Â¦_lte-load-pull_Ã¢â‚¬Â¦`.
- `scripts/publish-release.ps1` creates the GitHub Release page from the
  changelog; `release.ps1 -Push` runs it, and `-Bundle` attaches the
  DUT-only zip.
- Mode Sweep: a "Measure CC" checkbox on the Last measured row card. Unchecked, the
  sweep reads power only: the DC analyzer is not preflighted, opened or read,
  and the Run sheet records "Current measured: No".
- Mode Sweep autosaves every run's workbook when it ends (done, stopped,
  failed or cut short by a backend shutdown) to `autosave/sweeps/`, and the
  page logs the path. A restart no longer loses the rows; open the file with
  Import.
- Mode Sweep: "Power from" picks the power sensor or the spectrum analyzer.
  With the analyzer, a Spectrum analyzer card sets span, RBW, VBW and
  detector; the run centres it on the sweep frequency, zeroes its reference
  offset (path loss is still applied in software), and reads the peak marker
  after one sweep per step. The Run sheet records the source and settings.

### Fixed
- Load Pull results: the Power cell is red only when the raw sensor reading is
  outside the sensor's range, Ã¢Ë†â€™25 to +15 dBm, and its tooltip gives the raw
  value. An amber band from +10 to +16 dBm flagged readings well inside the
  range (+14 at full power) and is gone.
- Load Pull Smith chart: the point list no longer opens blank until scrolled.
  A list scrolled before the dialog closed kept its old scroll offset while
  the reopened list started at the top, so it drew rows below the view.
- Load Pull: the trombone's soft limits are per page. Only the Load Pull page
  on screen sends its Zero and End as the motor's limits, none does during a
  run, and a run sets them from its own plan when it starts. Both pages are
  mounted together and each pushed its own, so after a backend restart the
  LoRa page's ends were left on the motor and an LTE run's last two positions
  failed in every cycle ("target 51822 outside soft limits").
- Results tables (Load Pull, Mode Sweep, the CW and Modulated automation
  panels) follow new rows only while scrolled to the bottom. Scrolling up to
  read an older row during a run stops the jump back down, and a "Ã¢â€ â€œ N new
  rows" pill floats over the table until you are back; it, scrolling to the
  bottom, or Clear resumes following (`useFollowBottom` and `FollowLatest`
  in the kit). Only a wheel, key, scrollbar drag or touch stops it, never the
  scroll position moving by itself.
- The Smith chart left open through a run no longer rebuilds every dot and
  list row on each new point: dots and rows are memoised and the list renders
  only the rows in view. At 890 live rows, ~10-115 ms per point (was 233 ms
  and growing) and half the DOM. Its swatch colours and the top progress
  bar's width are plain styles, not generated classes.
- A long Load Pull run no longer freezes the page and crashes the tab ("Aw,
  Snap!"). The results table rebuilt every row on every render (each point,
  the 500 ms ETA tick, the motor poll): ~1.9 s and ~100 MB per render at 5000
  rows. It is its own memoised component now and renders only the rows in
  view: ~95 ms per page render and 142 MB heap at 5000 rows (was 941 MB).
- Load Pull's Test setup and Smith chart dialogs dim the toolbar too, as any
  dialog does. Only during a run do they stop below it, so E-STOP and Stop
  stay reachable.
- A persisted setting changed on one page reaches every other mounted page
  that reads it: switching the LTE channel unit on the CW page left LTE
  Modulated reading its channels in the old unit until a reload.
- A scrolling page (Mode Sweep, Load Pull, Spectrum Analyzer) keeps its scrollbar's lane even
  when nothing overflows, so the cards no longer narrow by 10 px and shift
  the moment content is added (e.g. choosing Spectrum analyzer).
- Switching pages in the sidebar is immediate (~30-50 ms in the dev server,
  was 280-410 ms). Each mounted page is memoised, and the page trees'
  `active` prop is deferred: the new page, its title and the sidebar change
  at once, and the re-render that starts the page's polls follows.
- Mode Sweep: a lost DUT link ends the run as an error ("DUT not answering")
  after three failed commands in a row, instead of failing every remaining
  step in milliseconds and finishing as "done".
- Stopping the backend mid-sweep stops the sweep and keys the DUT down before
  the BLE link is released, and the run reports "backend shut down mid-run".

- Mode Sweep survives a BLE drop: a failed command waits (up to 45 s) for the
  manager's reconnect and resends that step on the new link. The run used to
  keep the old, dead device, so every step after a drop failed with "Not
  connected" even once the link was back. A step whose command fails on a
  link that still looks up (a timeout just before the drop is reported) is
  resent once after 1.5 s, on the new link if one appeared, so it is no
  longer skipped. Only a step that fails twice is recorded as an error.
- A late disconnect callback from a replaced BLE client no longer wipes the
  client that reconnected after it.
- A timed-out instrument call keeps the driver's own message ("no SCPI
  answer from 172.16.10.1:5555 Ã¢â‚¬Â¦") instead of a bare "timed out".
- Resizing the inspector tracks the pointer instead of trailing it: the
  column's open/close transition no longer runs during the drag, the width
  is painted once a frame without re-rendering the app, and it is saved once,
  on release. The edge no longer jumps by where the handle was grabbed.
- Stop on the LoRa CW, Modulated and Debug pages is disabled while no DUT is
  connected, as Send is; it stayed pressable with nothing to stop.

### Changed
- Load Pull Smith chart, layout and density: the point card is half its
  height (step and attenuator in a head line, efficiency and Pout large, the
  rest in a captioned 2 x 2 grid), and with no point hovered it is a centred
  "Hover a point" with the efficiency formula as a small key at its foot. The
  point list has fixed columns on one grid, figures right-aligned, so a
  three-digit step no longer runs into its position and a long Z is cut
  rather than pushing the row; its head no longer collapses. The Att filter
  opens a sheet of chips (All / None in its head, double-click for one)
  instead of a tall list. The Remeasure dialog gives the point's settings in
  one line and Saved / New in one grouped block, a changed figure marked.
- Instruments dialog: each row's Connect is the filled blue primary key (as
  Sweep S21), and Disconnect (each row, and Disconnect all) the soft red of
  the DUT's Disconnect key, instead of two outlined keys that differed by
  hue alone, so which instruments are connected reads at a glance.
- Load Pull (LoRa and LTE) runs in the backend (`backend/loadpull/runner.py`,
  `/test/load-pull/run|status|rows|att|cancel`) instead of in the page. A tab
  that crashes, reloads or closes no longer stops the run or leaves the DUT
  keyed; the page re-attaches on load and copies the rows in. The attenuator
  prompt is raised by the backend and answered from the page, and comes back
  after a reload. One Load Pull run at a time across both pages. Graceful
  backend shutdown stops a run and keys the DUT down first.
- Load Pull reads the VNA on a span of Ã‚Â±0.5 % around each frequency (995Ã¢â‚¬â€œ1005
  MHz for 1000 MHz), one sweep per frequency per position, instead of on
  whatever span the analyzer was left at, where a marker snapped to a sweep
  point up to MHz away. Each span change waits one settle before the read,
  so a position now costs one settle per frequency.
- LTE Load Pull names the channels the selected bands cannot resolve and the
  band each needs ("725, 747.9 (band 28) Ã‚Â· 1930 (band 1 or 65)"), and has an
  Edit bands key, instead of only counting them.
- No em dashes in toasts or tooltips (run-complete toast, import errors and
  notices, meter info results, field validation, the Measurement card's
  failure tooltip, the Mode Sweep chart). Empty-value dashes are unchanged.
- Load Pull: the trombone cards' controls fill the card instead of stopping
  at 232 px with empty card to their right.
- Load Pull (LoRa and LTE): the attenuator sweep is one Att values field
  taking the same specs as DUT power, whole dB within 0Ã¢â‚¬â€œ20: a range
  ("0-20", or "20-0" downwards), a stepped range ("0-20:2") or any list
  ("0-5, 8, 9, 20"), run in the order typed. It replaces an Att max that
  always went from 0 in 1 dB steps; a saved Att max carries over as "0-max".
- Frequency, channel and power specs on every page can mix ranges and single
  values in one list ("0-5, 8, 9, 20"); a range used to have to be the whole
  spec.
- Load Pull's Frequency/Channel and DUT power tooltips are four short examples
  (One, Range, Step, List) in the field's own unit instead of a sentence; the
  LTE Channel's follow the EARFCN/MHz setting.
- Mode Sweep's results table is a fixed 240 px, the same as Load Pull's
  (`RESULTS_H` in the UI kit), and the page scrolls when the cards above it
  do not fit, instead of squeezing the table.
- A disabled primary key ("Needs DUT") is the faded grey of any disabled key,
  not a blue wash that looked pressable, and no longer shows a tooltip.
- The inspector always opens on the Bench tab.
- Bench inspector: an instrument row opens the Instruments panel at that
  instrument (scrolled to, marked with an accent bar, its key or address
  focused); Manage opens the whole panel. Rows answer on the press and their
  chevron leans on hover; Manage is a tinted key rather than bare text.
  Opened from a row that is not connected, the panel re-scans that
  instrument and opens the list of what it found.
- Sidebar DC supply: while the DC analyzer is not connected, the greyed Off
  key is a Connect key in the same box. A failed connect marks the footer and
  opens the Instruments panel at the DC analyzer.
- The inspector's first tab is called Connection (was Bench).
- A DUT page with no DUT connected is no longer dimmed and click-blocked:
  fields, tabs, the Measurement card's Read and the results all work, and
  only Send, Run and their Stop wait, reading "Needs DUT". Drops the
  `ungated` escape hatch (`Section` prop, `data-ungated`) the dimming needed.
  The manual says so; its `dut-page-dimmed` screenshot needs re-capturing.
- Light is the default theme for a browser that has not picked one (was Mid).
- The toolbar title is one 20 px line, "LoRa CW", instead of the page name
  over a "LoRa" caption. Rig pages show the page name alone.
- Measurement card: the Measured (TX power) reading leads the strip on an
  accent-tinted cell with an accent bar and label (`primary` on `StatTile`).
- Readout tiles show an empty value instead of a "Ã¢â‚¬â€" when there is no
  reading; the caption already says why. Captions share one baseline across
  the strip.

## [1.0.0] - 2026-10-21

The first versioned release.

### Tests
- **LoRa:** CW (manual and automated sweep with tolerance verdicts),
  Modulated, Debug, Mode Sweep, and the Load Pull test with trombone sweep,
  RF switching and Smith chart.
- **LTE:** CW and Modulated, with EARFCN/MHz channel entry and band filters.
- **Components:** Trombone, RF switch, network analyzer, power meter, signal
  generator, DC analyzer and spectrum analyzer pages.

### Design (the Inspector redesign)
- macOS-style shell: full-height sidebar with foldable sections and the DC
  supply, a translucent window toolbar holding each page's title and keys,
  and a right inspector with Bench, Log and Assistant tabs.
- One blue accent; grey secondary keys; filled field wells; labelled E-Stop;
  Light, Mid and Dark themes.
- Results tables with units in brackets and PASS / FAIL counts that filter the
  rows.
- Instruments dialog as grouped panels, with Re-scan in the address field.
- Load Pull's trombone step as three cards, with a shared hold-to-jog pad
  that the Trombone page now has too.
- Settings: DUT scan time, "Select text on focus" (off by default), theme.
- Nothing changes size when its state changes.

### Docs
- DESIGN.md, the user manual and the testing guide describe this release.
  Manual screenshots still show the previous design.

[Unreleased]: https://github.com/YossiAbutbul/test-console/compare/v1.17.1...HEAD
[1.17.1]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.17.1
[1.17.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.17.0
[1.16.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.16.0
[1.15.1]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.15.1
[1.15.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.15.0
[1.14.2]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.14.2
[1.14.1]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.14.1
[1.14.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.14.0
[1.13.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.13.0
[1.12.1]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.12.1
[1.12.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.12.0
[1.11.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.11.0
[1.10.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.10.0
[1.9.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.9.0
[1.8.1]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.8.1
[1.8.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.8.0
[1.7.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.7.0
[1.6.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.6.0
[1.5.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.5.0
[1.4.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.4.0
[1.3.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.3.0
[1.2.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.2.0
[1.1.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.1.0
[1.0.0]: https://github.com/YossiAbutbul/test-console/releases/tag/v1.0.0
