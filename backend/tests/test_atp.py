"""The ATP template: a report's runs written into an uploaded workbook
(backend/reports/atp.py), its formulas worked out (xlcalc.py) and drawn for
the page (atp_view.py).

The lab's own template is not in the repository; a small one is built here
with the same shape -- an Overview with unit and detail cells, a Limits sheet,
test sheets with a summary over a grid per power setting.
"""
from __future__ import annotations

import asyncio
import io
import json
import warnings
import zipfile

import openpyxl
import pytest
from fastapi import HTTPException
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import PatternFill

from backend.api import reports as api
from backend.reports import atp, atp_view
from backend.reports import store as store_mod
from backend.reports.models import AtpEdit, AtpEditsIn, Entry, EntryDut, EntryIn, Product, ProductIn, ProductPatch
from backend.reports.store import ReportStore
from backend.reports.xlcalc import Book, XlError

POWER = "1 Power & Current - BLE"
FREQ = "2 Frequency - LoRa"


def make_template() -> bytes:
    wb = openpyxl.Workbook()
    ov = wb.active
    ov.title = "Overview"
    for i, label in enumerate(["Project Name", "HW Version", "FW Version", "Test date", "Tested by"], start=5):
        ov.cell(row=i, column=2, value=label)
    ov["B13"], ov["C13"] = "Unit", "MAC address"
    for n in range(1, 4):
        ov.cell(row=13 + n, column=2, value=f"Unit {n}")
    ov["E23"] = f"=IF(COUNTIF('{POWER}'!M11,\"Fail\")>0,\"Fail\",IF(COUNTIF('{POWER}'!M11,\"Pass\")>0,\"Pass\",\"Not tested\"))"

    ov["E23"].hyperlink = Hyperlink(ref="E23", location=f"'{POWER}'!A1")

    lim = wb.create_sheet("Limits")
    lim["D6"], lim["E6"] = -2.5, 0.5  # 0 dBm setting
    lim["D7"], lim["E7"] = 3, 6  # 6 dBm setting

    ws = wb.create_sheet(POWER)
    ws["B11"], ws["C11"] = "BLE", "Power, 0 dBm"
    ws["J11"] = "=COUNT(E21:E26,G21:G26,I21:I26)"
    ws["K11"] = "=" + "+".join(
        f'IF(ISNUMBER(Limits!$D$6),COUNTIF({c}21:{c}26,"<"&Limits!$D$6),0)'
        f'+IF(ISNUMBER(Limits!$E$6),COUNTIF({c}21:{c}26,">"&Limits!$E$6),0)'
        for c in "EGI"
    )
    ws["M11"] = '=IF(J11=0,"Not tested",IF(K11>0,"Fail","Pass"))'
    ws.conditional_formatting.add("M11", CellIsRule(operator="equal", formula=['"Fail"'],
                                                     fill=PatternFill("solid", bgColor="FFC7CE")))
    for block, (top, setting) in enumerate([(18, 0), (50, 6)]):
        ws.cell(row=top, column=2, value=f"Power setting {setting} dBm")
        h = top + 1
        ws.cell(row=h, column=2, value="Temperature")
        ws.cell(row=h, column=3, value="Battery voltage")
        ws.cell(row=h, column=4, value="Channel")
        for n, col in enumerate((5, 7, 9), start=1):
            ws.cell(row=h, column=col, value=f'=IF(Overview!$C${13 + n}="","Unit {n}",Overview!$C${13 + n})')
            ws.cell(row=h + 1, column=col, value="Power (dBm)")
            ws.cell(row=h + 1, column=col + 1, value="Current (mA)")
        r = h + 2
        for temp in ("-20 °C", "+25 °C"):
            ws.cell(row=r, column=2, value=temp)
            for volt in ("3.96 V (+10%)", "3.60 V (nominal)", "3.24 V (-10%)"):
                ws.cell(row=r, column=3, value=volt)
                ws.cell(row=r, column=4, value="2402 MHz (ch 0)")
                r += 1
    fs = wb.create_sheet(FREQ)
    fs["B16"], fs["C16"], fs["D16"] = "Temperature", "Battery voltage", "Channel"
    fs["E16"] = '=IF(Overview!$C$14="","Unit 1",Overview!$C$14)'
    fs["G16"] = '=IF(Overview!$C$15="","Unit 2",Overview!$C$15)'
    fs["E17"], fs["F17"], fs["G17"], fs["H17"] = "At start", "After 60 s", "At start", "After 60 s"
    fs["B18"], fs["C18"], fs["D18"] = "+25 °C", "3.60 V (nominal)", "908.7 MHz"
    # The ppm block under it: formulas over the Hz cells, not to be filled.
    fs["B30"], fs["C30"], fs["D30"] = "Temperature", "Battery voltage", "Channel"
    fs["E30"] = '=IF(Overview!$C$14="","Unit 1",Overview!$C$14)'
    fs["B31"], fs["C31"], fs["D31"] = "+25 °C", "3.60 V (nominal)", "908.7 MHz"
    fs["E31"] = '=IF(ISNUMBER(E18),(E18-908700000)/908.7,"")'
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def entry(i: int, test: str, columns: list[str], rows: list[list], mac: str = "AA11", temp: str = "25") -> Entry:
    return Entry(id=f"e{i}", added_at="2026-12-20T10:00:00", test=test, title=test, columns=columns,
                 rows=rows, dut=EntryDut(mac=mac), temperature=temp, operator="Noy")


