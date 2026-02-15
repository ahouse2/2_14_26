from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from ..services.parity_ops import ParityOpsService, get_parity_ops_service

router = APIRouter()


class ParityTaskCreateRequest(BaseModel):
    case_id: str
    title: str
    owner: str | None = "QA swarm"
    priority: str | None = "medium"
    status: str | None = "queued"
    due_date: str | None = None
    notes: str | None = ""


class ParityTaskPatchRequest(BaseModel):
    title: str | None = None
    owner: str | None = None
    priority: str | None = None
    status: str | None = None
    due_date: str | None = None
    notes: str | None = None


class ParityDraftRequest(BaseModel):
    case_id: str
    document_type: str = "motion"
    instructions: str = ""


class ParityRiskRequest(BaseModel):
    claim_text: str = Field(default="")
    evidence_text: str = Field(default="")


class ParityPrivilegeBatesRequest(BaseModel):
    document_text: str = Field(default="")
    bates_prefix: str = Field(default="EXH")
    start_number: int = Field(default=1, ge=1)


class LegacyWorkflowRunRequest(BaseModel):
    case_id: str
    workflow_id: str
    prompt: str = Field(default="")


@router.get("/parity/tasks")
def list_parity_tasks(
    case_id: str = Query(...),
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, List[Dict[str, Any]]]:
    return {"tasks": service.list_tasks(case_id)}


@router.post("/parity/tasks")
def create_parity_task(
    request: ParityTaskCreateRequest,
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Dict[str, Any]]:
    task = service.create_task(request.model_dump())
    return {"task": task}


@router.patch("/parity/tasks/{task_id}")
def patch_parity_task(
    task_id: str,
    request: ParityTaskPatchRequest,
    case_id: str = Query(...),
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Dict[str, Any]]:
    try:
        task = service.update_task(case_id, task_id, request.model_dump(exclude_none=True))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"task": task}


@router.post("/parity/draft")
def run_parity_draft(
    request: ParityDraftRequest,
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Any]:
    return service.run_draft(request.case_id, request.document_type, request.instructions)


@router.post("/parity/analyze")
def run_parity_analyze(
    request: ParityRiskRequest,
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Any]:
    return service.run_risk_analysis(request.claim_text, request.evidence_text)


@router.post("/parity/privilege-bates")
def run_privilege_bates(
    request: ParityPrivilegeBatesRequest,
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Any]:
    return service.run_privilege_bates(
        request.document_text,
        request.bates_prefix,
        request.start_number,
    )


@router.get("/parity/matrix")
def parity_matrix(
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Any]:
    return service.parity_matrix()


@router.get("/parity/legacy-workflows")
def legacy_workflows(
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Any]:
    return {"workflows": service.list_legacy_workflows()}


@router.get("/parity/legacy-inventory")
def legacy_inventory(
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Any]:
    return service.legacy_inventory()


@router.post("/parity/legacy-workflows/run")
def run_legacy_workflow(
    payload: LegacyWorkflowRunRequest,
    service: ParityOpsService = Depends(get_parity_ops_service),
) -> Dict[str, Any]:
    try:
        return service.run_legacy_workflow(payload.case_id, payload.workflow_id, payload.prompt)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
