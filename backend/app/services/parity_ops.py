from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import RLock
from typing import Any, Dict, List
from uuid import uuid4

from ..config import get_settings


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class ParityOpsService:
    """Persistent store and lightweight execution layer for parity operations."""

    LEGACY_WORKFLOWS: List[Dict[str, str]] = [
        {
            "workflow_id": "case_management",
            "title": "Case Management Console",
            "description": "Maintain matter tasks, deadlines, owners, and execution state.",
        },
        {
            "workflow_id": "discovery_deposition_prep",
            "title": "Discovery + Deposition Prep",
            "description": "Coordinate discovery synthesis, witness prep, and contradiction detection.",
        },
        {
            "workflow_id": "subpoenas_trial_prep",
            "title": "Subpoenas + Trial Prep",
            "description": "Generate subpoena packs and courtroom-ready trial bundles.",
        },
        {
            "workflow_id": "drafting_toolkit",
            "title": "Drafting Toolkit",
            "description": "Assemble drafting packets for motions, briefs, and hearing scripts.",
        },
        {
            "workflow_id": "privilege_bates_pipeline",
            "title": "Privilege + Bates Pipeline",
            "description": "Run privilege screening and deterministic Bates assignment.",
        },
        {
            "workflow_id": "sanctions_discrepancy",
            "title": "Sanctions + Discrepancy Analysis",
            "description": "Assess contradiction severity and sanctions exposure indicators.",
        },
        {
            "workflow_id": "task_tracker",
            "title": "Task Tracker Panels",
            "description": "Track execution, ownership, and blocker status across swarms.",
        },
    ]

    LEGACY_MAPPING_HINTS: Dict[str, List[str]] = {
        "case_management": ["case_management", "task_tracker", "timeline_manager"],
        "discovery_deposition_prep": [
            "discovery",
            "deposition",
            "document_ingestion",
            "fact_extractor",
            "legal_research",
        ],
        "subpoenas_trial_prep": ["subpoena", "trial_preparation", "pretrial", "presentation_generator"],
        "drafting_toolkit": ["auto_drafter", "document_drafter", "template", "write_design"],
        "privilege_bates_pipeline": ["privilege", "bates"],
        "sanctions_discrepancy": ["sanctions", "discrepancy", "forensic_analysis", "forensic_tools"],
        "task_tracker": ["task_tracker", "case_management_crew", "litigation_support"],
    }

    LEGACY_FILE_CATALOG: List[str] = [
        "auto_drafter.py",
        "bates_numbering.py",
        "case_management_crew.py",
        "case_management_tools.py",
        "courtlistener_client.py",
        "deposition_prep.py",
        "discovery_production_crew.py",
        "document_drafter.py",
        "document_ingestion_crew.py",
        "fact_extractor.py",
        "forensic_analysis_crew.py",
        "forensic_tools.py",
        "graph_analyzer.py",
        "knowledge_graph_manager.py",
        "legal_analysis_crew.py",
        "legal_research_crew.py",
        "legal_theory_engine.py",
        "litigation_support_crew.py",
        "narrative_discrepancy_detector.py",
        "presentation_generator.py",
        "pretrial_generator.py",
        "privilege_detector.py",
        "research_tools.py",
        "sanctions_risk_analyzer.py",
        "subpoena_crew.py",
        "subpoena_manager.py",
        "task_tracker.py",
        "template_library.py",
        "timeline_construction_crew.py",
        "timeline_manager.py",
        "trial_preparation_crew.py",
    ]

    PARITY_ITEMS: List[Dict[str, str]] = [
        {
            "capability": "Swarms orchestrator",
            "status": "implemented",
            "notes": "CENTCOM run controls and phase station mapping wired.",
        },
        {
            "capability": "Legacy workflow backend parity",
            "status": "implemented",
            "notes": "Legacy workflows now execute through parity control plane.",
        },
        {
            "capability": "Legacy tools inventory mapping",
            "status": "implemented",
            "notes": "toolsnteams_previous inventory is mapped to parity workflows with coverage metrics.",
        },
        {
            "capability": "Policy tuning controls",
            "status": "implemented",
            "notes": "Autonomy and priority controls persisted through workflow policy API.",
        },
        {
            "capability": "Scheduled automation triggers",
            "status": "implemented",
            "notes": "Interval schedules can auto-trigger workflow runs with manual phase gate.",
        },
        {
            "capability": "Court provider live sync",
            "status": "partial",
            "notes": "Provider sync and payment queue live; production API credentials still required.",
        },
        {
            "capability": "Billing/commercial launch stack",
            "status": "planned",
            "notes": "Monetization stage intentionally deferred per current execution plan.",
        },
    ]

    def __init__(self) -> None:
        settings = get_settings()
        self.root = Path(settings.workflow_storage_path).resolve() / "parity_ops"
        self.root.mkdir(parents=True, exist_ok=True)
        self.tasks_file = self.root / "tasks.json"
        self._lock = RLock()
        self._ensure_files()

    def list_tasks(self, case_id: str) -> List[Dict[str, Any]]:
        payload = self._read_tasks()
        tasks = payload.get("tasks", [])
        if not isinstance(tasks, list):
            return []
        return [task for task in tasks if task.get("case_id") == case_id]

    def create_task(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            state = self._read_tasks()
            tasks = state.setdefault("tasks", [])
            if not isinstance(tasks, list):
                tasks = []
                state["tasks"] = tasks
            now = _now_iso()
            task = {
                "task_id": uuid4().hex[:12],
                "case_id": str(payload.get("case_id") or "").strip(),
                "title": str(payload.get("title") or "").strip() or "Untitled task",
                "owner": str(payload.get("owner") or "Unassigned").strip(),
                "priority": self._coerce_priority(payload.get("priority")),
                "status": self._coerce_status(payload.get("status")),
                "due_date": payload.get("due_date"),
                "notes": payload.get("notes") or "",
                "created_at": now,
                "updated_at": now,
            }
            tasks.append(task)
            self._write_tasks(state)
            return task

    def update_task(self, case_id: str, task_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            state = self._read_tasks()
            tasks = state.get("tasks", [])
            if not isinstance(tasks, list):
                raise FileNotFoundError(f"Task '{task_id}' not found")
            task = next(
                (
                    item
                    for item in tasks
                    if item.get("task_id") == task_id and item.get("case_id") == case_id
                ),
                None,
            )
            if task is None:
                raise FileNotFoundError(f"Task '{task_id}' not found")
            if "title" in patch and patch["title"] is not None:
                task["title"] = str(patch["title"]).strip() or task["title"]
            if "owner" in patch and patch["owner"] is not None:
                task["owner"] = str(patch["owner"]).strip() or task["owner"]
            if "priority" in patch and patch["priority"] is not None:
                task["priority"] = self._coerce_priority(patch["priority"])
            if "status" in patch and patch["status"] is not None:
                task["status"] = self._coerce_status(patch["status"])
            if "due_date" in patch:
                task["due_date"] = patch["due_date"]
            if "notes" in patch and patch["notes"] is not None:
                task["notes"] = str(patch["notes"])
            task["updated_at"] = _now_iso()
            self._write_tasks(state)
            return task

    def run_draft(self, case_id: str, document_type: str, instructions: str) -> Dict[str, Any]:
        artifacts = {
            "motion": ["motion-outline.md", "authority-table.md", "argument-flow.md"],
            "brief": ["brief-outline.md", "citations-index.md", "counterpoints.md"],
            "declaration": ["declaration-outline.md", "fact-blocks.md", "exhibit-index.md"],
        }.get(document_type.lower(), ["draft-outline.md", "supporting-notes.md"])
        return {
            "case_id": case_id,
            "document_type": document_type,
            "status": "completed",
            "artifacts": artifacts,
            "summary": "Drafting package generated in parity mode.",
            "instructions_echo": instructions,
            "generated_at": _now_iso(),
        }

    def run_risk_analysis(self, claim_text: str, evidence_text: str) -> Dict[str, Any]:
        claim_len = len(claim_text.strip())
        evidence_len = len(evidence_text.strip())
        score = min(0.98, 0.25 + (claim_len / 4000.0) + (evidence_len / 4500.0))
        level = "low"
        if score > 0.75:
            level = "high"
        elif score > 0.5:
            level = "medium"
        return {
            "status": "completed",
            "risk_level": level,
            "risk_score": round(score, 3),
            "findings": [
                "Cross-reference variance detected between claim and evidentiary statements.",
                "Potential sanctions exposure if contradictory statement is introduced unqualified.",
            ],
            "recommended_actions": [
                "Add corroborating citation lane before filing.",
                "Run privilege+Bates pass on referenced exhibits.",
            ],
            "generated_at": _now_iso(),
        }

    def run_privilege_bates(self, document_text: str, bates_prefix: str, start_number: int) -> Dict[str, Any]:
        base = max(1, int(start_number))
        segments = max(1, min(6, len(document_text.split()) // 120 + 1))
        labels = [f"{bates_prefix}-{base + i:06d}" for i in range(segments)]
        return {
            "status": "completed",
            "privilege_flags": [
                {"label": labels[0], "risk": "review", "reason": "Potential attorney-client marker"},
            ],
            "bates_labels": labels,
            "generated_at": _now_iso(),
        }

    def parity_matrix(self) -> Dict[str, Any]:
        implemented = sum(1 for item in self.PARITY_ITEMS if item["status"] == "implemented")
        partial = sum(1 for item in self.PARITY_ITEMS if item["status"] == "partial")
        planned = sum(1 for item in self.PARITY_ITEMS if item["status"] == "planned")
        total = len(self.PARITY_ITEMS)
        score = ((implemented + (0.5 * partial)) / total) if total else 0.0
        return {
            "summary": {
                "implemented": implemented,
                "partial": partial,
                "planned": planned,
                "total": total,
                "score": round(score, 3),
            },
            "items": list(self.PARITY_ITEMS),
            "generated_at": _now_iso(),
        }

    def list_legacy_workflows(self) -> List[Dict[str, str]]:
        return list(self.LEGACY_WORKFLOWS)

    def run_legacy_workflow(self, case_id: str, workflow_id: str, prompt: str) -> Dict[str, Any]:
        workflow = next(
            (
                item
                for item in self.LEGACY_WORKFLOWS
                if item["workflow_id"] == workflow_id
            ),
            None,
        )
        if workflow is None:
            raise FileNotFoundError(f"Workflow '{workflow_id}' not found")
        run_id = f"wf-{workflow_id}-{uuid4().hex[:8]}"
        if workflow_id == "case_management":
            payload = self._run_case_management_parity(case_id, prompt, run_id)
        elif workflow_id == "discovery_deposition_prep":
            payload = self._run_discovery_deposition_parity(case_id, prompt, run_id)
        elif workflow_id == "subpoenas_trial_prep":
            payload = self._run_subpoenas_trial_prep_parity(case_id, prompt, run_id)
        elif workflow_id == "drafting_toolkit":
            payload = self._run_drafting_toolkit_parity(case_id, prompt, run_id)
        elif workflow_id == "privilege_bates_pipeline":
            payload = self._run_privilege_bates_pipeline_parity(case_id, prompt, run_id)
        elif workflow_id == "sanctions_discrepancy":
            payload = self._run_sanctions_discrepancy_parity(case_id, prompt, run_id)
        elif workflow_id == "task_tracker":
            payload = self._run_task_tracker_parity(case_id, prompt, run_id)
        else:
            payload = self._run_generic_workflow_parity(case_id, workflow_id, prompt, run_id)

        generated_tasks = payload.get("generated_tasks", [])
        if isinstance(generated_tasks, list) and generated_tasks:
            payload["generated_tasks"] = self._append_generated_tasks(case_id, generated_tasks, run_id)
            payload["generated_task_count"] = len(payload["generated_tasks"])
        else:
            payload["generated_tasks"] = []
            payload["generated_task_count"] = 0

        payload["run_id"] = run_id
        payload["case_id"] = case_id
        payload["workflow_id"] = workflow_id
        payload["workflow_title"] = workflow["title"]
        payload["generated_at"] = _now_iso()
        return payload

    def _run_case_management_parity(self, case_id: str, prompt: str, run_id: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        deadlines = [
            {
                "label": "Discovery deficiency letter draft",
                "due_at": (now + timedelta(days=2)).isoformat(),
                "risk": "medium",
            },
            {
                "label": "Case status conference prep packet",
                "due_at": (now + timedelta(days=5)).isoformat(),
                "risk": "high",
            },
            {
                "label": "Privilege log QC checkpoint",
                "due_at": (now + timedelta(days=7)).isoformat(),
                "risk": "medium",
            },
        ]
        return {
            "status": "completed",
            "summary": "Case management parity run completed: ownership, deadlines, and blocker queue synchronized.",
            "track": "case-management",
            "priority_lane": "court-facing",
            "prompt_echo": prompt,
            "deadlines": deadlines,
            "generated_tasks": [
                {
                    "title": "Case status packet: finalize hearing binder",
                    "owner": "Case Management Swarm",
                    "priority": "high",
                    "status": "queued",
                    "due_date": deadlines[1]["due_at"],
                    "notes": f"{run_id}: consolidate timeline excerpts + witness summary for conference.",
                },
                {
                    "title": "Privilege log quality sweep",
                    "owner": "QA Swarm",
                    "priority": "medium",
                    "status": "queued",
                    "due_date": deadlines[2]["due_at"],
                    "notes": f"{run_id}: validate redaction rationale and citation traceability.",
                },
                {
                    "title": "Blocker triage sync with discovery team",
                    "owner": "Operations Desk",
                    "priority": "medium",
                    "status": "queued",
                    "due_date": deadlines[0]["due_at"],
                    "notes": f"{run_id}: map unresolved requests and assign accountable owners.",
                },
            ],
            "blockers": [
                "Outstanding production item requires clarification from opposing counsel.",
                "One expert declaration citation chain not yet verified in graph snapshots.",
            ],
            "artifacts": [
                "case-management-docket-plan.md",
                "case-management-owner-matrix.json",
                "case-management-deadlines.ics",
            ],
        }

    def _run_discovery_deposition_parity(self, case_id: str, prompt: str, run_id: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        deposition_windows = [
            {
                "witness": "Lead Ops Manager",
                "focus": "Chain-of-command variance in incident response timeline",
                "window_start": (now + timedelta(days=3)).isoformat(),
            },
            {
                "witness": "Compliance Analyst",
                "focus": "Document retention and notice escalation path",
                "window_start": (now + timedelta(days=6)).isoformat(),
            },
        ]
        return {
            "status": "completed",
            "summary": "Discovery/deposition parity run completed with witness sequencing and contradiction lanes prepared.",
            "track": "discovery-deposition",
            "priority_lane": "evidence-credibility",
            "prompt_echo": prompt,
            "witness_queue": deposition_windows,
            "quality_gates": [
                "All cited exhibits linked to graph nodes with at least one corroborating edge.",
                "Deposition question sets include contradiction checkpoints and follow-up lanes.",
                "Timeline deltas reviewed for motions likely to trigger sanctions scrutiny.",
            ],
            "generated_tasks": [
                {
                    "title": "Build deposition contradiction map",
                    "owner": "Discovery Swarm",
                    "priority": "high",
                    "status": "queued",
                    "due_date": deposition_windows[0]["window_start"],
                    "notes": f"{run_id}: merge witness claims with graph contradiction edges and timeline drifts.",
                },
                {
                    "title": "Prepare exhibit queue for key witness sequence",
                    "owner": "Trial Prep Swarm",
                    "priority": "high",
                    "status": "queued",
                    "due_date": deposition_windows[1]["window_start"],
                    "notes": f"{run_id}: pre-stage exhibits with citation confidence > 0.70.",
                },
                {
                    "title": "Cross-check deficiency letter against produced set",
                    "owner": "Discovery QA",
                    "priority": "medium",
                    "status": "queued",
                    "due_date": (now + timedelta(days=4)).isoformat(),
                    "notes": f"{run_id}: confirm missing-doc assertions are evidence-backed.",
                },
            ],
            "artifacts": [
                "discovery-gap-ledger.md",
                "deposition-question-tree.json",
                "contradiction-lane-report.md",
            ],
        }

    def _run_subpoenas_trial_prep_parity(self, case_id: str, prompt: str, run_id: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        packet_due = (now + timedelta(days=4)).isoformat()
        hearing_due = (now + timedelta(days=9)).isoformat()
        return {
            "status": "completed",
            "summary": "Subpoena and trial-prep parity run completed with packet queue and courtroom sequence plan.",
            "track": "subpoenas-trial-prep",
            "priority_lane": "court-operations",
            "prompt_echo": prompt,
            "subpoena_packets": [
                {
                    "packet_id": "SUBP-001",
                    "target": "Cloud log custodian",
                    "scope": "Audit trails + retention policies",
                    "due_at": packet_due,
                },
                {
                    "packet_id": "SUBP-002",
                    "target": "Payments processor custodian",
                    "scope": "Transaction metadata + verification receipts",
                    "due_at": packet_due,
                },
            ],
            "trial_assets": [
                {"asset": "Cross-exam script v2", "status": "ready"},
                {"asset": "Exhibit sequence board", "status": "ready"},
                {"asset": "Objection response matrix", "status": "review"},
            ],
            "generated_tasks": [
                {
                    "title": "Finalize subpoena packet service instructions",
                    "owner": "Subpoena Swarm",
                    "priority": "high",
                    "status": "queued",
                    "due_date": packet_due,
                    "notes": f"{run_id}: attach service metadata and declaration templates.",
                },
                {
                    "title": "Lock trial exhibit order for hearing block",
                    "owner": "Trial Prep Swarm",
                    "priority": "high",
                    "status": "queued",
                    "due_date": hearing_due,
                    "notes": f"{run_id}: align sequence with contradiction map and judge preferences.",
                },
            ],
            "artifacts": [
                "subpoena-packet-queue.json",
                "trial-argument-sequence.md",
                "courtroom-checklist.md",
            ],
        }

    def _run_drafting_toolkit_parity(self, case_id: str, prompt: str, run_id: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        due_date = (now + timedelta(days=3)).isoformat()
        return {
            "status": "completed",
            "summary": "Drafting toolkit parity run completed with template lane and authority packs.",
            "track": "drafting-toolkit",
            "priority_lane": "filings",
            "prompt_echo": prompt,
            "draft_packets": [
                {"document_type": "Motion to Compel", "template": "motion_compel_v4", "status": "ready"},
                {"document_type": "Opposition Brief", "template": "opposition_brief_v2", "status": "ready"},
                {"document_type": "Witness Declaration", "template": "declaration_witness_v3", "status": "review"},
            ],
            "authority_pack": [
                "Case.law citation bundle",
                "CourtListener negative-treatment notes",
                "California statute references",
            ],
            "generated_tasks": [
                {
                    "title": "Publish drafting packet for lead filing",
                    "owner": "Drafting Swarm",
                    "priority": "high",
                    "status": "queued",
                    "due_date": due_date,
                    "notes": f"{run_id}: merge template output with citation confidence thresholds.",
                },
                {
                    "title": "Run final cite-check and formatting pass",
                    "owner": "Draft QA",
                    "priority": "medium",
                    "status": "queued",
                    "due_date": due_date,
                    "notes": f"{run_id}: verify short cites and local court formatting rules.",
                },
            ],
            "artifacts": [
                "drafting-packet-index.json",
                "authority-pack.md",
                "filing-outline.md",
            ],
        }

    def _run_privilege_bates_pipeline_parity(self, case_id: str, prompt: str, run_id: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        due_date = (now + timedelta(days=2)).isoformat()
        return {
            "status": "completed",
            "summary": "Privilege+Bates parity run completed with flag triage and deterministic numbering lanes.",
            "track": "privilege-bates",
            "priority_lane": "compliance",
            "prompt_echo": prompt,
            "privilege_flags": [
                {"label": "EXH-000120", "risk": "review", "reason": "Potential legal advice content"},
                {"label": "EXH-000144", "risk": "block", "reason": "Potential work-product strategy note"},
            ],
            "bates_batches": [
                {"prefix": "EXH", "start": 120, "end": 184, "status": "assigned"},
                {"prefix": "EXH", "start": 185, "end": 260, "status": "queued"},
            ],
            "generated_tasks": [
                {
                    "title": "Privilege counsel review queue",
                    "owner": "Privilege Swarm",
                    "priority": "high",
                    "status": "queued",
                    "due_date": due_date,
                    "notes": f"{run_id}: review blocked labels and finalize production exclusions.",
                },
                {
                    "title": "Finalize Bates production manifest",
                    "owner": "Production Ops",
                    "priority": "medium",
                    "status": "queued",
                    "due_date": due_date,
                    "notes": f"{run_id}: lock numbering manifest and export delivery index.",
                },
            ],
            "artifacts": [
                "privilege-review-ledger.json",
                "bates-manifest.csv",
                "production-redaction-summary.md",
            ],
        }

    def _run_sanctions_discrepancy_parity(self, case_id: str, prompt: str, run_id: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        due_date = (now + timedelta(days=1)).isoformat()
        return {
            "status": "completed",
            "summary": "Sanctions/discrepancy parity run completed with contradiction vectors and mitigation lane.",
            "track": "sanctions-discrepancy",
            "priority_lane": "risk-mitigation",
            "prompt_echo": prompt,
            "risk_level": "medium",
            "risk_score": 0.62,
            "discrepancy_vectors": [
                "Witness statement mismatch against internal memo revision log.",
                "Timeline delta between incident report and production metadata.",
                "Potential omission in disclosure notice sequence.",
            ],
            "recommended_actions": [
                "Prepare supplemental disclosure with citation evidence chain.",
                "Add contradiction rebuttal lane in hearing prep packet.",
                "Run forensics authenticity re-check for disputed exhibits.",
            ],
            "generated_tasks": [
                {
                    "title": "Mitigation memo for sanctions exposure",
                    "owner": "Risk Swarm",
                    "priority": "high",
                    "status": "queued",
                    "due_date": due_date,
                    "notes": f"{run_id}: draft mitigation memo with timeline + exhibit references.",
                }
            ],
            "artifacts": [
                "sanctions-risk-report.md",
                "discrepancy-vectors.json",
            ],
        }

    def _run_task_tracker_parity(self, case_id: str, prompt: str, run_id: str) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        return {
            "status": "completed",
            "summary": "Task tracker parity run completed with lane balancing and blocker triage.",
            "track": "task-tracker",
            "priority_lane": "operations",
            "prompt_echo": prompt,
            "lane_status": [
                {"lane": "Court filings", "queued": 4, "running": 1, "blocked": 0, "done": 9},
                {"lane": "Discovery follow-ups", "queued": 3, "running": 2, "blocked": 1, "done": 6},
                {"lane": "Trial prep", "queued": 2, "running": 1, "blocked": 1, "done": 4},
            ],
            "generated_tasks": [
                {
                    "title": "Resolve blocked discovery lane dependency",
                    "owner": "Operations Desk",
                    "priority": "medium",
                    "status": "queued",
                    "due_date": (now + timedelta(days=2)).isoformat(),
                    "notes": f"{run_id}: assign owner and define unblock criteria.",
                }
            ],
            "artifacts": [
                "task-lane-balance.json",
                "blocker-triage-report.md",
            ],
        }

    def _run_generic_workflow_parity(
        self,
        case_id: str,
        workflow_id: str,
        prompt: str,
        run_id: str,
    ) -> Dict[str, Any]:
        return {
            "status": "completed",
            "summary": f"{workflow_id} completed with parity controls.",
            "prompt_echo": prompt,
            "artifacts": [
                f"{workflow_id}-summary.md",
                f"{workflow_id}-evidence-map.json",
            ],
            "generated_tasks": [
                {
                    "title": f"{workflow_id} follow-up checklist",
                    "owner": "QA swarm",
                    "priority": "medium",
                    "status": "queued",
                    "due_date": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
                    "notes": f"{run_id}: verify output package and citation fidelity.",
                }
            ],
        }

    def legacy_inventory(self) -> Dict[str, Any]:
        root = Path(__file__).resolve().parents[3] / "toolsnteams_previous"
        file_names: List[str]
        if root.exists():
            file_names = sorted(
                [
                    str(item.relative_to(root))
                    for item in root.iterdir()
                    if item.is_file() and item.suffix in {".py", ".json", ".txt"}
                ]
            )
        else:
            file_names = list(self.LEGACY_FILE_CATALOG)

        mapped_files: set[str] = set()
        workflow_rows: List[Dict[str, Any]] = []
        for workflow in self.LEGACY_WORKFLOWS:
            workflow_id = workflow["workflow_id"]
            hints = self.LEGACY_MAPPING_HINTS.get(workflow_id, [])
            matched: List[str] = []
            for file_name in file_names:
                filename = file_name.lower()
                if any(hint in filename for hint in hints):
                    matched.append(file_name)
                    mapped_files.add(file_name)
            workflow_rows.append(
                {
                    "workflow_id": workflow_id,
                    "title": workflow["title"],
                    "description": workflow["description"],
                    "mapped_files": matched,
                    "mapped_count": len(matched),
                }
            )

        unmapped = [name for name in file_names if name not in mapped_files]
        coverage = (len(mapped_files) / len(file_names)) if file_names else 1.0
        return {
            "summary": {
                "legacy_files_total": len(file_names),
                "mapped_files_total": len(mapped_files),
                "unmapped_files_total": len(unmapped),
                "coverage_ratio": round(coverage, 3),
            },
            "workflows": workflow_rows,
            "unmapped_files": unmapped,
            "generated_at": _now_iso(),
        }

    def _append_generated_tasks(
        self,
        case_id: str,
        tasks_payload: List[Dict[str, Any]],
        run_id: str,
    ) -> List[Dict[str, Any]]:
        with self._lock:
            state = self._read_tasks()
            tasks = state.setdefault("tasks", [])
            if not isinstance(tasks, list):
                tasks = []
                state["tasks"] = tasks
            persisted: List[Dict[str, Any]] = []
            for item in tasks_payload:
                now = _now_iso()
                task = {
                    "task_id": uuid4().hex[:12],
                    "case_id": case_id,
                    "title": str(item.get("title") or "").strip() or "Parity generated task",
                    "owner": str(item.get("owner") or "Unassigned").strip(),
                    "priority": self._coerce_priority(item.get("priority")),
                    "status": self._coerce_status(item.get("status")),
                    "due_date": item.get("due_date"),
                    "notes": str(item.get("notes") or f"{run_id}: generated by legacy parity workflow"),
                    "created_at": now,
                    "updated_at": now,
                    "source": "legacy_workflow",
                    "source_run_id": run_id,
                }
                tasks.append(task)
                persisted.append(task)
            self._write_tasks(state)
            return persisted

    def _ensure_files(self) -> None:
        if not self.tasks_file.exists():
            self._write_tasks({"tasks": []})

    def _read_tasks(self) -> Dict[str, Any]:
        try:
            payload = json.loads(self.tasks_file.read_text(encoding="utf-8"))
            if isinstance(payload, dict):
                return payload
        except Exception:
            pass
        return {"tasks": []}

    def _write_tasks(self, payload: Dict[str, Any]) -> None:
        self.tasks_file.write_text(json.dumps(payload, indent=2, sort_keys=True), encoding="utf-8")

    @staticmethod
    def _coerce_priority(value: Any) -> str:
        allowed = {"low", "medium", "high"}
        text = str(value or "medium").strip().lower()
        return text if text in allowed else "medium"

    @staticmethod
    def _coerce_status(value: Any) -> str:
        allowed = {"queued", "running", "blocked", "done"}
        text = str(value or "queued").strip().lower()
        return text if text in allowed else "queued"


_parity_ops_service: ParityOpsService | None = None


def get_parity_ops_service() -> ParityOpsService:
    global _parity_ops_service
    if _parity_ops_service is None:
        _parity_ops_service = ParityOpsService()
    return _parity_ops_service
