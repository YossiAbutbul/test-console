"""A FortuneSheet sheet (the Reports page's grid) written into openpyxl.

What the operator edits on the Reports page is kept as FortuneSheet's own
sheet JSON (models.SheetEdit), and the export writes that sheet rather than
rebuilding it from the report's data -- otherwise "Export Excel" handed back
the original table and every edit on the page was lost.

Covered: values, formulas, number formats, bold / italic / underline /
strike, font size and colour, fill, alignment and wrap, merges, column
widths, row heights, hidden rows and columns, frozen panes, the auto-filter,
and grid lines. Not covered (FortuneSheet features the page offers that have
no plain openpyxl twin): its own conditional-format rules and comments.
"""

from __future__ import annotations

from typing import Any

from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet

#: FortuneSheet's alignment codes.
_H = {0: "center", 1: "left", 2: "right", "0": "center", "1": "left", "2": "right"}
_V = {0: "center", 1: "top", 2: "bottom", "0": "center", "1": "top", "2": "bottom"}
#: FortuneSheet measures in pixels; Excel's column width is in characters
#: of the default font (about 7 px) and its row height in points.
_PX_PER_CHAR = 7.0
_PT_PER_PX = 0.75


def cells_of(sheet: dict[str, Any]) -> list[tuple[int, int, dict[str, Any]]]:
    """Every non-empty cell as (row, col, cell), from `data` (the matrix
    FortuneSheet hands back on a change) or `celldata` (what it was given)."""
    out: list[tuple[int, int, dict[str, Any]]] = []
    data = sheet.get("data")
    if isinstance(data, list) and data:
        for r, row in enumerate(data):
            for c, v in enumerate(row or []):
                if isinstance(v, dict):
                    out.append((r, c, v))
        return out
    for item in sheet.get("celldata") or []:
        v = item.get("v") if isinstance(item, dict) else None
        if isinstance(v, dict):
            out.append((int(item["r"]), int(item["c"]), v))
    return out


def _hex(color: Any) -> str | None:
    if not isinstance(color, str):
        return None
    c = color.strip().lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    if len(c) == 6 and all(ch in "0123456789abcdefABCDEF" for ch in c):
        return c.upper()
    return None  # rgb(...) and names: left to Excel's default


def _value(v: dict[str, Any]) -> Any:
    f = v.get("f")
    if isinstance(f, str) and f.startswith("="):
        return f
    val = v.get("v")
    if val is None:
        # A cell whose only content is its display text.
        val = v.get("m")
    return val


def write_sheet(ws: Worksheet, sheet: dict[str, Any]) -> None:
    for r, c, v in cells_of(sheet):
        mc = v.get("mc")
        # The covered cells of a merge carry only a pointer to its top-left.
        if isinstance(mc, dict) and "rs" not in mc:
            continue
        cell = ws.cell(row=r + 1, column=c + 1)
        val = _value(v)
        if val is not None and val != "":
            cell.value = val
        ct = v.get("ct") if isinstance(v.get("ct"), dict) else {}
        fa = ct.get("fa")
        if isinstance(fa, str) and fa not in ("", "General"):
            cell.number_format = fa
        fc = _hex(v.get("fc"))
        if any(k in v for k in ("bl", "it", "fs", "fc", "un", "cl")):
            cell.font = Font(
                bold=bool(v.get("bl")), italic=bool(v.get("it")),
                underline="single" if v.get("un") else None, strike=bool(v.get("cl")),
                size=float(v["fs"]) if isinstance(v.get("fs"), (int, float)) else None,
                color=fc,
            )
        bg = _hex(v.get("bg"))
        if bg:
            cell.fill = PatternFill("solid", fgColor=bg)
        ht, vt, tb = v.get("ht"), v.get("vt"), v.get("tb")
        if ht is not None or vt is not None or tb is not None:
            cell.alignment = Alignment(
                horizontal=_H.get(ht), vertical=_V.get(vt), wrap_text=str(tb) == "2",
            )

    config = sheet.get("config") if isinstance(sheet.get("config"), dict) else {}
    for m in (config.get("merge") or {}).values():
        try:
            r, c, rs, cs = int(m["r"]), int(m["c"]), int(m.get("rs", 1)), int(m.get("cs", 1))
        except (KeyError, TypeError, ValueError):
            continue
        if rs > 1 or cs > 1:
            ws.merge_cells(start_row=r + 1, start_column=c + 1, end_row=r + rs, end_column=c + cs)
    for c, px in (config.get("columnlen") or {}).items():
        ws.column_dimensions[get_column_letter(int(c) + 1)].width = round(float(px) / _PX_PER_CHAR, 1)
    for r, px in (config.get("rowlen") or {}).items():
        ws.row_dimensions[int(r) + 1].height = round(float(px) * _PT_PER_PX, 1)
    for c in (config.get("colhidden") or {}):
        ws.column_dimensions[get_column_letter(int(c) + 1)].hidden = True
    for r in (config.get("rowhidden") or {}):
        ws.row_dimensions[int(r) + 1].hidden = True

    frozen = sheet.get("frozen")
    if isinstance(frozen, dict):
        t = frozen.get("type")
        rng = frozen.get("range") or {}
        row = {"row": 0, "both": 0}.get(t, rng.get("row_focus", -1)) if t not in ("column", "rangeColumn") else -1
        col = {"column": 0, "both": 0}.get(t, rng.get("column_focus", -1)) if t not in ("row", "rangeRow") else -1
        ws.freeze_panes = f"{get_column_letter(max(col, -1) + 2)}{max(row, -1) + 2}"

    fs = sheet.get("filter_select")
    if isinstance(fs, dict) and fs.get("row") and fs.get("column"):
        (r0, r1), (c0, c1) = fs["row"], fs["column"]
        ws.auto_filter.ref = f"{get_column_letter(c0 + 1)}{r0 + 1}:{get_column_letter(c1 + 1)}{r1 + 1}"

    if sheet.get("showGridLines") in (0, "0", False):
        ws.sheet_view.showGridLines = False
