"""A report written into the lab's ATP workbook (an uploaded .xlsx template).

The ATP template is the acceptance report as the lab hands it on: an
Overview, a Limits sheet, test-setup drawings, and one sheet per test and
radio ("1 Power & Current - BLE", "2 Frequency - LoRa", ...). Each test sheet
holds fixed grids -- a row per temperature x battery voltage x channel (and
data rate), a column (or two) per unit -- whose blank cells take readings;
every result above them is a formula over those cells and the Limits sheet.

So the app does not judge anything here: it puts each reading in its cell and
the template's own formulas do the rest. Optional, beside the app's own
sheets (sheets.py): a report reads either way, and with no template uploaded
nothing here is offered.

The grids are found by their labels, not by fixed addresses -- a header row
starting "Temperature", unit columns headed by a formula on the Overview's
unit cells, "Power setting N dBm" above a block -- so a row or a channel added
to the template is followed rather than written over.

The filled workbook is the template's own file with only those cells
changed (written into the sheet XML, `write_filled`), not a copy re-saved
through openpyxl: that dropped the template's conditional formats (Excel's
x14 extension) and its pictures.

Cells the operator edits on the page (models.AtpEdit) go on top of all that,
each only while the app has nothing newer to say about its cell.
"""

from __future__ import annotations

import io
import json
import os
import re
import threading
import warnings
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, time
from pathlib import Path
from typing import Any, Iterable, Optional

from lxml import etree
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter
from openpyxl.utils.cell import coordinate_from_string, column_index_from_string
from openpyxl.worksheet.formula import ArrayFormula
from pydantic import BaseModel

from ..paths import data_root
from .grid_sheet import BORDER_NAMES, hex_color
from .models import AtpEdit, Cell, Entry, Product
from .sheets import as_number
from .xlcalc import Book, XlError, is_num

# --- the template on disk --------------------------------------------------

_lock = threading.Lock()


class TemplateInfo(BaseModel):
    name: str
    uploaded_at: str
    #: Test sheets whose grids were recognised, and how many cells each takes.
    sheets: list[tuple[str, int]] = []


class BadTemplate(ValueError):
    pass


def _dir() -> Path:
    d = data_root() / "reports" / "atp"
    d.mkdir(parents=True, exist_ok=True)
    return d


def template_bytes() -> Optional[bytes]:
    p = _dir() / "template.xlsx"
    return p.read_bytes() if p.is_file() else None


def template_info() -> Optional[TemplateInfo]:
    p = _dir() / "template.json"
    if not p.is_file() or template_bytes() is None:
        return None
    try:
        return TemplateInfo.model_validate_json(p.read_text(encoding="utf-8"))
    except ValueError:
        return None


def save_template(name: str, data: bytes) -> TemplateInfo:
    """Keep `data` as the ATP template, if it is one: a workbook with at
    least one test grid this module can fill."""
    layout = parse_layout(data)  # raises BadTemplate
    if not layout.grids:
        raise BadTemplate(
            "No test grids found: expected sheets like \"1 Power & Current - BLE\" "
            "with a header row starting \"Temperature\"."
        )
    per_sheet: Counter[str] = Counter()
    fed = set(TARGETS.values())
    for g in layout.grids:
        # Only sheets some test of the app's writes to: the spurious sheets
        # are recognised but no test measures harmonics yet.
        if (g.kind, g.radio) in fed:
            per_sheet[g.sheet] += len(g.rows) * len(g.slots)
    info = TemplateInfo(
        name=name or "ATP template.xlsx",
        uploaded_at=datetime.now().isoformat(timespec="seconds"),
        sheets=sorted(per_sheet.items(), key=lambda kv: layout.sheet_order.index(kv[0])),
    )
    with _lock:
        d = _dir()
        for fname, payload in (("template.xlsx", data), ("template.json", info.model_dump_json(indent=1).encode())):
            tmp = d / (fname + ".tmp")
            tmp.write_bytes(payload)
            os.replace(tmp, d / fname)
    return info


def delete_template() -> None:
    with _lock:
        for f in ("template.xlsx", "template.json"):
            (_dir() / f).unlink(missing_ok=True)


# --- the template's layout -------------------------------------------------

#: "1 Power & Current - BLE": the test's number, then the radio after a dash.
_SHEET = re.compile(r"^\s*(\d+)\b.*-\s*(BLE|Cat-?M|LoRa|LTE)\s*$", re.I)
_TEMP = re.compile(r"([+-]?\d+(?:\.\d+)?)\s*°")
_VOLT = re.compile(r"(\d+(?:\.\d+)?)\s*V\b")
_MHZ = re.compile(r"(\d+(?:\.\d+)?)\s*MHz")
_DR = re.compile(r"(\d+)")
_SETTING = re.compile(r"Power setting\s*([+-]?\d+(?:\.\d+)?)\s*dBm", re.I)
_UNIT_REF = re.compile(r"Overview'?!\$?C\$?(\d+)", re.I)
_UNIT_LABEL = re.compile(r"^\s*Unit\s+(\d+)\s*$", re.I)

