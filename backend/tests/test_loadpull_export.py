"""Load Pull workbook layout.

The split into a frequency tab per frequency, and a table per power inside it,
is the whole point of this export - a contour only means something at one
frequency and one drive level - so the shape is pinned here.
"""
from __future__ import annotations

from io import BytesIO

import pytest
from openpyxl import load_workbook

from backend.loadpull import (
    HEADERS, TABLE_HEADERS, LoadPullMeta, LoadPullRow, build_workbook, parse_workbook,
)
from backend.loadpull.models import PathLossPoint, TromboneRange


def row(pos_mm: float, freq: float | None, power: float | None, **over) -> LoadPullRow:
    base = dict(
        pos_pulses=int(pos_mm * 400),
        pos_mm=pos_mm,
        freq_mhz=freq,
        power_dbm_setting=power,
        power_dbm=12.5,
        current_a=0.0225,
        r_ohm=48.2,
        x_ohm=-3.1,
        s11_db=-14.8,
    )
    base.update(over)
    return LoadPullRow(**base)


def wb_of(rows):
    return load_workbook(BytesIO(build_workbook(rows)))


class TestLoadPullWorkbook:
    def test_all_sheet_holds_every_row_in_order(self) -> None:
        rows = [row(0, 902.3, 0), row(1, 915, 14), row(2, 902.3, 14)]
        wb = wb_of(rows)

        assert wb.sheetnames[0] == "All"
        sheet = wb["All"]
        assert [c.value for c in sheet[1]] == HEADERS
        assert sheet.max_row == len(rows) + 1
        # Untouched order: the sweep visits positions in a deliberate sequence.
        assert [sheet.cell(row=r, column=2).value for r in (2, 3, 4)] == [0, 1, 2]

    def test_one_tab_per_frequency_ascending(self) -> None:
        wb = wb_of([row(0, 915, 0), row(1, 902.3, 0)])
        assert wb.sheetnames == ["All", "902.3 MHz", "915 MHz"]

    def test_a_frequency_tab_holds_one_table_per_power(self) -> None:
        wb = wb_of([
            row(0, 902.3, 14), row(1, 902.3, 14),
            row(2, 902.3, 0), row(3, 902.3, 0), row(4, 902.3, 0),
        ])
        col_a = [c.value for c in wb["902.3 MHz"]["A"]]

        # Ascending power, each table titled and separated by a blank row.
        assert col_a.count("Set power: 0 dBm") == 1
        assert col_a.count("Set power: 14 dBm") == 1
        assert col_a.index("Set power: 0 dBm") < col_a.index("Set power: 14 dBm")
        assert col_a.count("#") == 2, "each table repeats its own header"

    def test_frequency_tables_drop_the_columns_their_title_states(self) -> None:
        wb = wb_of([row(0, 902.3, 14)])
        sheet = wb["902.3 MHz"]
        assert [c.value for c in sheet[2]][: len(TABLE_HEADERS)] == TABLE_HEADERS
        assert "Freq [MHz]" not in TABLE_HEADERS
        assert "Set [dBm]" not in TABLE_HEADERS

    def test_current_is_exported_in_milliamps(self) -> None:
        wb = wb_of([row(0, 902.3, 0, current_a=0.1234)])
        assert wb["All"].cell(row=2, column=HEADERS.index("CC [mA]") + 1).value == 123.4

    def test_vswr_is_worked_out_from_s11(self) -> None:
        """The same ratio the results table shows -- see `vswr` in
        frontend/src/tests/loadPull/smith.ts."""
        wb = wb_of([row(0, 902.3, 0, s11_db=-20)])
        cell = wb["All"].cell(row=2, column=HEADERS.index("VSWR") + 1).value
        assert cell == pytest.approx(1.222, abs=1e-3)

    def test_vswr_is_blank_where_the_ratio_is_unbounded(self) -> None:
        """|Γ| >= 1 has no finite VSWR. Printing the raw formula there would
        flip the sign and give a number that reads like a good match."""
        wb = wb_of([row(0, 902.3, 0, s11_db=0), row(1, 902.3, 0, s11_db=None)])
        col = HEADERS.index("VSWR") + 1
        assert wb["All"].cell(row=2, column=col).value is None
        assert wb["All"].cell(row=3, column=col).value is None

    def test_a_failed_point_says_why(self) -> None:
        wb = wb_of([row(0, 902.3, 0, power_dbm=None, error="tx status=3")])
        assert wb["All"].cell(row=2, column=HEADERS.index("Status") + 1).value == "tx status=3"

    def test_rows_without_a_frequency_are_kept_not_dropped(self) -> None:
        """Rows recorded before a run could sweep, and CSVs exported then."""
        wb = wb_of([row(0, 902.3, 0), row(1, None, None)])
        assert wb.sheetnames == ["All", "902.3 MHz", "Unspecified"]
        assert wb["All"].max_row == 3

    def test_a_whole_number_frequency_reads_without_a_decimal(self) -> None:
        assert "915 MHz" in wb_of([row(0, 915.0, 0)]).sheetnames

    def test_empty_result_set_still_produces_a_valid_workbook(self) -> None:
        wb = wb_of([])
        assert wb.sheetnames == ["All"]
        assert [c.value for c in wb["All"][1]] == HEADERS


