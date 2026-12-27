"""A product report as sheets: one per test type, one table each.

The report page draws exactly this (GET /reports/{pid}/sheets) and the Excel
export writes it (GET /reports/{pid}/export.xlsx), so what the operator reads
in the app and what they send on are the same tables.

Runs of one test type share a sheet and a table. What tells their rows apart
-- the unit (MAC and its nickname), which run it was and when, and the run's
own settings -- is written as columns in front of the test's results, so
rows from different units or settings sit side by side and can be filtered.
MAC is a column on every sheet, even one unit's: a sheet reads the same whether
it holds one unit or ten, and a filter on it never has to be added later.
"""

from __future__ import annotations

import hashlib
import json
from io import BytesIO
from typing import Any, Literal, Optional

from openpyxl import Workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter
from pydantic import BaseModel

from .. import workbook as wbk
from . import grid_sheet
from .models import Cell, Entry, Product

#: The sheet (tab) name per test slug. A slug not listed is named by its
#: run's title. The slugs are each test page's "Add to report" `test:`.
SHEET_NAMES: dict[str, str] = {
    "tx-cw-automation": "LoRa CW",
    "lora-modulated-automation": "LoRa Modulated",
    "frequency-accuracy": "LoRa Freq accuracy",
    "lte-cw-automation": "LTE CW",
    "lte-modulated-automation": "LTE Modulated",
    "lte-frequency-accuracy": "LTE Freq accuracy",
    "ble-cw-automation": "BLE CW",
    "ble-modulated-automation": "BLE Modulated",
    "lora-occupied-bandwidth": "LoRa Occupied BW",
    "lte-occupied-bandwidth": "LTE Occupied BW",
    "ble-occupied-bandwidth": "BLE Occupied BW",
    "lora-voltage-sweep": "LoRa Voltage Sweep",
    "lte-voltage-sweep": "LTE Voltage Sweep",
    "ble-voltage-sweep": "BLE Voltage Sweep",
    # Load Pull judges nothing: no Verdict column, so its summary row reads "-".
    "lora-load-pull": "LoRa Load Pull",
    "lte-load-pull": "LTE Load Pull",
}

#: The columns in front of every test's own, in this order.
RUN_COLUMNS = ["MAC", "Unit", "Run", "Added"]
#: After them, only on a sheet where some run says its temperature: a column
#: on every sheet would change every existing sheet's fingerprint and drop
#: the edits kept against it.
TEMP_COLUMN = "Temp [°C]"
#: Settings left out of the tables: the operator found Settle noise -- it is
#: the same on nearly every run and says nothing about the unit.
HIDDEN_SETTINGS = {"Settle"}

SUMMARY_SHEET = "Summary"
SUMMARY_COLUMNS = ["Run", "Test", "MAC", "Unit", "Added", "Points", "Passed", "Failed", "Result"]
#: Each run's own note, from Add to report. Last, and only when some run has
#: one: the workbook carried no note at all, so what the operator wrote about
#: a unit was in the printed report and nowhere in the Excel.
NOTE_COLUMN = "Note"
#: Wide enough for a sentence; longer notes wrap within it.
_NOTE_W = 48

#: Excel refuses these in a sheet name, and caps it at 31 characters.
_BAD_SHEET_CHARS = set('[]:*?/\\')
_SHEET_MAX = 31


class Sheet(BaseModel):
    #: The test slug this sheet holds.
    test: str
    #: The tab's name, unique in the workbook and valid in Excel.
    name: str
    #: The runs' own title, e.g. "LoRa CW automation".
    title: str
    #: Run ids on this sheet, in report order.
    entry_ids: list[str]
    columns: list[str]
    rows: list[list[Cell]]


class GraphLine(BaseModel):
    """A line of text on the graphs' sheet: its title, a note, a test's heading."""

    row: int
    kind: Literal["title", "note", "head"]
    text: str


class GraphPicture(BaseModel):
    #: Where the graph's picture is served (api/reports.py report_spectrum_svg).
    url: str
    row: int
    #: 0 or 1: the sheet has two columns, each a graph wide.
    col: int


class GraphsSheet(BaseModel):
    """The sheet of average-spectrum graphs (spectrum_charts.py layout)."""

    name: str
    lines: list[GraphLine]
    pictures: list[GraphPicture]


class ReportSheets(BaseModel):
    product: str
    notes: str
    #: [label, value] lines above the summary table.
    facts: list[tuple[str, str]]
    summary_columns: list[str]
    summary_rows: list[list[Cell]]
    sheets: list[Sheet]
    #: Each sheet's data fingerprint, by name: what an edit is saved against.
    bases: dict[str, str] = {}
    #: Sheets edited on the page whose data has not changed since, by name:
    #: the grid's sheet JSON (grid_sheet.py), shown and exported in place of the built one.
    edits: dict[str, dict[str, Any]] = {}
    #: The average-spectrum graphs' sheet, after the others; None without any.
    graphs: Optional[GraphsSheet] = None


