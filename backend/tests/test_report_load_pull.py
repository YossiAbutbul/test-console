"""A Load Pull run in a product report: the workbook's columns, no verdict.

The entry is built by frontend/src/tests/loadPull/reportEntry.ts from the
export's own headers. It judges nothing, so the summary counts its points and
shows the result as "-", which is what a measured-not-judged run should say.
"""
from __future__ import annotations

from backend.loadpull.export import HEADERS
from backend.reports.models import EntryDut, EntryIn, ProductIn
from backend.reports.sheets import build_sheets
from backend.reports.store import ReportStore


def load_pull(test: str = "lora-load-pull", title: str = "LoRa Load Pull") -> EntryIn:
    return EntryIn(
        test=test, title=title, dut=EntryDut(mac="80E127FAA9F9"),
        settings=[("Frequency", "915 MHz"), ("Power", "14 dBm"), ("Settle", "400 ms")],
        columns=list(HEADERS),
        rows=[
            [1, 0.0, 0, 915, 14, None, 13.2, 33.2, 120.5, 48.1, -3.2, -18.4, 1.27, "ok"],
            [2, 1.5, 300, 915, 14, None, None, None, None, None, None, None, None, "sensor timeout"],
        ],
    )


def test_summary_counts_points_without_a_verdict(tmp_path):
    s = ReportStore(tmp_path / "reports")
    pid = s.create(ProductIn(name="Sonata")).id
    e = s.add_entry(pid, load_pull())
    assert (e.summary.points, e.summary.passed, e.summary.failed) == (2, 0, 0)
    assert e.summary.result == "-"


def test_sheets_name_each_radio_and_keep_the_export_columns(tmp_path):
    s = ReportStore(tmp_path / "reports")
    pid = s.create(ProductIn(name="Sonata")).id
    s.add_entry(pid, load_pull())
    s.add_entry(pid, load_pull("lte-load-pull", "LTE Load Pull"))
    rs = build_sheets(s.get(pid))
    assert [sh.name for sh in rs.sheets] == ["LoRa Load Pull", "LTE Load Pull"]
    sheet = rs.sheets[0]
    assert sheet.columns[-len(HEADERS):] == list(HEADERS)
    assert [r[-1] for r in sheet.rows] == ["ok", "sensor timeout"]
    assert [r[-1] for r in rs.summary_rows] == ["-", "-"]