class TestParseWorkbook:
    """`parse_workbook` is the inverse of `build_workbook`; they share HEADERS,
    which is what stops the two drifting apart."""

    def test_round_trips_every_field(self) -> None:
        original = row(1.5, 902.3, 14, current_a=0.0221)
        back = parse_workbook(build_workbook([original]))

        assert len(back) == 1
        r = back[0]
        assert (r.pos_mm, r.pos_pulses) == (original.pos_mm, original.pos_pulses)
        assert (r.freq_mhz, r.power_dbm_setting) == (902.3, 14)
        assert r.power_dbm == pytest.approx(12.5)
        # Written as mA, restored as amps.
        assert r.current_a == pytest.approx(0.0221)
        assert (r.r_ohm, r.x_ohm, r.s11_db) == (48.2, -3.1, -14.8)
        assert r.error is None

    def test_only_the_all_sheet_is_read(self) -> None:
        """The frequency tabs repeat the same points, so reading them too would
        import every row twice."""
        rows = [row(0, 902.3, 0), row(1, 915, 14)]
        assert len(parse_workbook(build_workbook(rows))) == len(rows)

    def test_a_failed_row_comes_back_as_failed(self) -> None:
        back = parse_workbook(build_workbook([row(0, 902.3, 0, power_dbm=None, error="tx status=3")]))
        assert back[0].error == "tx status=3"
        assert back[0].power_dbm is None

    def test_rows_without_a_frequency_survive_the_trip(self) -> None:
        back = parse_workbook(build_workbook([row(0, None, None)]))
        assert back[0].freq_mhz is None and back[0].power_dbm_setting is None

    def test_rejects_a_workbook_that_is_not_ours(self) -> None:
        from openpyxl import Workbook
        wb = Workbook()
        wb.active.title = "Sheet1"
        wb.active.cell(row=1, column=1, value="something else")
        buf = BytesIO()
        wb.save(buf)
        with pytest.raises(ValueError, match="not a Load Pull workbook"):
            parse_workbook(buf.getvalue())

    def test_rejects_a_workbook_missing_our_columns(self) -> None:
        from openpyxl import Workbook
        wb = Workbook()
        wb.active.title = "All"
        for c, name in enumerate(["#", "Wrong", "Columns"], start=1):
            wb.active.cell(row=1, column=c, value=name)
        buf = BytesIO()
        wb.save(buf)
        with pytest.raises(ValueError, match="unexpected columns"):
            parse_workbook(buf.getvalue())

    def test_raw_power_survives_the_round_trip(self) -> None:
        back = parse_workbook(build_workbook([row(0, 902.3, 14, power_dbm_raw=-23.4)]))
        assert back[0].power_dbm_raw == -23.4

    def test_reads_a_file_exported_before_the_newer_columns_existed(self) -> None:
        """Columns are matched by name, so an older export still imports —
        without Raw or VSWR, which were added after files were in circulation,
        and under the old "Power [dBm]" / "J [Ω]" names, since renamed."""
        from openpyxl import Workbook
        renamed = {"Measured [dBm]": "Power [dBm]", "X [Ω]": "J [Ω]"}
        old = [renamed.get(h, h) for h in HEADERS if h not in ("Raw [dBm]", "VSWR")]
        wb = Workbook()
        wb.active.title = "All"
        for c, name in enumerate(old, start=1):
            wb.active.cell(row=1, column=c, value=name)
        values = {
            "#": 1, "Pos [mm]": 1.5, "Pos [pulses]": 600, "Freq [MHz]": 902.3,
            "Set [dBm]": 14, "Power [dBm]": 12.5, "CC [mA]": 22.1,
            "R [Ω]": 48.2, "J [Ω]": -3.1, "S11 [dB]": -14.8, "Status": "ok",
        }
        for c, name in enumerate(old, start=1):
            wb.active.cell(row=2, column=c, value=values.get(name))
        buf = BytesIO()
        wb.save(buf)

        back = parse_workbook(buf.getvalue())
        assert len(back) == 1
        assert (back[0].pos_mm, back[0].freq_mhz, back[0].s11_db) == (1.5, 902.3, -14.8)
        assert (back[0].power_dbm, back[0].x_ohm) == (12.5, -3.1)
        # Absent, not guessed at: the page falls back to undoing the path loss.
        assert back[0].power_dbm_raw is None


