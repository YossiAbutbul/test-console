"""Product reports: create a product, add a run to it, export it as Excel.

A report is the runs an operator chose to keep for one product model, from
any number of units; each test page posts its own results table to it with
"Add to report" (see backend/reports/models.py for the entry's shape). Stored
as one JSON file per product under data_root()/reports.
"""

from __future__ import annotations

import asyncio
import threading
import gzip
import re
from datetime import datetime
from typing import Callable, Optional

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse

from ..reports.models import (
    ApplyTemplate, AtpEdit, AtpEditsIn, AtpEditsOut, BlocksIn, Entry, EntryIn, EntryOrder, Product, ProductIn, ProductListItem, ProductPatch,
    ReportStyle, SheetEdit, SheetEditsIn, Template, TemplateIn,
)
from ..reports import atp, atp_view, spectrum_charts
from ..reports import store as store_mod
from ..reports.compare import CompareWorkbookIn, ImportedRun, build_compare_xlsx, parse_results_xlsx
from ..reports.sheets import ReportSheets, build_sheets, build_xlsx
from ..reports.spectra import ReportSpectra, build_spectra
from ..reports.store import BadImage, NotFound, image_path, save_image, store

router = APIRouter(prefix="/reports", tags=["reports"])

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _get(pid: str) -> Product:
    try:
        return store.get(pid)
    except NotFound:
        raise HTTPException(404, "No such report") from None


@router.get("", response_model=list[ProductListItem])
async def list_reports() -> list[ProductListItem]:
    return store.list()


@router.post("", response_model=Product)
async def create_report(body: ProductIn) -> Product:
    if not body.name.strip():
        raise HTTPException(422, "A report needs a product name")
    try:
        return store.create(body)
    except NotFound:
        raise HTTPException(404, "No such template") from None


# Templates before /{pid}: declared after, "templates" would be read as an id.

@router.get("/templates", response_model=list[Template])
async def list_templates() -> list[Template]:
    return store.list_templates()


@router.post("/templates", response_model=Template)
async def save_template(body: TemplateIn) -> Template:
    if not body.name.strip():
        raise HTTPException(422, "A template needs a name")
    return store.save_template(body)


@router.delete("/templates/{tid}")
async def delete_template(tid: str) -> dict:
    try:
        store.delete_template(tid)
    except NotFound:
        raise HTTPException(404, "No such template") from None
    return {"ok": True}


@router.get("/style", response_model=ReportStyle)
async def get_style() -> ReportStyle:
    return store_mod.store.get_style()


@router.put("/style", response_model=ReportStyle)
async def set_style(body: ReportStyle) -> ReportStyle:
    if body.logo_image_id and image_path(store_mod.store, body.logo_image_id) is None:
        raise HTTPException(404, "No such picture")
    return store_mod.store.set_style(body)


# Pictures. Sent as the raw body, as the workbook import is, so the backend
# needs no multipart dependency.

@router.post("/images")
async def upload_image(request: Request) -> dict:
    data = await request.body()
    try:
        iid = save_image(store_mod.store, data, request.headers.get("content-type", ""))
    except BadImage as e:
        raise HTTPException(415, f"Could not keep the picture: {e}") from None
    return {"id": iid}


@router.get("/images/{iid}")
async def get_image(iid: str) -> FileResponse:
    p = image_path(store_mod.store, iid)
    if p is None:
        raise HTTPException(404, "No such picture")
    return FileResponse(p, headers={"Cache-Control": "max-age=31536000, immutable"})


# The ATP template (backend/reports/atp.py): one workbook for every report,
# kept beside them. Declared before "/{pid}" so its paths are not read as a
# report id.

@router.get("/atp-template", response_model=Optional[atp.TemplateInfo])
async def get_atp_template() -> Optional[atp.TemplateInfo]:
    return atp.template_info()


