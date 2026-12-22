"""A report's spectra: which traces are averaged together, and how."""
from __future__ import annotations

import asyncio
import warnings
import zipfile
from io import BytesIO

import pytest
from fastapi import HTTPException
from lxml import etree
from openpyxl import Workbook, load_workbook
from openpyxl.chart import Reference, ScatterChart, Series
from openpyxl.formatting.rule import CellIsRule

from backend.api import reports as api
from backend.reports import atp, atp_view, spectrum_charts
from backend.reports import store as store_mod
from backend.reports.compare import parse_results_xlsx
from backend.reports.models import EntryDut, EntryIn, ProductIn, Spectrum
from backend.reports.spectra import build_spectra, mean_dbm
from backend.reports.store import ReportStore


@pytest.fixture()
def store(tmp_path, monkeypatch):
    s = ReportStore(tmp_path / "reports")
    monkeypatch.setattr(store_mod, "store", s)
    monkeypatch.setattr(api, "store", s)
    return s


def entry(mac="AA", dbm=(-60.0, 20.0, -60.0), temp="25", freq=1732.5, **kw) -> EntryIn:
    spec = dict(point=f"{freq} MHz · 20 dBm", freq_mhz=freq, capture="Peak, span 10000 kHz",
                start_hz=freq * 1e6 - 5e6, stop_hz=freq * 1e6 + 5e6, dbm=list(dbm), obw_hz=1.1e6, verdict="pass")
    return EntryIn(test="lte-occupied-bandwidth", title="LTE occupied bandwidth", temperature=temp,
                   dut=EntryDut(mac=mac), columns=["Freq [MHz]"], rows=[[freq]], spectra=[Spectrum(**{**spec, **kw})])


def report(store, *entries):
    prod = store.create(ProductIn(name="Sonata"))
    for e in entries:
        store.add_entry(prod.id, e)
    return prod.id


def test_the_average_is_of_power_not_of_db():
    assert mean_dbm([[20.0, -60.0], [10.0, -60.0]]) == [17.4, -60.0]
    assert mean_dbm([[3.0], [3.0], [3.0]]) == [3.0]


def test_units_of_one_point_are_averaged_with_their_path_loss(store):
    pid = report(store, entry("AA"), entry("BB", dbm=(-61.0, 8.0, -61.0), loss_db=2.0))
    rs = build_spectra(store.get(pid))
    assert rs.unit_count == 2
    [p] = rs.points
    assert [u.label for u in p.units] == ["AA", "BB"]
    assert p.units[1].dbm == [-59.0, 10.0, -59.0] and p.units[1].peak_dbm == 10.0
    assert p.mean_dbm[1] == 17.4
    assert p.loss_added and p.title == "LTE Occupied BW"


def test_a_unit_measured_again_counts_once_by_its_latest(store):
    pid = report(store, entry("AA", dbm=(0, 0, 0)), entry("BB"), entry("AA", dbm=(5, 5, 5)))
    [p] = build_spectra(store.get(pid)).points
    assert [(u.label, u.run) for u in p.units] == [("BB", 2), ("AA", 3)]
    assert p.units[1].dbm == [5, 5, 5]


def test_the_marker_is_the_tested_frequency_with_the_average_power(store):
    # A power reading: its peak, wherever the carrier is, averaged in power.
    pid = report(store, entry("AA", dbm=(-60, 19, 20), obw_hz=None), entry("BB", dbm=(-60, 9, 10), obw_hz=None))
    m = build_spectra(store.get(pid)).points[0].marker
    assert (m.freq_mhz, m.dbm, m.power_dbm) == (1732.5, 17.4, 17.4)
    assert m.text == "1732.5 MHz · avg power 17.40 dBm"
    # A bandwidth: its channel power, the marker on the trace at the centre.
    pid = report(store, entry("AA", dbm=(20, -50, -50), power_dbm=23.0))
    m = build_spectra(store.get(pid)).points[0].marker
    assert (m.dbm, m.text) == (-50, "1732.5 MHz · avg channel power 23.00 dBm")
    # One without it is not passed off as power.
    pid = report(store, entry("AA", power_dbm=23.0), entry("BB"))
    assert "avg peak 20.00 dBm" in build_spectra(store.get(pid)).points[0].marker.text


