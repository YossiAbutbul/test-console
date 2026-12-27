"""The filled ATP workbook (atp.py) as the Reports page's grid draws it: sheet
JSON (grid_sheet.py has its shape), one per worksheet, in the workbook's order.

Cells can be edited on the page; the edits are kept cell by cell
(models.AtpEdit) and drawn here over the template and the readings. Values are
the evaluator's (xlcalc), formulas kept beside them for the page to work out
again as cells are edited.

Carried over: values and their number formats, fonts, fills, alignment and
wrap, borders, merges, column widths and row heights, hidden rows and
columns, frozen panes, grid lines, tab colours, links between sheets, the
setup pictures, and the template's conditional formats -- the green Pass and
red Fail -- as rules, so a result's colour follows an edit on the page.
"""

from __future__ import annotations

import colorsys
import posixpath
import re
import zipfile
from io import BytesIO
from typing import Any, Optional

from lxml import etree
from openpyxl.styles.colors import COLOR_INDEX
from openpyxl.utils import get_column_letter
from openpyxl.utils.cell import column_index_from_string, coordinate_from_string, range_boundaries
from openpyxl.worksheet.formula import ArrayFormula
from pydantic import BaseModel

from .atp import Filled, Placement, content, sheet_paths
from .models import AtpEdit
from .xlcalc import XlError, is_num, number_text

#: Excel's column width is in characters of the default font: about 7 px
#: each plus 5 of padding. Row heights are points.
_PX_PER_CHAR = 7.0
_PAD_PX = 5.0
_PX_PER_PT = 4.0 / 3.0
_EMU_PER_PX = 9525

_BORDER = {
    "thin": 1, "hair": 2, "dotted": 3, "dashed": 4, "dashDot": 5, "dashDotDot": 6, "double": 7,
    "medium": 8, "mediumDashed": 9, "mediumDashDot": 10, "mediumDashDotDot": 11,
    "slantDashDot": 12, "thick": 13,
}
_H = {"center": 0, "centerContinuous": 0, "left": 1, "right": 2, "justify": 1, "fill": 1, "distributed": 0}
_V = {"center": 0, "top": 1, "bottom": 2, "justify": 0, "distributed": 0}

#: Office's default theme, for a workbook that carries none.
_OFFICE_THEME = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000",
                 "5B9BD5", "70AD47", "0563C1", "954F72"]


class AtpView(BaseModel):
    template: str
    sheets: list[dict[str, Any]]
    placements: list[Placement]
    units: list[str]
    overflow: list[str]
    details: dict[str, str]
    #: The labels the template has a cell for, in its order.
    detail_labels: list[str]
    #: Every edit kept with the report, by sheet and cell.
    edits: dict[str, dict[str, AtpEdit]] = {}
    #: What the view is of -- the template and the runs, not the edits: the
    #: page makes its grid anew when it changes, not when an edit is saved.
    stamp: str = ""


# --- colours ---------------------------------------------------------------

def _theme_colors(wb: Any) -> list[str]:
    raw = getattr(wb, "loaded_theme", None)
    if not raw:
        return list(_OFFICE_THEME)
    try:
        root = etree.fromstring(raw)
    except etree.XMLSyntaxError:
        return list(_OFFICE_THEME)
    a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    scheme = root.find(f".//{a}clrScheme")
    if scheme is None:
        return list(_OFFICE_THEME)
    found: dict[str, str] = {}
    for el in scheme:
        name = etree.QName(el).localname
        child = el[0] if len(el) else None
        if child is None:
            continue
        found[name] = (child.get("lastClr") or child.get("val") or "").upper()
    # Excel's theme index order: lt1, dk1, lt2, dk2, then accents and links.
    order = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5",
             "accent6", "hlink", "folHlink"]
    return [found.get(n) or _OFFICE_THEME[i] for i, n in enumerate(order)]


def _tint(hex6: str, tint: float) -> str:
    if not tint:
        return hex6
    r, g, b = (int(hex6[i:i + 2], 16) / 255 for i in (0, 2, 4))
    h, lum, s = colorsys.rgb_to_hls(r, g, b)
    lum = lum * (1 + tint) if tint < 0 else lum * (1 - tint) + tint
    r, g, b = colorsys.hls_to_rgb(h, max(0.0, min(1.0, lum)), s)
    return "".join(f"{round(x * 255):02X}" for x in (r, g, b))