#: The sub-header under a unit's columns, to what it holds.
_QUANTITY = {
    "power (dbm)": "power",
    "current (ma)": "current",
    "at start": "start",
    "after 60 s": "after60",
}

#: The Overview's report details, by label, to the product's value.
DETAIL_LABELS = ["Project Name", "HW Version", "PCBA Version", "FW Version", "Test date", "Tested by"]


def _radio(raw: str) -> str:
    r = raw.lower().replace("-", "")
    return {"ble": "BLE", "catm": "Cat-M", "lte": "Cat-M", "lora": "LoRa"}[r]


@dataclass
class Slot:
    col: int
    unit: int
    #: power, current, start, after60 or value (the grid's one reading).
    quantity: str


@dataclass
class GridRow:
    row: int
    temp: Optional[float]
    volt: Optional[float]
    datarate: Optional[int]
    freq_mhz: Optional[float]
    #: Spurious rows: which harmonic. Nothing fills them yet.
    harmonic: Optional[str] = None


@dataclass
class Grid:
    sheet: str
    #: 1 power & current, 2 frequency, 3 bandwidth, 4 spurious.
    kind: int
    radio: str
    #: The block's "Power setting N dBm", when it is one of several.
    setting: Optional[float]
    slots: list[Slot]
    rows: list[GridRow]
    has_volt: bool
    has_datarate: bool


@dataclass
class Layout:
    grids: list[Grid] = field(default_factory=list)
    sheet_order: list[str] = field(default_factory=list)
    #: Overview cell per unit number (1-based): where its MAC goes.
    unit_cells: dict[int, tuple[str, int, int]] = field(default_factory=dict)
    #: Overview cell per report-detail label.
    detail_cells: dict[str, tuple[str, int, int]] = field(default_factory=dict)


def _num_in(pattern: re.Pattern[str], v: Any) -> Optional[float]:
    if is_num(v):
        return float(v)
    if not isinstance(v, str):
        return None
    m = pattern.search(v)
    return float(m.group(1)) if m else None


def _load(data: bytes) -> Any:
    try:
        with warnings.catch_warnings():
            # "Conditional Formatting extension is not supported": only
            # reading here; the file written back is the original's.
            warnings.simplefilter("ignore")
            return load_workbook(io.BytesIO(data))
    except Exception as e:  # noqa: BLE001 -- not a workbook: say so, whatever openpyxl raised
        raise BadTemplate(f"Not an Excel workbook (.xlsx): {e}") from e


def parse_layout(data: bytes) -> Layout:
    return _layout_of(_load(data))


def _text(v: Any) -> str:
    return v.strip() if isinstance(v, str) else ""


def _layout_of(wb: Any) -> Layout:
    lay = Layout(sheet_order=[ws.title for ws in wb.worksheets])
    for ws in wb.worksheets:
        if ws.title.strip().lower() == "overview":
            _overview(ws, lay)
            break
    for ws in wb.worksheets:
        m = _SHEET.match(ws.title)
        if m:
            lay.grids += _grids(ws, int(m.group(1)), _radio(m.group(2)))
    return lay


def sheet_of(wb: Any, test: str) -> Optional[str]:
    """The template sheet a test belongs to, by the sheet's name alone:
    whether or not its grid was one we can fill."""
    want = TARGETS.get(test) or SPECTRA_ONLY.get(test)
    for ws in wb.worksheets:
        m = _SHEET.match(ws.title)
        if m and (int(m.group(1)), _radio(m.group(2))) == want:
            return ws.title
    return None


def _overview(ws: Any, lay: Layout) -> None:
    for row in ws.iter_rows():
        for c in row:
            t = _text(c.value)
            if not t:
                continue
            u = _UNIT_LABEL.match(t)
            if u:
                # The value is the next cell to the right (a merge starting there).
                lay.unit_cells[int(u.group(1))] = (ws.title, c.row, c.column + 1)
            for label in DETAIL_LABELS:
                if t.lower() == label.lower() and label not in lay.detail_cells:
                    lay.detail_cells[label] = (ws.title, c.row, c.column + 1)


