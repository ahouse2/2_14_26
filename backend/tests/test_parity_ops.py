from __future__ import annotations

from pathlib import Path

from backend.app.config import reset_settings_cache
from backend.app.services.parity_ops import ParityOpsService


def _build_service() -> ParityOpsService:
    reset_settings_cache()
    return ParityOpsService()


def test_legacy_workflow_runs_return_structured_outputs(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("WORKFLOW_STORAGE_PATH", str(tmp_path / "wf"))
    service = _build_service()

    expected_keys = {
        "case_management": "deadlines",
        "discovery_deposition_prep": "witness_queue",
        "subpoenas_trial_prep": "subpoena_packets",
        "drafting_toolkit": "draft_packets",
        "privilege_bates_pipeline": "privilege_flags",
        "sanctions_discrepancy": "discrepancy_vectors",
        "task_tracker": "lane_status",
    }

    for workflow_id, key in expected_keys.items():
        payload = service.run_legacy_workflow("CASE-42", workflow_id, "run parity check")
        assert payload["workflow_id"] == workflow_id
        assert payload["status"] == "completed"
        assert payload["generated_task_count"] >= 1
        assert isinstance(payload.get(key), list)
        assert payload.get("generated_tasks")
    reset_settings_cache()


def test_legacy_workflow_generated_tasks_are_persisted(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("WORKFLOW_STORAGE_PATH", str(tmp_path / "wf"))
    service = _build_service()

    before = service.list_tasks("CASE-99")
    payload = service.run_legacy_workflow("CASE-99", "case_management", "sync case lanes")
    after = service.list_tasks("CASE-99")

    assert len(before) == 0
    assert payload["generated_task_count"] == 3
    assert len(after) == payload["generated_task_count"]
    assert all(task.get("source") == "legacy_workflow" for task in after)
    reset_settings_cache()
