# Test Console User Guide

Created by Yossi Abutbul · [github.com/YossiAbutbul/test-console](https://github.com/YossiAbutbul/test-console)

Press the buttons in the order of the red numbers.

> **The rig is live.** Keys that transmit, move or power act at once.
> **E-Stop** stops everything.

---

## 1. Getting started

### 1.1 Start the app

*Start menu › Test Console*

![The main screen](img/overview.png)

Open **Test Console** from the Start menu or the desktop. Without the
installer (1.2), double-click **Test Console.bat** in the Test Console folder.
The app opens in the browser by itself. Keep the black window open: closing it
closes the app.

1. ① **Menu.** Pick a test. LoRa, LTE, BLE, Runs & Reports, Components.
2. ② **Page keys.** E-Stop, Stop and the main key (Send, Run or Measure).
   It reads **Needs DUT** until a unit is connected.
3. ③ **Connection panel.** The DUT, the path loss and the instruments.
   The **Log** tab is beside it.
4. ④ **DC Supply.** Powers the DUT.
5. ⑤ **Settings.** DUT scan time, DC supply limit, updates, theme.
6. ⑥ **Test setup.** How to cable the bench for this page.

### 1.2 Install on a new PC

*TestConsole-Setup-‹version›.exe*

| File | For |
|---|---|
| **TestConsole-Setup-‹version›.exe** | A new rig PC. The app plus the FTDI (RF switch) and Arcus (trombone) drivers, and a check for Keysight IO Libraries. Not on the release page, because it carries the vendor drivers: ask whoever builds the releases. |
| **TestConsole-Update-‹version›.exe** | A rig PC that already has the drivers. On the release page. |
| **TestConsole-Rig-‹version›.zip** | A rig PC where nobody can run an installer (no admin rights). The full app without the drivers. Unzip and run TestConsole.exe. |
| **TestConsole-DUT-only-‹version›.zip** | A PC with no rig. Talks to the DUT over Bluetooth only; the instrument pages are greyed out. Unzip and run TestConsole.exe. |

1. Run **TestConsole-Setup** and allow it to make changes.
2. Leave the driver boxes ticked. *Keysight IO Libraries* is listed only when
   it is missing.
3. Read the **Next steps** page, then **Finish**.
4. Restart the PC if it asks.

> If Keysight IO Libraries is missing and not included, the last page offers
> to open the Keysight download page. Install it before the first run:
> without it the spectrum, network and DC analysers cannot connect.

### 1.3 After installing: the hardware

*Once per PC*

| Instrument | What to do |
|---|---|
| **N6705B DC analyser** | Plug its USB cable in first, then power-cycle the analyser. It is found only when it starts; plugging it in while on shows nothing. |
| **Trombone motor** | Unplug and replug its USB cable once. Device Manager shows **Arcus-USB** with no warning sign. |
| **FSC3 spectrum analyser** | Connect its LAN port straight to this PC. |
| **RF switch** | Shows as a COM port under *Ports* in Device Manager. |
| **DUT** | Needs Bluetooth on this PC. No driver. |

Then start the app (1.1) and press **Connect all** in *Manage* (2.1). A row
that fails says why.

> **Code 28** on the trombone in Device Manager means the Arcus driver is
> missing: run the Setup again with its box ticked.

### 1.4 Update the app

*Settings › App › Updates*

| It says | Meaning |
|---|---|
| **Version 1.17.0** | The version running. Press **Check**. |
| **1.17.0 is the latest** | Nothing to do. |
| **1.18.0 is available** | Press **Update**, then **Install**. |
| **1.18.0 available.** … with **View** | This copy cannot update itself, and it says why (for example, a folder it cannot write to). **View** opens the release page. |
| **Downloading…**, then **Installing…** | Wait. The app closes and opens again by itself. |
| **Pulled 1.18.0. Restart the backend** | A copy run from the source: close the black window and start the app again. |
| A message in amber, with **Retry** | No internet, GitHub did not answer, or a run is going. Fix it and press **Retry**. |

The app also checks once after it starts. If there is a newer version, an
**Update available** notice offers **Install**.

1. **Stop** any run. Update will not start while one is going.
2. Open **Settings** (the gear, ⑤ in 1.1) and press **Check** beside *Updates*.
3. Press **Update**, then **Install**.
4. Windows may ask to allow changes: allow it.
5. The app closes, installs and opens again in the browser.

> An unzipped copy (Rig or DUT-only) updates itself too, in the same folder.
> Version 1.15.0 or older needs one update by hand: download the new zip.

> Your path loss, saved steps, setups and reports stay. They are kept apart
> from the app, so an update does not touch them.

---

## 2. Daily setup

### 2.1 Connect the instruments

*Connection panel › Manage*

![Instruments](img/instruments.png)

1. In the Connection panel, press **Manage** beside *Instruments*.
2. ① **Connect** one instrument, or ② **Connect all** of them.
3. A green dot means connected.

If a row fails, it says why. Check the instrument is on and plugged in, press
the re-scan arrow (↻) in its address box, then **Connect** again.

> You can skip this: Send and Run connect whatever the test needs.

### 2.2 Power the DUT

*Menu › DC Supply*

![DC Supply](img/dc-supply.png)

1. ① Check the voltage (3.6 V by default).
2. ② Press **Connect**. The key changes to **Off**.
3. Press **Off**. It changes to **On** and the DUT is powered.

The voltage and On / Off shown are read back from the DC analyzer, also after
a test changes them. The highest voltage allowed is the **DC supply limit** in Settings (5 V by
default).

### 2.3 Connect the DUT

*Connection panel › Device under test*

![Connect the DUT](img/dut-connect.png)

1. ① Choose the **Device type**.
2. ② Press **Scan**. Units appear as they are found.
3. ③ Pick your unit from the list. Type part of its MAC to find it.
4. ④ Press **Connect**. The panel shows its name and **Connected**.

> Connect works only for a unit found in the current scan. After reloading the
> page, press Scan again.

### 2.4 Enter the path loss

*Connection panel › Path loss › table key*

![Path loss](img/path-loss.png)

Path loss is the loss between the DUT and the power sensor. It is added to
every reading, so you see the power **at the DUT**.

1. Press the table key at the end of the **Default** box.
2. ① Enter the **Default** loss.
3. ② **Add row** for every frequency you test, with its loss.
4. ③ **Save**.

A frequency not in the table uses the default and is marked
**uncalibrated**. To measure a loss, see 8.4.

---

## 3. Running a test

### 3.1 Manual tab: one setting

*LoRa › CW › Manual*

![LoRa CW, Manual](img/lora-cw-manual.png)

1. ① Fill in **Transmit**: frequency, power, PA mode.
2. ② In **Measure**, tick what to read and pick **Power from**.
3. ③ Press **Send**. The DUT transmits and the card fills in.
4. ④ **Read** measures again without sending.
5. ⑤ Press **Stop**. **The DUT transmits until you do.**
6. ⑥ **E-Stop** stops everything at once.

**Set supply voltage** (CW pages) sets the DC analyzer to 3.24, 3.6 or 3.96 V,
or a value you type, before sending. Unticked, the voltage is left as it is.

**Error** is green within ±1 dB, amber within ±2 dB, red beyond.

### 3.2 Automation tab: a list with PASS/FAIL

*LoRa › CW › Automation*

![LoRa CW, Automation](img/lora-cw-auto.png)

1. ① Fill in the **Sweep** rows. **+ Add** adds a row, the bin removes one.
   **Tolerance** is the ± window for PASS; blank means no verdict.
2. ② The gear holds **Settle** (400 ms minimum) and other run options. On the
   CW pages, **Measure** also has **Set supply voltage** (3.1).
3. ③ Press **Run** (see 3.3).
4. ④ **Graph** charts the results, ⑤ **Export** saves them, ⑥ **Add to
   report** adds them to a product report.

| You type | Means |
|---|---|
| `915` | one value |
| `900-930:5` | 900 to 930, steps of 5 |
| `902.3,915` | these values |

### 3.3 Starting a run and reading results

*Run › Measure power from*

![Measure power from](img/power-source.png)

1. Press **Run**. The **Measure power from** window opens.
2. ① Pick **Power sensor** or **Spectrum analyzer**. The tick shows the one
   in use.
3. ② **Edit analyzer settings** opens span, RBW, VBW and detector, for the
   spectrum analyzer. In a Test Sequence this reads **Edit per test**, to pick
   a source for each test.
4. ③ Press **Start Run**. Watch the table fill in; **Stop** ends the run early.

If a frequency has no path loss entry, you are asked first: **Run anyway** or
**Cancel**.

The **pass** and **fail** counts above the table filter it. **Status** says why
a point could not be measured.

> **Export after every run.** A new run clears the table. "Complete" means
> every point was measured, not that every point passed.

---

## 4. LoRa tests

### 4.1 CW

*LoRa › CW*

![LoRa CW](img/lora-cw-manual.png)

A carrier at one power: power and current against the target.

1. **Manual** tab: one setting, **Send**, read, **Stop** (see 3.1).
2. **Automation** tab: a list with PASS/FAIL (see 3.2).
3. **Run** asks **Measure power from** (see 3.3).

![Test setup: Main](img/setup-main.png)

### 4.2 Modulated

*LoRa › Modulated*

![LoRa Modulated](img/lora-modulated.png)

LoRa or FSK modulation.

1. ① Set **Frequency**, **Power**, **Modem** (LoRa or FSK), **Bandwidth** and
   **SF** (6 to 12).
2. ② In **Measure**, tick **Measure power** and **Measure CC**. With both off
   the page only transmits, with no instruments needed.
3. ③ Press **Send** and read the card.
4. ④ Press **Stop**.

For FSK use the **Automation** tab: its datarate column takes the bit rate.
It works like CW Automation (3.2).

![Test setup: Main](img/setup-main.png)

### 4.3 Occupied BW

*LoRa › Occupied BW*

![Occupied BW](img/lora-obw.png)

Occupied bandwidth, measured on the **spectrum analyzer** only.

1. ① Fill in the rows: **Freq**, **Power**, **Bandwidth**, **SF**.
2. ② In **Measure**, pick the **Limits**: FCC 15.247, ETSI EN 300 220-1,
   custom, or report only.
3. ③ Press **Run**, then **Start Run**.
4. ④ **Trace** draws each point as it is measured. Click a result row to see
   its trace with the occupied band shaded.

![Test setup: Main, spectrum analyzer](img/setup-main-spectrum.png)

### 4.4 Frequency Accuracy

*LoRa › Frequency Accuracy*

![Frequency Accuracy](img/freq-accuracy.png)

Carrier frequency error, measured on the **spectrum analyzer**.

1. ① Set **Frequency**, **Power**, **PA mode**.
2. ② The **Measure** stages narrow in on the peak. **Tolerance** is in ± ppm.
   **Defaults** restores the stages.
3. ③ Press **Measure**.
4. ④ Read **Measured**, **Frequency error** and **Error in ppm**.

The **Automation** tab runs a list of frequencies the same way.

![Test setup: Main, spectrum analyzer](img/setup-main-spectrum.png)

### 4.5 Voltage Sweep

*LoRa › Voltage Sweep*

![Voltage Sweep](img/voltage-sweep.png)

The CW sweep at the nominal supply and at nominal ± a swing
(3.24 / 3.6 / 3.96 V for 3.6 V ± 10 %). Needs the DC analyzer.

1. ① Fill in the rows as on CW Automation.
2. ② In **Supply**, set **Nominal** (V), **Swing** (± %) and
   **Supply settle** (ms).
3. ③ Press **Run**, then **Start Run**.

The supply goes back to nominal at the end, however the run ends.

![Test setup: Main](img/setup-main.png)

### 4.6 Mode Sweep

*LoRa › Mode Sweep*

![Mode Sweep](img/mode-sweep.png)

Tries every Power, PA duty cycle and HP max, and finds the setting with the
**lowest current for each power**. No PASS/FAIL.

1. ① Set the ranges (**From** / **To**). The header shows steps and time.
2. ② Set **Frequency**, **Settle** and **PA mode**.
3. ③ Press **Run**, then **Start Run**.
4. ④ **Graph** shows *Best settings*, one line per power.
5. ⑤ **Export**. Results are lost when the app restarts.

![Test setup: Main](img/setup-main.png)

### 4.7 Load Pull: setup

*LoRa › Load Pull Test*

![Load Pull setup](img/load-pull-setup.png)

> **This page moves the trombone and switches the RF path.** Keep hands clear.

1. ① The checks show what is still open. Click one to jump to it.
2. ② **Connections**: connect everything shown in amber.
3. ③ **Confirm path** after checking the cabling (**Test setup** in the top
   bar shows it). Needed every session.
4. ④ **Test point**: frequency, DUT power, PA mode, settle. Attenuator
   *Sweep* asks you to set each value by hand.
5. ⑤ **E-Stop** always works.

![Test setup: Load Pull](img/setup-load-pull.png)

### 4.8 Load Pull: trombone and run

*LoRa › Load Pull Test, lower half*

![Load Pull trombone](img/load-pull-trombone.png)

1. ① **Move trombone**: pick a **Speed**, hold **←** / **→** to jog. It stops
   when you let go.
2. ② **Controls**: **VNA** / **PCB** switch the RF path; **Go to Start / Stop**.
3. ③ **Set…** opens *Trombone range*. Jog to each end and press **Capture**
   for **Start** and **Stop**. Then set **Delta X** (mm between points).
4. ④ Press **Run**, then **Start Run**. It says what it still needs, for
   example **Needs Instruments**.
5. ⑤ **E-Stop** stops the motor first.

A run clears the results: export old ones first. **Smith chart** shows each
point coloured by efficiency.

### 4.9 Debug

*LoRa › Debug*

![Debug](img/lora-debug.png)

A carrier where you set **PA duty cycle** and **HP max** yourself (1 to 7 each).
No automation, nothing saved.

1. ① Fill in **Transmit**. **PA mode starts at Off** on this page.
2. ② Press **Send** and read the card.
3. ③ Press **Stop**.

![Test setup: Main](img/setup-main.png)

---

## 5. LTE tests

### 5.1 CW: manual

*LTE › CW › Manual*

![LTE CW, Manual](img/lte-cw-manual.png)

1. ① **Modem off / on.** Send starts the modem (about 10 s). Only this key
   turns it off.
2. ② **MHz / EARFCN** chooses how you enter the channel.
3. ③ **Bands**: tick only the bands this rig uses.
4. ④ Set **Frequency**, **Power** (0 to 23 dBm), **Duration** (s),
   **Offset** (usually 0).
5. ⑤ Press **Send**, read the card, then **Stop**. The modem stays on.

> **Turn the modem off when you finish**, and before moving to another LTE page.

![Test setup: Main](img/setup-main.png)

### 5.2 CW: automation

*LTE › CW › Automation*

![LTE CW, Automation](img/lte-cw-auto.png)

1. ① Fill in channel, power and tolerance rows, for example `1850-1910:0.5`.
2. ② Press **Run**, then **Start Run**. The modem restarts first (about 10 s).
3. ③ The modem is left on at the end. Turn it off when you are done.

A value in two ticked bands is marked red until one band is kept.

### 5.3 Modulated

*LTE › Modulated*

![LTE Modulated](img/lte-modulated.png)

1. ① Set the channel, **Power**, **Duration**, **Bandwidth** (1.4 to 20 MHz),
   **MCS** (0 to 28), and the **Number** and **Position of RB allocation**.
2. ② In **Measure**, tick what to read. With both off the page only transmits.
3. ③ Press **Send** and read the card.
4. ④ Press **Stop**.

Changing the bandwidth adjusts the RB allocation to fit. The Automation tab
works like LTE CW Automation.

![Test setup: Main](img/setup-main.png)

### 5.4 Occupied BW

*LTE › Occupied BW*

![LTE Occupied BW](img/lte-obw.png)

Occupied bandwidth of the LTE Modulated signal, on the **spectrum analyzer**.

1. ① Fill in the rows, as on the Automation tab of LTE Modulated. The page
   opens on the ATP's channels.
2. ② In **Measure**, set the limits: **OBW** is the 99 % bandwidth, **x dB**
   the width that many dB down. Blank means no limit. It opens with OBW at
   most 1200 kHz.
3. ③ Press **Run**, then **Start Run**. The modem restarts first (about 10 s).
4. ④ **Trace** draws each point as it is held. Click a result row to see its
   trace again.

The **Span** must be at least the LTE channel's bandwidth. Turn the **Modem**
off when you finish.

![Test setup: Main, spectrum analyzer](img/setup-main-spectrum.png)

### 5.5 Frequency Accuracy

*LTE › Frequency Accuracy*

![LTE Frequency Accuracy](img/lte-freq-accuracy.png)

The same as LoRa Frequency Accuracy (4.4), on the spectrum analyzer.

1. ① Set the channel and **Power** (up to 23 dBm).
2. ② Check the **Measure** stages and tolerance (± ppm).
3. ③ Press **Measure**.
4. ④ Turn the **Modem** off when you finish.

![Test setup: Main, spectrum analyzer](img/setup-main-spectrum.png)

### 5.6 Voltage Sweep

*LTE › Voltage Sweep*

![LTE Voltage Sweep](img/lte-voltage-sweep.png)

The LTE CW sweep at nominal supply ± a swing.

1. ① Fill in the channel, power and tolerance rows.
2. ② Set **Nominal**, **Swing** and **Supply settle**.
3. ③ Press **Run**, then **Start Run**.

![Test setup: Main](img/setup-main.png)

### 5.7 Load Pull Test

*LTE › Load Pull Test*

![LTE Load Pull](img/lte-load-pull.png)

The same steps as LoRa Load Pull (4.7 and 4.8), with an LTE channel.

1. ① **Test point**: channel, DUT power, settle, attenuator.
2. ② **MHz / EARFCN** chooses how you enter the channel. **Edit bands** picks
   the bands.
3. ③ Press **Run** once every check at the top is done.

![Test setup: Load Pull](img/setup-load-pull.png)

---

## 6. BLE tests

### 6.1 CW: manual

*BLE › CW › Manual*

![BLE CW, Manual](img/ble-cw-manual.png)

The page title shows the BLE link state, for example *Ready*.

1. ① **Channel / MHz** chooses how you enter the channel (0 to 39).
2. ② Set **Channel**, **Power** (param 6 to 31), **Duration**, **Offset**.
3. ③ Press **Send**. Read **TX power** and **Current**.
4. Wait. The DUT leaves the Bluetooth link while it transmits, so **Stop**
   does not work here: the tone ends after its **Duration** and the page
   connects again.

![Test setup: BLE](img/setup-ble.png)

### 6.2 CW: automation

*BLE › CW › Automation*

![BLE CW, Automation](img/ble-cw-auto.png)

1. ① Fill in the rows: **Channel** (`0-39:3` or `0,19,39`), **Power** param,
   and **Min** / **Max** in dBm. Blank means no verdict.
2. ② Press **Run**, then **Start Run**.

**Graph** shows power against the power param.

### 6.3 Modulated

*BLE › Modulated*

![BLE Modulated](img/ble-modulated.png)

Modulated test packets instead of a plain tone.

1. ① **Channel / MHz** chooses how you enter the channel.
2. ② Set **Channel**, **Power** (param 6 to 31), **Duration**, **Data length**,
   **Payload pattern** and **PHY type**. The last two are raw firmware
   values.
3. ③ In **Measure**, tick what to read and pick **Power from**.
4. ④ Press **Send** and read the card. The transmission ends by itself after
   its **Duration**.

The **Automation** tab works like BLE CW Automation (6.2).

![Test setup: BLE](img/setup-ble.png)

### 6.4 Occupied BW

*BLE › Occupied BW*

![BLE Occupied BW](img/ble-obw.png)

Occupied bandwidth of the BLE Modulated signal, on the **spectrum analyzer**.

1. ① Fill in **Channel** and **Power** param. The page opens on the ATP's
   channels (0, 22, 39). The gear holds the packet settings.
2. ② In **Measure**, set the limits: **OBW** is the 99 % bandwidth, **x dB**
   the width that many dB down. Blank means no limit. It opens with OBW at
   least 500 kHz.
3. ③ Press **Run**, then **Start Run**.
4. ④ **Trace** draws each point as it is held. Click a result row to see its
   trace again.

![Test setup: BLE, spectrum analyzer](img/setup-ble-spectrum.png)

### 6.5 Voltage Sweep

*BLE › Voltage Sweep*

![BLE Voltage Sweep](img/ble-voltage-sweep.png)

The BLE CW sweep at nominal supply ± a swing.

1. ① Fill in the channel, power and limit rows.
2. ② Set **Nominal**, **Swing** and **Supply settle**.
3. ③ Press **Run**, then **Start Run**.

![Test setup: BLE](img/setup-ble.png)

---

## 7. Test Sequence and reports

### 7.1 Build a sequence

*Runs & Reports › Test Sequence*

![Test Sequence](img/test-sequence.png)

Several tests in one run.

1. ① **Tests** is the library, grouped by LoRa, LTE and BLE.
2. ② Press **+** (or drag a test) to add it. A test can be added more than once.
3. Click a step to edit its settings, name and note. Steps can be switched
   off, reordered or removed.
4. ③ **Open steps** / ④ **Save steps** load and save a sequence (settings
   only).
5. ⑤ Press **Run sequence** and set the power source for each step.
6. ⑥ **Remove all** empties the list. **Clear** removes only the results.
   **Undo** brings either back.

### 7.2 Bench setups and running

*Test Sequence › Setups*

![Bench setups](img/sequence-setups.png)

Each bench setup (**Main**, **BLE**, **Load Pull**) has its own path loss.

1. Press **Setups** on the Sequence card.
2. Pick a setup tab. Use **App's table** or give it its **Own table**.
3. **Save**. Run is blocked while a setup in use has no path loss.

When the next step needs other cabling, the run pauses and says what to
change. Press **Cabled, continue run** when done. One **Stop** ends the whole
sequence and leaves the rig idle.

![Test setup: Sequence](img/setup-sequence.png)

### 7.3 Results and reruns

*Test Sequence › a step › Results*

![Results of a step](img/test-sequence-results.png)

During a run, the step being measured is highlighted, with its own progress
bar. Click a step to open it; its **Results** tab lists the points.

1. ① **Rerun** measures again: only the **failed points**, or the **whole
   test**.
2. ② The key beside a point's number measures just that point again.
3. ③ **Add to report** adds every test that ran (7.4).

Only the rows measured again change; the other rows and steps keep their
results. **Stop** during a rerun keeps the old readings. Right-click a step for
**Rerun this test** or, if it has not run, **Run only this test**.

If you changed the step's settings or connected another unit, only the whole
test can be rerun.

### 7.4 Add to report

*Add to report, on a test page or in Test Sequence*

![Add to report](img/add-to-report.png)

1. ① Pick the **Product**, or *New product…*.
2. Check **Operator** and **DUT MAC**.
3. ② Set the **Temperature** the run was measured at: −20, +25, +70 °C or a
   value you type. It is remembered for the next run.
4. ③ After a Test Sequence, each test has its own MAC and temperature. The
   fields above change all of them at once.
5. ④ Press **Add**.

A **Note** is optional and is exported with the run. If you use an ATP template
(7.6), the temperature decides which row a reading goes to.

### 7.5 Product Reports

*Runs & Reports › Product Reports*

![Product Reports](img/reports.png)

All runs of one product: a **Summary** tab and a tab per test.

1. ① Click the name to pick a report. The same menu has *New report*, *Remove
   results*, *Rename*, *Undo all edits*, *ATP template* and *Delete report*.
2. ② **Compare runs** puts the report's runs side by side, as in 7.8.
3. ③ **Average spectrum** shows the units' spectra together (7.7).
4. ④ **Export Excel** saves the whole report.
5. ⑤ Expands the sheet over the menu and the Connection panel. The top bar and
   **E-Stop** stay. Press it again to bring them back.

The sheet works like Excel: type, use formulas (`=`), sort, filter, copy and
undo. More columns and rows come as you scroll. More keys are under **⋮**. What you
type or colour is saved and exported; the top line then says **edited**.

> When runs are added to or removed from a test, its sheet is built again
> without your edits. **Undo all edits…** drops the edits on every sheet.

### 7.6 Reports in the lab's ATP workbook

*Product Reports › report menu › ATP template…*

![Report in the ATP template](img/reports-atp.png)

Optional. Upload the lab's ATP workbook once: every report is then shown and
exported in it, and its own formulas give Pass / Fail.

1. ① In the report's menu, choose **ATP template…** and press **Upload…** once.
   **Report details…** in the same menu fills in the HW, PCBA and FW versions.
2. ② **Placed** counts the readings that found a cell. Amber means some did
   not: click it to see why.
3. Click a result on the *Overview* to open its measurements.
4. ③ **Export ATP** saves the filled workbook.

You can type in the cells. A reading measured later replaces what you typed.
You can also type in the empty columns and rows after the template's own, but
not insert, delete or merge any: change those in the template and upload it
again. Spurious emissions are typed by hand.

> A number typed over a reading is not marked as typed in the exported file.

### 7.7 Average spectrum

*Product Reports › Average spectrum*

![Average spectrum](img/reports-spectrum.png)

Every unit's trace at one point, with their average.

1. ① Pick the **Point**: test, frequency, power and temperature.
2. ② Show the average with the units, or the average only.
3. Read each unit's **Peak** and **Verdict** in the table.

The same graphs are on the report's **Spectrum graphs** tab and in its Excel
export. Only points measured with the **spectrum analyzer** have a spectrum
(see 3.3), and only runs measured with version 1.16.0 or later. Tests with over
150 points have graphs here only.

### 7.8 Compare Units

*Runs & Reports › Compare Units*

![Compare Units](img/compare.png)

Runs of the same tests on several units, side by side. The list is kept
separate from the reports.

**To add a run:** after a run, press **Add to comparison** on the test page,
next to **Add to report**.

1. ① **Report** adds runs from a product report. Tick the ones you want.
2. ② **File** loads earlier results: a report's Excel export, a test's
   CSV, or any results sheet.
3. ③ **Overview** gives each unit's average, min and max, then all units
   together. Click a test to compare it below.
4. ④ The graph shows the units' **Values**, or their **Difference** from
   the average, the median or one unit (**Against**).
5. ⑤ **Export CSV** saves the point table.
6. ⑥ **Export Excel** saves the overview and one sheet per test, with a
   chart.

A test needs at least two runs to be compared. **×** takes a run out.
**Clear** empties the list, and **Undo clear** brings it back.

---

## 8. Instrument pages

### 8.1 Trombone

*Components › Trombone*

![Trombone](img/trombone.png)

1. ① **Connect**.
2. ② **Move to**: type a target in mm and press **Move**.
3. ③ **Step**: hold the jog pad, or use **−8 mm / +8 mm** and
   **Go min / Go max**.
4. ④ **Stop** halts the motor.

> The trombone moves as soon as you press. Keep hands clear.

### 8.2 Switch

*Components › Switch*

![Switch](img/switch.png)

1. ① **Connect**.
2. ② **Go VNA** or ③ **Go PCB** switches the RF path.
3. ④ **Manual angle** moves to an angle. **Store as VNA / PCB** saves it as
   that preset (it asks first).

### 8.3 Network Analyzer

*Components › Network Analyzer*

![Network Analyzer](img/network-analyzer.png)

1. ① **Connect**.
2. ② **Sweep range**: Start and Stop in MHz, then **Apply**.
3. ③ **Markers**: up to 9, in MHz, then **Apply**.
4. ④ **Sweep S11** reads the markers.
5. ⑤ **To path loss** copies the result into the path loss table.

### 8.4 Signal Generator: measuring path loss

*Components › Signal Generator*

![Signal Generator](img/signal-generator.png)

Generator on the cable input, power sensor on its output.

1. ① **Config**: enter the address. ② **Connect**.
2. ③ Set **Frequency** and **Level**, then **Apply**.
3. ④ Press **RF on**.
4. Read the power on the **Power Meter** page (8.5).
5. **Path loss = level set − level read.** Enter it in the table (2.4).
6. Press **RF off**. Disconnecting does not turn it off.

### 8.5 Power Meter

*Components › Power Meter*

![Power Meter](img/power-meter.png)

1. ① **Connect**.
2. ② **Read** tab: one reading each time you press ④ **Read**.
3. ③ **Continuous** tab: reads again and again, with min, max and mean.

The **Result** includes the path loss correction; **At sensor** is the raw
reading.

### 8.6 DC Analyzer

*Components › DC Analyzer*

![DC Analyzer](img/dc-analyzer.png)

1. ① **Connect**.
2. ② **Output**: set **Voltage** and **Current limit**, then **Apply**.
3. ③ **Output off / on** powers the DUT.

Voltage, current and power show live under **Readings**.

### 8.7 Spectrum Analyzer

*Components › Spectrum Analyzer*

![Spectrum Analyzer](img/spectrum.png)

1. ① **Connect**.
2. ② Set **Frequency** (Center/Span or Start/Stop), then Amplitude, Trace and
   bandwidth if needed.
3. ③ **Sweep once** or ④ **Go live** shows the trace.
4. ⑤ **Peak search** puts a marker on the peak.

Marker readings are listed under the trace.

---

## 9. Problems and end of day

### 9.1 When something goes wrong

| What you see | What to do |
|---|---|
| Send / Run says **Needs DUT** | Connect the DUT (2.3). |
| **Connect** is greyed out for the DUT | Press **Scan** again and check the Device type. |
| An instrument won't connect | Read its row in **Manage**. Check power and cable, press ↻. |
| A reading says **uncalibrated** | Add that frequency to the path loss table (2.4). |
| A low-power point reads too high | Raise **Settle** (gear on the Sweep card). |
| The main key says **Rig busy** | Another run is going, maybe on another page. Wait or stop it. |
| A reading is missing from the ATP report | Click **placed** on the report page: it says why (7.6). |
| LTE: *modem on rejected* | Turn the **Modem** off, then on. |
| Load Pull: Run is greyed out | Its label says what is missing; check the row at the top. |
| The DUT stops answering | Disconnect, power-cycle the DUT, connect, run again. |

If a problem repeats, open the **Log** tab beside *Connection*, download it,
and send it with a short note of what you were doing.

**End of day**

1. **Stop** anything transmitting.
2. LTE: turn the **Modem** off.
3. Signal Generator: **RF off**.
4. DC Supply: press **On** to turn it off.
5. **Export** or **Add to report** anything not saved.
6. Disconnect the DUT and close the black app window.