BLE_COLS = ["Channel", "Freq [MHz]", "Set [dBm]", "Measured [dBm]", "CC [mA]", "V [V]", "Verdict"]


def product(*entries: Entry, **kw) -> Product:
    return Product(id="ab12", name="Sonata", created_at="x", updated_at="x", entries=list(entries), **kw)


# --- the evaluator ---------------------------------------------------------

def book(cells: dict) -> Book:
    return Book({"S": cells})


def test_evaluator_operators_and_functions():
    b = book({
        (1, 1): 2.0, (1, 2): "x", (1, 3): None, (2, 1): 5.0,
        (3, 1): "=A1*3+A2^2/5-1",
        (4, 1): '=IF(COUNT(A1:C1)=1,"one","many")',
        (5, 1): '=COUNTIF(A1:A2,">"&A1)',
        (6, 1): "=AVERAGE(A1:A2)",
        (7, 1): '=LEFT("Restricted",1)&"!"',
        (8, 1): "=AND(ISNUMBER(A1),NOT(ISNUMBER(B1)),OR(FALSE,A2>4))",
        (9, 1): "=MIN(C1:C1)",
        (10, 1): "=1/0",
        (11, 1): "=VLOOKUP(1,A1:A2,1)",
    })
    assert b.value("S", 3, 1) == 2 * 3 + 25 / 5 - 1
    assert b.value("S", 4, 1) == "one"
    assert b.value("S", 5, 1) == 1
    assert b.value("S", 6, 1) == 3.5
    assert b.value("S", 7, 1) == "R!"
    assert b.value("S", 8, 1) is True
    assert b.value("S", 9, 1) == 0  # MIN of nothing, as Excel
    assert b.value("S", 10, 1) == XlError("#DIV/0!")
    assert b.value("S", 11, 1) == XlError("#NAME?")  # outside the set: unknown, not wrong


def test_countif_on_one_cell_of_another_sheet():
    # The Overview's at-a-glance formulas: COUNTIF('Sheet'!M11,"Fail").
    b = Book({"Overview": {(1, 1): "=COUNTIF('T 1'!A1,\"fail\")"}, "T 1": {(1, 1): "=\"Fail\""}})
    assert b.value("Overview", 1, 1) == 1


# --- layout and placement --------------------------------------------------