@router.put("/atp-template", response_model=atp.TemplateInfo)
async def put_atp_template(request: Request, name: str = "") -> atp.TemplateInfo:
    data = await request.body()
    if len(data) > 40 * 1024 * 1024:
        raise HTTPException(413, "The workbook is over 40 MB")
    try:
        return await asyncio.to_thread(atp.save_template, name, data)
    except atp.BadTemplate as e:
        raise HTTPException(422, str(e)) from None


@router.delete("/atp-template")
async def delete_atp_template() -> dict:
    atp.delete_template()
    return {"ok": True}


@router.get("/atp-template/media/{name}")
async def atp_media(name: str) -> Response:
    data = atp.template_bytes()
    found = atp_view.media(data, name) if data else None
    if found is None:
        raise HTTPException(404, "No such picture in the template")
    body, kind = found
    # Not cached for long: a new template brings new pictures under the same names.
    return Response(content=body, media_type=kind, headers={"Cache-Control": "no-cache"})


def _filled(pid: str) -> tuple[Product, atp.Filled]:
    prod = _get(pid)
    data = atp.template_bytes()
    if data is None:
        raise HTTPException(404, "No ATP template uploaded")
    try:
        return prod, atp.fill_template(prod, data)
    except atp.BadTemplate as e:
        raise HTTPException(422, str(e)) from None