def _color(c: Any, theme: list[str]) -> Optional[str]:
    if c is None:
        return None
    try:
        kind = c.type
        if kind == "rgb" and isinstance(c.rgb, str):
            rgb = c.rgb.upper()
            if len(rgb) == 8 and rgb[:2] == "00" and rgb != "00000000":
                rgb = "FF" + rgb[2:]  # an unset alpha: still the colour
            if len(rgb) == 8 and rgb[:2] == "00":
                return None
            return "#" + _tint(rgb[-6:], c.tint or 0)
        if kind == "theme" and c.theme is not None and 0 <= c.theme < len(theme):
            return "#" + _tint(theme[c.theme], c.tint or 0)
        if kind == "indexed" and c.indexed is not None and 0 <= c.indexed < len(COLOR_INDEX):
            if c.indexed in (64, 65):
                return None  # system foreground / background: the defaults
            return "#" + _tint(COLOR_INDEX[c.indexed][-6:], c.tint or 0)
    except (AttributeError, TypeError, ValueError):
        return None
    return None


# --- number formats --------------------------------------------------------

_QUOTED = re.compile(r'"([^"]*)"')


def display(v: Any, fmt: str) -> str:
    """A value as the cell shows it under `fmt`, for the common formats:
    fixed decimals, thousands, percent, quoted text around them."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, XlError):
        return str(v)
    if not is_num(v):
        return str(v)
    n = float(v)
    if not fmt or fmt in ("General", "@"):
        if n != 0 and (abs(n) >= 1e11 or abs(n) < 1e-9):
            return f"{n:.5E}"
        return number_text(round(n, 9)) if abs(n) < 1e15 else f"{n:.10g}"
    sections = fmt.split(";")
    sec = sections[0]
    if n < 0 and len(sections) > 1 and sections[1]:
        sec, n = sections[1], -n
    elif n == 0 and len(sections) > 2 and sections[2]:
        sec = sections[2]
    sec = re.sub(r"\[[^\]]*\]", "", sec)  # colours and conditions
    literals = _QUOTED.findall(sec)
    core = _QUOTED.sub("\0", sec).replace("\\", "")
    m = re.search(r"[#0?][#0?,]*(\.[0?#]*)?%?", core)
    if not m:
        return number_text(n)
    pat = m.group(0)
    decimals = len(m.group(1)) - 1 if m.group(1) else 0
    pct = pat.endswith("%")
    if pct:
        n *= 100
    text = f"{n:,.{decimals}f}" if "," in pat else f"{n:.{decimals}f}"
    if m.group(1) and "#" in m.group(1) and "." in text:
        # "0.00##": up to four, trailing zeros past the second dropped.
        keep = m.group(1).count("0")
        whole, frac = text.split(".")
        frac = frac.rstrip("0").ljust(keep, "0")
        text = whole + ("." + frac if frac else "")
    out = core[: m.start()] + text + ("%" if pct else "") + core[m.end():]
    for lit in literals:
        out = out.replace("\0", lit, 1)
    return out.replace("_)", "").replace("_(", "").replace("*", "").strip()


# --- conditional formats ---------------------------------------------------

_OPERATORS = {"equal": "=", "notEqual": "<>", "greaterThan": ">", "lessThan": "<",
              "greaterThanOrEqual": ">=", "lessThanOrEqual": "<="}


def _conditions(ws: Any, theme: list[str]) -> list[dict[str, Any]]:
    """The sheet's conditional formats, first to apply first: for each a
    range (0-based, ends included), a formula as it reads in the range's
    first cell, and the look it gives where that is true."""
    rules: list[tuple[int, Any, str]] = []
    for cf in ws.conditional_formatting:
        for rng in str(cf.sqref).split():
            rules += [(rule.priority or 0, rule, rng) for rule in cf.rules]
    rules.sort(key=lambda x: x[0])
    out = []
    for _, rule, rng in rules:
        if rule.dxf is None:
            continue
        style = _condition_look(rule.dxf, theme)
        try:
            c1, r1, c2, r2 = range_boundaries(rng)
        except ValueError:
            continue
        formula = _condition_formula(rule, f"{get_column_letter(c1)}{r1}")
        if style and formula:
            out.append({"range": [r1 - 1, c1 - 1, r2 - 1, c2 - 1], "formula": formula, "look": style,
                        "stop": bool(rule.stopIfTrue)})
    return out


def _condition_look(dxf: Any, theme: list[str]) -> dict[str, Any]:
    style: dict[str, Any] = {}
    if dxf.fill is not None:
        bg = _color(dxf.fill.bgColor, theme) or _color(dxf.fill.fgColor, theme)
        if bg:
            style["bg"] = bg
    if dxf.font is not None:
        fc = _color(dxf.font.color, theme)
        if fc:
            style["fc"] = fc
        if dxf.font.b:
            style["bl"] = 1
    return style


def _condition_formula(rule: Any, first: str) -> Optional[str]:
    if rule.type == "expression" and rule.formula:
        return "=" + rule.formula[0].lstrip("=")
    if rule.type == "containsText" and rule.text:
        text = rule.text.replace('"', '""')
        return f'=ISNUMBER(SEARCH("{text}",{first}))'
    if rule.type != "cellIs" or not rule.formula:
        return None
    rhs = [x.lstrip("=") for x in rule.formula]
    if rule.operator in ("between", "notBetween") and len(rhs) == 2:
        test = f"AND({first}>={rhs[0]},{first}<={rhs[1]})"
        if rule.operator == "notBetween":
            test = f"NOT({test})"
    elif rule.operator in _OPERATORS:
        test = f"{first}{_OPERATORS[rule.operator]}{rhs[0]}"
    else:
        return None
    # Not on a blank cell, which would pass for 0: a grid not yet measured
    # is not a grid of failures.
    return f"=AND(NOT(ISBLANK({first})),{test})"


# --- pictures --------------------------------------------------------------

_XDR = "{http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing}"
_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_PKG = "{http://schemas.openxmlformats.org/package/2006/relationships}"


def _rels(z: zipfile.ZipFile, part: str) -> dict[str, str]:
    d, name = posixpath.split(part)
    rel = posixpath.join(d, "_rels", name + ".rels")
    if rel not in z.namelist():
        return {}
    root = etree.fromstring(z.read(rel))
    out = {}
    for r in root.findall(f"{_PKG}Relationship"):
        t = r.get("Target") or ""
        out[r.get("Id")] = t.lstrip("/") if t.startswith("/") else posixpath.normpath(posixpath.join(d, t))
    return out


def pictures(template: bytes) -> dict[str, list[dict[str, Any]]]:
    """Each sheet's pictures: the media part, and where it sits as (col, row,
    x offset, y offset) in cells and pixels, with its size in pixels."""
    z = zipfile.ZipFile(BytesIO(template))
    out: dict[str, list[dict[str, Any]]] = {}
    for sheet, part in sheet_paths(z).items():
        for rid, drawing in _rels(z, part).items():
            if "/drawings/" not in drawing or not drawing.endswith(".xml") or drawing not in z.namelist():
                continue
            media = _rels(z, drawing)
            root = etree.fromstring(z.read(drawing))
            for anchor in root:
                pic = anchor.find(f"{_XDR}pic")
                if pic is None:
                    continue
                blip = pic.find(f".//{_A}blip")
                target = media.get(blip.get(f"{_RID}embed")) if blip is not None else None
                frm = anchor.find(f"{_XDR}from")
                if not target or frm is None:
                    continue

                def pos(el: Any) -> tuple[int, int, float, float]:
                    return (int(el.findtext(f"{_XDR}col")), int(el.findtext(f"{_XDR}row")),
                            int(el.findtext(f"{_XDR}colOff")) / _EMU_PER_PX,
                            int(el.findtext(f"{_XDR}rowOff")) / _EMU_PER_PX)
                item: dict[str, Any] = {"media": target, "from": pos(frm)}
                ext = anchor.find(f"{_XDR}ext")
                if ext is None:
                    ext = pic.find(f".//{_A}xfrm/{_A}ext")
                to = anchor.find(f"{_XDR}to")
                if etree.QName(anchor).localname == "twoCellAnchor" and to is not None:
                    item["to"] = pos(to)
                elif ext is not None:
                    item["size"] = (int(ext.get("cx")) / _EMU_PER_PX, int(ext.get("cy")) / _EMU_PER_PX)
                else:
                    continue
                out.setdefault(sheet, []).append(item)
    return out


def media(template: bytes, name: str) -> Optional[tuple[bytes, str]]:
    """A picture's bytes and type, by its file name under xl/media."""
    if "/" in name or "\\" in name:
        return None
    z = zipfile.ZipFile(BytesIO(template))
    part = f"xl/media/{name}"
    if part not in z.namelist():
        return None
    ext = name.rsplit(".", 1)[-1].lower()
    kind = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif",
            "bmp": "image/bmp", "emf": "image/emf", "wmf": "image/wmf"}.get(ext, "application/octet-stream")
    return z.read(part), kind


