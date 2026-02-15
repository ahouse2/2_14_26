from __future__ import annotations

from datetime import datetime, timezone
from html import escape
from io import BytesIO
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel, Field

from ..config import get_settings

router = APIRouter()
settings = get_settings()
EXPORT_DIR = settings.workflow_storage_path / "compat_exports"
EXPORT_DIR.mkdir(parents=True, exist_ok=True)
EXPORT_REGISTRY: dict[str, dict[str, str]] = {}


class TimelineExportRequest(BaseModel):
    format: Literal["md", "html", "pdf", "xlsx"]
    case_id: str | None = None
    entity: str | None = None
    from_ts: str | None = None
    to_ts: str | None = None
    risk_band: Literal["low", "medium", "high"] | None = None
    motion_due_before: str | None = None
    motion_due_after: str | None = None
    storyboard: bool = False


class TimelineExportResponse(BaseModel):
    export_id: str
    format: Literal["md", "html", "pdf", "xlsx"]
    filename: str
    download_url: str
    created_at: str


class StoryboardScene(BaseModel):
    id: str
    title: str
    narrative: str
    citations: list[str] = Field(default_factory=list)
    visual_prompt: str | None = None


class StoryboardResponse(BaseModel):
    generated_at: str
    scenes: list[StoryboardScene]


class StoryboardExportRequest(BaseModel):
    case_id: str | None = None
    entity: str | None = None
    risk_band: Literal["low", "medium", "high"] | None = None
    limit: int = Field(default=50, ge=1, le=200)


class PresentationExportItem(BaseModel):
    document_id: str
    name: str
    description: str | None = None
    added_at: str
    citations: list[str] = Field(default_factory=list)


class PresentationExportRequest(BaseModel):
    format: Literal["md", "html", "pdf", "xlsx"]
    binder_id: str | None = None
    binder_name: str
    binder_description: str | None = None
    phase: str | None = None
    presenter_notes: str | None = None
    items: list[PresentationExportItem] = Field(default_factory=list)


class PresentationExportResponse(BaseModel):
    export_id: str
    format: Literal["md", "html", "pdf", "xlsx"]
    filename: str
    download_url: str
    created_at: str


class VisualAidGenerateRequest(BaseModel):
    case_id: str | None = None
    binder_id: str | None = None
    exhibit_title: str | None = None
    prompt: str = Field(min_length=3)
    format: Literal["image", "video"] = "image"


class VisualAidGenerateResponse(BaseModel):
    job_id: str
    status: Literal["queued", "completed"]
    media_type: str
    asset_url: str
    created_at: str
    prompt: str


def _parse_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _base_events(case_id: str) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    return [
        {
            "id": "compat-event-1",
            "ts": (now.replace(microsecond=0)).isoformat(),
            "title": f"Case {case_id} compatibility timeline event",
            "summary": "Timeline service is running in compatibility mode.",
            "topic": "operations",
            "source": "ingestion",
            "citations": ["DOC-OPS-001"],
            "entity_highlights": [{"id": "ops-1", "label": "Ops Coordinator", "type": "person"}],
            "relation_tags": [],
            "confidence": 0.82,
            "risk_score": 0.12,
            "risk_band": "low",
            "outcome_probabilities": [],
            "recommended_actions": ["Keep ingestion cadence and monitor source drift."],
            "motion_deadline": None,
        },
        {
            "id": "compat-event-2",
            "ts": (now.replace(microsecond=0)).isoformat(),
            "title": f"Case {case_id} sanctions escalation check",
            "summary": "Potential sanctions argument identified from conflicting timeline testimony.",
            "topic": "sanctions",
            "source": "deposition",
            "citations": ["DEP-042", "EXH-B-119"],
            "entity_highlights": [{"id": "wit-2", "label": "Witness Thompson", "type": "person"}],
            "relation_tags": [],
            "confidence": 0.76,
            "risk_score": 0.74,
            "risk_band": "high",
            "outcome_probabilities": [],
            "recommended_actions": ["Prepare contradiction exhibit bundle."],
            "motion_deadline": (now.replace(microsecond=0)).isoformat(),
        },
    ]


def _contains(haystack: str, needle: str | None) -> bool:
    if not needle:
        return True
    return needle.lower() in haystack.lower()