def test_layout_finds_grids_units_and_details():
    lay = atp.parse_layout(make_template())
    power = [g for g in lay.grids if g.sheet == POWER]
    assert [g.setting for g in power] == [0.0, 6.0]
    g = power[0]
    assert [(s.col, s.unit, s.quantity) for s in g.slots[:2]] == [(5, 1, "power"), (6, 1, "current")]
    assert len(g.rows) == 6 and g.rows[0].temp == -20 and g.rows[0].volt == 3.96 and g.rows[0].freq_mhz == 2402
    # The temperature written once over its block carries down.
    assert g.rows[4].temp == 25
    # The ppm block is formulas: not a grid to fill.
    assert len([g for g in lay.grids if g.sheet == FREQ]) == 1
    assert lay.unit_cells[2] == ("Overview", 15, 3)
    assert lay.detail_cells["FW Version"] == ("Overview", 7, 3)


def test_runs_land_by_temperature_voltage_channel_setting_and_unit():
    runs = [
        entry(1, "ble-cw-automation", BLE_COLS, [
            [0, 2402, 0, -0.4, 12.3, 3.6, "Pass"],
            [0, 2402, 6, 4.5, 15.0, 3.62, "Pass"],
            [0, 2402, 0, -1.0, 12.0, 3.0, "Pass"],  # 3.0 V: no such row
        ]),
        entry(2, "ble-cw-automation", BLE_COLS, [[0, 2402, 0, -3.1, 12.1, 3.96, "Fail"]], mac="BB22", temp="-20"),
    ]
    f = atp.fill_template(product(*runs), make_template())
    cells = f.fill.cells[POWER]
    assert cells["E25"] == -0.4 and cells["F25"] == 12.3  # +25 °C, 3.60 V, unit 1, 0 dBm block
    assert cells["E57"] == 4.5  # the 6 dBm block
    assert cells["G21"] == -3.1  # -20 °C, 3.96 V, unit 2
    first = f.fill.placements[0]
    assert first.placed == 2
    assert first.skipped == [("3 V is not one of the template's battery voltages", 1)]
    assert f.fill.cells["Overview"]["C14"] == "AA11" and f.fill.cells["Overview"]["C15"] == "BB22"
    # The template's own formulas judge: -3.1 is under -2.5.
    assert f.book.value(POWER, 11, 13) == "Fail"
    assert f.book.value("Overview", 23, 5) == "Fail"
    assert f.book.value(POWER, 19, 5) == "AA11"  # the unit's column header


def test_missing_temperature_and_voltage_are_assumed_and_said():
    fa = entry(1, "frequency-accuracy", ["Frequency [MHz]", "Power [dBm]", "Measured [MHz]"],
               [[908.7, 14, 908.700412]], temp="")
    f = atp.fill_template(product(fa), make_template())
    assert f.fill.cells[FREQ]["E18"] == 908700412.0  # in Hz, "At start"
    assert f.fill.placements[0].assumed == [
        "no temperature given; taken as +25 °C",
        "no battery voltage recorded; placed on the nominal rows",
    ]
    assert f.book.value(FREQ, 31, 5) == pytest.approx(412 / 908.7)


def test_unplaced_runs_say_why():
    runs = [
        entry(1, "ble-cw-automation", BLE_COLS, [[0, 2402, 0, -0.4, 12, 3.6, "Pass"]], temp="45"),
        entry(2, "lte-modulated-automation", ["A"], [[1]]),
        entry(3, "ble-cw-automation", BLE_COLS, [[0, 2402, 14, 9, 12, 3.6, "Pass"]]),
        entry(4, "ble-cw-automation", BLE_COLS, [[0, 2402, 0, -0.4, 12, 3.6, "Pass"]], mac=""),
    ]
    p = atp.fill_template(product(*runs), make_template()).fill.placements
    assert p[0].skipped == [("no +45 °C rows in the template", 1)]
    assert p[1].skipped == [("the ATP template has no sheet for this test", 1)]
    assert p[2].skipped == [("no 14 dBm power setting in the template", 1)]
    assert p[3].skipped == [("no DUT MAC on the run", 1)]


