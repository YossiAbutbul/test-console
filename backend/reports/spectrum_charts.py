"""The average spectra (spectra.py) inside a report's workbook.

Each point is a native Excel chart -- a thin line per unit, the average in
heavy black, in dBm on an analyzer's 10 dB grid. All of them are on one sheet
after the results, a section per test: under each test's own table they were
below what a reader scrolls to, and spread over the workbook. The values they
draw are the last sheet.

One layout (`layout`) places them in the app's workbook, the ATP file and the
Reports page, which draws the charts as SVG pictures: its grid (FortuneSheet)
shows pictures over cells, and has no charts of ours.
"""

from __future__ import annotations

import io
import math
import posixpath
import zipfile
from typing import Any, Callable, NamedTuple, Optional
from xml.sax.saxutils import escape

from lxml import etree
from openpyxl.chart import Reference, ScatterChart, Series
from openpyxl.chart.legend import LegendEntry
from openpyxl.chart.text import RichText
from openpyxl.drawing.text import Paragraph, RichTextProperties
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.xml.functions import tostring

from .. import workbook as wbk
from .atp import Filled, sheet_of
from .sheets import GraphLine, GraphPicture, GraphsSheet
from .spectra import PointSpectra, ReportSpectra

GRAPHS_SHEET = "Spectrum graphs"
DATA_SHEET = "Spectrum data"
#: A chart's size in pixels and the gap to the next. The page draws them to
#: the same numbers (frontend/src/tests/reports/sheetView.ts CHART_*).
CHART_W, CHART_H, GAP = 560, 320, 14
_EMU = 9525
#: Told apart on white, and none of them the average's black.
#: The marker, told apart from the average it sits on.
MARKER_COLOR = "E00000"
UNIT_COLORS = ["2F6FDE", "D9822B", "8E44AD", "17A2A2", "D6336C", "6B8E23", "8D6E63", "5C7CFA"]


def _levels(p: PointSpectra) -> tuple[int, int]:
    """80 dB under the first whole 10 dB step 5 dB above the highest peak, as
    the page's traces are ranged (frontend ui/chart/traceChart.ts), and one
    division more on top, for the marker's text. Further down when the marker
    is in the noise: resource blocks can sit away from the tested centre."""
    top = math.ceil((max(u.peak_dbm for u in p.units) + 5) / 10) * 10
    low = top - 80
    if p.marker:
        low = min(low, math.floor((p.marker.dbm - 1) / 10) * 10)
    return low, top + 10


def chart_title(p: PointSpectra) -> str:
    # The test first: CW, modulated and voltage sweeps share a template sheet.
    n = len(p.units)
    temp = f"{p.temperature} °C" if p.temperature else ""
    return " · ".join(filter(None, [p.title, p.point, temp, f"average of {n} unit{'' if n == 1 else 's'}"]))


def _unit_name(u: Any) -> str:
    return f"{u.label} ({u.name})" if u.name else u.label


#: Graphs a test can have in the sheets. A Mode Sweep or a Load Pull can have
#: a point per combination, hundreds of them: that many graphs and columns
#: make a workbook nobody can open, and the dialog shows them one by one.
MAX_CHARTS = 150
#: The data sheet's columns; Excel has 16384.
_MAX_COLUMNS = 16_000


def charted(rs: ReportSpectra) -> ReportSpectra:
    """The points the sheets draw: whole tests, so one is never cut short
    without a word. The rest are named in `not_in_sheets`."""
    by_test: dict[str, list[PointSpectra]] = {}
    for p in rs.points:
        by_test.setdefault(p.test, []).append(p)
    points: list[PointSpectra] = []
    left_out: list[str] = []
    cols = 0
    for ps in by_test.values():
        need = sum(_block_width(p) for p in ps)
        if len(ps) > MAX_CHARTS or cols + need > _MAX_COLUMNS:
            left_out.append(ps[0].title)
            continue
        cols += need
        points += ps
    return rs.model_copy(update={"points": points, "not_in_sheets": left_out})


# --- the graphs' sheet ---------------------------------------------------------

