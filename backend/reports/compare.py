"""A unit comparison as an Excel workbook: what the Compare page shows.

The page works the comparison out (frontend/src/tests/reports/compareRuns.ts)
and sends it here as finished tables: the overview -- average, min and max
of each test type, per unit and over all units -- and, per test compared,
its point-by-point table. This side only lays them out, in the report
workbook's style (workbook.py), and draws each compared test as a native
Excel chart of its units, so the graph in the file is one the reader can
restyle, resize and read values off, not a picture.
"""
from __future__ import annotations

from io import BytesIO
from typing import Optional

from openpyxl import Workbook
from openpyxl.chart import Reference, ScatterChart, Series
from openpyxl.styles import Alignment, Font
from pydantic import BaseModel, Field

from .. import workbook as wbk
from .models import Cell
from .sheets import FACT_FONT, RUN_COLUMNS, SHEET_NAMES, TITLE_FONT, _sheet_name, as_number

#: Where a sheet's table starts: under its title and the line that says what
#: it is.
_TOP = 4
#: The chart's size in Excel's units (cm).
_CHART_W = 22.0
_CHART_H = 11.0


class CompareChart(BaseModel):
    """A line per unit: the table's column `x` across, each of `ys` a line."""

    x: int = Field(ge=0)
    ys: list[int] = Field(min_length=1, max_length=40)
    title: str = Field(default="", max_length=200)
    x_title: str = Field(default="", max_length=100)
    y_title: str = Field(default="", max_length=100)