# --- sheets ----------------------------------------------------------------

def build_view(
    f: Filled, media_url: str, details: dict[str, str], detail_labels: list[str],
    charts: Optional[dict[str, list[dict[str, Any]]]] = None,
) -> AtpView:
    """`charts`: further pictures by sheet, as `pictures` gives them but with
    their own `src` (spectrum_charts.py add_to_atp_view)."""
    wb = f.workbook
    theme = _theme_colors(wb)
    pics = pictures(f.template)
    sheets = []
    for i, ws in enumerate(wb.worksheets):
        if ws.sheet_state != "visible":
            continue
        sheets.append(_sheet(ws, i, f, theme, pics.get(ws.title, []) + (charts or {}).get(ws.title, []), media_url))
    return AtpView(
        template="", sheets=sheets, placements=f.fill.placements, units=f.fill.units,
        overflow=f.fill.overflow, details=details, detail_labels=detail_labels,
    )


def _widths(ws: Any) -> tuple[dict[int, float], float, set[int]]:
    default_w = ws.sheet_format.defaultColWidth or ((ws.sheet_format.baseColWidth or 8) + 0.71)
    default_px = round(default_w * _PX_PER_CHAR + _PAD_PX)
    px: dict[int, float] = {}
    hidden: set[int] = set()
    for key, dim in ws.column_dimensions.items():
        lo = dim.min or column_index_from_string(key)
        hi = dim.max or lo
        for c in range(lo, min(hi, lo + 200) + 1):
            if dim.hidden:
                hidden.add(c)
            if dim.width:
                px[c] = round(dim.width * _PX_PER_CHAR + _PAD_PX)
    return px, default_px, hidden