@pytest.mark.parametrize("test, extra", [("ble-cw-automation", []), ("ble-voltage-sweep", ["Supply [V]"])])
def test_ble_power_param_is_not_read_as_dbm(test, extra):
    """The BLE pages write the firmware's param: 31 is the 6 dBm setting, 25 the
    0 dBm one, and param 6 is neither."""
    cols = extra + ["Channel", "Freq [MHz]", "Power param", "Measured [dBm]", "CC [mA]", "V [V]"]
    lead = [3.6] * len(extra)
    f = atp.fill_template(product(entry(1, test, cols, [
        lead + [0, "2402", 31, "4.66", "18.01", "3.6"],
        lead + [0, "2402", 25, "-0.6", "12.4", "3.6"],
        lead + [0, "2402", 6, "-17.2", "9.5", "3.6"],
    ])), make_template())
    assert f.fill.cells[POWER] == {"E57": 4.66, "F57": 18.01, "E25": -0.6, "F25": 12.4}
    p = f.fill.placements[0]
    assert p.placed == 2
    assert p.skipped == [("power param 6 is not known as one of the template's dBm settings", 1)]


def test_units_past_the_templates_columns_are_left_out():
    runs = [entry(i, "ble-cw-automation", BLE_COLS, [[0, 2402, 0, -0.4, 12, 3.6, "Pass"]], mac=f"M{i}")
            for i in range(1, 5)]
    fill = atp.fill_template(product(*runs), make_template()).fill
    assert fill.units == ["M1", "M2", "M3"] and fill.overflow == ["M4"]
    assert fill.placements[3].placed == 0


def test_details_follow_the_report_unless_typed():
    p = product(entry(1, "ble-cw-automation", BLE_COLS, []), atp_fields={"FW Version": "1.4.2"})
    d = atp.details(p)
    assert d["Project Name"] == "Sonata" and d["Tested by"] == "Noy" and d["Test date"] == "2026-12-20"
    assert d["FW Version"] == "1.4.2" and d["HW Version"] == ""


# --- the written workbook --------------------------------------------------

def test_written_file_is_the_template_with_readings_and_cached_results():
    tpl = make_template()
    run_ = entry(1, "ble-cw-automation", BLE_COLS, [[0, 2402, 0, -0.4, 12.3, 3.6, "Pass"]])
    data = atp.write_filled(atp.fill_template(product(run_), tpl))
    # Every part of the template is still there.
    assert sorted(zipfile.ZipFile(io.BytesIO(data)).namelist()) == sorted(zipfile.ZipFile(io.BytesIO(tpl)).namelist())
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        wb = openpyxl.load_workbook(io.BytesIO(data))
        cached = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
    assert wb[POWER]["E25"].value == -0.4
    assert wb["Overview"]["C5"].value == "Sonata"
    assert wb[POWER]["M11"].value.startswith("=IF(")  # the formula kept
    assert cached[POWER]["M11"].value == "Pass"  # and its value cached
    assert cached["Overview"]["E23"].value == "Pass"
    assert b'fullCalcOnLoad="1"' in zipfile.ZipFile(io.BytesIO(data)).read("xl/workbook.xml")


def test_a_reading_never_replaces_a_formula():
    tpl = make_template()
    f = atp.fill_template(product(), tpl)
    f.fill.cells[POWER] = {"M11": 1.0}
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        wb = openpyxl.load_workbook(io.BytesIO(atp.write_filled(f)))
    assert str(wb[POWER]["M11"].value).startswith("=IF(")


# --- cells edited on the page -----------------------------------------------

def _loaded(data: bytes, **kw):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return openpyxl.load_workbook(io.BytesIO(data), **kw)


def _edited(edits: dict, *entries: Entry):
    return atp.fill_template(product(*entries, atp_edits=edits), make_template())


PASSING = ("ble-cw-automation", BLE_COLS, [[0, 2402, 0, -0.4, 12.3, 3.6, "Pass"]])