def test_no_marker_outside_the_sweep(store):
    pid = report(store, entry("AA", start_hz=1e9, stop_hz=1.1e9))
    assert build_spectra(store.get(pid)).points[0].marker is None
    assert len(open_xlsx(asyncio.run(api.export_xlsx(pid)).body)["Spectrum graphs"]._charts[0].series) == 2


def test_runs_without_a_mac_are_not_taken_for_one_unit(store):
    pid = report(store, entry(None), entry(None))
    [p] = build_spectra(store.get(pid)).points
    assert [u.label for u in p.units] == ["Run 1, no MAC", "Run 2, no MAC"]


@pytest.mark.parametrize("other", [
    dict(temp="-20"), dict(freq=1880.0), dict(capture="Peak, span 5000 kHz"), dict(point="1732.5 MHz · 10 dBm"),
    dict(dbm=(1, 2, 3, 4)), dict(start_hz=1.7e9),
])
def test_different_measurements_are_not_averaged_together(store, other):
    pid = report(store, entry("AA"), entry("BB", **other))
    assert [len(p.units) for p in build_spectra(store.get(pid)).points] == [1, 1]


def test_points_are_in_frequency_then_temperature_order(store):
    pid = report(store, entry(freq=1880.0), entry(temp="70"), entry(temp="-20"), entry(temp=""))
    assert [(p.freq_mhz, p.temperature) for p in build_spectra(store.get(pid)).points] == [
        (1732.5, "-20"), (1732.5, "70"), (1732.5, ""), (1880.0, "25")]


def test_the_report_itself_is_sent_without_the_traces(store):
    pid = report(store, entry())
    assert asyncio.run(api.get_report(pid)).entries[0].spectra == []
    # Left out of the answer only, not of the file.
    assert len(asyncio.run(api.report_spectra(pid)).points) == 1


def open_xlsx(data: bytes):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return load_workbook(BytesIO(data))


def test_the_apps_workbook_has_the_charts_on_one_sheet(store):
    pid = report(store, entry("AA"), entry("BB", dbm=(-60, 10, -60)), entry("AA", freq=1880.0))
    wb = open_xlsx(asyncio.run(api.export_xlsx(pid)).body)
    assert wb.sheetnames == ["Summary", "LTE Occupied BW", "Spectrum graphs", "Spectrum data"]
    assert wb["LTE Occupied BW"]._charts == []
    graphs = wb["Spectrum graphs"]
    assert [c.value for c in graphs["A"] if c.value][2] == "LTE Occupied BW  (2 points)"
    charts = graphs._charts
    assert [len(c.series) for c in charts] == [4, 3]  # the units, the average, the marker
    assert [(c.anchor._from.col, c.anchor._from.row) for c in charts] == [(0, 5), (1, 5)]
    data = wb["Spectrum data"]
    assert [c.value for c in data[3]] == [
        "Freq [MHz]", "Average [dBm]", "AA", "BB", "Marker [MHz]", "Marker [dBm]", None,
        "Freq [MHz]", "Average [dBm]", "AA", "Marker [MHz]", "Marker [dBm]"]
    assert [c.value for c in data[5]][:4] == [1732.5, 17.4, 20, 10]
    # The second chart reads the second block.
    assert charts[1].series[-2].yVal.numRef.f == "'Spectrum data'!$I$4:$I$6"
    # The marker, labelled by its text on the data sheet.
    assert (data["E4"].value, data["F4"].value) == (1732.5, 17.4)
    assert charts[0].series[-1].tx.strRef.f == "'Spectrum data'!$E$1" and "17.40 dBm" in data["E1"].value
    # And the file still reads back as the runs only.
    assert {r.test for r in parse_results_xlsx(asyncio.run(api.export_xlsx(pid)).body)} == {"lte-occupied-bandwidth"}


