from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4


class EvidenceBinderStore:
    """JSON-backed CRUD store for evidence binders."""

    def __init__(self, base_path: Path) -> None:
        self.base_path = Path(base_path)
        self.base_path.mkdir(parents=True, exist_ok=True)
        self.index_path = self.base_path / "binders.json"

    def create_binder(self, *, name: str, description: str | None = None) -> dict[str, Any]:
        binders = self._read_all()
        now = datetime.now(timezone.utc).isoformat()
        record = {
            "id": uuid4().hex,
            "name": name,
            "description": description,
            "created_at": now,
            "updated_at": now,
            "items": [],
        }
        binders.append(record)
        self._write_all(binders)
        return record

    def list_binders(self) -> list[dict[str, Any]]:
        return self._read_all()

    def get_binder(self, binder_id: str) -> dict[str, Any]:
        for binder in self._read_all():
            if binder.get("id") == binder_id:
                return binder
        raise KeyError(binder_id)

    def update_binder(
        self,
        binder_id: str,
        *,
        name: str | None = None,
        description: str | None = None,
    ) -> dict[str, Any]:
        binders = self._read_all()
        for binder in binders:
            if binder.get("id") != binder_id:
                continue
            if name is not None:
                binder["name"] = name
            if description is not None:
                binder["description"] = description
            binder["updated_at"] = datetime.now(timezone.utc).isoformat()
            self._write_all(binders)
            return binder
        raise KeyError(binder_id)

    def delete_binder(self, binder_id: str) -> None:
        binders = self._read_all()
        filtered = [binder for binder in binders if binder.get("id") != binder_id]
        if len(filtered) == len(binders):
            raise KeyError(binder_id)
        self._write_all(filtered)

    def add_item(self, binder_id: str, item: dict[str, Any]) -> dict[str, Any]:
        binders = self._read_all()
        for binder in binders:
            if binder.get("id") != binder_id:
                continue
            normalized_item = {
                "document_id": str(item.get("document_id", "")),
                "name": str(item.get("name", "")),
                "description": item.get("description"),
                "added_at": self._normalize_datetime(item.get("added_at")),
            }
            citations = item.get("citations")
            if isinstance(citations, list):
                normalized_item["citations"] = [str(value) for value in citations]
            binder.setdefault("items", []).append(normalized_item)
            binder["updated_at"] = datetime.now(timezone.utc).isoformat()
            self._write_all(binders)
            return binder
        raise KeyError(binder_id)

    def _read_all(self) -> list[dict[str, Any]]:
        if not self.index_path.exists():
            return []
        try:
            payload = json.loads(self.index_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return []
        if not isinstance(payload, list):
            return []
        return payload

    def _write_all(self, binders: list[dict[str, Any]]) -> None:
        self.index_path.write_text(
            json.dumps(binders, sort_keys=True),
            encoding="utf-8",
        )

    @staticmethod
    def _normalize_datetime(value: Any) -> str:
        if isinstance(value, datetime):
            return value.isoformat()
        if isinstance(value, str) and value:
            return value
        return datetime.now(timezone.utc).isoformat()