def test_a_typed_reading_is_judged_drawn_and_exported():
    f = _edited({POWER: {"E25": AtpEdit(was=-0.4, value=-9)}}, entry(1, *PASSING))
    assert f.book.value(POWER, 11, 13) == "Fail"
    data = atp.write_filled(f)
    assert _loaded(data)[POWER]["E25"].value == -9
    assert _loaded(data, data_only=True)["Overview"]["E23"].value == "Fail"
    v = atp_view.build_view(f, "/m", {}, [])
    cells = {(c["r"], c["c"]): c["v"] for c in next(s for s in v.sheets if s["name"] == POWER)["celldata"]}
    assert cells[(24, 4)]["v"] == -9 and cells[(24, 4)]["own"] == -0.4


def test_a_newer_reading_wins_over_one_typed_before_it():
    f = _edited({POWER: {"E25": AtpEdit(was=None, value=-9, look={"bl": 1})}}, entry(1, *PASSING))
    assert f.book.value(POWER, 25, 5) == -0.4
    cell = _loaded(atp.write_filled(f))[POWER]["E25"]
    assert cell.value == -0.4 and cell.font.b  # its look is still the operator's


def test_text_formulas_blanks_and_looks_reach_the_file():
    formula = atp.fill_template(product(), make_template()).own[POWER][(11, 13)]
    f = _edited({
        "Overview": {"H40": AtpEdit(value="Checked by Noy"), "H41": AtpEdit(value="=1+2"),
                     "B5": AtpEdit(was="Project Name", value=None)},
        POWER: {"M11": AtpEdit(was=formula, value="Waived"),
                "B11": AtpEdit(was="BLE", value="BLE", look={
                    "bl": 1, "fc": "#FF0000", "bg": "#00FF00", "ht": 0, "fa": "0.000", "fs": 14, "ff": "Arial",
                    "bd": {"b": {"style": 8, "color": "#0000FF"}}})},
    })
    data = atp.write_filled(f)
    wb = _loaded(data)
    ov, ws = wb["Overview"], wb[POWER]
    assert ov["H40"].value == "Checked by Noy" and ov["H41"].value == "=1+2" and ov["B5"].value is None
    assert _loaded(data, data_only=True)["Overview"]["H41"].value == 3
    assert ws["M11"].value == "Waived"
    b = ws["B11"]
    assert b.value == "BLE" and b.font.b and b.font.sz == 14 and b.font.name == "Arial"
    assert b.font.color.rgb == "FFFF0000" and b.fill.fgColor.rgb == "FF00FF00"
    assert b.alignment.horizontal == "center" and b.number_format == "0.000" and b.border.bottom.style == "medium"
    assert not ws["C11"].font.b  # its neighbour's style is its own


def test_typing_over_a_shared_formula_leaves_the_others():
    """Excel keeps a filled-down formula once, in its first cell."""
    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    xml = (f'<worksheet {ns}><sheetData><row r="1"><c r="A1"><f t="shared" ref="A1:A2" si="0">B1*2</f><v>2</v></c></row>'
           '<row r="2"><c r="A2"><f t="shared" si="0"/><v>4</v></c></row></sheetData></worksheet>').encode()
    out = atp._patch_sheet(xml, {}, {(2, 1): 4.0}, {(1, 1): 7}, {(1, 1): "=B1*2", (2, 1): "=B2*2"}, {}, None).decode()
    assert "<f>B2*2</f>" in out and "shared" not in out and "<v>7</v>" in out


def test_the_calculation_chain_goes_once_a_formula_is_typed_over():
    src = zipfile.ZipFile(io.BytesIO(make_template()))
    tpl = io.BytesIO()
    with zipfile.ZipFile(tpl, "w") as z:
        for n in src.namelist():
            body = src.read(n)
            if n == "[Content_Types].xml":
                body = body.replace(b"</Types>", b'<Override PartName="/xl/calcChain.xml" ContentType="x"/></Types>')
            z.writestr(n, body)
        z.writestr("xl/calcChain.xml", "<calcChain/>")
    kept = zipfile.ZipFile(io.BytesIO(atp.write_filled(atp.fill_template(product(), tpl.getvalue()))))
    assert "xl/calcChain.xml" in kept.namelist()
    f = atp.fill_template(product(atp_edits={"Overview": {"H40": AtpEdit(value="x")}}), tpl.getvalue())
    gone = zipfile.ZipFile(io.BytesIO(atp.write_filled(f)))
    assert "xl/calcChain.xml" not in gone.namelist() and b"calcChain" not in gone.read("[Content_Types].xml")


