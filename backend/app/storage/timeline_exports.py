from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4


@dataclass
class TimelineExportRecord:
    export_id: str
    case_id: str | None
    format: str
    filename: str
    path: Path
    created_at: str


class TimelineExportStore:
    """Filesystem-backed store for timeline export artifacts."""

    def __init__(self, base_dir: Path) -> None:
        self.base_dir = Path(base_dir)
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def save_export(
        self,
        case_id: str | None,
        export_format: str,
        payload: bytes,
        filename: str,
    ) -> TimelineExportRecord:
        export_id = uuid4().hex
        safe_name = f"{export_id}-{Path(filename).name}"
        payload_path = self.base_dir / safe_name
        payload_path.write_bytes(payload)
        created_at = datetime.now(timezone.utc).isoformat()
        record = TimelineExportRecord(
            export_id=export_id,
            case_id=case_id,
            format=export_format,
            filename=Path(filename).name,
            path=payload_path,
            created_at=created_at,
        )
        self._write_record(record)
        return record

    def get_export(self, export_id: str) -> TimelineExportRecord:
        metadata_path = self._metadata_path(export_id)
        if not metadata_path.exists():
            raise KeyError(export_id)
        raw = json.loads(metadata_path.read_text(encoding="utf-8"))
        record = TimelineExportRecord(
            export_id=str(raw["export_id"]),
            case_id=raw.get("case_id"),
            format=str(raw["format"]),
            filename=str(raw["filename"]),
            path=Path(str(raw["path"])),
            created_at=str(raw["created_at"]),
        )
        if not record.path.exists():
            raise KeyError(export_id)
        return record

    def _metadata_path(self, export_id: str) -> Path:
        return self.base_dir / f"{export_id}.json"

    def _write_record(self, record: TimelineExportRecord) -> None:
        payload = {
            "export_id": record.export_id,
            "case_id": record.case_id,
            "format": record.format,
            "filename": record.filename,
            "path": str(record.path),
            "created_at": record.created_at,
        }
        self._metadata_path(record.export_id).write_text(
            json.dumps(payload, sort_keys=True),
            encoding="utf-8",
        )