def _sheet_name(raw: str, taken: set[str]) -> str:
    base = "".join("-" if c in _BAD_SHEET_CHARS else c for c in raw).strip().strip("'") or "Test"
    base = base[:_SHEET_MAX]
    name, n = base, 2
    # Excel compares sheet names ignoring case.
    while name.lower() in taken:
        tail = f" ({n})"
        name = base[:_SHEET_MAX - len(tail)] + tail
        n += 1
    taken.add(name.lower())
    return name


def unit_label(e: Entry) -> str:
    return e.dut.nickname or e.dut.name or ""


def _added(e: Entry) -> str:
    # Stored as ISO seconds ("2026-11-16T13:30:05"): a space reads better in a
    # cell, and the text stays sortable.
    return e.added_at.replace("T", " ")


def _merge(order: list[str], names: list[str]) -> None:
    """Append the names not yet in `order`, keeping first-seen order."""
    for n in names:
        if n not in order:
            order.append(n)


def build_sheets(prod: Product) -> ReportSheets:
    entries = prod.entries
    number = {e.id: i for i, e in enumerate(entries, start=1)}

    groups: dict[str, list[Entry]] = {}
    for e in entries:
        groups.setdefault(e.test, []).append(e)

    taken = {SUMMARY_SHEET.lower()}
    sheets: list[Sheet] = []
    for test, runs in groups.items():
        setting_names: list[str] = []
        result_names: list[str] = []
        for e in runs:
            _merge(setting_names, [k for k, _ in e.settings if k not in HIDDEN_SETTINGS])
            _merge(result_names, e.columns)
        # A setting or result named like a run column (or each other) would
        # make two columns one; the later one is told apart by what it is.
        temp = any(e.temperature for e in runs)
        run_cols = RUN_COLUMNS + ([TEMP_COLUMN] if temp else [])
        fixed = set(run_cols)
        setting_cols = [f"{s} (setting)" if s in fixed else s for s in setting_names]
        fixed |= set(setting_cols)
        result_cols = [f"{c} (result)" if c in fixed else c for c in result_names]

        rows: list[list[Cell]] = []
        for e in runs:
            settings = dict(e.settings)
            head: list[Cell] = [e.dut.mac or "", unit_label(e), number[e.id], _added(e)]
            if temp:
                head.append(as_number(e.temperature))
            mid: list[Cell] = [settings.get(s, "") for s in setting_names]
            at = {c: i for i, c in enumerate(e.columns)}
            for r in e.rows:
                tail: list[Cell] = [r[at[c]] if c in at and at[c] < len(r) else None for c in result_names]
                rows.append(head + mid + tail)

        sheets.append(Sheet(
            test=test,
            name=_sheet_name(SHEET_NAMES.get(test) or runs[0].title, taken),
            title=runs[0].title,
            entry_ids=[e.id for e in runs],
            columns=run_cols + setting_cols + result_cols,
            rows=rows,
        ))

    macs = sorted({e.dut.mac for e in entries if e.dut.mac})
    dates = sorted(e.added_at[:10] for e in entries)
    facts: list[tuple[str, str]] = [("Product", prod.name)]
    if prod.notes:
        facts.append(("Notes", prod.notes))
    facts += [
        ("Runs", str(len(entries))),
        ("Units", ", ".join(macs) or wbk.BLANK),
        ("Period", (dates[0] if dates[0] == dates[-1] else f"{dates[0]} to {dates[-1]}") if dates else wbk.BLANK),
    ]
    sheet_of = {e.id: s.name for s in sheets for e in groups[s.test]}
    with_notes = any(e.note.strip() for e in entries)
    summary_rows: list[list[Cell]] = [
        [number[e.id], sheet_of[e.id], e.dut.mac or "", unit_label(e), _added(e),
         e.summary.points, e.summary.passed, e.summary.failed, e.summary.result]
        + ([e.note.strip()] if with_notes else [])
        for e in entries
    ]
    summary_columns = SUMMARY_COLUMNS + ([NOTE_COLUMN] if with_notes else [])
    bases = {SUMMARY_SHEET: _fingerprint([prod.name, facts, summary_columns, summary_rows])}
    for s in sheets:
        bases[s.name] = _fingerprint([s.columns, s.rows])
    edits = {n: e.sheet for n, e in prod.sheet_edits.items() if bases.get(n) == e.base}
    return ReportSheets(
        product=prod.name, notes=prod.notes, facts=facts,
        summary_columns=summary_columns,
        summary_rows=summary_rows, sheets=sheets, bases=bases, edits=edits,
    )