class TestRunSheet:
    def test_run_sheet_records_when_and_with_what(self) -> None:
        meta = LoadPullMeta(
            freq_spec="902.3,915", power_spec="0,14", settle_ms=400, pa_mode=0,
            delta_x_mm=5, zero_pulses=-49732, end_pulses=5868,
            path_loss_default_db=36,
            path_loss_points=[
                PathLossPoint(freq_mhz=902.3, db=20.5, calibrated=True),
                PathLossPoint(freq_mhz=915, db=36, calibrated=False),
            ],
            dut_mac="80:E1:27:20:76:DD",
        )
        wb = load_workbook(BytesIO(build_workbook([row(0, 902.3, 14)], meta)))

        assert wb.sheetnames[:2] == ["All", "Run"], "Run must be findable, not behind the tabs"
        pairs = {r[0]: r[1] for r in wb["Run"].iter_rows(min_row=2, values_only=True) if r[0]}
        assert pairs["Frequencies"] == "902.3,915"
        assert pairs["Powers"] == "0,14"
        assert pairs["Settle [ms]"] == 400
        assert pairs["Points"] == 1
        assert pairs["DUT MAC"] == "80:E1:27:20:76:DD"
        # A timestamp, not a placeholder.
        assert len(str(pairs["Exported"])) == len("2026-08-11 10:41:13")

    def test_an_lte_run_names_its_radio_and_channels(self) -> None:
        meta = LoadPullMeta(radio="LTE", freq_spec="18900 (EARFCN)", power_spec="23")
        wb = load_workbook(BytesIO(build_workbook([row(0, 1880, 23)], meta)))
        pairs = {r[0]: r[1] for r in wb["Run"].iter_rows(min_row=2, values_only=True) if r[0]}
        assert pairs["Radio"] == "LTE"
        assert pairs["Channels"] == "18900 (EARFCN)"
        assert "Frequencies" not in pairs

    def test_an_uncalibrated_path_loss_says_so(self) -> None:
        meta = LoadPullMeta(path_loss_points=[
            PathLossPoint(freq_mhz=915, db=36, calibrated=False),
        ])
        wb = load_workbook(BytesIO(build_workbook([row(0, 915, 0)], meta)))
        pairs = {r[0]: r[1] for r in wb["Run"].iter_rows(min_row=2, values_only=True) if r[0]}
        assert "uncalibrated" in str(pairs["Path loss @ 915 MHz [dB]"])

    def test_the_run_sheet_is_omitted_without_meta(self) -> None:
        assert "Run" not in load_workbook(BytesIO(build_workbook([row(0, 902.3, 0)]))).sheetnames

    def test_a_frequency_tab_cannot_collide_with_the_run_sheet(self) -> None:
        """Sheet titles must stay unique; "Run" is taken before the tabs are made."""
        wb = load_workbook(BytesIO(build_workbook([row(0, 902.3, 0)], LoadPullMeta())))
        assert len(wb.sheetnames) == len(set(wb.sheetnames))