def template(*sheets: str) -> bytes:
    """An ATP-like workbook with a bandwidth sheet per radio, one with a picture."""
    wb = Workbook()
    wb.active.title = "Overview"
    for name in sheets:
        ws = wb.create_sheet(name)
        ws["B15"], ws["B16"], ws["C16"] = "Occupied bandwidth (MHz)", "Temperature", "Channel"
        for i in range(5):
            ws.cell(row=16, column=5 + i, value=f"Unit {i + 1}")
        ws["B17"], ws["C17"] = "+25 °C", "Band 4 - 1732.5 MHz"
        ws.conditional_formatting.add("E17:I17", CellIsRule(operator="greaterThan", formula=["1.2"]))
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_the_atp_file_has_the_charts_on_one_sheet(store, monkeypatch):
    tpl = template("3 Bandwidth - Cat-M", "3 Bandwidth - LoRa")
    monkeypatch.setattr(atp, "template_bytes", lambda: tpl)
    pid = report(store, entry("AA"), entry("BB"), entry("AA", freq=1880.0))
    data = asyncio.run(api.export_atp(pid)).body
    wb = open_xlsx(data)
    assert wb.sheetnames == ["Overview", "3 Bandwidth - Cat-M", "3 Bandwidth - LoRa", "Spectrum graphs", "Spectrum data"]
    cat_m = wb["3 Bandwidth - Cat-M"]
    assert cat_m._charts == []
    graphs = wb["Spectrum graphs"]
    assert [len(c.series) for c in graphs._charts] == [4, 3]
    # As the template writes its own titles.
    assert (graphs["B1"].font.sz, graphs["B1"].font.b, graphs["B1"].font.color.rgb) == (16, True, "FF1F3864")
    head = next(c for c in graphs["B"] if str(c.value).startswith("LTE Occupied BW"))
    assert (head.font.sz, head.border.bottom.style) == (13, "medium")
    assert graphs.sheet_view.showGridLines is False
    assert cat_m.conditional_formatting  # the template's own is still there
    # Nothing in the package is listed twice, and every part is declared.
    z = zipfile.ZipFile(BytesIO(data))
    assert len(z.namelist()) == len(set(z.namelist()))
    types = z.read("[Content_Types].xml").decode()
    assert all(f'"/{n}"' in types for n in z.namelist() if "/charts/" in n or "/drawings/drawing" in n)


def test_tests_are_in_the_templates_order(store, monkeypatch):
    monkeypatch.setattr(atp, "template_bytes", lambda: template("1 Power & Current - LoRa", "3 Bandwidth - Cat-M"))
    # Bandwidth added first, a test the template has no sheet for before both.
    other, cw = entry("AA"), entry("AA")
    other.test, other.title = "no-such-test", "Other"
    cw.test = "tx-cw-automation"
    pid = report(store, other, entry("AA"), cw)
    wb = open_xlsx(asyncio.run(api.export_atp(pid)).body)
    heads = [c.value for c in wb["Spectrum graphs"]["B"] if c.value and "point)" in c.value]
    assert [h.split("  (")[0] for h in heads] == ["LoRa CW", "LTE Occupied BW", "Other"]
    # Each section's graph is under its own heading, reading its own values.
    rows = [c.row for c in wb["Spectrum graphs"]["B"] if c.value in heads]
    charts = sorted(wb["Spectrum graphs"]._charts, key=lambda c: c.anchor._from.row)
    assert [c.anchor._from.row for c in charts] == [r + 1 for r in rows]
    data = wb["Spectrum data"]
    firsts = [data[c.series[0].xVal.numRef.f.split("!")[1].split(":")[0].replace("$", "").rstrip("0123456789") + "1"].value for c in charts]
    assert [f.split(" · ")[0] for f in firsts] == ["LoRa CW", "LTE Occupied BW", "Other"]