def _filter_events(
    *,
    events: list[dict[str, Any]],
    entity: str | None = None,
    topic: str | None = None,
    source: str | None = None,
    risk_band: str | None = None,
    from_ts: str | None = None,
    to_ts: str | None = None,
    motion_due_before: str | None = None,
    motion_due_after: str | None = None,
) -> list[dict[str, Any]]:
    from_dt = _parse_ts(from_ts)
    to_dt = _parse_ts(to_ts)
    due_before_dt = _parse_ts(motion_due_before)
    due_after_dt = _parse_ts(motion_due_after)
    filtered: list[dict[str, Any]] = []
    for event in events:
        text_blob = f"{event['title']} {event['summary']}"
        sources_blob = " ".join([event.get("source", ""), *event.get("citations", [])])
        entities_blob = " ".join(item.get("label", "") for item in event.get("entity_highlights", []))
        if entity and not _contains(f"{text_blob} {entities_blob}", entity):
            continue
        if topic and not _contains(str(event.get("topic", "")), topic):
            continue
        if source and not _contains(sources_blob, source):
            continue
        if risk_band and str(event.get("risk_band", "")).lower() != risk_band.lower():
            continue
        event_ts = _parse_ts(str(event.get("ts")))
        if from_dt and event_ts and event_ts < from_dt:
            continue
        if to_dt and event_ts and event_ts > to_dt:
            continue
        motion_due = _parse_ts(str(event.get("motion_deadline")))
        if due_before_dt and motion_due and motion_due > due_before_dt:
            continue
        if due_after_dt and motion_due and motion_due < due_after_dt:
            continue
        filtered.append(event)
    return filtered


def _render_timeline_markdown(events: list[dict[str, Any]], storyboard: bool) -> str:
    lines = ["# Timeline Export", ""]
    for event in events:
        lines.append(f"## {event['title']}")
        lines.append(f"- Timestamp: {event['ts']}")
        lines.append(f"- Summary: {event['summary']}")
        lines.append(f"- Risk: {event.get('risk_band', 'unknown')}")
        citations = event.get("citations", [])
        if citations:
            lines.append(f"- Citations: {', '.join(citations)}")
        lines.append("")
    if storyboard:
        lines.append("# Storyboard")
        lines.append("")
        for idx, event in enumerate(events, start=1):
            lines.append(f"## Scene {idx}: {event['title']}")
            lines.append(event["summary"])
            lines.append("")
    return "\n".join(lines)


def _render_timeline_html(events: list[dict[str, Any]], storyboard: bool) -> str:
    rows = "".join(
        f"<tr><td>{escape(str(event['ts']))}</td><td>{escape(str(event['title']))}</td><td>{escape(str(event['summary']))}</td><td>{escape(', '.join(event.get('citations', [])))}</td></tr>"
        for event in events
    )
    storyboard_html = ""
    if storyboard:
        parts = []
        for idx, event in enumerate(events, start=1):
            parts.append(
                f"<section><h3>Scene {idx}: {escape(str(event['title']))}</h3><p>{escape(str(event['summary']))}</p></section>"
            )
        storyboard_html = "<h2>Storyboard</h2>" + "".join(parts)
    return (
        "<!doctype html><html><head><meta charset='utf-8'><title>Timeline Export</title>"
        "<style>body{font-family:Arial,sans-serif;padding:24px}table{width:100%;border-collapse:collapse}th,td{padding:8px;border:1px solid #d1d5db}</style>"
        "</head><body><h1>Timeline Export</h1>"
        f"<table><thead><tr><th>Timestamp</th><th>Title</th><th>Summary</th><th>Citations</th></tr></thead><tbody>{rows}</tbody></table>"
        f"{storyboard_html}</body></html>"
    )


def _render_timeline_pdf(events: list[dict[str, Any]]) -> bytes:
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas

    buffer = BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=letter)
    _, height = letter
    y = height - 40
    pdf.setFont("Helvetica-Bold", 16)
    pdf.drawString(40, y, "Timeline Export")
    y -= 24
    pdf.setFont("Helvetica", 10)
    for event in events:
        for line in (str(event["title"]), str(event["summary"]), f"Citations: {', '.join(event.get('citations', []))}"):
            if y < 50:
                pdf.showPage()
                y = height - 40
                pdf.setFont("Helvetica", 10)
            pdf.drawString(40, y, line[:110])
            y -= 14
        y -= 10
    pdf.save()
    buffer.seek(0)
    return buffer.read()