class Geometry:
    """Where a worksheet's cells are, in pixels, as the page's grid lays them
    out."""

    def __init__(self, ws: Any) -> None:
        self.col_px, self.default_col_px, self.col_hidden = _widths(ws)
        self.default_row_px = round((ws.sheet_format.defaultRowHeight or 15) * _PX_PER_PT)
        self.row_px: dict[int, float] = {}
        self.row_hidden: set[int] = set()
        for r, dim in ws.row_dimensions.items():
            if dim.hidden:
                self.row_hidden.add(r)
            if dim.ht:
                self.row_px[r] = round(dim.ht * _PX_PER_PT)

    def x(self, col0: int) -> float:
        """The left edge of a column (0-based)."""
        return sum(self.col_px.get(c, self.default_col_px) for c in range(1, col0 + 1) if c not in self.col_hidden)

    def y(self, row0: int) -> float:
        """The top edge of a row (0-based)."""
        return sum(self.row_px.get(r, self.default_row_px) for r in range(1, row0 + 1) if r not in self.row_hidden)


def _sheet(ws: Any, order: int, f: Filled, theme: list[str], pics: list[dict[str, Any]], media_url: str) -> dict[str, Any]:
    sid = f"atp{order}"
    edits = f.edits.get(ws.title, {})
    typed = f.typed.get(ws.title, {})
    for r, c in edits:
        ws.cell(row=r, column=c)  # one the template has nothing in: made, to be drawn
    merged: dict[tuple[int, int], dict[str, int]] = {}
    covered: dict[tuple[int, int], tuple[int, int]] = {}
    merge_cfg: dict[str, dict[str, int]] = {}
    for m in ws.merged_cells.ranges:
        r0, c0 = m.min_row - 1, m.min_col - 1
        rs, cs = m.max_row - m.min_row + 1, m.max_col - m.min_col + 1
        merged[(m.min_row, m.min_col)] = {"r": r0, "c": c0, "rs": rs, "cs": cs}
        merge_cfg[f"{r0}_{c0}"] = {"r": r0, "c": c0, "rs": rs, "cs": cs}
        for r in range(m.min_row, m.max_row + 1):
            for c in range(m.min_col, m.max_col + 1):
                if (r, c) != (m.min_row, m.min_col):
                    covered[(r, c)] = (r0, c0)

    celldata = []
    borders = []
    max_r = max_c = 0
    for (r, c), cell in sorted(ws._cells.items()):
        raw = typed.get((r, c), cell.value)
        if isinstance(raw, ArrayFormula):
            raw = raw.text
        formula = raw if isinstance(raw, str) and raw.startswith("=") else None
        v = f.book.value(ws.title, r, c)
        out: dict[str, Any] = {}
        if (r, c) in covered:
            r0, c0 = covered[(r, c)]
            out["mc"] = {"r": r0, "c": c0}
        if (r, c) in merged:
            out["mc"] = merged[(r, c)]
        fmt = cell.number_format or "General"
        if v is not None and v != "":
            out["v"] = v if not isinstance(v, XlError) else str(v)
            out["m"] = display(v, fmt)
            out["ct"] = {"fa": fmt, "t": "n" if is_num(v) else "b" if isinstance(v, bool) else "s"}
        elif formula:
            out["m"] = ""
        if formula:
            out["f"] = formula
        _style(cell, out, theme)
        b = _border(cell, r - 1, c - 1, theme)
        if (r, c) in edits:
            look = dict(edits[(r, c)].look)
            if "bd" in look:
                b = {"rangeType": "cell", "value": {
                    "row_index": r - 1, "col_index": c - 1, **{k: s for k, s in (look.pop("bd") or {}).items() if s}}}
            if "fa" in look:
                fmt = look.pop("fa") or "General"
                out["ct"] = {**out.get("ct", {"t": "s"}), "fa": fmt}
                if v is not None and v != "":
                    out["m"] = display(v, fmt)
            for k, val in look.items():
                if val is None:
                    out.pop(k, None)
                else:
                    out[k] = val
        if (r, c) in typed:
            # What the app has there, for the page to say when saving again.
            out["own"] = content(f.own[ws.title].get((r, c)))
        if b:
            borders.append(b)
        if out.get("fc") == "#000000":
            del out["fc"]  # the default ink: said on every cell, it doubled the payload
        if out:
            # A styled but empty cell too: what is typed in it takes its look.
            celldata.append({"r": r - 1, "c": c - 1, "v": out})
        if any(k in out for k in ("v", "m", "mc", "bg")):
            max_r, max_c = max(max_r, r), max(max_c, c)

    geo = Geometry(ws)
    col_px, col_hidden, row_px, row_hidden = geo.col_px, geo.col_hidden, geo.row_px, geo.row_hidden
    max_r = max([max_r, *row_px.keys()] or [0])
    max_c = max([max_c, *col_px.keys()] or [0])

    images = []
    for n, p in enumerate(pics):
        c0, r0, dx, dy = p["from"]
        left, top = geo.x(c0) + dx, geo.y(r0) + dy
        if "to" in p:
            c1, r1, ex, ey = p["to"]
            width, height = geo.x(c1) + ex - left, geo.y(r1) + ey - top
        else:
            width, height = p["size"]
            # Room under the last row for a picture that hangs below it.
            max_r = max(max_r, r0 + round(height / geo.default_row_px))
        src = p.get("src") or f"{media_url}/{posixpath.basename(p['media'])}"
        images.append({
            "id": f"{sid}-img{n}", "src": src,
            "left": round(left), "top": round(top), "width": round(width), "height": round(height),
        })

    hyperlink = {}
    # From the cells: the sheet's own list (`_hyperlinks`) is empty until
    # openpyxl saves, so no link of the template worked on the page.
    for row in ws.iter_rows():
        for cell in row:
            loc = (cell.hyperlink.location if cell.hyperlink else None) or ""
            if loc:
                target = loc.rsplit("!", 1)[0].strip("'").replace("''", "'")
                hyperlink[f"{cell.row - 1}_{cell.column - 1}"] = {"linkType": "sheet", "linkAddress": target}

    config: dict[str, Any] = {
        "merge": merge_cfg,
        "columnlen": {str(c - 1): w for c, w in col_px.items()},
        "rowlen": {str(r - 1): h for r, h in row_px.items()},
        "customWidth": {str(c - 1): 1 for c in col_px},
        "customHeight": {str(r - 1): 1 for r in row_px},
        "borderInfo": borders,
    }
    if col_hidden:
        config["colhidden"] = {str(c - 1): 0 for c in col_hidden}
    if row_hidden:
        config["rowhidden"] = {str(r - 1): 0 for r in row_hidden}

    sheet: dict[str, Any] = {
        "id": sid,
        "name": ws.title,
        "order": order,
        "status": 1 if order == 0 else 0,
        "celldata": celldata,
        "config": config,
        "row": max(max_r + 20, 60),
        "column": max(max_c + 4, 20),
        "defaultRowHeight": geo.default_row_px,
        "defaultColWidth": geo.default_col_px,
        "showGridLines": 1 if ws.sheet_view.showGridLines is not False else 0,
        "images": images,
        "hyperlink": hyperlink,
        "conditions": _conditions(ws, theme),
    }
    tab = _color(getattr(ws.sheet_properties, "tabColor", None), theme)
    if tab:
        sheet["color"] = tab
    if ws.freeze_panes:
        col, row = coordinate_from_string(ws.freeze_panes)
        fr, fc = row - 2, column_index_from_string(col) - 2
        if fr >= 0 and fc >= 0:
            sheet["frozen"] = {"type": "rangeBoth", "range": {"row_focus": fr, "column_focus": fc}}
        elif fr >= 0:
            sheet["frozen"] = {"type": "rangeRow", "range": {"row_focus": fr, "column_focus": 0}}
        elif fc >= 0:
            sheet["frozen"] = {"type": "rangeColumn", "range": {"row_focus": 0, "column_focus": fc}}
    return sheet