class TestAttenuation:
    """The attenuator is manual, so a run records a whole trombone cycle per
    setting; the workbook is what lets those cycles be compared."""

    def test_att_rows_sort_ascending_within_a_power_table(self) -> None:
        rows = []
        for att in (2, 0, 1):          # deliberately not in order
            for pos in (0, 1):
                rows.append(row(pos, 902.3, 14, att_db=att))
        wb = wb_of(rows)

        data = [r for r in wb["902.3 MHz"].iter_rows(min_row=3, values_only=True)
                if r[0] is not None]
        att_col = TABLE_HEADERS.index("Att [dB]")
        assert [r[att_col] for r in data] == [0, 0, 1, 1, 2, 2]

    def test_position_order_survives_inside_one_att_setting(self) -> None:
        rows = [row(0, 902.3, 14, att_db=0), row(1, 902.3, 14, att_db=0)]
        wb = wb_of(rows)
        data = [r for r in wb["902.3 MHz"].iter_rows(min_row=3, values_only=True)
                if r[0] is not None]
        pos_col = TABLE_HEADERS.index("Pos [mm]")
        assert [r[pos_col] for r in data] == [0, 1]

    def test_rows_without_att_sort_ahead_of_those_with_it(self) -> None:
        """A run that did not sweep attenuation must not be reordered by it."""
        rows = [row(0, 902.3, 14, att_db=5), row(1, 902.3, 14)]
        wb = wb_of(rows)
        data = [r for r in wb["902.3 MHz"].iter_rows(min_row=3, values_only=True)
                if r[0] is not None]
        att_col = TABLE_HEADERS.index("Att [dB]")
        assert [r[att_col] for r in data] == [None, 5]

    def test_att_survives_the_round_trip(self) -> None:
        back = parse_workbook(build_workbook([row(0, 902.3, 14, att_db=7)]))
        assert back[0].att_db == 7

    def test_att_is_kept_on_the_frequency_tables(self) -> None:
        """Frequency and power are stated by the tab and title; attenuation
        varies within a table, so it has to stay a column."""
        assert "Att [dB]" in TABLE_HEADERS


class TestFormatting:
    """Display only: cells keep full precision, the format rounds."""

    def test_headers_use_the_shared_vocabulary(self) -> None:
        assert "Measured [dBm]" in HEADERS and "X [Ω]" in HEADERS
        assert "Power [dBm]" not in HEADERS and "J [Ω]" not in HEADERS

    def test_readings_are_unrounded_and_shown_to_two_decimals(self) -> None:
        ws = wb_of([row(1.234567, 902.3, 14, power_dbm=12.345678, current_a=0.02212345)])["All"]

        def cell(name):
            return ws.cell(row=2, column=HEADERS.index(name) + 1)

        assert cell("Measured [dBm]").value == 12.345678
        assert cell("CC [mA]").value == pytest.approx(22.12345)
        for name in ("Measured [dBm]", "CC [mA]", "Pos [mm]", "R [Ω]", "X [Ω]", "S11 [dB]", "VSWR"):
            assert cell(name).number_format == "0.00", name
        assert cell("Pos [pulses]").number_format == "0"
        assert cell("#").number_format == "0"

    def test_all_sheet_is_frozen_and_filtered(self) -> None:
        ws = wb_of([row(0, 902.3, 14)])["All"]
        assert ws.freeze_panes == "B2"
        assert ws.auto_filter.ref == "A1:N2"

    def test_a_failed_status_is_flagged_on_every_data_sheet(self) -> None:
        wb = wb_of([row(0, 902.3, 14, error="tx status=3")])
        for name in ("All", "902.3 MHz"):
            types = [r.type for rng in wb[name].conditional_formatting for r in rng.rules]
            assert "expression" in types, name

    def test_full_precision_survives_a_round_trip(self) -> None:
        back = parse_workbook(build_workbook([row(0, 902.3, 14, power_dbm=12.345678)]))
        assert back[0].power_dbm == 12.345678


