# 3. Using the console

[← 2. Hardware](02-hardware-and-connections.md) · [Contents](README.md) · Next: [4. LoRa tests →](04-lora-tests.md)

- [3.1 Screen layout](#31-screen-layout)
- [3.2 Connecting the DUT](#32-connecting-the-dut)
- [3.3 Instruments panel](#33-instruments-panel)
- [3.4 Path loss](#34-path-loss)
- [3.5 Settings](#35-settings)
- [3.6 The measurement card](#36-the-measurement-card)
- [3.7 Preflight: instruments before a test](#37-preflight-instruments-before-a-test)
- [3.8 Log and notifications](#38-log-and-notifications)
- [3.9 Assistant](#39-assistant)
- [3.10 Keyboard shortcuts](#310-keyboard-shortcuts)
- [3.11 DUT-only builds](#311-dut-only-builds)
- [3.12 On air and E-Stop](#312-on-air-and-e-stop)
- [3.13 Results tables: undo, replacing, expanding rows](#313-results-tables-undo-replacing-expanding-rows)
- [3.14 Test Sequence](#314-test-sequence)

---

## 3.1 Screen layout

![The console](img/shell-overview.png)

| Area | What it holds |
|---|---|
| **Sidebar** (left, full height) | The logo, **Test Console** and the **Settings** gear at the top; then the page list; then the **DC Supply** in its footer. 240 px wide, 224 px on a window under 1200 px. |
| **Toolbar** (across the top of the page) | The page's title, with its section (e.g. `LoRa`, `Components`) under it; the **On air** and **Running** indicators while something is live (see [3.12](#312-on-air-and-e-stop)); **E-Stop**, on every page; the page's keys on the right (**Stop**, **Send** or **Run**, the LTE **Modem** key); and, at the far right, the toggle that shows or hides the Connection panel. |
| **Page** | The page's sections, under the toolbar. |
| **Inspector** (right), also called the **Connection panel** | Three tabs: **Connection**, **Log**, and **Assistant** when it is enabled. Drag its left edge to resize it (280–720 px). |

![Sidebar with every folder open](img/sidebar-expanded.png)

**The page list** is in five sections:

- **LoRa:** CW, Modulated, Occupied BW, Debug, Frequency Accuracy, Mode
  Sweep, Load Pull Test.
- **LTE:** CW, Modulated, Frequency Accuracy, Load Pull Test.
- **BLE:** CW.
- **Runs & Reports:** Test Sequence, Product Reports.
- **Components:** Trombone, Switch, Network Analyzer, Power Meter, Signal
  Generator, DC Analyzer, Spectrum Analyzer.

Every section starts open. Click a section's name to fold it or open it
again. CW and Modulated use the same icons under LoRa and LTE. When a run
ends while you are on another page, its page in the sidebar gets a badge:
red for a FAIL or a failure, amber for errors or a stop, green for a clean
finish.

**Pages stay loaded.** The page on screen loads first and the others load in
the background, one at a time, once at startup; after that, switching pages
only hides and shows them. So form values and results survive navigation.
Product Reports and Spectrum Analyzer fetch their code the first time they
load, so they may take a moment longer the first time you open one.

**Runs belong to the backend.** Every automation run (the sweep pages,
Occupied BW, Frequency Accuracy, Mode Sweep, Load Pull and Test Sequence)
runs in the backend. Closing or reloading the browser tab does not stop it:
open the page again and it picks the run back up, rows and any re-cable
prompt included. Only one run can use the rig at a time. While one runs,
the **Run** key on every other page reads **Rig busy**, and **Send** is
greyed (hover it to see which run holds the rig).

**DUT pages can be set up before a unit is connected.** On the TX pages
(LoRa, LTE and BLE) everything stays usable without a DUT: fill in the
fields, switch tabs, read the instruments with **Read**, and import, export,
graph or clear results. Only the keys that send to the DUT wait for it:
**Send** and **Run** read **Needs DUT** and stay greyed, with **Stop** beside
them, until the DUT is connected **and** its command channel is ready.
**Connect DUT** in the toolbar opens the Connection panel to connect it.

The Components pages and Load Pull do not need a DUT.

![A DUT page with no unit connected](img/dut-page-dimmed.png)

**On a narrow window** (under 1200 px), the sidebar and inspector fold away
and float over the page when opened. Click the logo at the top left to show
the sidebar, and the inspector toggle at the top right to show the
inspector. Press **Esc** or click outside either to close it again. While the
inspector is closed, a page waiting for the DUT shows a **Connect DUT** key in
the toolbar, which opens the Connection tab.

### The Connection panel

The inspector's **Connection** tab is the same on every page:

| Group | Holds |
|---|---|
| **Device under test** | The DUT's name and state (**Not connected**, **Scanning…**, **Linking…**, **Connected**), then the connection controls (see [3.2](#32-connecting-the-dut)). |
| **Path loss, DUT to sensor** | The **Default** path loss, with the per-frequency table behind the button at its right-hand end, then each calibrated frequency with its dB, or **None** (see [3.4](#34-path-loss)). |
| **Instruments · N of M** | One row per instrument, with a status dot and **Connected**, **Connecting…**, **Error** or **Not connected**. **Manage**, or a click on any row, opens the Instruments panel (see [3.3](#33-instruments-panel)). |

### DC Supply

The sidebar footer holds a quick **Off / On** key for the same output the
**DC Analyzer** page controls (see
[6.7](06-component-pages.md#67-dc-analyzer)), with the voltage beside it. Use
that page to set the current limit and watch the current.

- The key turns the N6705B output on or off. The voltage box takes 0–5 V
  (default **3.6**); a change applies on **Enter** or when you leave the box.
- **5 V is the limit here,** to protect the DUT (the units on this bench run
  from a 3.6 V cell) and to catch a mistyped `36`. A higher value is refused:
  the box goes back to the voltage you had, and the reason appears beside
  **DC Supply**. The analyzer itself allows up to 60 V; set a higher voltage,
  for another load, on the DC Analyzer page.
- The key works only when the DC analyzer is connected. Otherwise it is
  greyed out, and its tooltip reads "Connect the DC analyzer first". If a
  command fails, a red mark appears beside **DC Supply** and the tooltip
  gives the reason.
- **It always shows Off when the app loads,** and nothing is sent until you
  press it. Connecting the analyzer never powers the DUT.

## 3.2 Connecting the DUT

The DUT is connected from the **Device under test** group on the inspector's
**Connection** tab.

| Field | Meaning |
|---|---|
| **Device type** | Name filter: **All**, **CAT-M 2**, **Sonata 2 IL** (default), **Interpreter G2**. Saved. |
| **MAC Address** | The device picker, with placeholder *"Pick from scan or type MAC"*. |
| **(i)** | **Meter information** (connected only). |
| **Scan / Stop** | Starts a BLE scan, or ends it early. |
| **Connect / Disconnect** | Connects to the chosen device, or disconnects. |

The scan length is set in **Settings → DUT scan time** (see
[3.5](#35-settings)).

**Procedure**

1. Choose the **Device type**.
2. Press **Scan**. Devices appear as they are heard, strongest signal first,
   and the list opens by itself. The log shows `Scan started (5s)`.
3. Pick the unit. You can type to filter the list:
   - by MAC, **with or without colons** (`7054` finds `70:54:…`);
   - by advertised name;
   - by nickname.
4. Press **Connect**. The **Device under test** group shows the device name,
   a green dot and **Connected**, and the TX pages become usable.
5. When finished, press **Disconnect**. A deliberate disconnect is never
   auto-reconnected.

> **Connect is enabled only for a MAC that appeared in the current scan.**
> After a page reload, scan again first. Typing a MAC is not enough. If the
> backend is still connected when you reload, the field refills by itself.

**Next to the MAC field:**

- **Copy** copies the MAC *without* colons.
- **Edit nickname** (pencil) names a unit, e.g. "Lab unit #3".
  - The nickname appears as a coloured tag, and nicknamed units sort to the
    top of the picker.
  - The tag's colour is derived from the MAC, so it stays the same for that
    unit.
  - Nicknames are stored per browser.
- **Clear** empties the field.

### Meter information

**(i)** opens **Meter Information**. The unit is read fresh each time the
dialog opens.

| Row | Editable? |
|---|---|
| Connected To, Device ID, FW Version, MAC Address | no |
| **App Mode**, **Primary Channel**, **Secondary Channel** | yes |

**Update** is enabled only when you have changed something. It sends, in
order:

1. the channels (if you changed them);
2. the app mode (if you changed it);
3. save-and-reset (only if the channels changed and the unit accepted them).

The unit reboots after either change, so the BLE link drops and the dialog
closes. **Reconnect and re-read to confirm the change stuck.** The outcome
appears as a toast, for example "Channels set to X + Y" or "The unit refused
the channel change (status N)".

## 3.3 Instruments panel

Open it with **Manage** in the **Instruments** group of the inspector's
**Connection** tab, or by clicking any instrument row there.

![Instruments panel](img/instruments-modal.png)

| Section | Instrument | What to enter |
|---|---|---|
| RF measurement | Power sensor | Serial number (blank = first sensor found) |
| RF measurement | Spectrum analyzer (R&S FSC3) | `host:port` over LAN, default `172.16.10.1:5555` |
| RF measurement | Network analyzer (E5061B) | VISA resource |
| DC supply | DC analyzer (N6705B) | VISA resource and **Ch** (1–4, default 3) |
| Signal source | Signal generator (R&S SML03) | COM port. The placeholder wrongly shows a VISA example; use the Signal Generator page to choose the baud rate. |
| Switching | RF switch (Servo (Arduino)) | The USB-serial COM port, e.g. `COM4` |
| Motion | RF trombone motor (Arcus DMX-J-SA) | Device (e.g. `jsa00`) |
| Coming soon | Configurable attenuator (50PA-847) | Disabled (*Not wired yet*) |

**Each row** has a status dot, the instrument's name, and a one-line status
under it: the state (**Connected**, **Connecting…**, **Error** or **Not
connected**), then the model, and once connected the serial and firmware,
e.g. *Connected · N6705B · serial · firmware*. Hover that line for the full
identity string. When the test that opened the panel needs an instrument
that is not connected, the line adds **· Required** in amber and the row is
tinted amber, and a warning above the list names the missing instruments.

**How it works**

- **Opening the panel runs discovery** for every instrument that is not
  connected. Empty address fields are filled with the best match:
  - an IDN containing `N6705`, `E5061` or `FSW` for the VISA instruments;
  - otherwise the first result.

  Results that clearly belong to another model are hidden. Discovery gives up
  after 20 s, silently.
- **Re-scan** (↻), at the right-hand end of the address field, discovers
  that row again. Every entry in the dropdown shows its IDN, or *no IDN
  response*. It is hidden while the row is connected.
- **Connect** (one key per row, **Disconnect** once connected) needs a
  non-empty address and waits up to 15 s. The status dot is green when
  connected, red on error, grey when disconnected, with a spinner while
  connecting.
- **Connect all (N)** in the footer connects every row that has an address,
  one at a time. Once anything is connected the same key reads
  **Disconnect all (N)**.
- **Connecting the RF switch here also moves it to VNA.** Connecting it from
  the Switch page does not.

**If a connection fails,** the row shows a title, a fix, and a **details**
link to the raw driver text:

| Title | Fix |
|---|---|
| No response | Check power and cable, then retry. |
| Not found at that address | Re-scan and pick it again. |
| Already in use | Another program or session holds it. Close it, or disconnect and retry. |
| Driver not installed | Install the vendor library and restart the backend. |
| Backend unreachable | Restart the backend. |
| Rejected by the instrument | Check the address and channel. |

**Connections live in the backend,** so they survive a page reload and are
shared between browser tabs. The status is polled every 5 s. **Addresses are
not saved**; opening the panel rediscovers them.

## 3.4 Path loss

Path loss is the total loss between the DUT and the power sensor. The app
**adds** it to every reading:

```
DUT power = sensor reading + path loss
```

- The **Default** field under **Path loss, DUT to sensor** on the Connection
  tab is the **default**.
- The button at the right-hand end of that field, set off by a divider,
  opens the **per-frequency table**. It is blue once the table has entries.
  The calibrated frequencies are listed under the field, each with its dB.

![Path loss table](img/path-loss-table.png)

**Rules**

- **Exact frequencies only.** A table entry applies only within ±0.001 MHz
  of its frequency, and there is **no interpolation**. Real cable loss is not
  linear, and guessing between points would hide a gap in the calibration.
- **Everything else uses the default** and is flagged **uncalibrated**:
  - in amber on the measurement card;
  - on the **Path loss** check at the top of Load Pull;
  - in a warning at the end of an automation run that lists the uncalibrated
    frequencies.
- **Editing the table:** two rows cannot share a frequency. Every filled-in
  row needs a positive frequency and a numeric loss; blank rows are ignored.
- **Scope:** the default and the table are saved per browser and apply to
  every page.
- **Load Pull and automation runs** look the loss up for each point.
  **Mode Sweep** uses one value, at its single frequency.

> **Calibrating a frequency.** Measure the path loss with a known source
> (see [2.4 D](02-hardware-and-connections.md#d-power-meter-and-signal-generator-bench-checks))
> or a network analyzer. Then add the frequency and loss to the table.

## 3.5 Settings

The gear beside **Test Console** at the top of the sidebar opens
**Settings**.

![Settings](img/settings.png)

### DUT scan time

How long a DUT scan listens: 1–30 s, default 5. It is not saved, and it
cannot be changed while a scan is running or a DUT is connected.

### Select text on focus

Off by default. When it is on, clicking into a field selects its whole value,
so typing replaces it. When it is off, the click places the cursor, so you
can change one digit. It applies at once to every field and is saved.

### Theme

- **Dark**, **Mid** (the default), **Light**, or **Match system**.
- Match system follows the operating system's setting, and only ever gives
  Light or Dark, never Mid.

## 3.6 The measurement card

This card appears on the manual TX pages (CW, Modulated, Debug, and their
LTE equivalents).

![Measurement card on LoRa CW](img/lora-cw-manual.png)

| Tile | Shows |
|---|---|
| **Target** | The requested power, in dBm |
| **Measured** | Sensor reading + path loss, in dBm, with mW underneath. Or *sensor off*, *not read yet*, *read failed*. |
| **Error** | Measured − Target. Green within ±1 dB, amber within ±2 dB, red beyond. After you change the power it shows *vs X dBm · read again*, because the error is always against the target that was in force **when the reading was taken**. |
| **Current** | mA, with the voltage underneath, or *DC off* |

**When readings happen**

- **After a Send:** the card reads by itself after a successful **Send**,
  400 ms later, provided an instrument it needs is connected.
- **Read** measures again. If nothing is connected, it connects the
  instruments first.

**Header labels**

- `incl. +X dB path loss`, with ` · uncalibrated` in amber when the default
  was used.
- How long the read took, in ms.

**Last frame**

Below the card, the collapsible **Last frame** section shows the raw request
and reply of the last command:

- `tx:` and `rx:` as hex;
- the reply's opcode and payload;
- `ok` and the status byte.

It is useful when the DUT refuses a command.

## 3.7 Preflight: instruments before a test

Pressing **Send** or **Run** first checks that the test's instruments are
connected. If they are, the test starts straight away. If not, the
**Connecting instruments** dialog connects each missing one in turn, with
15 s each and a countdown.

If any instrument still fails, the dialog becomes **Instruments not
connected** and offers:

| Button | Effect |
|---|---|
| **Open Instruments** | Cancels the test and opens the Instruments panel |
| **Cancel** | Cancels the test; the log shows "cancelled — instruments not ready" |
| **Run anyway** / **Send anyway** | Runs without them. Their columns stay blank. |

Pressing Send or Run again while the dialog is open does nothing.

## 3.8 Log and notifications

### Log

The log is the **Log** tab of the inspector.

- **Format:** each line reads `[HH:MM:SS] [Source] message`, newest at the
  top. Errors are red and warnings amber.
- **Sources:** DUT, Power Sensor, DC Analyzer, Spectrum, Motor, Sweep,
  System, Automation, LoadPull, Switch, Servo, VNA, Signal Gen.
- **Download** saves `log-<timestamp>.txt`, oldest line first, in the form
  `[HH:MM:SS] LEVEL [Source] message`.
- **Clear** empties the log.
- **Retention:** the last 500 lines are kept. They survive a reload and are
  lost when the tab closes.
- **Filters:** there are none.

### Toasts

- Toasts appear in the bottom-right corner.
- **Success** and **info** toasts clear themselves after 6 s, with a
  countdown bar.
- **Warnings** and **errors** stay until you close them.
- Some are standing notices that stay while a condition lasts, such as
  **Viewing a file** while Mode Sweep or Load Pull shows an imported file.

### Completion dialog

Automation runs, Mode Sweep, Load Pull and Test Sequence announce the end of
a run with a centred dialog. When the test judges its points, the title leads
with the verdict:

| Outcome | Dialog |
|---|---|
| Points failed their limits | **<Test>: F of N FAIL**, with the PASS / FAIL tally and the time taken |
| Every judged point passed | **<Test>: all N PASS** |
| Some points could not be measured | **<Test> finished with errors**: "E of N points could not be measured." |
| No tolerance set | **<Test> complete**: "N points measured, no tolerance set, so no verdict." |
| You stopped it | **<Test> stopped**: "Stopped after X of N points" |
| It failed | **<Test> failed**, with the reason |

If the backend stops answering (restarted or crashed), a standing notice says
so, and a run it lost is reported as failed rather than left showing
"running".

Single commands on the TX pages (Send/Stop) only write to the log.

## 3.9 Assistant

The **Assistant** is an optional chat, the third tab of the inspector. It reads the results on
the page, or a workbook you attach, and answers questions such as *"where
does the power flatten out?"* or *"which points look wrong?"*. It runs on
Google Gemini's free tier. **Nothing is sent until you ask a question.**

### Turning it on

1. Get a key at <https://aistudio.google.com/apikey>. Keep the project on the
   **free tier**; do not enable billing.
2. Store the key in **one** of these places (the environment variable wins if
   both are set):

   ```powershell
   setx GEMINI_API_KEY "paste-the-key-here"
   ```

   or a one-line `.gemini_key` file in the repo root, which is git-ignored.
   **Never put the key in a source file or a commit.**
3. Set `CHAT_ENABLED=1` and restart the backend. The **Assistant** tab
   appears within a minute; no reload is needed.

### Using it

| Part | What it does |
|---|---|
| **Quota line** | Shows `left/limit today · left/limit this min`, plus a token bar. It turns amber when running low. While limited it reads *Google rate-limited, retry in N s* or *Local limit reached…*. |
| **Page chip** | Which pages' results go with the question. By default it follows the page on screen (*This page (CW)*). Click it to tick other pages or none. |
| **Paper clip** | Attaches `.xlsx`, `.xlsm`, `.csv` or `.tsv`. Click an attachment's chip to include or exclude it. |
| **Input** | **Enter** sends, **Shift+Enter** starts a new line |
| **Bin** | Clears the conversation |

**What travels with a question**

- The chips show exactly what is sent with the next question.
- Tables are compacted before sending: constant columns are stated once, and
  each numeric column gets a min/max/mean line.
- A long run is sampled evenly.
- An attached workbook is digested once, on the backend.

The conversation survives a reload but is lost when the tab closes. Limits
are shared by everyone using the console (defaults: 4 a minute, 18 a day).
See [1.7](01-installation-and-configuration.md#17-environment-variables).

## 3.10 Keyboard shortcuts

| Keys | Where | Action |
|---|---|---|
| **Shift+Esc** | anywhere, including inside a text field | **E-Stop**: halts the motor, ends every run, takes RF off (see [3.12](#312-on-air-and-e-stop)) |
| **Esc** | a dialog, or the floating sidebar or inspector | Close it (the preflight dialog cannot be closed while it is connecting) |
| **Enter** | Nickname dialog, DC voltage box | Save / apply |
| **←** / **→** held | Jog pad on Load Pull or the Trombone page (once focused) | Jog the trombone while held |
| **Esc** or **Space** | during a jog | Stop the jog |
| **↑** / **↓** | a step's drag handle on Test Sequence | Move the step up or down within its protocol |

There is no page search; use the sidebar.

## 3.11 DUT-only builds

When the instrument packages are missing (the desktop build, or
`INSTRUMENTS_ENABLED=0`), the app knows from `/capabilities`:

- The rig pages are **greyed out** in the sidebar, with the reason as a
  tooltip. The rig pages are Occupied BW, Mode Sweep, Load Pull (LoRa and
  LTE), Trombone, Switch, Network Analyzer, Power Meter, Signal Generator, DC
  Analyzer and Spectrum Analyzer.
- The **Instruments** group on the Connection tab shows the same reason instead
  of the instrument list.
- Opening a rig page (for example, one left open last time) shows *"<Page> needs an instrument"*.
- The DUT pages keep working. When they would measure, preflight offers
  **Send anyway / Run anyway**.

## 3.12 On air and E-Stop

### The On air indicator

After any manual **Send** that keys the DUT (LoRa, LTE or BLE), an amber
**On air** pill appears in the toolbar, on **every** page, with what is on
air and its setting, e.g. *LoRa CW · 902.3 MHz · 14 dBm*. It stays until a
Stop is answered, so a carrier left up is never out of sight when you move to
another page.

| Pill | Means |
|---|---|
| **On air** with **Stop** | The DUT accepted the command. **Stop** sends the same stop as the page's own Stop key. |
| **On air** with **Modem off** | An LTE test, which the modem keeps up. **Modem off** powers the modem down. |
| **On air** with no key | A BLE tone. It runs its full length and cannot be cut short. |
| **Maybe on air** | The command got no answer, so the DUT may or may not be transmitting. Stop it to be sure. |

- **It is a belief, not a reading.** The DUT cannot be asked whether it is
  transmitting, so the pill follows the commands sent and their answers. A
  timed test clears it by itself when its time is up.
- **Runs do not use it.** A run keys the DUT down itself between points and
  when it ends. While a run is going on another page, the same place shows
  **Running** with its progress; click it to go to that page.
- On a narrow window only the pill's word shows; hover it for the detail.

### E-Stop

The red-tinted **E-Stop** key is in the toolbar of every page and is always
enabled. **Shift+Esc** fires it from anywhere, even with the cursor in a text
field or a dialog open. (Plain **Esc** does not: it closes menus and dialogs
too often to be safe.)

One press, all at once:

1. halts the trombone motor;
2. cancels every run: Test Sequence and the sweep pages, Load Pull,
   Frequency Accuracy, Mode Sweep;
3. sends Stop to the DUT;
4. powers the LTE modem off, if an LTE test is believed on air (the next
   LTE test then waits for the modem to boot again, about 10 s);
5. turns the signal generator's RF output off.

Each step goes on its own, so one that cannot be done (nothing connected,
nothing running) does not hold back the rest. Those are written to the log;
only a failed motor stop raises a notice. The log starts with
`EMERGENCY STOP: motor halted, runs cancelled, RF off`.

Load Pull draws its own E-Stop key in its header instead.
Shift+Esc works there too, and also clears its jog and attenuator prompt.

### What a run holds

While any run uses the rig, the backend refuses manual commands that would
interfere with it (HTTP 409): a **Send** or a Debug command to the DUT, and a
move of the trombone or the RF switch. The Trombone and Switch pages grey out
their move keys and say which run holds them, e.g. *"Test Sequence is
running: the switch is held still until it ends."* Stop, an LTE abort, modem
off and a tone-power read always go through: they are the way out.

## 3.13 Results tables: undo, replacing, expanding rows

### Undo for Clear and Import

On the sweep pages (LoRa CW, Modulated and Occupied BW; LTE CW and
Modulated; BLE CW), the Results card has an **Undo** key beside **Clear**.
It brings back the table that **Clear** or **Import** replaced. Hover it to
see which (*Undo clear*, *Undo import*). It is greyed when there is nothing
to undo.

- There is one level of undo: the last Clear or Import.
- Starting a run drops it, and it is greyed while a run is going.
- **Load Pull** offers Undo after **Clear**, while the table is still empty.
- **Test Sequence** offers Undo after **Clear**, removing a step and **Open
  steps** (see [3.14](#314-test-sequence)).

### Run asks before replacing unsaved results

A new run replaces the results table. On the sweep pages, when the table
holds results that were never exported or added to a report, **Run** first
asks **Replace unsaved results?**: *"The table holds N points that were not
exported or added to a report. A new run replaces them, and this is the only
copy."*

| Button | Effect |
|---|---|
| **Keep them** (focused) | Cancels the run; the table is untouched |
| **Run and replace** | Starts the run |

Export or **Add to report** first, and Run starts without asking.

### Click to expand a row

In any table, a row whose text is cut off (it ends in "…") opens to full
height when you click it, so every cell reads whole: a long note, limit or
error. Click it again to close it.

- A row with nothing cut off ignores the click, so selecting a row (a Load
  Pull point, an Occupied BW row) does not move anything.
- A click on a control inside the row (a field, a key, a checkbox) does
  what that control does, not this.
- On the sweep pages, opened rows close when a new run starts refilling the
  table.

## 3.14 Test Sequence

*Runs & Reports › Test Sequence.* This page chains several tests into one
run from one press of **Run sequence**. The tests it can chain are LoRa CW,
LoRa Modulated, LoRa Frequency Accuracy, LTE CW, LTE Modulated, LTE
Frequency Accuracy and BLE CW. Mode Sweep, Load Pull and Occupied BW are not
in its library.

The page has the **Tests** library on the left and the **Sequence** on the
right (one above the other on a narrow window). Across the top, three
checks say where things stand:

| Check | Shows |
|---|---|
| **Sequence** | Steps · points · ≈ time; or *Add a test from the library*, *Every step is switched off*, or the first step that cannot run and why |
| **Re-cabling** | *None needed*, or how many re-cable pauses the run will make |
| **Results** | *Not run yet*; while running, the step and the time left; afterwards how many steps ran and how many failed |

### Building the sequence

1. **Add a test** from the library: press its **+** (*Add to the end*),
   double-click it, or drag it anywhere onto the Sequence. The library shows
   how many times each test is already in the sequence.
2. **A test can be added more than once.** Each step is its own copy, with
   its own name, note and settings. A step starts with the settings on that
   test's own page at the moment you add it; after that, editing the step
   never changes the page, and the other way round.
3. **Edit a step** by opening its row (click it, or **Enter** / **Space** on
   it; **Delete** removes it). It opens in place, in four tabs:
   - **Sweep:** the same sweep rows and Settle as the test's page;
   - **Measure:** what measures it (power source, tone and so on);
   - **Name & test:** the step's name, its note, and its **Test**, which can
     be swapped for another;
   - **Results:** the step's measured points (greyed until it has some).
4. **Reorder** within a protocol by dragging a step's handle, or with **↑** /
   **↓** on the handle. Each row also has **Duplicate** and **Delete**, and a
   switch to **skip** the step without removing it (a skipped step is dimmed
   and reads *Skipped*).

The sequence is always grouped by protocol, **LoRa, LTE, BLE**, under a
heading each, so the run changes radio and re-cables as few times as it
can. It is kept across reloads.

**Save steps** writes the steps and their settings (no results) to a
`test-sequence_<timestamp>.json` file; **Open steps** reads one back and
replaces the sequence. Steps for a test this version does not have are left
out, and the notice says how many.

### Re-cabling pauses

Each test needs the bench cabled one of three ways:

| Setup | Cabling |
|---|---|
| **Main** | The DUT's main RF output (LoRa / LTE) to the coupler and power sensor |
| **BLE** | The cable moved to the DUT's BLE output |
| **Load Pull** | The trombone tuner in the path: DUT → RF switch → tuner → coupler → power sensor |

The sequence shows a slim re-cable line wherever the setup changes between
steps. During the run, the backend pauses there and the page shows **Re-cable
the bench**, *Before <step>*, with the setup it is moving from and to and
what to do.

| Button | Effect |
|---|---|
| **Stop run** (focused) | Ends the run |
| **Cabled, continue run** | Carries on with the next step |

Focus starts on **Stop run**, so a stray **Enter** does not carry the run on
into the wrong cabling. The pause waits as long as it takes, even with the
page closed; reopen the page to answer it.

### Running

- Press **Run sequence**. Preflight connects the instruments the steps need
  (see [3.7](#37-preflight-instruments-before-a-test)).
- The run goes step by step in the backend, so closing or reloading the tab
  does not stop it. The sequence list is also the progress: a step's result
  slot counts up while it runs and keeps its verdict after.
- **A step's points can be read mid-run:** open its row's **Results** tab.
  It opens on **Problems**, the points that failed or errored, each with
  why; choose **All** for the rest. Looking does not disturb the run.
- **A step that misses its limits is a result**, and the run goes on to the
  next step. A step that cannot run at all (a modem that will not start, a
  DUT that does not come back) ends the run.
- **Stop** ends the whole run. However the run ends, it leaves the rig idle:
  LoRa TX stopped, the LTE modem powered off, BLE back on the link.

### Results and reports

- **Add to report** puts each step on its own test's tab of a product report
  (LoRa CW, BLE CW, …), titled with its step number.
- **Clear** empties the results; **Undo** brings them back (see
  [3.13](#313-results-tables-undo-replacing-expanding-rows)). Undo also
  covers removing a step and **Open steps**.
- Open steps, Save steps, Clear and Undo are greyed while a run is going.