def _grids(ws: Any, kind: int, radio: str) -> list[Grid]:
    out: list[Grid] = []
    max_row, max_col = ws.max_row, ws.max_column
    cell = lambda r, c: ws.cell(row=r, column=c).value  # noqa: E731
    unit_rows = _unit_rows(ws)
    for r in range(1, max_row + 1):
        # The header row: "Temperature" in its first labelled column.
        first = next((c for c in range(1, min(max_col, 6) + 1) if _text(cell(r, c))), None)
        if first is None or _text(cell(r, first)).lower() != "temperature":
            continue
        labels = {c: _text(cell(r, c)).lower() for c in range(first, max_col + 1)}
        col_of = {v: c for c, v in labels.items() if v}
        volt_c = col_of.get("battery voltage")
        dr_c = col_of.get("data rate")
        chan_c = col_of.get("channel")
        harm_c = col_of.get("harmonic")
        if chan_c is None:
            continue
        units: list[tuple[int, int]] = []  # (col, unit)
        for c in range(first + 1, max_col + 1):
            m = _UNIT_REF.search(str(cell(r, c) or ""))
            if m and int(m.group(1)) in unit_rows:
                units.append((c, unit_rows[int(m.group(1))]))
        if not units:
            continue
        sub = {c: _QUANTITY.get(_text(cell(r + 1, c)).lower()) for c in range(first, max_col + 1)}
        has_sub = any(sub.values())
        slots: list[Slot] = []
        width = (units[1][0] - units[0][0]) if len(units) > 1 else 1
        for i, (c, unit) in enumerate(units):
            end = units[i + 1][0] if i + 1 < len(units) else c + width
            if has_sub:
                slots += [Slot(cc, unit, sub[cc]) for cc in range(c, end) if sub.get(cc)]
            else:
                slots.append(Slot(c, unit, "value"))
        first_data = r + (2 if has_sub else 1)

        setting = None
        for up in (r - 1, r - 2):
            if up >= 1:
                s = _num_in(_SETTING, cell(up, first))
                if s is not None:
                    setting = s
                    break

        rows: list[GridRow] = []
        temp = volt = freq = None
        dr: Optional[int] = None
        label_cols = range(first, units[0][0])
        rr = first_data
        while rr <= max_row:
            # The grid ends at its first row with no labels at all. A label
            # left blank under one above it is that one again (the template
            # writes "-20 °C" once over its block).
            if not any(_text(cell(rr, c)) or is_num(cell(rr, c)) for c in label_cols):
                break
            if _text(cell(rr, first)).lower() == "temperature":
                break
            t = _num_in(_TEMP, cell(rr, first))
            if t is not None:
                temp, volt, dr = t, None, None
            if volt_c:
                v = _num_in(_VOLT, cell(rr, volt_c))
                if v is not None:
                    volt = v
            if dr_c:
                d = _num_in(_DR, cell(rr, dr_c))
                if d is not None:
                    dr = int(d)
            f = _num_in(_MHZ, cell(rr, chan_c))
            if f is not None:
                freq = f
            rows.append(GridRow(
                row=rr, temp=temp, volt=volt, datarate=dr, freq_mhz=freq,
                harmonic=_text(cell(rr, harm_c)) if harm_c else None,
            ))
            rr += 1
        # A grid of formulas (the frequency sheets' ppm block under the Hz
        # one) is worked out from another: nothing to fill.
        if rows and any(str(cell(rows[0].row, s.col) or "").startswith("=") for s in slots):
            continue
        if rows:
            out.append(Grid(
                sheet=ws.title, kind=kind, radio=radio, setting=setting, slots=slots, rows=rows,
                has_volt=volt_c is not None, has_datarate=dr_c is not None,
            ))
    return out


def _unit_rows(ws: Any) -> dict[int, int]:
    """Overview row number -> unit number, from the Overview itself; else the
    template's own layout (C14 is Unit 1)."""
    try:
        ov = next(s for s in ws.parent.worksheets if s.title.strip().lower() == "overview")
    except StopIteration:
        return {13 + n: n for n in range(1, 6)}
    out: dict[int, int] = {}
    for row in ov.iter_rows(max_col=4):
        for c in row:
            m = _UNIT_LABEL.match(_text(c.value))
            if m:
                out[c.row] = int(m.group(1))
    return out or {13 + n: n for n in range(1, 6)}


# --- the app's runs, as readings -------------------------------------------

#: Which template sheet a test's runs go to: (test number, radio).
TARGETS: dict[str, tuple[int, str]] = {
    "tx-cw-automation": (1, "LoRa"),
    "lte-cw-automation": (1, "Cat-M"),
    "ble-cw-automation": (1, "BLE"),
    "lora-voltage-sweep": (1, "LoRa"),
    "lte-voltage-sweep": (1, "Cat-M"),
    "ble-voltage-sweep": (1, "BLE"),
    "frequency-accuracy": (2, "LoRa"),
    "lte-frequency-accuracy": (2, "Cat-M"),
    "lora-occupied-bandwidth": (3, "LoRa"),
    "lte-occupied-bandwidth": (3, "Cat-M"),
    "ble-occupied-bandwidth": (3, "BLE"),
}

#: Tests the template has no rows for, by the sheet their spectra
#: are ordered with: they measure what it measures, with another signal.
SPECTRA_ONLY: dict[str, tuple[int, str]] = {
    "lora-modulated-automation": (1, "LoRa"),
    "lte-modulated-automation": (1, "Cat-M"),
    "ble-modulated-automation": (1, "BLE"),
    "power-sweep": (1, "LoRa"),
    "lora-load-pull": (1, "LoRa"),
    "lte-load-pull": (1, "Cat-M"),
}

