"""The Compare page's workbook: its tables as sent, and a native chart."""
from __future__ import annotations

from io import BytesIO

import asyncio

from openpyxl import load_workbook

from backend.api.reports import compare_xlsx
from backend.reports.compare import CompareWorkbookIn


def test_the_comparison_comes_back_as_a_workbook_with_a_chart_per_compared_test():
    body = {
        "title": "Sonata 2 IL rev B",
        "sheets": [
            {
                "name": "Overview",
                "subtitle": "Measured [dBm] per test type and unit",
                "columns": ["Test", "Unit", "Points", "Average", "Min", "Max"],
                "rows": [["LoRa CW", "Unit 1", 6, 14.1, 13.9, 14.3], ["LoRa CW", "All units", 12, 14.2, 13.9, 14.6]],
                "bold_rows": [1],
            },
            {
                "name": "LoRa CW",
                "columns": ["Freq [MHz]", "Unit 1", "Unit 2", "Average"],
                "rows": [[902.3, 14.1, 14.4, 14.25], [915, "14.3", 14.6, 14.45]],
                "chart": {"x": 0, "ys": [1, 2], "title": "LoRa CW", "y_title": "Measured [dBm]"},
            },
        ],
    }
    r = asyncio.run(compare_xlsx(CompareWorkbookIn(**body)))
    assert "Sonata-2-IL-rev-B_compare_" in r.headers["content-disposition"]
    wb = load_workbook(BytesIO(r.body))
    assert wb.sheetnames == ["Overview", "LoRa CW"]
    ov = wb["Overview"]
    assert ov["A1"].value == "Sonata 2 IL rev B"
    assert [c.value for c in ov[4]] == body["sheets"][0]["columns"]
    assert ov["B6"].font.bold
    cw = wb["LoRa CW"]
    # A reading that arrived as text is written as the number it is.
    assert cw["B6"].value == 14.3
    assert len(cw._charts) == 1
    assert len(cw._charts[0].series) == 2


def _entry(eid: str, mac: str, nick: str, rows):
    from backend.reports.models import Entry, EntryDut
    return Entry(
        id=eid, added_at="2026-12-01T10:00:00", test="tx-cw-automation", title="LoRa CW automation",
        columns=["Freq [MHz]", "Set [dBm]", "Measured [dBm]", "Verdict"], rows=rows,
        dut=EntryDut(mac=mac, nickname=nick), settings=[("Settle", "400 ms"), ("Limits", "+-1 dB")],
    )


def test_a_report_workbook_reads_back_run_by_run():
    from backend.reports.compare import parse_results_xlsx
    from backend.reports.models import Product
    from backend.reports.sheets import build_xlsx

    prod = Product(id="p", name="Sonata", created_at="x", updated_at="x", entries=[
        _entry("a", "AA0001", "Unit 1", [[902.3, 14, 14.1, "pass"], [915, 14, 14.3, "pass"]]),
        _entry("b", "AA0002", "Unit 2", [[902.3, 14, 13.9, "pass"], [915, 14, 14.9, "fail"]]),
    ])
    runs = parse_results_xlsx(build_xlsx(prod, "1.8.1"), "Sonata_report.xlsx")
    assert [(r.test, r.mac, r.unit) for r in runs] == [
        ("tx-cw-automation", "AA0001", "Unit 1"), ("tx-cw-automation", "AA0002", "Unit 2"),
    ]
    assert runs[0].columns == ["Freq [MHz]", "Set [dBm]", "Measured [dBm]", "Verdict"]
    assert runs[1].rows == [[902.3, 14, 13.9, "pass"], [915, 14, 14.9, "fail"]]
    assert runs[0].added == "2026-12-01 10:00:00"
    # Its settings back as settings, not as columns of its table.
    assert runs[0].settings == [("Limits", "+-1 dB")]


def test_any_other_results_sheet_is_one_run_named_after_the_file():
    from openpyxl import Workbook
    from backend.reports.compare import parse_results_xlsx

    wb = Workbook()
    ws = wb.active
    ws.title = "Results"
    ws.append(["Freq [MHz]", "Measured [dBm]"])
    ws.append([902.3, 14.2])
    ws.append([915, 14.4])
    buf = BytesIO()
    wb.save(buf)
    runs = parse_results_xlsx(buf.getvalue(), "unit7.xlsx")
    assert len(runs) == 1
    assert runs[0].unit == "unit7"
    assert runs[0].rows == [[902.3, 14.2], [915, 14.4]]