def _render_timeline_xlsx(events: list[dict[str, Any]]) -> bytes:
    from openpyxl import Workbook

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Timeline"
    sheet.append(["Timestamp", "Title", "Summary", "Risk", "Citations"])
    for event in events:
        sheet.append(
            [
                event.get("ts", ""),
                event.get("title", ""),
                event.get("summary", ""),
                event.get("risk_band", ""),
                ", ".join(event.get("citations", [])),
            ]
        )
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _build_storyboard_scenes(
    *,
    case_id: str,
    entity: str | None,
    risk_band: str | None,
    limit: int,
) -> list[StoryboardScene]:
    events = _filter_events(events=_base_events(case_id), entity=entity, risk_band=risk_band)[:limit]
    return [
        StoryboardScene(
            id=str(event["id"]),
            title=f"Scene {index}: {event['title']}",
            narrative=f"{event['summary']} (Risk: {event.get('risk_band', 'unknown')})",
            citations=list(event.get("citations", [])),
            visual_prompt=f"Cinematic legal storyboard frame for {event['title']}.",
        )
        for index, event in enumerate(events, start=1)
    ]


def _render_storyboard_web_html(case_id: str, scenes: list[StoryboardScene]) -> str:
    cards = []
    for scene in scenes:
        citations = ", ".join(scene.citations) if scene.citations else "No citations linked"
        prompt = scene.visual_prompt or "No visual prompt"
        cards.append(
            "<article class='scene-card'>"
            f"<h2>{escape(scene.title)}</h2>"
            f"<p class='narrative'>{escape(scene.narrative)}</p>"
            f"<p class='meta'><strong>Citations:</strong> {escape(citations)}</p>"
            f"<p class='meta'><strong>Visual Prompt:</strong> {escape(prompt)}</p>"
            "</article>"
        )
    body = "".join(cards) if cards else "<p class='empty'>No storyboard scenes available for current filters.</p>"
    return (
        "<!doctype html><html><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        f"<title>Case {escape(case_id)} Storyboard</title>"
        "<style>"
        ":root{--bg:#050a14;--panel:#0b1528;--edge:#163357;--text:#e6f2ff;--muted:#8eb3d1;--accent:#18c4ff;}"
        "body{margin:0;background:radial-gradient(circle at 20% 10%,#0e2d4d 0%,transparent 35%),"
        "radial-gradient(circle at 80% 80%,#2e3f13 0%,transparent 30%),var(--bg);"
        "color:var(--text);font-family:'Inter',system-ui,-apple-system,sans-serif;padding:40px;}"
        "header{margin-bottom:24px;padding:20px;border:1px solid var(--edge);border-radius:20px;"
        "background:linear-gradient(135deg,rgba(13,30,52,.95),rgba(10,18,35,.9));box-shadow:0 0 28px rgba(24,196,255,.18);}"
        "header h1{margin:0 0 8px;font-size:1.7rem;letter-spacing:.06em;text-transform:uppercase;}"
        "header p{margin:0;color:var(--muted)}"
        ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}"
        ".scene-card{border:1px solid var(--edge);border-radius:16px;padding:18px;background:rgba(10,20,37,.92);"
        "box-shadow:0 0 18px rgba(24,196,255,.14)}"
        ".scene-card h2{margin:0 0 10px;font-size:1.05rem;color:#9fdfff;letter-spacing:.03em}"
        ".narrative{margin:0 0 14px;line-height:1.5}"
        ".meta{margin:6px 0;color:var(--muted);font-size:.92rem}"
        ".empty{color:var(--muted)}"
        "</style></head><body>"
        "<header>"
        "<h1>AI-Driven Legal Discovery Storyboard</h1>"
        f"<p>Case: {escape(case_id)} • Generated: {escape(datetime.now(timezone.utc).isoformat())}</p>"
        "</header>"
        f"<section class='grid'>{body}</section>"
        "</body></html>"
    )


def _render_presentation_markdown(payload: PresentationExportRequest) -> str:
    lines = [
        f"# {payload.binder_name}",
        "",
        f"Phase: {payload.phase or 'unspecified'}",
        "",
    ]
    if payload.binder_description:
        lines.append(payload.binder_description)
        lines.append("")
    if payload.presenter_notes:
        lines.append("## Presenter Notes")
        lines.append(payload.presenter_notes)
        lines.append("")
    lines.append("## Evidence Queue")
    lines.append("")
    for item in payload.items:
        lines.append(f"- {item.name} ({item.document_id})")
        if item.description:
            lines.append(f"  - {item.description}")
        if item.citations:
            lines.append(f"  - Citations: {', '.join(item.citations)}")
    return "\n".join(lines)