# --- the page's grid -------------------------------------------------------

def test_view_carries_values_formulas_and_conditional_colours():
    run_ = entry(1, "ble-cw-automation", BLE_COLS, [[0, 2402, 0, -3.0, 12.3, 3.6, "Fail"]])
    f = atp.fill_template(product(run_), make_template())
    v = atp_view.build_view(f, "/m", atp.details(product(run_)), atp.DETAIL_LABELS)
    sheet = next(s for s in v.sheets if s["name"] == POWER)
    cells = {(c["r"], c["c"]): c["v"] for c in sheet["celldata"]}
    m11 = cells[(10, 12)]
    assert m11["v"] == "Fail" and m11["f"].startswith("=IF(")
    # The red as a rule, so it follows the result as cells are edited.
    assert sheet["conditions"] == [{
        "range": [10, 12, 10, 12], "formula": '=AND(NOT(ISBLANK(M11)),M11="Fail")', "look": {"bg": "#FFC7CE"}, "stop": False,
    }]
    assert cells[(24, 4)]["m"] == "-3"
    assert [s["name"] for s in v.sheets] == ["Overview", "Limits", POWER, FREQ]
    assert v.sheets[0]["hyperlink"] == {"22_4": {"linkType": "sheet", "linkAddress": POWER}}


@pytest.mark.parametrize("v, fmt, text", [
    (908700120.0, "#,##0", "908,700,120"),
    (-0.4, "0.00", "-0.40"),
    (0.123, "0.0%", "12.3%"),
    (3.5, '0.0 "dB"', "3.5 dB"),
    (902.3125, "0.00##", "902.3125"),
    (902.3, "0.00##", "902.30"),
    (12.0, "General", "12"),
])
def test_number_formats(v, fmt, text):
    assert atp_view.display(v, fmt) == text


# --- routes ----------------------------------------------------------------

@pytest.fixture()
def store(tmp_path, monkeypatch):
    s = ReportStore(tmp_path / "reports")
    monkeypatch.setattr(store_mod, "store", s)
    monkeypatch.setattr(api, "store", s)
    monkeypatch.setattr(atp, "_dir", lambda: _mk(tmp_path / "atp"))
    return s


def _mk(p):
    p.mkdir(parents=True, exist_ok=True)
    return p


class _Req:
    def __init__(self, body: bytes = b"", headers: dict | None = None) -> None:
        self._body = body
        self.headers = headers or {}

    async def body(self) -> bytes:
        return self._body


def run(coro):
    return asyncio.run(coro)


def test_edits_are_kept_merged_and_refused_when_outdated(store):
    run(api.put_atp_template(_Req(make_template()), name="ATP.xlsx"))
    pid = run(api.create_report(ProductIn(name="Sonata"))).id
    stamp = json.loads(run(api.report_atp(pid, _Req())).body)["stamp"]

    def save(ref, **kw):
        return run(api.save_atp_edits(pid, AtpEditsIn(cells={POWER: {ref: AtpEdit(**kw)}})))
    save("E25", value=1.5, look={"bl": 1})
    out = save("E25", value=2.5, look={"it": 1})
    assert out.edits[POWER]["E25"].value == 2.5 and out.edits[POWER]["E25"].look == {"bl": 1, "it": 1}
    # Saving is not a change to the report: the page does not redraw on it.
    assert json.loads(run(api.report_atp(pid, _Req())).body)["stamp"] == stamp
    # The app never had 9.9 there.
    assert save("E26", was=9.9, value=1).outdated == [f"{POWER}!E26"]
    save("E27", value=3)
    assert "E27" not in save("E27", value=None).edits[POWER]  # put back
    with pytest.raises(ValueError):
        AtpEditsIn(cells={POWER: {"nonsense": AtpEdit()}})
    run(api.clear_atp_edits(pid))
    assert store.get(pid).atp_edits == {}


