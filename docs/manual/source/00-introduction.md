# Introduction

The Test Console is a desk tool for testing an RF power amplifier. It drives a
**device under test (DUT)** over Bluetooth LE, measures it with bench
instruments, and records the results.

It has two parts:

- a **FastAPI backend** on port 8000, which talks to the hardware;
- a **React frontend** in the browser, where the operator works.

This manual covers the whole application:

- installation and configuration;
- every supported device and how it is connected;
- the console itself;
- each test, step by step.

![The console, LoRa › CW](img/shell-overview.png)

## About the screenshots

- **Source:** every screenshot was taken from the running application, in the
  **Light** theme.
- **Example data:** screenshots captioned *example data* show synthetic
  results, which were seeded into a throw-away browser profile so that tables
  and charts have something to show. Nothing in them was measured.
- **DUT pages:** captured with no unit connected, so their Send and Run
  keys read "Needs DUT" (see section 3.1). Once a unit is connected they
  read Send and Run.

## Which page do I use?

| I want to… | Page | Section |
|---|---|---|
| Key a LoRa CW carrier at one setting and read power and current | LoRa › **CW** (Manual) | 4.2 |
| Sweep LoRa CW over frequency and power with pass/fail | LoRa › **CW** (Automation) | 4.2 |
| Transmit LoRa or FSK modulation | LoRa › **Modulated** | 4.3 |
| Set the PA duty-cycle and HP-max registers directly | LoRa › **Debug** | 4.4 |
| Find the lowest-current PA setting for each power level | LoRa › **Mode Sweep** | 4.5 |
| Map power and efficiency against load impedance | LoRa › **Load Pull Test** | 4.6 |
| Measure a LoRa signal's occupied bandwidth against FCC or ETSI limits | LoRa › **Occupied BW** | 4.7 |
| Run several tests one after another from one Run, pausing to re-cable | Runs & Reports › **Test Sequence** | 3.14 |
| Test an LTE (Cat-M) unit | LTE › **CW** / **Modulated** | 5 |
| Move the trombone, flip the RF switch, read the VNA, use the power meter or signal generator by hand | **Components** | 6 |
| Set the DUT's supply voltage and current limit, and watch its current | Components › **DC Analyzer** | 6.7 |
| Look at the spectrum on the FSC3, place markers, find a peak | Components › **Spectrum Analyzer** | 6.8 |

## Safety first

The rig is live hardware. Each of the following controls acts on the physical
world **immediately, with no confirmation**:

| Action | Controls |
|---|---|
| **Keys the PA / transmits RF** | **Send** and **Run** on every TX page; **RF On** on the Signal Generator page. The VNA transmits its stimulus for as long as it is connected. |
| **Moves the trombone** | **Move**, the jog pad, **−8 mm / +8 mm**, **Go min/max** (Trombone page); the jog pad, **Go to Zero/End** and **Run** (Load Pull) |
| **Changes the RF path** | **Go VNA / Go PCB / Move** (Switch page); **VNA / PCB** (Load Pull). Connecting the RF switch from the Instruments panel moves it to VNA. |
| **Powers the DUT** | **Output On** on the DC Analyzer page; the **DC Supply** key in the sidebar footer; the LTE **Modem** key |

These stay on until you turn them off:

- A manual **Send** on a LoRa TX page keeps the DUT transmitting until you
  press **Stop**.
- The LTE modem stays powered until you turn off the **Modem** key.
- Disconnecting the signal generator does **not** switch its RF output off.

Every page has a red-tinted **E-Stop** key in its toolbar that is always
enabled, and **Shift+Esc** fires it from anywhere: it halts the motor, cancels
every run, stops the DUT, powers an LTE modem down if an LTE test is on air,
and turns the signal generator's RF off (see section 3.12). After a manual
**Send**, an **On air** pill in the toolbar stays on every page until the DUT
is stopped. The Trombone page also has **Stop** in its header.

The 5 V limit on the sidebar **DC Supply** protects the DUT; higher voltages
are set on the DC Analyzer page.

## Conventions

- **Bold** text is a label exactly as it appears in the application, for
  example **Run sweep**.
- `Monospace` text is something you type, a file name, or a value on the wire.
- "Path loss" always means the dB figure *added* to the sensor reading to get
  the power at the DUT: **DUT power = sensor reading + path loss**.
- Page names follow the sidebar: *Section › Page*, e.g. *LoRa › CW*.