def _fingerprint(data: Any) -> str:
    """What a sheet was built from, so an edit is known to be of this data."""
    raw = json.dumps(data, default=str, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()[:32]


# --- workbook --------------------------------------------------------------

TITLE_FONT = Font(bold=True, size=18, color=wbk.INK)
FACT_FONT = Font(color=wbk.MUTED)
#: Who and when, beside the readings: quieter, as in the app's tables.
_CONTEXT = {"MAC", "Unit", "Run", "Added", TEMP_COLUMN}
_WIDE = {"MAC": 16, "Added": 20, "Unit": 14, "Test": 20}


def as_number(v: Any) -> Any:
    """A reading that arrived as text ("15.78", from an imported CSV) as the
    number it is: Excel flagged every such cell "number stored as text",
    left-aligned it, and would not sum or chart it."""
    if isinstance(v, str):
        t = v.strip()
        try:
            n = float(t)
        except ValueError:
            return v
        if t and n == n and n not in (float("inf"), float("-inf")):
            return int(n) if t.lstrip("+-").isdigit() else n
    return v


def _write_table(ws: Any, columns: list[str], rows: list[list[Cell]], top: int) -> None:
    wbk.write_header(ws, columns, row=top)
    for r, row in enumerate(rows, start=top + 1):
        for c, v in enumerate(row, start=1):
            # Not MAC: an all-digit MAC is an id, and "001122334455" would
            # lose its leading zeros.
            # Nor a note: "42" written as a note is what was written.
            keep = columns[c - 1] in ("MAC", NOTE_COLUMN)
            wbk.write_cell(ws, r, c, v if keep else as_number(v), columns[c - 1])
            if columns[c - 1] in _CONTEXT:
                ws.cell(row=r, column=c).font = wbk.MUTED_FONT
    wbk.style_body(ws, top + 1, top + len(rows), len(columns))
    wbk.page_setup(ws, top)
    wbk.set_widths(ws, columns)
    # Wider than their headers: a 12-digit MAC, a date and time, a nickname.
    for name, width in _WIDE.items():
        if name in columns:
            ws.column_dimensions[get_column_letter(columns.index(name) + 1)].width = width
    if NOTE_COLUMN in columns:
        c = columns.index(NOTE_COLUMN) + 1
        ws.column_dimensions[get_column_letter(c)].width = _NOTE_W
        for r in range(top + 1, top + len(rows) + 1):
            ws.cell(row=r, column=c).alignment = Alignment(wrap_text=True, vertical="top")
    last = top + len(rows)
    if columns:
        ws.auto_filter.ref = f"A{top}:{get_column_letter(len(columns))}{max(last, top)}"
    for name in ("Verdict", "Result"):
        if name in columns:
            _flag_verdict(ws, columns.index(name) + 1, top + 1, last)


def _flag_verdict(ws: Any, col: int, first: int, last: int) -> None:
    """The workbooks' red on a failed verdict and green on a pass, as rules
    so an edited cell follows (see backend/workbook.py's flag_bad_status)."""
    if last < first:
        return
    letter = get_column_letter(col)
    ref = f"${letter}{first}"
    cells = f"{letter}{first}:{letter}{last}"
    ws.conditional_formatting.add(
        cells, FormulaRule(formula=[f'LEFT(LOWER({ref}),4)="fail"'], fill=wbk.BAD_FILL, font=wbk.BAD_FONT),
    )
    ws.conditional_formatting.add(
        cells, FormulaRule(formula=[f'LEFT(LOWER({ref}),4)="pass"'], fill=wbk.GOOD_FILL, font=wbk.GOOD_FONT),
    )


def build_xlsx(prod: Product, app_version: str) -> bytes:
    rs = build_sheets(prod)
    wb = Workbook()
    ws = wb.active
    ws.title = SUMMARY_SHEET
    if SUMMARY_SHEET in rs.edits:
        grid_sheet.write_sheet(ws, rs.edits[SUMMARY_SHEET])
    else:
        _write_summary(ws, rs, app_version)
    for s in rs.sheets:
        ws = wb.create_sheet(s.name)
        if s.name in rs.edits:
            grid_sheet.write_sheet(ws, rs.edits[s.name])
            continue
        _write_table(ws, s.columns, s.rows, 1)
        # Header and the MAC column stay in view on a wide table.
        ws.freeze_panes = "B2"
    # Imported here: spectrum_charts reads this module.
    from .spectra import build_spectra
    from .spectrum_charts import add_to_workbook, charted
    add_to_workbook(wb, charted(build_spectra(prod)))

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _write_summary(ws: Any, rs: ReportSheets, app_version: str) -> None:
    title = ws.cell(row=1, column=1, value=f"{rs.product} test report")
    title.font = TITLE_FONT
    title.alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 32
    facts = rs.facts + [("App version", app_version)]
    # The facts as a quiet label and its value, not a bold block: the title
    # and the table are what the page is for.
    for i, (k, v) in enumerate(facts, start=2):
        ws.cell(row=i, column=1, value=k).font = FACT_FONT
        cell = ws.cell(row=i, column=2, value=as_number(v))
        cell.font = Font(color=wbk.INK)
        cell.alignment = Alignment(horizontal="left")
    top = len(facts) + 3
    _write_table(ws, rs.summary_columns, rs.summary_rows, top)
    # The facts' labels sit over the narrow Run column.
    ws.column_dimensions["A"].width = max(ws.column_dimensions["A"].width or 0, 14)
    ws.freeze_panes = f"A{top + 1}"