class CompareSheet(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    #: One line under the title: the test, the value and the reference.
    subtitle: str = Field(default="", max_length=500)
    columns: list[str] = Field(..., min_length=1, max_length=200)
    rows: list[list[Cell]] = Field(default_factory=list, max_length=50_000)
    #: Rows to set in bold: an "All units" line, the worst-difference line.
    bold_rows: list[int] = Field(default_factory=list, max_length=50_000)
    chart: Optional[CompareChart] = None


class CompareWorkbookIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    sheets: list[CompareSheet] = Field(..., min_length=1, max_length=60)


def build_compare_xlsx(req: CompareWorkbookIn) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    taken: set[str] = set()
    for s in req.sheets:
        ws = wb.create_sheet(_sheet_name(s.name, taken))
        head = ws.cell(row=1, column=1, value=req.title if not wb.index(ws) else s.name)
        head.font = TITLE_FONT
        head.alignment = Alignment(vertical="center")
        ws.row_dimensions[1].height = 32
        if s.subtitle:
            ws.cell(row=2, column=1, value=s.subtitle).font = FACT_FONT

        wbk.write_header(ws, s.columns, row=_TOP)
        bold = set(s.bold_rows)
        for r, row in enumerate(s.rows, start=_TOP + 1):
            for c, v in enumerate(row, start=1):
                wbk.write_cell(ws, r, c, as_number(v), s.columns[c - 1])
                if r - _TOP - 1 in bold:
                    ws.cell(row=r, column=c).font = Font(bold=True, color=wbk.INK)
        wbk.style_body(ws, _TOP + 1, _TOP + len(s.rows), len(s.columns))
        wbk.page_setup(ws, _TOP)
        wbk.set_widths(ws, s.columns)
        ws.freeze_panes = f"B{_TOP + 1}"

        ch = s.chart
        if ch and s.rows and ch.x < len(s.columns) and all(y < len(s.columns) for y in ch.ys):
            chart = ScatterChart()
            chart.title = ch.title or None
            chart.style = 13
            chart.x_axis.title = ch.x_title or s.columns[ch.x]
            chart.y_axis.title = ch.y_title or None
            chart.height, chart.width = _CHART_H, _CHART_W
            chart.legend.position = "b"
            # Axes that show their numbers: openpyxl's default hides them.
            chart.x_axis.delete = False
            chart.y_axis.delete = False
            first, last = _TOP + 1, _TOP + len(s.rows)
            xs = Reference(ws, min_col=ch.x + 1, min_row=first, max_row=last)
            for y in ch.ys:
                ref = Reference(ws, min_col=y + 1, min_row=_TOP, max_row=last)
                series = Series(ref, xs, title_from_data=True)
                series.marker.symbol = "circle"
                series.marker.size = 5
                series.smooth = False
                chart.series.append(series)
            # Beside the table, at its top, so both are in view at once.
            ws.add_chart(chart, f"{wbk.get_column_letter(len(s.columns) + 2)}{_TOP}")

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


# --- reading results back in -----------------------------------------------

#: What the Compare page loads from a file: a run, as a report entry holds it.
class ImportedRun(BaseModel):
    test: str
    title: str
    columns: list[str]
    rows: list[list[Cell]]
    mac: Optional[str] = None
    unit: Optional[str] = None
    added: Optional[str] = None
    #: The run's settings, as a report holds them: [name, value].
    settings: list[tuple[str, str]] = []


#: Sheets that are not a test's results: the report's own summary and spectra
#: (spectrum_charts.py DATA_SHEET), and this
#: module's overview (a comparison loaded back in compares its sources, not
#: itself).
_NOT_RESULTS = {"summary", "overview", "spectrum graphs", "spectrum data"}
#: How far down a sheet its header row is looked for: row 1 on a report's
#: test sheets, under a title on others.
_HEADER_SCAN = 12


def _header_row(ws) -> tuple[int, list[str]] | None:
    """The first row that reads as a header: text in its first cells."""
    for r, row in enumerate(ws.iter_rows(min_row=1, max_row=_HEADER_SCAN, values_only=True), start=1):
        cells = [c for c in row if c is not None and str(c).strip() != ""]
        if len(cells) >= 2 and all(isinstance(c, str) for c in cells):
            names = [str(c).strip() if c is not None else "" for c in row]
            while names and names[-1] == "":
                names.pop()
            return r, names
    return None


def _is_number(v: str) -> bool:
    try:
        float(v.strip())
        return True
    except ValueError:
        return False


def parse_results_xlsx(data: bytes, filename: str = "") -> list[ImportedRun]:
    """The runs a results workbook holds.

    A product report's export (reports/sheets.py) is read back run by run:
    each test sheet's rows, split on its MAC and Run columns, with the unit
    and date they carry. Any other sheet with a header row -- a test page's
    own export -- is one run, named after the file.
    """
    from openpyxl import load_workbook

    by_sheet_name = {v.lower(): k for k, v in SHEET_NAMES.items()}
    wb = load_workbook(BytesIO(data), read_only=True, data_only=True)
    runs: list[ImportedRun] = []
    stem = filename.rsplit(".", 1)[0] or "file"
    for ws in wb.worksheets:
        base = ws.title.split(" (")[0].strip()
        if base.lower() in _NOT_RESULTS:
            continue
        found = _header_row(ws)
        if found is None:
            continue
        top, header = found
        n = len(header)
        body = [
            list(row[:n]) + [None] * (n - len(row[:n]))
            for row in ws.iter_rows(min_row=top + 1, values_only=True)
            if any(c is not None and str(c).strip() != "" for c in row[:n])
        ]
        if not body:
            continue
        test = by_sheet_name.get(base.lower(), f"sheet:{base.lower()}")
        if header[:len(RUN_COLUMNS)] == RUN_COLUMNS:
            # A report's test sheet: a run per (MAC, Run), in sheet order. The
            # run's settings sit between Added and its results, as text ("400
            # ms", "B2, B4"); the results start at the first number column.
            # Back in the run's settings, so its table is the test's own and
            # lines up with the same test added from its page.
            k = len(RUN_COLUMNS)
            while k < n and all(v is None or (isinstance(v, str) and not _is_number(v)) for v in (r[k] for r in body)):
                k += 1
            setting_names = header[len(RUN_COLUMNS):k]
            cols = header[k:]
            order: list[tuple] = []
            groups: dict[tuple, list[list[Cell]]] = {}
            for row in body:
                key = (row[0], row[2])
                if key not in groups:
                    order.append(key)
                    groups[key] = []
                groups[key].append([as_number(v) for v in row[k:]])
            first = {(row[0], row[2]): row for row in reversed(body)}
            for key in order:
                head = first[key]
                runs.append(ImportedRun(
                    test=test, title=base, columns=cols, rows=groups[key],
                    mac=str(head[0]) if head[0] else None, unit=str(head[1]) if head[1] else None,
                    added=str(head[3]) if head[3] else None,
                    settings=[
                        (name.removesuffix(" (setting)"), str(head[len(RUN_COLUMNS) + i]))
                        for i, name in enumerate(setting_names) if head[len(RUN_COLUMNS) + i] not in (None, "")
                    ],
                ))
        else:
            runs.append(ImportedRun(
                test=test, title=base, columns=header, rows=[[as_number(v) for v in row] for row in body],
                unit=stem if len(wb.worksheets) == 1 else f"{stem} · {base}",
            ))
    if not runs:
        raise ValueError("no results table found in this workbook")
    return runs