def _style(cell: Any, out: dict[str, Any], theme: list[str]) -> None:
    font = cell.font
    if font is not None:
        if font.b:
            out["bl"] = 1
        if font.i:
            out["it"] = 1
        if font.u:
            out["un"] = 1
        if font.strike:
            out["cl"] = 1
        if font.sz:
            out["fs"] = float(font.sz)
        if font.name:
            out["ff"] = font.name
        fc = _color(font.color, theme)
        if fc:
            out["fc"] = fc
    fill = cell.fill
    if fill is not None and fill.fill_type == "solid":
        bg = _color(fill.fgColor, theme)
        if bg:
            out["bg"] = bg
    al = cell.alignment
    if al is not None:
        if al.horizontal in _H:
            out["ht"] = _H[al.horizontal]
        if al.vertical in _V:
            out["vt"] = _V[al.vertical]
        elif "v" in out or "m" in out:
            out["vt"] = 2  # Excel's default, said outright
        if al.wrap_text:
            out["tb"] = "2"
    if "tb" not in out and isinstance(out.get("v"), str):
        # Excel lets text run on over empty cells to its right; the grid
        # is told to ("Test results at a glance" was
        # cut at its column's edge).
        out["tb"] = "1"


def _border(cell: Any, r: int, c: int, theme: list[str]) -> Optional[dict[str, Any]]:
    b = cell.border
    if b is None:
        return None
    value: dict[str, Any] = {"row_index": r, "col_index": c}
    for side, key in (("left", "l"), ("right", "r"), ("top", "t"), ("bottom", "b")):
        s = getattr(b, side)
        if s is not None and s.style in _BORDER:
            value[key] = {"style": _BORDER[s.style], "color": _color(s.color, theme) or "#000000"}
    if len(value) == 2:
        return None
    return {"rangeType": "cell", "value": value}
