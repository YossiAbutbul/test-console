"""A product report: the runs an operator chose to keep for one product model.

An entry is deliberately generic -- a titled table with the run's settings and
the unit it came from -- so every test feeds the same report without the
report knowing any test's internals. The columns and rows are the ones that
test already exports as CSV (each page's `CSV_HEADER` / `toCsvBody`), so a
report and an export of the same run read alike.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal, Optional, Union

from pydantic import BaseModel, Field, StringConstraints

Cell = Union[str, float, int, bool, None]


class EntryDut(BaseModel):
    """The unit a run was measured on, as the page knew it."""

    mac: Optional[str] = None
    #: The advertised BLE name, the nearest thing to a device type on the wire.
    name: Optional[str] = None
    #: The operator's label for this MAC (Nicknames).
    nickname: Optional[str] = None


class Spectrum(BaseModel):
    """The analyzer's trace of one point, as values: what a report averages
    over its units (spectra.py)."""

    #: The point's signal in words, the same for every unit measured at it
    #: ("1732.5 MHz · 20 dBm · 5 MHz · MCS 5 · 6 RB").
    point: str = Field(..., max_length=200)
    freq_mhz: float
    #: How it was captured (detector, hold, span, filters). Traces are
    #: averaged only with others captured alike.
    capture: str = Field(default="", max_length=200)
    start_hz: float
    stop_hz: float
    #: The levels as the analyzer read them, evenly spaced from start to stop.
    dbm: list[float] = Field(..., min_length=2, max_length=20_000)
    #: Path loss, to add for the level at the unit.
    loss_db: float = 0.0
    percent: float = 99.0
    obw_hz: Optional[float] = None
    #: The power measured at the point, path loss added, when it is not the
    #: trace's peak: an occupied bandwidth's channel power.
    power_dbm: Optional[float] = None
    verdict: Optional[str] = Field(default=None, max_length=20)


class EntryIn(BaseModel):
    #: Which test, as a slug ("tx-cw-automation", "frequency-accuracy", ...).
    test: str = Field(..., min_length=1, max_length=80)
    #: Heading in the report, e.g. "LoRa CW automation".
    title: str = Field(..., min_length=1, max_length=200)
    note: str = Field(default="", max_length=4000)
    operator: str = Field(default="", max_length=200)
    #: The temperature the run was measured at, in °C, as a number in text
    #: ("-20", "25", "45.5"); "" when not said. Typed in Add to report
    #: (frontend TemperatureField), and what places a run on an ATP
    #: template's temperature rows (atp.py).
    temperature: str = Field(default="", max_length=20)
    dut: EntryDut = EntryDut()
    #: Run-wide settings worth reading beside the table: settle, stages, ...
    settings: list[tuple[str, str]] = Field(default_factory=list, max_length=100)
    columns: list[str] = Field(..., min_length=1, max_length=60)
    rows: list[list[Cell]] = Field(default_factory=list, max_length=20_000)
    #: The points' spectra, from a run measured with the analyzer.
    spectra: list[Spectrum] = Field(default_factory=list, max_length=20_000)


class EntrySummary(BaseModel):
    points: int = 0
    passed: int = 0
    failed: int = 0

    @property
    def result(self) -> str:
        """"Fail" if any point failed, "Pass" if any was judged and none
        failed, otherwise "-" (measured, not judged)."""
        if self.failed:
            return "Fail"
        return "Pass" if self.passed else "-"


class Entry(EntryIn):
    id: str
    added_at: str
    summary: EntrySummary = EntrySummary()


BlockType = Literal[
    "cover", "heading", "text", "summary", "entry", "all_entries", "page_break", "image", "params", "units",
    "chart",
]


class Block(BaseModel):
    """One component of a report's layout, in document order.

    - cover: the title page facts (product, period, units, operators, notes)
    - heading / text: the operator's own words
    - summary: one row per run with its result
    - entry: one run, by id, with its settings and table
    - all_entries: every run not placed by an entry block, in the order
      added -- what a template carries in place of runs it cannot know
    - page_break
    - image: a picture by id (see ReportStore.save_image), `width` percent of
      the text width, `text` its caption
    - params: a Parameter / Value table the operator fills in (`rows`)
    - units: the units the runs were measured on, one per line
    - chart: a run's results plotted (`entry_id`; columns `x` and `ys`;
      `kind`; `text` its title).

    Blocks were the layout of the Word report, which the Excel workbook
    (sheets.py) replaced. They are still read and written, so a report's file
    keeps the layout it had, but nothing draws or exports them now.

    `labels` overrides the fixed words a block prints -- the cover's
    subtitle and field names, "Summary", "Settings", "Results", a run's
    title -- by key; a key not given prints the default. `fill:<table>:<row>`
    (`fill:<table>_h` its header) is a table row's fill, "#RRGGBB". Any text
    -- `text`, a label, a params cell -- may carry bold and colour on some of
    its words (rich.py).
    """

    id: str = Field(..., min_length=1, max_length=40)
    type: BlockType
    text: str = Field(default="", max_length=20_000)
    #: Heading level, 1 (section) or 2 (sub-section).
    level: int = Field(default=1, ge=1, le=2)
    entry_id: Optional[str] = None
    show_settings: bool = True
    show_note: bool = True
    image_id: Optional[str] = Field(default=None, max_length=40)
    width: int = Field(default=100, ge=10, le=100)
    #: Room for every cell of a long results table, each edited.
    labels: dict[str, str] = Field(default_factory=dict, max_length=20_000)
    #: params: the table's rows, [parameter, value].
    rows: list[list[str]] = Field(default_factory=list, max_length=200)
    #: chart: the run's column on the X axis, those plotted, and how.
    x: int = Field(default=0, ge=0, le=100)
    ys: list[int] = Field(default_factory=list, max_length=12)
    kind: Literal["line", "bar", "scatter"] = "line"


def default_blocks() -> list["Block"]:
    """A new report's layout: the lab's RF report -- cover, test setup,
    scope, test parameters and unit IDs -- then the results and notes.
    Ids are per report, so fixed ones are enough here."""
    def h(i: str, text: str, level: int = 1) -> Block:
        return Block(id=i, type="heading", text=text, level=level)
    return [
        Block(id="cover", type="cover", width=60),
        h("h-setup", "Test Setup:"),
        Block(id="setup-pic", type="image"),
        h("h-scope", "Scope of Testing"),
        Block(id="scope", type="text"),
        h("h-params", "Test Parameters:"),
        h("h-measure", "Measurement Parameters:", 2),
        Block(id="params", type="params", rows=[["Frequency", ""], ["Tested Power", ""]]),
        h("h-units", "Unit IDs:", 2),
        Block(id="units", type="units"),
        Block(id="pb-results", type="page_break"),
        h("h-results", "Results"),
        Block(id="summary", type="summary"),
        Block(id="runs", type="all_entries"),
        Block(id="pb-notes", type="page_break"),
        h("h-notes", "Notes:"),
        Block(id="notes", type="text"),
    ]


class ReportStyle(BaseModel):
    """How every report looks, beyond its layout: the logo on the cover and
    in the header. Kept with the reports, not in the code: it is the lab's
    branding, and the repository is public."""

    logo_image_id: Optional[str] = Field(default=None, max_length=40)


class ProductIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    notes: str = Field(default="", max_length=4000)
    #: Start from this template's layout instead of the default.
    template_id: Optional[str] = None


class BlocksIn(BaseModel):
    blocks: list[Block] = Field(..., max_length=500)


class TemplateIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    blocks: list[Block] = Field(..., max_length=500)


class Template(TemplateIn):
    id: str
    created_at: str


class ApplyTemplate(BaseModel):
    template_id: str


class ProductPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    notes: Optional[str] = Field(default=None, max_length=4000)
    #: Replaces the ATP details whole (Product.atp_fields).
    atp_fields: Optional[dict[str, str]] = Field(default=None, max_length=20)


class SheetEdit(BaseModel):
    """One sheet as the operator left it on the Reports page: the grid's
    sheet (grid_sheet.py: cells, formulas, formats, widths, inserted rows), kept whole
    and opaque, so the page reopens it as it was and the export writes it.

    `base` is the fingerprint of the report data the sheet was built from
    (sheets.py). The edit stands only while that data is unchanged: a run
    added to this sheet's test changes it, and the sheet is then built
    afresh rather than shown without the new run."""

    base: str = Field(..., max_length=80)
    sheet: dict[str, Any]
    saved_at: str = ""


#: A cell in A1 form, as an ATP edit is keyed.
CellRef = Annotated[str, StringConstraints(pattern=r"^[A-Z]{1,3}[1-9][0-9]{0,6}$")]


class AtpEdit(BaseModel):
    """One cell of the ATP workbook as the operator left it (atp.py).

    `was` is what the app would have there -- the reading it placed, or the
    template's own text or formula -- when the operator typed `value` over
    it. The typed value stands only while that is still so: a run added
    since with another reading for the cell shows its reading, never an old
    value typed by hand. Equal, only the look was changed."""

    was: Cell = None
    value: Cell = None
    #: What was changed of how the cell looks, by the grid's cell keys
    #: (grid_sheet.py: "bl", "fc", "bg", ...); null takes a setting off.
    look: dict[str, Any] = Field(default_factory=dict, max_length=20)


class AtpEditsIn(BaseModel):
    """Cells changed since the page last sent any, by sheet. `look` is what
    changed since then, on top of what is kept."""

    cells: dict[str, dict[CellRef, AtpEdit]] = Field(..., max_length=100)


class AtpEditsOut(BaseModel):
    #: Every edit now kept.
    edits: dict[str, dict[str, AtpEdit]]
    #: Typed values not kept, as "Sheet!C5": the cell has a newer reading.
    outdated: list[str] = []


class SheetEditIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=40)
    base: str = Field(..., max_length=80)
    sheet: dict[str, Any]


class SheetEditsIn(BaseModel):
    sheets: list[SheetEditIn] = Field(..., max_length=60)


class Product(BaseModel):
    id: str
    name: str
    notes: str = ""
    created_at: str
    updated_at: str
    entries: list[Entry] = Field(default_factory=list)
    #: The report's layout. Reports from before layouts were editable have
    #: none, and print as default_blocks() until first edited.
    blocks: list[Block] = Field(default_factory=default_blocks)
    #: Sheets edited on the Reports page, by sheet name.
    sheet_edits: dict[str, SheetEdit] = Field(default_factory=dict)
    #: The ATP template's report details the report cannot know -- "HW
    #: Version", "FW Version", ... -- by the Overview's label (atp.py
    #: DETAIL_LABELS). One given here overrides what the report would say.
    atp_fields: dict[str, str] = Field(default_factory=dict)
    #: Cells edited in the ATP view, by sheet and cell.
    atp_edits: dict[str, dict[str, AtpEdit]] = Field(default_factory=dict)


class ProductListItem(BaseModel):
    id: str
    name: str
    notes: str
    created_at: str
    updated_at: str
    entry_count: int
    #: Units with at least one entry, by MAC.
    units: int


class EntryOrder(BaseModel):
    ids: list[str]