@router.get("/{pid}/atp", response_model=atp_view.AtpView)
async def report_atp(pid: str, request: Request) -> Response:
    """The report written into the ATP template, as the page draws it.

    Gzipped here rather than by a middleware for the whole app: the grid's
    JSON is a few MB of repeated formulas and styles (~150 kB gzipped), and
    a global GZip would buffer the app's streaming responses too."""
    def build() -> bytes:
        prod, filled = _filled(pid)
        info = atp.template_info()
        lay = atp.parse_layout(filled.template)
        graphs = spectrum_charts.add_to_atp_view(filled, _charted(pid), _spectrum_url(prod))
        view = atp_view.build_view(
            filled, "/reports/atp-template/media", atp.details(prod),
            [label for label in atp.DETAIL_LABELS if label in lay.detail_cells],
            graphs,
        )
        view.template = info.name if info else ""
        view.edits = prod.atp_edits
        runs = ",".join(e.id for e in prod.entries)
        view.stamp = f"{info.uploaded_at if info else ''}|{prod.updated_at}|{runs}"
        return view.model_dump_json().encode()
    body = await asyncio.to_thread(build)
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(
            content=gzip.compress(body, compresslevel=5), media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(content=body, media_type="application/json")


@router.put("/{pid}/atp-edits", response_model=AtpEditsOut)
async def save_atp_edits(pid: str, body: AtpEditsIn) -> AtpEditsOut:
    """Keep cells edited in the ATP view. One typed over a reading that has
    changed since (a run added from another page) is not kept: the newer
    reading is what the report shows."""
    def save() -> AtpEditsOut:
        _, filled = _filled(pid)
        keep: dict[str, dict[str, AtpEdit]] = {}
        outdated: list[str] = []
        for sheet, cells in body.cells.items():
            own = filled.own.get(sheet)
            for ref, e in cells.items():
                if own is None or not atp.same_content(e.was, own.get(atp.cell_key(ref))):
                    outdated.append(f"{sheet}!{ref}")
                else:
                    keep.setdefault(sheet, {})[ref] = e
        prod = store.save_atp_edits(pid, keep) if keep else _get(pid)
        return AtpEditsOut(edits=prod.atp_edits, outdated=outdated)
    return await asyncio.to_thread(save)


@router.delete("/{pid}/atp-edits")
async def clear_atp_edits(pid: str) -> dict:
    _get(pid)
    store.clear_atp_edits(pid)
    return {"ok": True}


@router.get("/{pid}/atp.xlsx")
async def export_atp(pid: str) -> Response:
    def build() -> tuple[str, bytes]:
        prod, filled = _filled(pid)
        return prod.name, spectrum_charts.add_to_atp(atp.write_filled(filled), filled, _charted(pid))
    name, data = await asyncio.to_thread(build)
    ts = datetime.now().strftime("%Y-%m-%dT%H-%M-%S")
    return Response(
        content=data,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{_slug(name)}_ATP_{ts}.xlsx"'},
    )


@router.get("/{pid}", response_model=Product)
async def get_report(pid: str) -> Product:
    """The report without its spectra: hundreds of values a point, which only
    the averages (/{pid}/spectra) read, and this is fetched on every visit."""
    return _without_spectra(_get(pid))


def _without_spectra(prod: Product) -> Product:
    for e in prod.entries:
        e.spectra = []
    return prod


@router.patch("/{pid}", response_model=Product)
async def update_report(pid: str, patch: ProductPatch) -> Product:
    try:
        return store.update(pid, patch)
    except NotFound:
        raise HTTPException(404, "No such report") from None


@router.delete("/{pid}")
async def delete_report(pid: str) -> dict:
    try:
        store.delete(pid)
    except NotFound:
        raise HTTPException(404, "No such report") from None
    return {"ok": True}


@router.put("/{pid}/blocks", response_model=Product)
async def set_blocks(pid: str, body: BlocksIn) -> Product:
    try:
        return store.set_blocks(pid, body.blocks)
    except NotFound:
        raise HTTPException(404, "No such report") from None


@router.post("/{pid}/apply-template", response_model=Product)
async def apply_template(pid: str, body: ApplyTemplate) -> Product:
    try:
        return store.apply_template(pid, body.template_id)
    except NotFound:
        raise HTTPException(404, "No such report or template") from None


@router.post("/{pid}/entries", response_model=Entry)
async def add_entry(pid: str, body: EntryIn) -> Entry:
    try:
        return store.add_entry(pid, body)
    except NotFound:
        raise HTTPException(404, "No such report") from None


@router.delete("/{pid}/entries/{eid}", response_model=Product)
async def delete_entry(pid: str, eid: str) -> Product:
    try:
        return _without_spectra(store.delete_entry(pid, eid))
    except NotFound:
        raise HTTPException(404, "No such report or entry") from None


@router.put("/{pid}/entries/order", response_model=Product)
async def reorder_entries(pid: str, body: EntryOrder) -> Product:
    try:
        return store.reorder(pid, body.ids)
    except NotFound:
        raise HTTPException(404, "No such report") from None


def _slug(name: str) -> str:
    """A product name made safe for a filename: "Sonata 2 IL rev B" ->
    "Sonata-2-IL-rev-B"."""
    s = re.sub(r"[^A-Za-z0-9._-]+", "-", name).strip("-.")
    return s[:60] or "product"


@router.post("/compare.xlsx")
async def compare_xlsx(body: CompareWorkbookIn) -> Response:
    """The Compare page's tables and charts as a workbook
    (backend/reports/compare.py)."""
    data = build_compare_xlsx(body)
    ts = datetime.now().strftime("%Y-%m-%dT%H-%M-%S")
    filename = f"{_slug(body.title)}_compare_{ts}.xlsx"
    return Response(
        content=data,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


#: A results workbook larger than this is not one the Compare page means.
MAX_IMPORT_BYTES = 30 * 1024 * 1024


@router.post("/compare/import", response_model=list[ImportedRun])
async def compare_import(request: Request, name: str = "") -> list[ImportedRun]:
    """Read a results workbook's runs for the Compare page: a product report's
    export run by run, any other results sheet as one run. Raw body, as Load
    Pull's import: no multipart dependency for one file."""
    data = await request.body()
    if not data:
        raise HTTPException(status_code=400, detail="No file received")
    if len(data) > MAX_IMPORT_BYTES:
        raise HTTPException(status_code=413, detail="File too large")
    try:
        return await asyncio.to_thread(parse_results_xlsx, data, name)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Could not read the workbook: {e}") from e


def _sheets(pid: str) -> ReportSheets:
    prod = _get(pid)
    rs = build_sheets(prod)
    rs.graphs = spectrum_charts.graphs_sheet(_charted(pid), _spectrum_url(prod))
    return rs


@router.get("/{pid}/sheets", response_model=ReportSheets)
async def report_sheets(pid: str) -> ReportSheets:
    """The report as the page draws it and the workbook holds it: one sheet
    per test type (backend/reports/sheets.py)."""
    return _sheets(pid)


@router.put("/{pid}/sheet-edits", response_model=ReportSheets)
async def save_sheet_edits(pid: str, body: SheetEditsIn) -> ReportSheets:
    """Keep sheets as edited on the page. A sheet whose data has changed
    since it was opened (another run added from another page) is not kept:
    its base no longer matches, and saving it would hide that run."""
    bases = build_sheets(_get(pid)).bases
    now = datetime.now().isoformat(timespec="seconds")
    keep = {
        s.name: SheetEdit(base=s.base, sheet=s.sheet, saved_at=now)
        for s in body.sheets if bases.get(s.name) == s.base
    }
    if keep:
        store.save_sheet_edits(pid, keep)
    return _sheets(pid)


@router.delete("/{pid}/sheet-edits", response_model=ReportSheets)
async def clear_sheet_edits(pid: str) -> ReportSheets:
    _get(pid)
    store.clear_sheet_edits(pid)
    return _sheets(pid)


@router.get("/{pid}/spectra", response_model=ReportSpectra)
async def report_spectra(pid: str) -> ReportSpectra:
    """Each point's spectrum averaged over the units (backend/reports/spectra.py)."""
    def build() -> ReportSpectra:
        rs = build_spectra(_get(pid))
        rs.not_in_sheets = spectrum_charts.charted(rs).not_in_sheets
        return rs
    return await asyncio.to_thread(build)


#: The last reports' charted spectra. The page asks for every graph of a
#: report at once, and each answer needs them all worked out.
_charted_cache: dict[str, tuple[int, ReportSpectra]] = {}
_charted_lock = threading.Lock()


def _charted(pid: str) -> ReportSpectra:
    with _charted_lock:
        try:
            stamp = store.stamp(pid)
        except NotFound:
            raise HTTPException(404, "No such report") from None
        hit = _charted_cache.get(pid)
        if hit is None or hit[0] != stamp:
            hit = (stamp, spectrum_charts.charted(build_spectra(_get(pid))))
            _charted_cache.pop(pid, None)
            _charted_cache[pid] = hit
            while len(_charted_cache) > 3:
                _charted_cache.pop(next(iter(_charted_cache)))
        return hit[1]


def _spectrum_url(prod: Product) -> Callable[[int], str]:
    # The report's time in it, so a grid drawn anew after a run is added asks
    # for new pictures.
    return lambda i: f"/reports/{prod.id}/spectra/{i}.svg?v={prod.updated_at}"


@router.get("/{pid}/spectra/{i}.svg")
async def report_spectrum_svg(pid: str, i: int) -> Response:
    """One point's chart as a picture, for the page's grid
    (backend/reports/spectrum_charts.py)."""
    points = (await asyncio.to_thread(_charted, pid)).points
    if not 0 <= i < len(points):
        raise HTTPException(404, "No such spectrum in this report")
    return Response(content=spectrum_charts.chart_svg(points[i]), media_type="image/svg+xml",
                    headers={"Cache-Control": "no-cache"})


@router.get("/{pid}/export.xlsx")
async def export_xlsx(pid: str) -> Response:
    prod = _get(pid)
    # Imported here, not at the top: backend.main imports this router.
    from ..main import APP_VERSION
    data = build_xlsx(prod, APP_VERSION)
    ts = datetime.now().strftime("%Y-%m-%dT%H-%M-%S")
    filename = f"{_slug(prod.name)}_report_{ts}.xlsx"
    return Response(
        content=data,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