def _render_presentation_html(payload: PresentationExportRequest) -> str:
    item_rows: list[str] = []
    for item in payload.items:
        description_html = f"<p>{escape(item.description)}</p>" if item.description else ""
        citations_html = f"<p>Citations: {escape(', '.join(item.citations))}</p>" if item.citations else ""
        item_rows.append(
            f"<li><strong>{escape(item.name)}</strong> ({escape(item.document_id)})"
            f"{description_html}{citations_html}</li>"
        )
    items_html = "".join(item_rows)
    notes_html = f"<section><h2>Presenter Notes</h2><pre>{escape(payload.presenter_notes or '')}</pre></section>" if payload.presenter_notes else ""
    return (
        "<!doctype html><html><head><meta charset='utf-8'><title>Presentation Binder</title>"
        "<style>body{font-family:Arial,sans-serif;padding:24px}pre{white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:8px}</style>"
        "</head><body>"
        f"<h1>{escape(payload.binder_name)}</h1>"
        f"<p><strong>Phase:</strong> {escape(payload.phase or 'unspecified')}</p>"
        f"<p>{escape(payload.binder_description or '')}</p>"
        f"{notes_html}<section><h2>Evidence Queue</h2><ul>{items_html}</ul></section></body></html>"
    )


def _render_presentation_pdf(payload: PresentationExportRequest) -> bytes:
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas

    buffer = BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=letter)
    _, height = letter
    y = height - 40
    pdf.setFont("Helvetica-Bold", 16)
    pdf.drawString(40, y, payload.binder_name[:90])
    y -= 22
    pdf.setFont("Helvetica", 10)
    pdf.drawString(40, y, f"Phase: {payload.phase or 'unspecified'}")
    y -= 20
    for item in payload.items:
        citation_line = f"Citations: {', '.join(item.citations)}" if item.citations else ""
        lines = [f"{item.name} ({item.document_id})", item.description or "", citation_line]
        for line in lines:
            if not line:
                continue
            if y < 50:
                pdf.showPage()
                y = height - 40
                pdf.setFont("Helvetica", 10)
            pdf.drawString(40, y, line[:110])
            y -= 14
        y -= 6
    pdf.save()
    buffer.seek(0)
    return buffer.read()


def _render_presentation_xlsx(payload: PresentationExportRequest) -> bytes:
    from openpyxl import Workbook

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Binder"
    sheet.append(["Document ID", "Name", "Description", "Added At", "Citations"])
    for item in payload.items:
        sheet.append(
            [
                item.document_id,
                item.name,
                item.description or "",
                item.added_at,
                ", ".join(item.citations),
            ]
        )
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _render_visual_aid_svg(payload: VisualAidGenerateRequest) -> bytes:
    title = escape(payload.exhibit_title or "Visual Aid")
    case_label = escape(payload.case_id or "default")
    prompt = escape(payload.prompt)
    svg = (
        "<svg xmlns='http://www.w3.org/2000/svg' width='1600' height='900' viewBox='0 0 1600 900'>"
        "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>"
        "<stop offset='0%' stop-color='#081322'/>"
        "<stop offset='55%' stop-color='#11263f'/>"
        "<stop offset='100%' stop-color='#1f2b13'/>"
        "</linearGradient></defs>"
        "<rect x='0' y='0' width='1600' height='900' fill='url(#g)'/>"
        "<rect x='64' y='64' width='1472' height='772' rx='24' fill='rgba(7,13,24,0.8)' stroke='#23c7ff' stroke-opacity='0.45'/>"
        f"<text x='112' y='160' fill='#87e3ff' font-family='Inter,Arial,sans-serif' font-size='34' letter-spacing='4'>CASE {case_label}</text>"
        f"<text x='112' y='238' fill='#f4fbff' font-family='Inter,Arial,sans-serif' font-size='52' font-weight='600'>{title}</text>"
        "<text x='112' y='320' fill='#ffe066' font-family='Inter,Arial,sans-serif' font-size='26' letter-spacing='2'>GENERATED VISUAL AID CONCEPT</text>"
        f"<foreignObject x='112' y='360' width='1320' height='380'><div xmlns='http://www.w3.org/1999/xhtml' style='font-family:Inter,Arial,sans-serif;color:#dbeafe;font-size:28px;line-height:1.45'>{prompt}</div></foreignObject>"
        "<text x='112' y='804' fill='#8fb4d9' font-family='Inter,Arial,sans-serif' font-size='20'>Generated via Co-Counsel visual aid hook (placeholder render)</text>"
        "</svg>"
    )
    return svg.encode("utf-8")