_FREQ_COLS = ("Freq [MHz]", "Frequency [MHz]")
_SET_COLS = ("Set [dBm]", "Power [dBm]")
#: BLE power is the firmware's own parameter, 6-31, not dBm: read as dBm, no
#: full-power run found its block and param 6, the lowest, landed in the 6 dBm
#: one. Only params whose setting is known are here; the rest are left out and
#: say so, as a guess would put a reading against the wrong limits.
_PARAM_COLS = ("Power param",)
BLE_PARAM_DBM: dict[int, float] = {25: 0.0, 31: 6.0}
#: Set before measured: a sweep's own step is what the template's row means.
_VOLT_COLS = ("Supply [V]", "V [V]", "Voltage [V]")
#: Matching a run's numbers to a row's labels.
FREQ_TOL_MHZ = 0.05
VOLT_TOL_V = 0.15
TEMP_TOL_C = 0.5
#: When a run does not say: the room and the nominal battery.
DEFAULT_TEMP_C = 25.0


class Placement(BaseModel):
    """What became of one run's readings, for the page to show."""

    entry_id: str
    run: int
    title: str
    mac: str = ""
    sheet: str = ""
    placed: int = 0
    #: Reasons readings were not placed, with how many.
    skipped: list[tuple[str, int]] = []
    #: Assumptions made, e.g. "no temperature given; taken as +25 °C".
    assumed: list[str] = []


class Fill(BaseModel):
    """The values to write into the template, by sheet and cell ("E21")."""

    cells: dict[str, dict[str, Cell]]
    placements: list[Placement]
    #: MAC per unit slot, in the Overview's order.
    units: list[str]
    #: Units beyond the template's slots: their readings are left out.
    overflow: list[str] = []


def _col(columns: list[str], names: Iterable[str]) -> Optional[int]:
    low = [c.strip().lower() for c in columns]
    for n in names:
        if n.lower() in low:
            return low.index(n.lower())
    return None


def _f(v: Any) -> Optional[float]:
    v = as_number(v)
    return float(v) if is_num(v) else None


def _setting_volts(e: Entry) -> Optional[float]:
    for k, v in e.settings:
        if "volt" in k.lower() or "supply" in k.lower():
            n = _num_in(_VOLT, v) if isinstance(v, str) else _f(v)
            if n is None:
                n = _f(v)
            if n is not None:
                return n
    return None


def _readings(e: Entry, kind: int, radio: str) -> list[tuple[dict[str, Optional[float]], dict[str, float], str]]:
    """Each row of a run as (keys, values, problem): keys to find its template
    row, values by quantity, and why it cannot be placed ("" if it can)."""
    cols = e.columns
    fi, si, vi = _col(cols, _FREQ_COLS), _col(cols, _SET_COLS), _col(cols, _VOLT_COLS)
    pi, di = _col(cols, _PARAM_COLS), _col(cols, ("SF",))
    out = []
    for row in e.rows:
        at = lambda i: row[i] if i is not None and i < len(row) else None  # noqa: E731
        keys = {"freq": _f(at(fi)), "set": _f(at(si)), "volt": _f(at(vi)), "dr": _f(at(di)),
                "param": _f(at(pi))}
        if keys["set"] is None and keys["param"] is not None:
            keys["set"] = BLE_PARAM_DBM.get(keys["param"])
        vals: dict[str, float] = {}
        if kind == 1:
            p, c = _f(at(_col(cols, ("Measured [dBm]",)))), _f(at(_col(cols, ("CC [mA]",))))
            if p is not None:
                vals["power"] = round(p, 3)
            if c is not None:
                vals["current"] = round(c, 2)
        elif kind == 2:
            mhz = _f(at(_col(cols, ("Measured [MHz]",))))
            if mhz is not None:
                # The template takes the analyzer's reading in Hz.
                vals["start"] = round(mhz * 1e6, 1)
        elif kind == 3:
            bw = _f(at(_col(cols, ("OBW [kHz]",))))
            if bw is not None:
                # The Cat-M sheet is in MHz, as its limit is; the others in kHz.
                vals["value"] = round(bw / 1000, 4) if radio == "Cat-M" else round(bw, 2)
        problem = "" if vals else "no reading in the row"
        if not problem and keys["freq"] is None:
            problem = "no frequency"
        out.append((keys, vals, problem))
    return out


def _close(a: Optional[float], b: Optional[float], tol: float) -> bool:
    return a is not None and b is not None and abs(a - b) <= tol