#: Excel's default row, in pixels.
_ROW_PX = 20
#: The sheet's two columns, each as wide as a chart and its gap, in Excel's
#: characters (7 px): a chart starts at a cell's corner, so its place is the
#: same whatever pads a column by a pixel or two.
_COL_W = (CHART_W + GAP) / 7


class Look(NamedTuple):
    """How a line of the sheet is written: points, and colours as RRGGBB."""

    size: float
    color: str
    height: Optional[float] = None
    bold: bool = False
    italic: bool = False
    fill: Optional[str] = None
    rule: Optional[str] = None


#: As the lab's ATP template titles its own sheets and sections.
ATP_LOOKS = {
    "title": Look(16, "1F3864", 27.95, bold=True),
    "note": Look(11, "595959", italic=True),
    "head": Look(13, "1F3864", 21.95, bold=True, rule="1F3864"),
}
#: The template's tabs are Office's accents, one a test; this is the next.
_ATP_TAB = "FFC000"
#: As the app's workbooks: the Summary's title, and a table's header row.
APP_LOOKS = {
    "title": Look(18, wbk.INK, 32, bold=True),
    "note": Look(11, wbk.MUTED),
    "head": Look(11, "FFFFFF", 20, bold=True, fill=wbk.HEADER_BG),
}