def _render_visual_aid_video_notes(payload: VisualAidGenerateRequest) -> bytes:
    lines = [
        "# Visual Aid Video Storyboard",
        "",
        f"Case: {payload.case_id or 'default'}",
        f"Exhibit: {payload.exhibit_title or 'Unspecified'}",
        "",
        "## Prompt",
        payload.prompt,
        "",
        "## Shot List",
        "- Shot 1 (Establishing): Courtroom context and document anchor.",
        "- Shot 2 (Evidence Focus): Zoom on key excerpt with highlighted citation.",
        "- Shot 3 (Timeline Bridge): Animate chronology from event trigger to ruling impact.",
        "- Shot 4 (Closing Frame): Display key argument with on-screen citation references.",
        "",
        "## Direction Notes",
        "- Pace: deliberate, evidentiary.",
        "- Visual tone: cinematic legal-neon style.",
        "- Overlay: citation IDs and confidence cues.",
    ]
    return "\n".join(lines).encode("utf-8")


def _save_export(prefix: str, extension: str, payload: bytes, content_type: str) -> tuple[str, str]:
    export_id = f"{prefix}-{uuid4().hex}"
    filename = f"{export_id}.{extension}"
    path = EXPORT_DIR / filename
    path.write_bytes(payload)
    EXPORT_REGISTRY[export_id] = {"path": str(path), "content_type": content_type}
    return export_id, filename


@router.get("/query")
def compat_query(q: str = Query(default="")) -> dict[str, Any]:
    return {
        "answer": f"Compatibility response for query: {q}",
        "citations": [],
        "traces": {
            "vector": [],
            "graph": {},
            "forensics": [],
        },
        "meta": {
            "page": 1,
            "page_size": 10,
            "total_items": 1,
            "has_next": False,
            "mode": "precision",
            "reranker": "compat",
        },
    }


@router.get("/timeline")
def compat_timeline(
    case_id: str = Query(default="default"),
    entity: str | None = Query(default=None),
    topic: str | None = Query(default=None),
    source: str | None = Query(default=None),
    risk_band: str | None = Query(default=None),
) -> dict[str, Any]:
    filtered = _filter_events(
        events=_base_events(case_id),
        entity=entity,
        topic=topic,
        source=source,
        risk_band=risk_band,
    )

    return {
        "events": filtered,
        "meta": {
            "cursor": None,
            "limit": 20,
            "has_more": False,
        },
    }


@router.post("/timeline/export", response_model=TimelineExportResponse)
def compat_export_timeline(payload: TimelineExportRequest) -> TimelineExportResponse:
    case_id = payload.case_id or "default"
    events = _filter_events(
        events=_base_events(case_id),
        entity=payload.entity,
        risk_band=payload.risk_band,
        from_ts=payload.from_ts,
        to_ts=payload.to_ts,
        motion_due_before=payload.motion_due_before,
        motion_due_after=payload.motion_due_after,
    )
    if payload.format == "md":
        export_bytes = _render_timeline_markdown(events, payload.storyboard).encode("utf-8")
        extension = "md"
        content_type = "text/markdown"
    elif payload.format == "html":
        export_bytes = _render_timeline_html(events, payload.storyboard).encode("utf-8")
        extension = "html"
        content_type = "text/html"
    elif payload.format == "pdf":
        export_bytes = _render_timeline_pdf(events)
        extension = "pdf"
        content_type = "application/pdf"
    else:
        export_bytes = _render_timeline_xlsx(events)
        extension = "xlsx"
        content_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    export_id, filename = _save_export("timeline", extension, export_bytes, content_type)
    return TimelineExportResponse(
        export_id=export_id,
        format=payload.format,
        filename=filename,
        download_url=f"/timeline/export/{export_id}",
        created_at=datetime.now(timezone.utc).isoformat(),
    )