def build_fill(prod: Product, layout: Layout) -> Fill:
    entries = prod.entries
    number = {e.id: i for i, e in enumerate(entries, start=1)}

    # Units in order of first appearance, one Overview slot each.
    slots_n = max(layout.unit_cells) if layout.unit_cells else 5
    units: list[str] = []
    overflow: list[str] = []
    for e in entries:
        mac = e.dut.mac or ""
        if not mac or e.test not in TARGETS or mac in units or mac in overflow:
            continue
        (units if len(units) < slots_n else overflow).append(mac)
    unit_of = {m: i for i, m in enumerate(units, start=1)}

    cells: dict[str, dict[str, Cell]] = {}
    placements: list[Placement] = []
    for e in entries:
        target = TARGETS.get(e.test)
        pl = Placement(entry_id=e.id, run=number[e.id], title=e.title, mac=e.dut.mac or "")
        placements.append(pl)
        if target is None:
            pl.skipped.append(("the ATP template has no sheet for this test", len(e.rows)))
            continue
        kind, radio = target
        grids = [g for g in layout.grids if g.kind == kind and g.radio == radio]
        if not grids:
            pl.skipped.append((f"the template has no test {kind} sheet for {radio}", len(e.rows)))
            continue
        pl.sheet = grids[0].sheet
        if not e.dut.mac:
            pl.skipped.append(("no DUT MAC on the run", len(e.rows)))
            continue
        unit = unit_of.get(e.dut.mac)
        if unit is None:
            pl.skipped.append((f"more than {slots_n} units: no column left for this one", len(e.rows)))
            continue
        temp = _f(e.temperature) if e.temperature else None
        if temp is None:
            temp = DEFAULT_TEMP_C
            pl.assumed.append("no temperature given; taken as +25 °C")
        run_volt = _setting_volts(e)
        why: Counter[str] = Counter()
        assumed_volt = False
        for keys, vals, problem in _readings(e, kind, radio):
            if problem:
                why[problem] += 1
                continue
            volt = keys["volt"] if keys["volt"] is not None else run_volt
            hit = None
            for g in grids:
                if g.setting is not None and not _close(g.setting, keys["set"], 0.01):
                    continue
                for gr in g.rows:
                    if not _close(gr.temp, temp, TEMP_TOL_C) or not _close(gr.freq_mhz, keys["freq"], FREQ_TOL_MHZ):
                        continue
                    if g.has_datarate and (keys["dr"] is None or gr.datarate != int(keys["dr"])):
                        continue
                    if g.has_volt:
                        v = volt
                        if v is None:
                            # Not recorded: the nominal row, said so below.
                            nominal = [x.volt for x in g.rows if x.volt is not None]
                            v = sorted(nominal)[len(nominal) // 2] if nominal else None
                            assumed_volt = True
                        if not _close(gr.volt, v, VOLT_TOL_V):
                            continue
                    hit = (g, gr)
                    break
                if hit:
                    break
            if hit is None:
                why[_miss_reason(grids, keys, temp)] += 1
                continue
            g, gr = hit
            for s in g.slots:
                if s.unit == unit and s.quantity in vals:
                    cells.setdefault(g.sheet, {})[f"{get_column_letter(s.col)}{gr.row}"] = vals[s.quantity]
                    pl.sheet = g.sheet
            pl.placed += 1
        if assumed_volt:
            pl.assumed.append("no battery voltage recorded; placed on the nominal rows")
        pl.skipped += sorted(why.items(), key=lambda kv: -kv[1])

    # The Overview: unit MACs, and the report's details.
    ov_cells: dict[tuple[str, int, int], Cell] = {}
    for n, mac in enumerate(units, start=1):
        if n in layout.unit_cells:
            ov_cells[layout.unit_cells[n]] = mac
    for label, value in details(prod).items():
        if value and label in layout.detail_cells:
            ov_cells[layout.detail_cells[label]] = value
    for (sheet, r, c), v in ov_cells.items():
        cells.setdefault(sheet, {})[f"{get_column_letter(c)}{r}"] = v
    return Fill(cells=cells, placements=placements, units=units, overflow=overflow)


def _miss_reason(grids: list[Grid], keys: dict[str, Optional[float]], temp: float) -> str:
    rows = [r for g in grids for r in g.rows]
    if not any(_close(r.temp, temp, TEMP_TOL_C) for r in rows):
        return f"no {temp:+g} °C rows in the template"
    if not any(_close(r.freq_mhz, keys["freq"], FREQ_TOL_MHZ) for r in rows):
        return f"no {keys['freq']:g} MHz channel in the template"
    if any(g.setting is not None for g in grids) and not any(
        _close(g.setting, keys["set"], 0.01) for g in grids if g.setting is not None
    ):
        s = keys["set"]
        if s is None and keys["param"] is not None:
            return f"power param {keys['param']:g} is not known as one of the template's dBm settings"
        return "no power setting given" if s is None else f"no {s:g} dBm power setting in the template"
    if any(g.has_volt for g in grids) and keys["volt"] is not None:
        return f"{keys['volt']:g} V is not one of the template's battery voltages"
    if any(g.has_datarate for g in grids):
        return "data rate (SF) not one of the template's"
    return "no matching row"


def details(prod: Product) -> dict[str, str]:
    """The Overview's report details: the operator's own, else what the
    report knows -- its name, when its runs were added, who added them."""
    dates = sorted(e.added_at[:10] for e in prod.entries)
    period = (dates[0] if dates[0] == dates[-1] else f"{dates[0]} to {dates[-1]}") if dates else ""
    ops: list[str] = []
    for e in prod.entries:
        if e.operator.strip() and e.operator.strip() not in ops:
            ops.append(e.operator.strip())
    auto = {"Project Name": prod.name, "Test date": period, "Tested by": ", ".join(ops)}
    out = {}
    for label in DETAIL_LABELS:
        own = (prod.atp_fields.get(label) or "").strip()
        out[label] = own or auto.get(label, "")
    return out


# --- the filled workbook ---------------------------------------------------

@dataclass
class Filled:
    """The template with a report's readings in, ready to show or save."""

    workbook: Any  # openpyxl, for the page's styles and layout
    book: Book  # every cell's value, formulas worked out
    fill: Fill
    template: bytes
    #: What the app itself has in each cell, before the operator's edits.
    own: dict[str, dict[tuple[int, int], Any]] = field(default_factory=dict)
    #: The report's edits, by sheet and (row, column).
    edits: dict[str, dict[tuple[int, int], AtpEdit]] = field(default_factory=dict)
    #: Those whose typed value stands.
    typed: dict[str, dict[tuple[int, int], Cell]] = field(default_factory=dict)


def content(v: Any) -> Cell:
    """A cell's content as the page is sent it and sends it back."""
    if v is None or v == "":
        return None
    return v.isoformat() if isinstance(v, (datetime, date, time)) else v


def same_content(a: Any, b: Any) -> bool:
    a, b = content(a), content(b)
    # 1 == True in Python, and a tick is not a one.
    return a == b and isinstance(a, bool) == isinstance(b, bool)


def cell_key(ref: str) -> tuple[int, int]:
    col, row = coordinate_from_string(ref)
    return row, column_index_from_string(col)


def fill_template(prod: Product, data: bytes) -> Filled:
    wb = _load(data)
    layout = _layout_of(wb)
    fill = build_fill(prod, layout)
    cells: dict[str, dict[tuple[int, int], Any]] = {}
    for ws in wb.worksheets:
        d: dict[tuple[int, int], Any] = {}
        for row in ws.iter_rows():
            for c in row:
                v = c.value
                if isinstance(v, ArrayFormula):
                    v = v.text
                if v is not None:
                    d[(c.row, c.column)] = v
        cells[ws.title] = d
    for sheet, vals in fill.cells.items():
        for coord, v in vals.items():
            col, row = coordinate_from_string(coord)
            key = (row, column_index_from_string(col))
            raw = cells.get(sheet, {}).get(key)
            if isinstance(raw, str) and raw.startswith("="):
                continue  # never over a formula: the template's, not a reading's
            cells.setdefault(sheet, {})[key] = v
    out = Filled(workbook=wb, book=Book(cells), fill=fill, template=data,
                 own={name: dict(d) for name, d in cells.items()})
    for sheet, refs in prod.atp_edits.items():
        if sheet not in cells:
            continue  # another template's sheet
        for ref, e in refs.items():
            key = cell_key(ref)
            out.edits.setdefault(sheet, {})[key] = e
            if not same_content(e.value, e.was) and same_content(e.was, out.own[sheet].get(key)):
                out.typed.setdefault(sheet, {})[key] = content(e.value)
                cells[sheet][key] = content(e.value)
    return out


_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PKG = "http://schemas.openxmlformats.org/package/2006/relationships"


def _q(tag: str) -> str:
    return f"{{{_NS}}}{tag}"


def sheet_paths(z: zipfile.ZipFile) -> dict[str, str]:
    """Sheet name -> its part in the package ("xl/worksheets/sheet4.xml")."""
    wb = etree.fromstring(z.read("xl/workbook.xml"))
    rels = etree.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    target = {r.get("Id"): r.get("Target") for r in rels.findall(f"{{{_PKG}}}Relationship")}
    out = {}
    for s in wb.find(_q("sheets")).findall(_q("sheet")):
        t = target.get(s.get(f"{{{_R}}}id"), "")
        out[s.get("name")] = t.lstrip("/") if t.startswith("/") else f"xl/{t}"
    return out


def write_filled(f: Filled) -> bytes:
    """The template's own file with the readings in their cells and every
    formula's value cached, so a viewer that does not recalculate (a mail
    preview, a phone) shows the results too. Excel recalculates on open."""
    src = zipfile.ZipFile(io.BytesIO(f.template))
    paths = sheet_paths(src)
    by_part: dict[str, str] = {p: name for name, p in paths.items()}
    formula_cells: dict[str, list[tuple[int, int]]] = {}
    for sheet, r, c in f.book.formulas():
        formula_cells.setdefault(sheet, []).append((r, c))

    looks = {sheet: {k: e.look for k, e in es.items() if e.look} for sheet, es in f.edits.items()}
    styles = _Styles(src.read("xl/styles.xml")) if any(looks.values()) else None
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            data = src.read(item.filename)
            if item.filename == "xl/styles.xml":
                continue  # last, once the sheets have added theirs
            if f.typed and item.filename == "xl/calcChain.xml":
                # It lists the cells with formulas, and one typed over is a
                # cell Excel would call the file damaged for. Excel makes a
                # new one.
                continue
            if f.typed and item.filename in ("[Content_Types].xml", "xl/_rels/workbook.xml.rels"):
                data = _without_calc_chain(data)
            if item.filename in by_part:
                sheet = by_part[item.filename]
                data = _patch_sheet(
                    data, f.fill.cells.get(sheet, {}),
                    {(r, c): f.book.value(sheet, r, c) for r, c in formula_cells.get(sheet, [])},
                    f.typed.get(sheet, {}), f.own.get(sheet, {}), looks.get(sheet, {}), styles,
                )
            elif item.filename == "xl/workbook.xml":
                data = _full_calc(data)
            dst.writestr(item, data)
        dst.writestr("xl/styles.xml", styles.xml() if styles else src.read("xl/styles.xml"))
    return out.getvalue()


def _full_calc(xml: bytes) -> bytes:
    root = etree.fromstring(xml)
    calc = root.find(_q("calcPr"))
    if calc is None:
        calc = etree.SubElement(root, _q("calcPr"))
    calc.set("fullCalcOnLoad", "1")
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


def _without_calc_chain(xml: bytes) -> bytes:
    root = etree.fromstring(xml)
    for el in list(root):
        if (el.get("PartName") or el.get("Target") or "").endswith("calcChain.xml"):
            root.remove(el)
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


class _Styles:
    """The template's styles, with more added: a cell's own style with some
    of its look changed."""

    def __init__(self, xml: bytes) -> None:
        self.root = etree.fromstring(xml)
        self.made: dict[tuple[int, str], int] = {}

    def xml(self) -> bytes:
        return etree.tostring(self.root, xml_declaration=True, encoding="UTF-8", standalone=True)

    def _copy(self, group: str, i: int) -> tuple[Any, int]:
        """A copy of a group's i-th entry added to it, and its number."""
        el = self.root.find(_q(group))
        new = etree.fromstring(etree.tostring(el[i]))
        el.append(new)
        el.set("count", str(len(el)))
        return new, len(el) - 1

    def _number_format(self, code: str) -> int:
        if code in ("", "General"):
            return 0
        fmts = self.root.find(_q("numFmts"))
        if fmts is None:
            fmts = etree.Element(_q("numFmts"))
            self.root.insert(0, fmts)  # the schema has it first
        for el in fmts:
            if el.get("formatCode") == code:
                return int(el.get("numFmtId"))
        # Up to 163 are Excel's own.
        n = max([163, *(int(el.get("numFmtId")) for el in fmts)]) + 1
        etree.SubElement(fmts, _q("numFmt"), numFmtId=str(n), formatCode=code)
        fmts.set("count", str(len(fmts)))
        return n

    def changed(self, base: int, look: dict[str, Any]) -> int:
        """The number of style `base` with `look` on it."""
        key = (base, json.dumps(look, sort_keys=True))
        if key in self.made:
            return self.made[key]
        xf, n = self._copy("cellXfs", base)
        self.made[key] = n
        if look.keys() & {"bl", "it", "un", "cl", "fs", "ff", "fc"}:
            font, fid = self._copy("fonts", int(xf.get("fontId", 0)))
            self._font(font, look)
            xf.set("fontId", str(fid))
            xf.set("applyFont", "1")
        if "bg" in look:
            rgb = hex_color(look["bg"])
            fid = 0
            if rgb:
                fills = self.root.find(_q("fills"))
                pat = etree.SubElement(etree.SubElement(fills, _q("fill")), _q("patternFill"), patternType="solid")
                etree.SubElement(pat, _q("fgColor"), rgb="FF" + rgb)
                fills.set("count", str(len(fills)))
                fid = len(fills) - 1
            xf.set("fillId", str(fid))
            xf.set("applyFill", "1")
        if "bd" in look:
            borders = self.root.find(_q("borders"))
            el = etree.SubElement(borders, _q("border"))
            for k, tag in (("l", "left"), ("r", "right"), ("t", "top"), ("b", "bottom")):
                side = etree.SubElement(el, _q(tag))
                s = (look["bd"] or {}).get(k)
                name = BORDER_NAMES.get(s.get("style")) if isinstance(s, dict) else None
                if name:
                    side.set("style", name)
                    etree.SubElement(side, _q("color"), rgb="FF" + (hex_color(s.get("color")) or "000000"))
            borders.set("count", str(len(borders)))
            xf.set("borderId", str(len(borders) - 1))
            xf.set("applyBorder", "1")
        if "fa" in look:
            xf.set("numFmtId", str(self._number_format(str(look["fa"] or ""))))
            xf.set("applyNumberFormat", "1")
        if look.keys() & {"ht", "vt", "tb"}:
            al = xf.find(_q("alignment"))
            if al is None:
                al = etree.Element(_q("alignment"))
                xf.insert(0, al)  # before <protection>
            for k, attr, names in (("ht", "horizontal", {0: "center", 1: "left", 2: "right"}),
                                   ("vt", "vertical", {0: "center", 1: "top", 2: "bottom"})):
                if k in look:
                    al.attrib.pop(attr, None)
                    if look[k] in names:
                        al.set(attr, names[look[k]])
            if "tb" in look:
                al.set("wrapText", "1" if str(look["tb"]) == "2" else "0")
            xf.set("applyAlignment", "1")
        return n

    @staticmethod
    def _font(font: Any, look: dict[str, Any]) -> None:
        def put(tag: str, attrs: Optional[dict[str, str]]) -> None:
            for old in font.findall(_q(tag)):
                font.remove(old)
            if attrs is not None:
                etree.SubElement(font, _q(tag), attrs)
        for k, tag in (("bl", "b"), ("it", "i"), ("un", "u"), ("cl", "strike")):
            if k in look:
                put(tag, {} if look[k] else None)
        if look.get("fs"):
            put("sz", {"val": f"{float(look['fs']):g}"})
        if look.get("ff"):
            put("name", {"val": str(look["ff"])})
            # A theme's font would win over the name.
            put("scheme", None)
        if "fc" in look:
            rgb = hex_color(look["fc"])
            put("color", {"rgb": "FF" + rgb} if rgb else None)
        # The order Excel writes them in, which it insists on.
        order = ["b", "i", "strike", "condense", "extend", "outline", "shadow", "u", "vertAlign", "sz", "color",
                 "name", "family", "charset", "scheme"]
        font[:] = sorted(font, key=lambda el: order.index(etree.QName(el).localname)
                         if etree.QName(el).localname in order else len(order))


def _unshare(cells: list[Any], si: str, own: dict[tuple[int, int], Any]) -> None:
    """A formula Excel keeps once for many cells, written out in each. Typed
    over in the cell that holds it, it was gone from all of them."""
    for c in cells:
        fx = c.find(_q("f"))
        if fx is None or fx.get("t") != "shared" or fx.get("si") != si:
            continue
        raw = own.get(cell_key(c.get("r")))
        if isinstance(raw, str) and raw.startswith("="):
            fx.text = raw[1:]
        for a in ("t", "si", "ref"):
            fx.attrib.pop(a, None)


def _col_of(ref: str) -> int:
    return column_index_from_string(coordinate_from_string(ref)[0])


def _patch_sheet(
    xml: bytes, values: dict[str, Cell], cached: dict[tuple[int, int], Any],
    typed: dict[tuple[int, int], Cell], own: dict[tuple[int, int], Any],
    looks: dict[tuple[int, int], dict[str, Any]], styles: Optional[_Styles],
) -> bytes:
    root = etree.fromstring(xml)
    data = root.find(_q("sheetData"))
    rows = {int(r.get("r")): r for r in data.findall(_q("row"))}

    def cell(rn: int, cn: int) -> Any:
        row = rows.get(rn)
        if row is None:
            row = etree.Element(_q("row"), r=str(rn))
            after = [x for x in rows if x < rn]
            if after:
                rows[max(after)].addnext(row)
            else:
                data.insert(0, row)
            rows[rn] = row
        ref = f"{get_column_letter(cn)}{rn}"
        cs = row.findall(_q("c"))
        for c in cs:
            if c.get("r") == ref:
                return c
        c = etree.Element(_q("c"), r=ref)
        before = [x for x in cs if _col_of(x.get("r")) < cn]
        if before:
            before[-1].addnext(c)
        else:
            row.insert(0, c)
        return c

    writes = {cell_key(ref): v for ref, v in values.items()} | typed
    for (rn, cn), v in writes.items():
        c = cell(rn, cn)
        fx = c.find(_q("f"))
        if fx is not None:
            if (rn, cn) not in typed:
                continue
            if fx.get("t") == "shared":
                _unshare(list(data.iter(_q("c"))), fx.get("si"), own)
        for child in list(c):
            c.remove(child)
        c.attrib.pop("t", None)
        if v is None or v == "":
            continue
        if isinstance(v, str) and v.startswith("=") and (rn, cn) in typed:
            etree.SubElement(c, _q("f")).text = v[1:]  # its value: `cached`
        elif isinstance(v, bool):
            c.set("t", "b")
            etree.SubElement(c, _q("v")).text = "1" if v else "0"
        elif is_num(v):
            etree.SubElement(c, _q("v")).text = repr(float(v)) if not float(v).is_integer() else str(int(v))
        else:
            c.set("t", "inlineStr")
            t = etree.SubElement(etree.SubElement(c, _q("is")), _q("t"))
            t.text = str(v)
            t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")

    if styles is not None:
        for (rn, cn), look in looks.items():
            c = cell(rn, cn)
            c.set("s", str(styles.changed(int(c.get("s", 0)), look)))

    for (rn, cn), v in cached.items():
        row = rows.get(rn)
        if row is None:
            continue
        ref = f"{get_column_letter(cn)}{rn}"
        c = next((x for x in row.findall(_q("c")) if x.get("r") == ref), None)
        if c is None or c.find(_q("f")) is None:
            continue
        for old in c.findall(_q("v")):
            c.remove(old)
        val = etree.SubElement(c, _q("v"))
        if isinstance(v, XlError):
            c.set("t", "e")
            val.text = str(v)
        elif isinstance(v, bool):
            c.set("t", "b")
            val.text = "1" if v else "0"
        elif is_num(v):
            c.attrib.pop("t", None)
            val.text = repr(float(v))
        else:
            c.set("t", "str")
            val.text = "" if v is None else str(v)
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)