def layout(
    rs: ReportSpectra, rank: Optional[Callable[[str], int]] = None,
) -> tuple[list[GraphLine], list[tuple[int, int, int]]]:
    """The sheet's text lines, and each chart as (point, row, column): a
    section per test, two charts to a row by frequency and temperature. Rows
    and columns from 0, the first being the first with anything in it.

    Tests in the report's order, or by `rank`."""
    order = list(dict.fromkeys(p.test for p in rs.points))
    lines = [
        GraphLine(row=0, kind="title", text="Spectrum graphs"),
        GraphLine(row=1, kind="note", text="Each measured point as the spectrum analyzer showed it: a thin line per unit, the average "
                                           "in black. The marker is the tested frequency, with the units' average power."),
    ]
    if rs.not_in_sheets:
        lines.append(GraphLine(row=2, kind="note", text=f"Not here, over {MAX_CHARTS} points: {', '.join(rs.not_in_sheets)}. "
                                                        "Average spectrum in the app has them."))
    if rank is not None:
        order.sort(key=rank)
    row = len(lines) + 1
    places: list[tuple[int, int, int]] = []
    rows = math.ceil((CHART_H + GAP) / _ROW_PX)
    for test in order:
        points = [i for i, p in enumerate(rs.points) if p.test == test]
        n = len(points)
        lines.append(GraphLine(row=row, kind="head", text=f"{rs.points[points[0]].title}  ({n} point{'' if n == 1 else 's'})"))
        row += 2
        places += [(i, row + (k // 2) * rows, k % 2) for k, i in enumerate(points)]
        row += math.ceil(n / 2) * rows + 1
    return lines, places


def _write_graphs(ws: Any, lines: list[GraphLine], looks: dict[str, Look], first: int) -> None:
    """The sheet's text in openpyxl, from 1-based column `first`."""
    ws.sheet_view.showGridLines = False
    for c in (first, first + 1):
        ws.column_dimensions[get_column_letter(c)].width = _COL_W
    for line in lines:
        k = looks[line.kind]
        ws.cell(row=line.row + 1, column=first, value=line.text)
        if k.height:
            ws.row_dimensions[line.row + 1].height = k.height
        for c in (first, first + 1):
            cell = ws.cell(row=line.row + 1, column=c)
            cell.font = Font(name="Calibri", size=k.size, bold=k.bold, italic=k.italic, color=k.color)
            cell.alignment = Alignment(vertical="center")
            if k.fill:
                cell.fill = PatternFill("solid", start_color=k.fill, end_color=k.fill)
            if k.rule:
                cell.border = Border(bottom=Side(style="medium", color=k.rule))


def graphs_sheet(rs: ReportSpectra, url: Callable[[int], str]) -> Optional[GraphsSheet]:
    """The app's own graphs sheet as the page draws it."""
    if not rs.points:
        return None
    lines, places = layout(rs)
    return GraphsSheet(name=GRAPHS_SHEET, lines=lines,
                       pictures=[GraphPicture(url=url(i), row=r, col=c) for i, r, c in places])


# --- the data sheet ----------------------------------------------------------

def data_columns(rs: ReportSpectra) -> list[tuple[list[str], list[float]]]:
    """The data sheet's columns: (three header lines, values). A block per
    point -- frequency, average, each unit, the marker -- with a blank column
    between."""
    out: list[tuple[list[str], list[float]]] = []
    for p in rs.points:
        n = len(p.mean_dbm)
        step = (p.stop_hz - p.start_hz) / (n - 1)
        note = p.capture + (" · path loss added" if p.loss_added else "")
        out.append(([chart_title(p), note, "Freq [MHz]"],
                    [round((p.start_hz + i * step) / 1e6, 6) for i in range(n)]))
        out.append((["", "", "Average [dBm]"], p.mean_dbm))
        out += [(["", "", _unit_name(u)], u.dbm) for u in p.units]
        if p.marker:
            # Its text over it: the chart's label is this cell.
            out += [([p.marker.text, "", "Marker [MHz]"], [p.marker.freq_mhz]), (["", "", "Marker [dBm]"], [p.marker.dbm])]
        out.append((["", "", ""], []))
    return out[:-1]


#: The data sheet's header lines, over the values.
_HEAD = 3


def _first_col(rs: ReportSpectra, i: int) -> int:
    """The 1-based column point `i`'s block starts at."""
    return 1 + sum(_block_width(p) for p in rs.points[:i])


def _block_width(p: PointSpectra) -> int:
    """Frequency, average, the units, the marker's two, and a blank one."""
    return len(p.units) + 3 + (2 if p.marker else 0)


def _one_line_labels(chart: ScatterChart) -> None:
    """Its data labels kept on one line: Excel folds one at a fifth of the
    chart's width unless told not to, and openpyxl reads wrap="none" as unset.
    Put on the object: openpyxl does not write a subclass's own elements."""
    write = chart._write

    def unwrapped() -> Any:
        tree = write()
        for labels in (el for el in tree.iter() if etree.QName(el).localname == "dLbls"):
            for body in (el for el in labels.iter() if etree.QName(el).localname == "bodyPr"):
                body.set("wrap", "none")
        return tree

    chart._write = unwrapped


def make_chart(rs: ReportSpectra, i: int) -> ScatterChart:
    p = rs.points[i]
    c0 = _first_col(rs, i)
    first, last = _HEAD + 1, _HEAD + len(p.mean_dbm)

    def ref(col: int, top: int) -> Reference:
        a = get_column_letter(col)
        return Reference(range_string=f"'{DATA_SHEET}'!${a}${top}:${a}${last}")

    chart = ScatterChart()
    chart.style = 2
    chart.scatterStyle = "lineMarker"
    chart.title = chart_title(p)
    chart.title.tx.rich.p[0].pPr = _text(1000, bold=True)
    chart.width, chart.height = CHART_W * 2.54 / 96, CHART_H * 2.54 / 96
    chart.legend.position = "b"
    # Said outright: left out, Excel draws the title and the legend over the plot.
    chart.title.overlay = chart.legend.overlay = False
    # Their places said too: Excel gave the legend a line per unit when it
    # chose to, and what was left for the graph was a strip.
    chart.layout = _place(0.09, 0.15, 0.88, 0.58, inner=True)
    chart.legend.txPr = RichText(bodyPr=RichTextProperties(), p=[Paragraph(pPr=_text(900), endParaRPr=None)])
    chart.legend.layout = _place(0.04, 0.86, 0.92, 0.13)
    chart.roundedCorners = False
    lo, hi = _levels(p)
    x, y = chart.x_axis, chart.y_axis
    x.title, y.title = "MHz", "dBm"
    for ax in (x, y):
        ax.delete = False  # openpyxl hides the axes by default
        ax.title.tx.rich.p[0].pPr = _text(900)
        ax.title.overlay = False
        ax.majorGridlines = _gridlines()
    x.number_format = "0.0##"
    x.scaling.min, x.scaling.max = p.start_hz / 1e6, p.stop_hz / 1e6
    x.majorUnit = (p.stop_hz - p.start_hz) / 1e6 / 10
    y.number_format = "0"
    y.scaling.min, y.scaling.max, y.majorUnit = lo, hi, 10
    # Levels are mostly under 0 dBm: the frequency axis would otherwise run
    # through the plot at 0.
    x.tickLblPos = "low"
    y.crosses = "min"
    x.crosses = "min"
    # The average last, drawn over the units.
    for k, col in [*enumerate(range(c0 + 2, c0 + 2 + len(p.units))), (-1, c0 + 1)]:
        # Named as short as they can be told apart: with MAC and nickname both,
        # five units' names ran out of the legend. The data sheet has both.
        s = Series(ref(col, first), ref(c0, first), title="Average" if k < 0 else p.units[k].name or p.units[k].label)
        s.marker.symbol = "none"
        s.smooth = False
        ln = s.graphicalProperties.line
        ln.solidFill = "000000" if k < 0 else UNIT_COLORS[k % len(UNIT_COLORS)]
        ln.width = 25_400 if k < 0 else 9_525  # EMU: 2 pt and 0.75 pt
        chart.series.append(s)
    if p.marker:
        chart.series.append(_marker_series(c0 + 2 + len(p.units), first))
        # Its text is on the graph already.
        chart.legend.legendEntry = [LegendEntry(idx=len(p.units) + 1, delete=True)]
        _one_line_labels(chart)
        # A first value kept beside each reference: Excel puts the hidden
        # legend line back when it opens series that have none.
        x0 = p.start_hz / 1e6
        firsts = [*((x0, u.dbm[0]) for u in p.units), (x0, p.mean_dbm[0]), (p.marker.freq_mhz, p.marker.dbm)]
        for s, (fx, fy) in zip(chart.series, firsts):
            s.xVal.numRef.numCache, s.yVal.numRef.numCache = _cache(fx), _cache(fy)
    return chart


def _cache(v: float) -> Any:
    from openpyxl.chart.data_source import NumData, NumVal
    return NumData(formatCode="General", ptCount=1, pt=[NumVal(idx=0, v=v)])


def _place(x: float, y: float, w: float, h: float, inner: bool = False) -> Any:
    """A part of the chart placed by hand, in fractions of it."""
    from openpyxl.chart.layout import Layout, ManualLayout
    return Layout(manualLayout=ManualLayout(
        layoutTarget="inner" if inner else None, xMode="edge", yMode="edge", x=x, y=y, w=w, h=h))


def _marker_series(col: int, row: int) -> Any:
    """The marker: one point, labelled with its series' name."""
    from openpyxl.chart.label import DataLabelList
    from openpyxl.chart.shapes import GraphicalProperties
    from openpyxl.chart.series import SeriesLabel
    from openpyxl.chart.data_source import StrRef

    def ref(c: int, r: int) -> Reference:
        a = get_column_letter(c)
        return Reference(range_string=f"'{DATA_SHEET}'!${a}${r}:${a}${r}")

    s = Series(ref(col + 1, row), ref(col, row))
    s.tx = SeriesLabel(strRef=StrRef(f"'{DATA_SHEET}'!${get_column_letter(col)}$1"))
    s.smooth = False
    s.graphicalProperties.line.noFill = True
    s.marker.symbol, s.marker.size = "diamond", 9
    s.marker.graphicalProperties = GraphicalProperties(solidFill=MARKER_COLOR)
    s.marker.graphicalProperties.line.solidFill = "FFFFFF"
    look = _text(900, bold=True)
    look.defRPr.solidFill = MARKER_COLOR
    s.dLbls = DataLabelList(
        dLblPos="t", showSerName=True, showVal=False, showCatName=False, showLegendKey=False,
        showPercent=False, showBubbleSize=False,
        txPr=RichText(bodyPr=RichTextProperties(), p=[Paragraph(pPr=look, endParaRPr=None)]),
    )
    return s


def _text(size: int, bold: bool = False) -> Any:
    from openpyxl.drawing.text import CharacterProperties, ParagraphProperties
    return ParagraphProperties(defRPr=CharacterProperties(sz=size, b=bold))


def _gridlines() -> Any:
    from openpyxl.chart.axis import ChartLines
    from openpyxl.chart.shapes import GraphicalProperties
    g = ChartLines(spPr=GraphicalProperties())
    g.spPr.line.solidFill = "D9D9D9"
    g.spPr.line.width = 6_350
    return g


# --- the app's workbook --------------------------------------------------------

def add_to_workbook(wb: Any, rs: ReportSpectra) -> None:
    """The graphs' sheet and the data sheet, in a workbook still open in
    openpyxl (sheets.py build_xlsx)."""
    if not rs.points:
        return
    ws = wb.create_sheet(GRAPHS_SHEET)
    lines, places = layout(rs)
    wbk.page_setup(ws)
    _write_graphs(ws, lines, APP_LOOKS, 1)
    for i, row, col in places:
        chart = make_chart(rs, i)
        chart.anchor = _anchor(col, row)
        ws.add_chart(chart)
    data = wb.create_sheet(DATA_SHEET)
    for c, (head, values) in enumerate(data_columns(rs), start=1):
        for r, v in enumerate([*head, *values], start=1):
            if v != "":
                data.cell(row=r, column=c, value=v)
        if head[2]:
            data.column_dimensions[get_column_letter(c)].width = max(12, len(head[2]) + 2)
    for r in (1, _HEAD):
        for cell in data[r]:
            cell.font = Font(bold=True, color=wbk.INK)
    data.freeze_panes = f"A{_HEAD + 1}"


def _anchor(col: int, row: int) -> Any:
    from openpyxl.drawing.spreadsheet_drawing import AnchorMarker, OneCellAnchor
    from openpyxl.drawing.xdr import XDRPositiveSize2D
    return OneCellAnchor(
        _from=AnchorMarker(col=col, colOff=0, row=row, rowOff=0),
        ext=XDRPositiveSize2D(CHART_W * _EMU, CHART_H * _EMU),
    )


# --- the ATP workbook ------------------------------------------------------------

_S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
_CT = "http://schemas.openxmlformats.org/package/2006/content-types"
_XDR = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
_EMPTY_RELS = f'<Relationships xmlns="{_PKG}"/>'.encode()
_EMPTY_DRAWING = (f'<xdr:wsDr xmlns:xdr="{_XDR}" '
                  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"/>').encode()


def add_to_atp(data: bytes, f: Filled, rs: ReportSpectra) -> bytes:
    """The filled template's file with the graphs' and the data sheet added.

    Added part by part, as atp.write_filled patches it: saving the template
    through openpyxl would drop the conditional formats it does not read."""
    if not rs.points:
        return data
    src = zipfile.ZipFile(io.BytesIO(data))
    parts = {i.filename: src.read(i.filename) for i in src.infolist()}
    pk = _Package(parts)
    lines, places = layout(rs, _template_rank(f))
    graphs = pk.add_sheet(GRAPHS_SHEET, _graphs_xml(lines, {k: pk.style(v) for k, v in ATP_LOOKS.items()}))
    pk.add_sheet(DATA_SHEET, _data_xml(rs))
    pk.draw(graphs, [
        (pk.new_part("xl/charts/chart{}.xml", tostring(make_chart(rs, i)._write()),
                     "application/vnd.openxmlformats-officedocument.drawingml.chart+xml"),
         _ATP_COL - 1 + col, row, chart_title(rs.points[i]))
        for i, row, col in places
    ])
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for name, body in pk.finish().items():
            dst.writestr(name, body)
    return out.getvalue()


#: The 1-based column the template's sheets start at, past a narrow margin.
_ATP_COL = 2
_ATP_MARGIN_W = 2


def _template_rank(f: Filled) -> Callable[[str], int]:
    """Tests in the order of the template's sheets: power, frequency,
    bandwidth, by radio. One the template has no sheet for comes last."""
    at = {ws.title: i for i, ws in enumerate(f.workbook.worksheets)}
    return lambda test: at.get(sheet_of(f.workbook, test) or "", len(at))


def _graphs_xml(lines: list[GraphLine], style: dict[str, int]) -> bytes:
    a, b = get_column_letter(_ATP_COL), get_column_letter(_ATP_COL + 1)
    rows = []
    for x in lines:
        r, s, ht = x.row + 1, style[x.kind], ATP_LOOKS[x.kind].height
        size = f' ht="{ht}" customHeight="1"' if ht else ""
        rows.append(f'<row r="{r}"{size}><c r="{a}{r}" s="{s}" t="inlineStr"><is><t xml:space="preserve">{escape(x.text)}</t></is></c>'
                    f'<c r="{b}{r}" s="{s}"/></row>')
    return (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="{_S}" xmlns:r="{_R}">'
        f'<sheetPr><tabColor rgb="FF{_ATP_TAB}"/><pageSetUpPr fitToPage="1"/></sheetPr>'
        f'<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>'
        f'<sheetFormatPr defaultRowHeight="15"/>'
        f'<cols><col min="1" max="{_ATP_COL - 1}" width="{_ATP_MARGIN_W}" customWidth="1"/>'
        f'<col min="{_ATP_COL}" max="{_ATP_COL + 1}" width="{_COL_W}" customWidth="1"/></cols>'
        f'<sheetData>{"".join(rows)}</sheetData>'
        f'<pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>'
        f'<pageSetup orientation="landscape" fitToHeight="0"/></worksheet>'
    ).encode()


def _data_xml(rs: ReportSpectra) -> bytes:
    cols = data_columns(rs)
    letters = [get_column_letter(c) for c in range(1, len(cols) + 1)]
    n = _HEAD + max(len(v) for _, v in cols)
    rows = []
    for r in range(1, n + 1):
        cells = []
        for a, (head, values) in zip(letters, cols):
            if r <= _HEAD:
                if head[r - 1]:
                    cells.append(f'<c r="{a}{r}" t="inlineStr"><is><t>{escape(head[r - 1])}</t></is></c>')
            elif r - _HEAD <= len(values):
                cells.append(f'<c r="{a}{r}"><v>{values[r - _HEAD - 1]!r}</v></c>')
        rows.append(f'<row r="{r}">{"".join(cells)}</row>')
    widths = "".join(
        f'<col min="{c}" max="{c}" width="{max(12, len(h[2]) + 2)}" customWidth="1"/>'
        for c, (h, _) in enumerate(cols, start=1) if h[2]
    )
    return (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="{_S}" xmlns:r="{_R}">'
        f'<sheetViews><sheetView workbookViewId="0"><pane ySplit="{_HEAD}" topLeftCell="A{_HEAD + 1}" '
        f'activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
        f'<cols>{widths}</cols><sheetData>{"".join(rows)}</sheetData></worksheet>'
    ).encode()


def _xml(root: Any) -> bytes:
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


class _Package:
    """An .xlsx as its parts, with parts and the links between them added."""

    def __init__(self, parts: dict[str, bytes]) -> None:
        self.parts = parts
        self.types = etree.fromstring(parts["[Content_Types].xml"])

    def new_part(self, pattern: str, body: bytes, kind: str) -> str:
        n = 1
        while pattern.format(n) in self.parts:
            n += 1
        name = pattern.format(n)
        self.parts[name] = body
        etree.SubElement(self.types, f"{{{_CT}}}Override", PartName=f"/{name}", ContentType=kind)
        return name

    def link(self, owner: str, target: str, kind: str) -> str:
        """A relationship from one part to another; its id."""
        d, name = posixpath.split(owner)
        rels = f"{d}/_rels/{name}.rels"
        root = etree.fromstring(self.parts.get(rels, _EMPTY_RELS))
        taken = {r.get("Id") for r in root}
        n = 1
        while f"rId{n}" in taken:
            n += 1
        etree.SubElement(root, f"{{{_PKG}}}Relationship", Id=f"rId{n}", Type=f"{_R}/{kind}", Target=f"/{target}")
        self.parts[rels] = _xml(root)
        return f"rId{n}"

    def add_sheet(self, name: str, body: bytes) -> str:
        part = self.new_part("xl/worksheets/sheet{}.xml", body,
                             "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml")
        rid = self.link("xl/workbook.xml", part, "worksheet")
        wb = etree.fromstring(self.parts["xl/workbook.xml"])
        sheets = wb.find(f"{{{_S}}}sheets")
        sid = max(int(s.get("sheetId")) for s in sheets) + 1
        etree.SubElement(sheets, f"{{{_S}}}sheet", {"name": name, "sheetId": str(sid), f"{{{_R}}}id": rid})
        self.parts["xl/workbook.xml"] = _xml(wb)
        return part

    def style(self, k: Look) -> int:
        """A cell style added to the workbook's; its number."""
        root = etree.fromstring(self.parts["xl/styles.xml"])

        def add(group: str, xml: str) -> int:
            el = root.find(f"{{{_S}}}{group}")
            el.append(etree.fromstring(xml.replace(">", f' xmlns="{_S}">', 1)))
            el.set("count", str(len(el)))
            return len(el) - 1

        font = add("fonts", f'<font >{"<b/>" if k.bold else ""}{"<i/>" if k.italic else ""}<sz val="{k.size}"/>'
                            f'<color rgb="FF{k.color}"/><name val="Calibri"/><family val="2"/></font>')
        rule = f'<bottom style="medium"><color rgb="FF{k.rule}"/></bottom>' if k.rule else "<bottom/>"
        border = add("borders", f"<border ><left/><right/><top/>{rule}<diagonal/></border>")
        xf = add("cellXfs", f'<xf numFmtId="0" fontId="{font}" fillId="0" borderId="{border}" xfId="0" applyFont="1" '
                            f'applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>')
        self.parts["xl/styles.xml"] = _xml(root)
        return xf

    def draw(self, sheet: str, frames: list[tuple[str, int, int, str]]) -> None:
        """Charts on an added sheet: (chart part, column, row, title)."""
        root = etree.fromstring(self.parts[sheet])
        drawing = self.new_part("xl/drawings/drawing{}.xml", _EMPTY_DRAWING,
                                "application/vnd.openxmlformats-officedocument.drawing+xml")
        etree.SubElement(root, f"{{{_S}}}drawing", {f"{{{_R}}}id": self.link(sheet, drawing, "drawing")})
        self.parts[sheet] = _xml(root)
        dr = etree.fromstring(self.parts[drawing])
        for n, (chart, col, row, title) in enumerate(frames, start=1):
            rid = self.link(drawing, chart, "chart")
            dr.append(etree.fromstring(
                f'<xdr:oneCellAnchor xmlns:xdr="{_XDR}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                f'<xdr:from><xdr:col>{col}</xdr:col><xdr:colOff>0</xdr:colOff>'
                f'<xdr:row>{row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>'
                f'<xdr:ext cx="{CHART_W * _EMU}" cy="{CHART_H * _EMU}"/>'
                f'<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr>'
                f'<xdr:cNvPr id="{n + 1}" name="Spectrum {n}" descr="{escape(title, {chr(34): "&quot;"})}"/>'
                f'<xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>'
                f'<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>'
                f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">'
                f'<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="{_R}" r:id="{rid}"/>'
                f'</a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>'
            ))
        self.parts[drawing] = _xml(dr)

    def finish(self) -> dict[str, bytes]:
        self.parts["[Content_Types].xml"] = _xml(self.types)
        return self.parts


# --- the page --------------------------------------------------------------------

def add_to_atp_view(f: Filled, rs: ReportSpectra, url: Callable[[int], str]) -> dict[str, list[dict[str, Any]]]:
    """The graphs' sheet put into the filled template the page is drawn from,
    and its pictures in the form atp_view.pictures gives the template's own."""
    if not rs.points:
        return {}
    lines, places = layout(rs, _template_rank(f))
    ws = f.workbook.create_sheet(GRAPHS_SHEET)
    ws.sheet_properties.tabColor = _ATP_TAB
    ws.column_dimensions["A"].width = _ATP_MARGIN_W
    _write_graphs(ws, lines, ATP_LOOKS, _ATP_COL)
    # What the page shows are the evaluator's values, not the sheet's.
    f.book.cells[ws.title] = {(r, c): x.value for (r, c), x in ws._cells.items()}
    return {ws.title: [
        {"src": url(i), "from": (_ATP_COL - 1 + col, row, 0.0, 0.0), "size": (CHART_W, CHART_H)}
        for i, row, col in places
    ]}


def chart_svg(p: PointSpectra) -> str:
    """The chart as a picture, looking as Excel draws make_chart's."""
    lo, hi = _levels(p)
    left, top, right, foot = 52, 34, 16, 66
    w, h = CHART_W - left - right, CHART_H - top - foot
    n = len(p.mean_dbm)
    y_of: Callable[[float], float] = lambda v: top + (hi - max(lo, min(hi, v))) / (hi - lo) * h
    span = (p.stop_hz - p.start_hz) / 1e6
    digits = max(1, math.ceil(-math.log10(span / 10)))
    # Excel wraps a long title; here it is made to fit its one line.
    title = chart_title(p)
    size = min(13.0, (CHART_W - 24) / (len(title) * 0.52))
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{CHART_W}" height="{CHART_H}" viewBox="0 0 {CHART_W} {CHART_H}" '
        'font-family="Calibri, Carlito, Arial, sans-serif" font-size="11" fill="#404040">',
        f'<rect x=".5" y=".5" width="{CHART_W - 1}" height="{CHART_H - 1}" fill="#fff" stroke="#D9D9D9"/>',
        f'<text x="{CHART_W / 2}" y="20" text-anchor="middle" font-size="{size:.1f}" font-weight="700">{escape(title)}</text>',
    ]
    divs = (hi - lo) // 10
    for i in range(divs + 1):
        y = top + i * h / divs
        out.append(f'<path d="M{left} {y:.1f}h{w}" stroke="#D9D9D9"/>'
                   f'<text x="{left - 6}" y="{y + 4:.1f}" text-anchor="end">{hi - i * 10}</text>')
    for i in range(11):
        x = left + i * w / 10
        out.append(f'<path d="M{x:.1f} {top}v{h}" stroke="#D9D9D9"/>')
        if i % 2 == 0:
            f_mhz = p.start_hz / 1e6 + i * span / 10
            out.append(f'<text x="{x:.1f}" y="{top + h + 14}" text-anchor="middle">{f_mhz:.{digits}f}</text>')
    out.append(f'<text x="{left + w / 2}" y="{top + h + 29}" text-anchor="middle">MHz</text>'
               f'<text x="14" y="{top + h / 2}" text-anchor="middle" transform="rotate(-90 14 {top + h / 2})">dBm</text>')
    lines = [(u.dbm, "#" + UNIT_COLORS[k % len(UNIT_COLORS)], 1.0) for k, u in enumerate(p.units)]
    for dbm, color, width in [*lines, (p.mean_dbm, "#000", 2.2)]:
        pts = " ".join(f"{left + i * w / (n - 1):.1f},{y_of(v):.1f}" for i, v in enumerate(dbm))
        out.append(f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round"/>')
    if p.marker:
        x = left + (p.marker.freq_mhz * 1e6 - p.start_hz) / (p.stop_hz - p.start_hz) * w
        y = y_of(p.marker.dbm)
        # Kept inside the plot when the frequency is near an edge.
        half = len(p.marker.text) * 3.1
        tx = max(left + half, min(left + w - half, x))
        out.append(f'<path d="M{x:.1f} {y - 6:.1f}l6 6l-6 6l-6 -6z" fill="#{MARKER_COLOR}" stroke="#fff"/>'
                   f'<text x="{tx:.1f}" y="{y - 11:.1f}" text-anchor="middle" font-size="12" font-weight="700" fill="#{MARKER_COLOR}" '
                   f'stroke="#fff" stroke-width="3" paint-order="stroke">{escape(p.marker.text)}</text>')
    out += _legend([(u.name or u.label, c) for u, (_, c, _) in zip(p.units, lines)] + [("Average", "#000")])
    return "".join(out) + "</svg>"


def _legend(items: list[tuple[str, str]]) -> list[str]:
    """One centred line; the names are cut to fit when there are many."""
    room = (CHART_W - 24) / len(items)
    chars = max(3, int((room - 28) / 6))
    names = [t if len(t) <= chars else t[:chars - 1] + "…" for t, _ in items]
    widths = [min(room, 28 + 6 * len(t)) for t in names]
    x = (CHART_W - sum(widths)) / 2
    y = CHART_H - 12
    out = []
    for t, (_, c), wd in zip(names, items, widths):
        out.append(f'<path d="M{x:.1f} {y - 4}h16" stroke="{c}" stroke-width="{2.5 if c == "#000" else 1.5}"/>'
                   f'<text x="{x + 20:.1f}" y="{y}">{escape(t)}</text>')
        x += wd
    return out