class TestRunSheetRig:
    def test_rig_summary_and_timing(self) -> None:
        meta = LoadPullMeta(
            dut_mac="80:E1:27:20:76:DD", dut_name="CATM2-DUT",
            power_sensor_idn="PWR-8GHS,12345", dc_analyzer_idn="N6705B",
            dc_analyzer_address="USB0::X::INSTR", dc_channel=3,
            started_at=1_700_000_000.0, finished_at=1_700_003_661.0,
            operator="RF", notes="trombone recalibrated",
        )
        rows = [row(0, 902.3, 14, power_dbm=10.0), row(1, 902.3, 14, power_dbm=12.0),
                row(2, 902.3, 14, power_dbm=None, error="no signal")]
        wb = load_workbook(BytesIO(build_workbook(rows, meta)))
        pairs = {r[0]: r[1] for r in wb["Run"].iter_rows(min_row=2, values_only=True) if r[0]}
        assert (pairs["Points ok"], pairs["Points failed"]) == (2, 1)
        assert (pairs["Measured min [dBm]"], pairs["Measured max [dBm]"]) == (10.0, 12.0)
        assert pairs["Duration"] == "1:01:01"
        assert pairs["DUT device"] == "CATM2-DUT"
        assert pairs["DC analyzer address"] == "USB0::X::INSTR"
        assert pairs["DC channel"] == 3
        assert pairs["Operator"] == "RF"
        assert pairs["Notes"] == "trombone recalibrated"
        assert pairs["App build"]

    def test_unknown_timing_is_not_invented(self) -> None:
        wb = load_workbook(BytesIO(build_workbook([row(0, 902.3, 14)], LoadPullMeta())))
        pairs = {r[0]: r[1] for r in wb["Run"].iter_rows(min_row=2, values_only=True) if r[0]}
        # Blank cells, which read back as None.
        assert pairs["Started"] is None and pairs["Finished"] is None and pairs["Duration"] is None
        assert pairs["PA mode"] is None

    def test_pa_mode_is_spelt_as_the_csvs_spell_it(self) -> None:
        wb = load_workbook(BytesIO(build_workbook([row(0, 902.3, 14)], LoadPullMeta(pa_mode=2))))
        pairs = {r[0]: r[1] for r in wb["Run"].iter_rows(min_row=2, values_only=True) if r[0]}
        assert pairs["PA mode"] == "Auto (2)"

    def test_per_frequency_trombone_ranges_are_recorded(self) -> None:
        meta = LoadPullMeta(trombone_ranges=[
            TromboneRange(freq_mhz=902.3, start_pulses=400, stop_pulses=2000),
            TromboneRange(freq_mhz=915, start_pulses=0, stop_pulses=4000, own=False),
        ])
        wb = load_workbook(BytesIO(build_workbook([row(0, 915, 0)], meta)))
        pairs = {r[0]: r[1] for r in wb["Run"].iter_rows(min_row=2, values_only=True) if r[0]}
        assert pairs["Trombone @ 902.3 MHz"] == "1.00 - 5.00 mm"
        assert pairs["Trombone @ 915 MHz"] == "0.00 - 10.00 mm  (all freqs)"