def test_routes_upload_view_export_and_remove(store):
    with pytest.raises(HTTPException) as e:
        run(api.put_atp_template(_Req(b"not a workbook"), name="x.xlsx"))
    assert e.value.status_code == 422
    info = run(api.put_atp_template(_Req(make_template()), name="ATP.xlsx"))
    # Only the sheets some test of the app writes to.
    assert info.name == "ATP.xlsx" and dict(info.sheets) == {POWER: 72, FREQ: 4}
    assert run(api.get_atp_template()).name == "ATP.xlsx"

    pid = run(api.create_report(ProductIn(name="Sonata"))).id
    run(api.add_entry(pid, EntryIn(test="ble-cw-automation", title="BLE CW", temperature="25",
                                    dut=EntryDut(mac="AA11"), columns=BLE_COLS,
                                    rows=[[0, 2402, 0, -0.4, 12.3, 3.6, "Pass"]])))
    run(api.update_report(pid, ProductPatch(atp_fields={"FW Version": " 2.0 ", "HW Version": ""})))
    assert store.get(pid).atp_fields == {"FW Version": "2.0"}

    res = run(api.report_atp(pid, _Req(headers={"accept-encoding": "gzip"})))
    assert res.headers["content-encoding"] == "gzip"
    export = run(api.export_atp(pid))
    assert export.media_type == api.XLSX_MEDIA_TYPE and "Sonata_ATP_" in export.headers["content-disposition"]

    run(api.delete_atp_template())
    assert run(api.get_atp_template()) is None
    with pytest.raises(HTTPException) as e:
        run(api.export_atp(pid))
    assert e.value.status_code == 404


def test_temperature_is_a_column_only_where_a_run_has_one(store):
    from backend.reports.sheets import TEMP_COLUMN, build_sheets
    plain = entry(1, "tx-cw-automation", ["Freq [MHz]"], [[902.3]], temp="")
    hot = entry(2, "ble-cw-automation", BLE_COLS, [[0, 2402, 0, -0.4, 12, 3.6, "Pass"]], temp="-20")
    sheets = {s.test: s for s in build_sheets(product(plain, hot)).sheets}
    assert TEMP_COLUMN not in sheets["tx-cw-automation"].columns
    cols = sheets["ble-cw-automation"].columns
    assert cols[:5] == ["MAC", "Unit", "Run", "Added", TEMP_COLUMN]
    assert sheets["ble-cw-automation"].rows[0][4] == -20


def test_bandwidths_land_in_each_sheets_own_unit():
    """The Cat-M sheet is in MHz and the BLE one in kHz; the app's runs are
    all in kHz."""
    wb = openpyxl.load_workbook(io.BytesIO(make_template()))
    for radio, unit, channel in (("BLE", "kHz", "2446 MHz (ch 22)"), ("Cat-M", "MHz", "Band 2 - 1880 MHz")):
        ws = wb.create_sheet(f"3 Bandwidth - {radio}")
        ws["B15"] = f"Occupied bandwidth ({unit})"
        ws["B16"], ws["C16"] = "Temperature", "Channel"
        ws["E16"] = '=IF(Overview!$C$14="","Unit 1",Overview!$C$14)'
        ws["B17"], ws["C17"] = "+25 °C", channel
    buf = io.BytesIO()
    wb.save(buf)
    f = atp.fill_template(product(
        entry(1, "ble-occupied-bandwidth", ["Channel", "Freq [MHz]", "Power param", "OBW [kHz]"], [[22, 2446, 31, 1030.5]]),
        entry(2, "lte-occupied-bandwidth", ["EARFCN", "Freq [MHz]", "Set [dBm]", "OBW [kHz]"], [[18900, 1880, 23, 1094.2]]),
    ), buf.getvalue())
    assert f.fill.cells["3 Bandwidth - BLE"]["E17"] == 1030.5
    assert f.fill.cells["3 Bandwidth - Cat-M"]["E17"] == 1.0942
