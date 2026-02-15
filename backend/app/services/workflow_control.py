from __future__ import annotations

import json
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List
from uuid import uuid4

from ..config import get_settings
from .workflow_runs import DEFAULT_PHASES, WorkflowRunService, get_workflow_run_service


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso_now() -> str:
    return _utc_now().isoformat()


class WorkflowControlService:
    """Persistent policy and schedule controls for CENTCOM workflow automation."""

    def __init__(self, *, workflow_service: WorkflowRunService | None = None) -> None:
        self.settings = get_settings()
        self.workflow_service = workflow_service or get_workflow_run_service()
        self.root = Path(self.settings.workflow_storage_path).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.policy_file = self.root / "workflow_policy.json"
        self.schedule_file = self.root / "workflow_schedules.json"
        self._lock = threading.RLock()
        self._ensure_policy()
        self._ensure_schedules()
        self._scheduler = threading.Thread(
            target=self._scheduler_loop,
            daemon=True,
            name="workflow-scheduler",
        )
        self._scheduler.start()

    def get_policy(self) -> Dict[str, Any]:
        with self._lock:
            return self._read_json(self.policy_file, self._default_policy())

    def update_policy(self, patch: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            current = self._read_json(self.policy_file, self._default_policy())
            for key in [
                "autonomy_mode",
                "priority_mode",
                "manual_phase_gate",
                "trust_threshold",
                "exploration_probability",
            ]:
                if key in patch and patch[key] is not None:
                    current[key] = patch[key]
            if "default_phases" in patch and isinstance(patch["default_phases"], list):
                normalized = self._normalize_phases(patch["default_phases"])
                if normalized:
                    current["default_phases"] = normalized
            current["updated_at"] = _iso_now()
            self._write_json(self.policy_file, current)
            return current

    def list_schedules(self, case_id: str | None = None) -> List[Dict[str, Any]]:
        with self._lock:
            payload = self._read_json(self.schedule_file, {"schedules": []})
            schedules = payload.get("schedules", [])
            if not isinstance(schedules, list):
                return []
            if case_id:
                return [item for item in schedules if item.get("case_id") == case_id]
            return schedules

    def create_schedule(self, data: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            payload = self._read_json(self.schedule_file, {"schedules": []})
            schedules = payload.setdefault("schedules", [])
            if not isinstance(schedules, list):
                schedules = []
                payload["schedules"] = schedules
            interval_minutes = max(1, int(data.get("interval_minutes", 15)))
            phases = self._normalize_phases(data.get("phases", [])) or list(DEFAULT_PHASES)
            schedule = {
                "schedule_id": uuid4().hex[:10],
                "name": str(data.get("name") or "Workflow Schedule").strip() or "Workflow Schedule",
                "case_id": str(data.get("case_id") or "").strip(),
                "phases": phases,
                "interval_minutes": interval_minutes,
                "enabled": bool(data.get("enabled", True)),
                "manual_phase_gate": bool(data.get("manual_phase_gate", True)),
                "next_run_at": (_utc_now() + timedelta(minutes=interval_minutes)).isoformat(),
                "last_run_at": None,
                "last_run_id": None,
                "created_at": _iso_now(),
                "updated_at": _iso_now(),
            }
            schedules.append(schedule)
            self._write_json(self.schedule_file, payload)
            return schedule

    def update_schedule(self, schedule_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            payload = self._read_json(self.schedule_file, {"schedules": []})
            schedules = payload.get("schedules", [])
            if not isinstance(schedules, list):
                raise FileNotFoundError(f"Schedule '{schedule_id}' not found")
            schedule = next((item for item in schedules if item.get("schedule_id") == schedule_id), None)
            if schedule is None:
                raise FileNotFoundError(f"Schedule '{schedule_id}' not found")
            if "name" in patch and patch["name"] is not None:
                schedule["name"] = str(patch["name"]).strip() or schedule["name"]
            if "enabled" in patch and patch["enabled"] is not None:
                schedule["enabled"] = bool(patch["enabled"])
            if "case_id" in patch and patch["case_id"] is not None:
                schedule["case_id"] = str(patch["case_id"]).strip()
            if "manual_phase_gate" in patch and patch["manual_phase_gate"] is not None:
                schedule["manual_phase_gate"] = bool(patch["manual_phase_gate"])
            if "interval_minutes" in patch and patch["interval_minutes"] is not None:
                schedule["interval_minutes"] = max(1, int(patch["interval_minutes"]))
            if "phases" in patch and isinstance(patch["phases"], list):
                phases = self._normalize_phases(patch["phases"])
                if phases:
                    schedule["phases"] = phases
            if "reset_timer" in patch and patch["reset_timer"]:
                schedule["next_run_at"] = (
                    _utc_now() + timedelta(minutes=int(schedule["interval_minutes"]))
                ).isoformat()
            schedule["updated_at"] = _iso_now()
            self._write_json(self.schedule_file, payload)
            return schedule

    def delete_schedule(self, schedule_id: str) -> None:
        with self._lock:
            payload = self._read_json(self.schedule_file, {"schedules": []})
            schedules = payload.get("schedules", [])
            if not isinstance(schedules, list):
                return
            payload["schedules"] = [item for item in schedules if item.get("schedule_id") != schedule_id]
            self._write_json(self.schedule_file, payload)

    def trigger_schedule(self, schedule_id: str) -> Dict[str, Any]:
        with self._lock:
            payload = self._read_json(self.schedule_file, {"schedules": []})
            schedules = payload.get("schedules", [])
            if not isinstance(schedules, list):
                raise FileNotFoundError(f"Schedule '{schedule_id}' not found")
            schedule = next((item for item in schedules if item.get("schedule_id") == schedule_id), None)
            if schedule is None:
                raise FileNotFoundError(f"Schedule '{schedule_id}' not found")
            run = self.workflow_service.create_run(
                str(schedule.get("case_id") or "CASE-DEFAULT"),
                schedule.get("phases", []),
                start_paused=bool(schedule.get("manual_phase_gate", True)),
                trigger="schedule_manual",
                schedule_id=schedule.get("schedule_id"),
            )
            schedule["last_run_id"] = run["run_id"]
            schedule["last_run_at"] = _iso_now()
            schedule["next_run_at"] = (
                _utc_now() + timedelta(minutes=int(schedule.get("interval_minutes", 15)))
            ).isoformat()
            schedule["updated_at"] = _iso_now()
            self._write_json(self.schedule_file, payload)
            return schedule

    def _scheduler_loop(self) -> None:  # pragma: no cover - runtime loop
        while True:
            try:
                self._tick_due_schedules()
            except Exception:
                pass
            time.sleep(2.0)

    def _tick_due_schedules(self) -> None:
        with self._lock:
            payload = self._read_json(self.schedule_file, {"schedules": []})
            schedules = payload.get("schedules", [])
            if not isinstance(schedules, list) or not schedules:
                return
            now = _utc_now()
            dirty = False
            for schedule in schedules:
                if not schedule.get("enabled", True):
                    continue
                due_raw = schedule.get("next_run_at")
                if not isinstance(due_raw, str):
                    continue
                try:
                    due_at = datetime.fromisoformat(due_raw)
                except ValueError:
                    continue
                if due_at.tzinfo is None:
                    due_at = due_at.replace(tzinfo=timezone.utc)
                if due_at > now:
                    continue
                run = self.workflow_service.create_run(
                    str(schedule.get("case_id") or "CASE-DEFAULT"),
                    schedule.get("phases", []),
                    start_paused=bool(schedule.get("manual_phase_gate", True)),
                    trigger="schedule_auto",
                    schedule_id=schedule.get("schedule_id"),
                )
                schedule["last_run_id"] = run["run_id"]
                schedule["last_run_at"] = _iso_now()
                schedule["next_run_at"] = (
                    now + timedelta(minutes=int(schedule.get("interval_minutes", 15)))
                ).isoformat()
                schedule["updated_at"] = _iso_now()
                dirty = True
            if dirty:
                self._write_json(self.schedule_file, payload)

    def _ensure_policy(self) -> None:
        if self.policy_file.exists():
            return
        self._write_json(self.policy_file, self._default_policy())

    def _ensure_schedules(self) -> None:
        if self.schedule_file.exists():
            return
        self._write_json(self.schedule_file, {"schedules": []})

    @staticmethod
    def _default_policy() -> Dict[str, Any]:
        return {
            "autonomy_mode": "balanced",
            "priority_mode": "balanced",
            "manual_phase_gate": True,
            "trust_threshold": 0.35,
            "exploration_probability": 0.05,
            "default_phases": list(DEFAULT_PHASES),
            "updated_at": _iso_now(),
        }

    @staticmethod
    def _normalize_phases(phases: List[str]) -> List[str]:
        allowed = set(DEFAULT_PHASES)
        ordered: List[str] = []
        for item in phases:
            phase = str(item).strip().lower()
            if phase in allowed and phase not in ordered:
                ordered.append(phase)
        return ordered

    @staticmethod
    def _read_json(path: Path, fallback: Dict[str, Any]) -> Dict[str, Any]:
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                return raw
            return dict(fallback)
        except Exception:
            return dict(fallback)

    @staticmethod
    def _write_json(path: Path, payload: Dict[str, Any]) -> None:
        path.write_text(json.dumps(payload, indent=2, sort_keys=True), encoding="utf-8")


_workflow_control_service: WorkflowControlService | None = None


def get_workflow_control_service() -> WorkflowControlService:
    global _workflow_control_service
    if _workflow_control_service is None:
        _workflow_control_service = WorkflowControlService()
    return _workflow_control_service