def test_removing_a_run_takes_its_graphs_and_its_share_of_the_average(store, monkeypatch):
    monkeypatch.setattr(atp, "template_bytes", lambda: template("3 Bandwidth - Cat-M"))
    pid = report(store, entry("AA"), entry("BB", dbm=(-60, 10, -60)), entry("AA", freq=1880.0))
    asyncio.run(api.report_sheets(pid))  # the charts as they were are cached
    ids = [e.id for e in store.get(pid).entries]
    left = asyncio.run(api.delete_entry(pid, ids[2]))
    assert not any(e.spectra for e in left.entries)
    assert len(asyncio.run(api.report_sheets(pid)).graphs.pictures) == 1
    asyncio.run(api.delete_entry(pid, ids[1]))
    [chart] = open_xlsx(asyncio.run(api.export_atp(pid)).body)["Spectrum graphs"]._charts
    assert len(chart.series) == 3  # the one unit left, the average, the marker
    asyncio.run(api.delete_entry(pid, ids[0]))
    assert asyncio.run(api.report_sheets(pid)).graphs is None
    assert "Spectrum graphs" not in open_xlsx(asyncio.run(api.export_atp(pid)).body).sheetnames


def test_a_report_without_spectra_leaves_the_files_as_they_were(store, monkeypatch):
    tpl = template("3 Bandwidth - Cat-M")
    monkeypatch.setattr(atp, "template_bytes", lambda: tpl)
    e = entry("AA")
    e.spectra = []
    pid = report(store, e)
    assert "Spectrum data" not in open_xlsx(asyncio.run(api.export_xlsx(pid)).body).sheetnames
    assert "Spectrum data" not in open_xlsx(asyncio.run(api.export_atp(pid)).body).sheetnames
    assert asyncio.run(api.report_sheets(pid)).graphs is None


def test_the_page_is_given_the_same_charts_as_pictures(store):
    pid = report(store, entry("A<A"), entry("BB"))
    graphs = asyncio.run(api.report_sheets(pid)).graphs
    [url] = [p.url for p in graphs.pictures]
    assert url.startswith(f"/reports/{pid}/spectra/0.svg?v=")
    svg = etree.fromstring(asyncio.run(api.report_spectrum_svg(pid, 0)).body)  # well-formed, names escaped
    assert len(svg.findall("{http://www.w3.org/2000/svg}polyline")) == 3
    with pytest.raises(HTTPException):
        asyncio.run(api.report_spectrum_svg(pid, 1))


def test_the_atp_view_has_the_graphs_sheet_last(store):
    prod = store.get(report(store, entry("AA"), entry("AA", freq=1880.0)))
    f = atp.fill_template(prod, template("3 Bandwidth - Cat-M"))
    images = spectrum_charts.add_to_atp_view(f, build_spectra(prod), lambda i: f"/s{i}")
    view = atp_view.build_view(f, "/m", {}, [], images)
    assert [s["name"] for s in view.sheets] == ["Overview", "3 Bandwidth - Cat-M", "Spectrum graphs"]
    assert view.sheets[1]["images"] == []
    sheet = view.sheets[2]
    assert [i["src"] for i in sheet["images"]] == ["/s0", "/s1"]
    a, b = sheet["images"]
    head = next(c for c in sheet["celldata"] if str(c["v"].get("v", "")).startswith("LTE Occupied BW"))
    assert head["v"]["fs"] == 13
    # Under the heading as the grid lays rows out, a line after each.
    assert a["top"] == b["top"] > head["r"] * 21 and b["left"] >= a["left"] + a["width"]
    assert sheet["row"] * sheet["defaultRowHeight"] > a["top"] + a["height"]


def test_the_marker_is_written_as_excel_draws_it_in_one_line(store, monkeypatch):
    monkeypatch.setattr(atp, "template_bytes", lambda: template("3 Bandwidth - Cat-M"))
    # In the noise: resource blocks away from the tested centre.
    pid = report(store, entry("AA", dbm=(20, -91, -91)))
    for data in (asyncio.run(api.export_xlsx(pid)).body, asyncio.run(api.export_atp(pid)).body):
        xml = zipfile.ZipFile(BytesIO(data)).read("xl/charts/chart1.xml").decode()
        assert xml.count('wrap="none"') == 1 and xml.count("<ser>") == 3
        # Excel brings the hidden legend line back when a series has no value kept.
        assert '<legendEntry><idx val="2"/><delete val="1"/>' in xml and xml.count("<numCache>") == 6
        assert '<min val="-100"' in xml  # the scale reaches the marker
    svg = etree.fromstring(asyncio.run(api.report_spectrum_svg(pid, 0)).body)
    assert any("avg peak 20.00 dBm" in (t.text or "") for t in svg.iter())