@router.get("/timeline/export/{export_id}")
def compat_download_timeline_export(export_id: str) -> FileResponse:
    record = EXPORT_REGISTRY.get(export_id)
    if not record:
        raise HTTPException(status_code=404, detail="Export not found")
    path = Path(record["path"])
    if not path.exists():
        raise HTTPException(status_code=404, detail="Export file not found")
    return FileResponse(path=path, filename=path.name, media_type=record["content_type"])


@router.get("/timeline/storyboard", response_model=StoryboardResponse)
def compat_timeline_storyboard(
    case_id: str = Query(default="default"),
    entity: str | None = Query(default=None),
    risk_band: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> StoryboardResponse:
    scenes = _build_storyboard_scenes(case_id=case_id, entity=entity, risk_band=risk_band, limit=limit)
    return StoryboardResponse(generated_at=datetime.now(timezone.utc).isoformat(), scenes=scenes)


@router.post("/timeline/storyboard/export", response_model=TimelineExportResponse)
def compat_export_storyboard_web(payload: StoryboardExportRequest) -> TimelineExportResponse:
    case_id = payload.case_id or "default"
    scenes = _build_storyboard_scenes(
        case_id=case_id,
        entity=payload.entity,
        risk_band=payload.risk_band,
        limit=payload.limit,
    )
    export_bytes = _render_storyboard_web_html(case_id, scenes).encode("utf-8")
    export_id, filename = _save_export("timeline-storyboard", "html", export_bytes, "text/html")
    return TimelineExportResponse(
        export_id=export_id,
        format="html",
        filename=filename,
        download_url=f"/timeline/export/{export_id}",
        created_at=datetime.now(timezone.utc).isoformat(),
    )


@router.post("/presentation/visual-aid/generate", response_model=VisualAidGenerateResponse)
def compat_generate_visual_aid(payload: VisualAidGenerateRequest) -> VisualAidGenerateResponse:
    if payload.format == "video":
        asset = _render_visual_aid_video_notes(payload)
        extension = "md"
        media_type = "text/markdown"
    else:
        asset = _render_visual_aid_svg(payload)
        extension = "svg"
        media_type = "image/svg+xml"
    asset_id, _ = _save_export("visual-aid", extension, asset, media_type)
    return VisualAidGenerateResponse(
        job_id=asset_id,
        status="completed",
        media_type=media_type,
        asset_url=f"/presentation/visual-aid/{asset_id}",
        created_at=datetime.now(timezone.utc).isoformat(),
        prompt=payload.prompt,
    )


@router.get("/presentation/visual-aid/{asset_id}", response_model=None)
def compat_download_visual_aid(asset_id: str):
    record = EXPORT_REGISTRY.get(asset_id)
    if not record:
        raise HTTPException(status_code=404, detail="Visual aid asset not found")
    path = Path(record["path"])
    if not path.exists():
        raise HTTPException(status_code=404, detail="Visual aid file not found")
    media_type = record["content_type"]
    if media_type == "image/svg+xml":
        return HTMLResponse(content=path.read_text(encoding="utf-8"), media_type=media_type)
    return FileResponse(path=path, filename=path.name, media_type=media_type)


@router.post("/presentation/export", response_model=PresentationExportResponse)
def compat_export_presentation(payload: PresentationExportRequest) -> PresentationExportResponse:
    if payload.format == "md":
        export_bytes = _render_presentation_markdown(payload).encode("utf-8")
        extension = "md"
        content_type = "text/markdown"
    elif payload.format == "html":
        export_bytes = _render_presentation_html(payload).encode("utf-8")
        extension = "html"
        content_type = "text/html"
    elif payload.format == "pdf":
        export_bytes = _render_presentation_pdf(payload)
        extension = "pdf"
        content_type = "application/pdf"
    else:
        export_bytes = _render_presentation_xlsx(payload)
        extension = "xlsx"
        content_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    export_id, filename = _save_export("presentation", extension, export_bytes, content_type)
    return PresentationExportResponse(
        export_id=export_id,
        format=payload.format,
        filename=filename,
        download_url=f"/presentation/export/{export_id}",
        created_at=datetime.now(timezone.utc).isoformat(),
    )


@router.get("/presentation/export/{export_id}")
def compat_download_presentation_export(export_id: str) -> FileResponse:
    record = EXPORT_REGISTRY.get(export_id)
    if not record:
        raise HTTPException(status_code=404, detail="Export not found")
    path = Path(record["path"])
    if not path.exists():
        raise HTTPException(status_code=404, detail="Export file not found")
    return FileResponse(path=path, filename=path.name, media_type=record["content_type"])
