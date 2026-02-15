from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from ..models.workflow import (
    PhaseRunRequest,
    WorkflowRunControlRequest,
    WorkflowRunCreateRequest,
    WorkflowRunRequest,
    WorkflowRunState,
)
from ..services.workflow_runs import get_workflow_run_service
from ..services.workflow_control import WorkflowControlService, get_workflow_control_service

router = APIRouter()


class WorkflowRunPhaseResult(BaseModel):
    run_id: str
    phase: str
    payload: Dict[str, Any] = Field(default_factory=dict)


class WorkflowRunResponse(BaseModel):
    runs: List[WorkflowRunPhaseResult]


class WorkflowRunEventsResponse(BaseModel):
    events: List[Dict[str, Any]]
    cursor: int


class WorkflowPolicyResponse(BaseModel):
    autonomy_mode: Literal["low", "balanced", "high"]
    priority_mode: Literal["precision", "balanced", "speed"]
    manual_phase_gate: bool
    trust_threshold: float = Field(ge=0.0, le=1.5)
    exploration_probability: float = Field(ge=0.0, le=1.0)
    default_phases: List[str] = Field(default_factory=list)
    updated_at: str


class WorkflowPolicyUpdateRequest(BaseModel):
    autonomy_mode: Literal["low", "balanced", "high"] | None = None
    priority_mode: Literal["precision", "balanced", "speed"] | None = None
    manual_phase_gate: bool | None = None
    trust_threshold: float | None = Field(default=None, ge=0.0, le=1.5)
    exploration_probability: float | None = Field(default=None, ge=0.0, le=1.0)
    default_phases: List[str] | None = None


class WorkflowScheduleCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    case_id: str = Field(min_length=1)
    phases: List[str] = Field(default_factory=list)
    interval_minutes: int = Field(default=15, ge=1, le=1440)
    enabled: bool = True
    manual_phase_gate: bool = True


class WorkflowScheduleUpdateRequest(BaseModel):
    name: str | None = None
    case_id: str | None = None
    phases: List[str] | None = None
    interval_minutes: int | None = Field(default=None, ge=1, le=1440)
    enabled: bool | None = None
    manual_phase_gate: bool | None = None
    reset_timer: bool = False


class WorkflowScheduleResponse(BaseModel):
    schedule_id: str
    name: str
    case_id: str
    phases: List[str] = Field(default_factory=list)
    interval_minutes: int
    enabled: bool
    manual_phase_gate: bool
    next_run_at: str | None = None
    last_run_at: str | None = None
    last_run_id: str | None = None
    created_at: str
    updated_at: str


def _serialize_state(payload: Dict[str, Any]) -> WorkflowRunState:
    for phase in payload.get("phases", []):
        artifacts = []
        for artifact in phase.get("artifacts", []):
            created_at = artifact.get("created_at")
            if isinstance(created_at, str):
                try:
                    datetime.fromisoformat(created_at)
                except ValueError:
                    artifact["created_at"] = datetime.now().isoformat()
            artifacts.append(artifact)
        phase["artifacts"] = artifacts
    return WorkflowRunState.model_validate(payload)


@router.post("/workflow/run", response_model=WorkflowRunResponse)
def run_workflow(request: WorkflowRunRequest) -> WorkflowRunResponse:
    service = get_workflow_run_service()
    case_id = request.case_id or "CASE-DEFAULT"
    results = service.run_and_wait(case_id, request.phases or [])
    return WorkflowRunResponse(runs=[WorkflowRunPhaseResult.model_validate(item) for item in results])


@router.post("/workflow/phase", response_model=WorkflowRunResponse)
def run_workflow_phase(request: PhaseRunRequest) -> WorkflowRunResponse:
    service = get_workflow_run_service()
    results = service.run_and_wait(request.case_id, request.phases)
    return WorkflowRunResponse(runs=[WorkflowRunPhaseResult.model_validate(item) for item in results])


@router.post("/workflow/runs", response_model=WorkflowRunState)
def create_workflow_run(
    request: WorkflowRunCreateRequest,
    start_paused: bool = Query(default=False),
    trigger: str = Query(default="manual"),
) -> WorkflowRunState:
    service = get_workflow_run_service()
    state = service.create_run(
        request.case_id,
        request.phases,
        start_paused=start_paused,
        trigger=trigger,
    )
    return _serialize_state(state)


@router.get("/workflow/runs/{run_id}", response_model=WorkflowRunState)
def get_workflow_run(run_id: str, case_id: str | None = Query(default=None)) -> WorkflowRunState:
    service = get_workflow_run_service()
    try:
        state = service.get_run(run_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if case_id and state.get("case_id") != case_id:
        raise HTTPException(status_code=404, detail="Run not found for case")
    return _serialize_state(state)


@router.get("/workflow/runs/{run_id}/events", response_model=WorkflowRunEventsResponse)
def get_workflow_events(
    run_id: str,
    case_id: str | None = Query(default=None),
    since: int = Query(default=0, ge=0),
) -> WorkflowRunEventsResponse:
    service = get_workflow_run_service()
    try:
        state = service.get_run(run_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if case_id and state.get("case_id") != case_id:
        raise HTTPException(status_code=404, detail="Run not found for case")
    events, cursor = service.get_events(run_id, since=since)
    return WorkflowRunEventsResponse(events=events, cursor=cursor)


@router.post("/workflow/runs/{run_id}/pause", response_model=WorkflowRunState)
def pause_workflow_run(run_id: str, case_id: str | None = Query(default=None)) -> WorkflowRunState:
    service = get_workflow_run_service()
    state = service.pause_run(run_id)
    if case_id and state.get("case_id") != case_id:
        raise HTTPException(status_code=404, detail="Run not found for case")
    return _serialize_state(state)


@router.post("/workflow/runs/{run_id}/resume", response_model=WorkflowRunState)
def resume_workflow_run(run_id: str, case_id: str | None = Query(default=None)) -> WorkflowRunState:
    service = get_workflow_run_service()
    state = service.resume_run(run_id)
    if case_id and state.get("case_id") != case_id:
        raise HTTPException(status_code=404, detail="Run not found for case")
    return _serialize_state(state)


@router.post("/workflow/runs/{run_id}/stop", response_model=WorkflowRunState)
def stop_workflow_run(run_id: str, case_id: str | None = Query(default=None)) -> WorkflowRunState:
    service = get_workflow_run_service()
    state = service.stop_run(run_id)
    if case_id and state.get("case_id") != case_id:
        raise HTTPException(status_code=404, detail="Run not found for case")
    return _serialize_state(state)


@router.post("/workflow/runs/{run_id}/retry", response_model=WorkflowRunState)
def retry_workflow_run(
    run_id: str,
    request: WorkflowRunControlRequest,
    case_id: str | None = Query(default=None),
) -> WorkflowRunState:
    service = get_workflow_run_service()
    state = service.retry(run_id, phase=request.phase)
    if case_id and state.get("case_id") != case_id:
        raise HTTPException(status_code=404, detail="Run not found for case")
    return _serialize_state(state)


@router.get("/workflow/policy", response_model=WorkflowPolicyResponse)
def get_workflow_policy(
    control: WorkflowControlService = Depends(get_workflow_control_service),
) -> WorkflowPolicyResponse:
    return WorkflowPolicyResponse.model_validate(control.get_policy())


@router.put("/workflow/policy", response_model=WorkflowPolicyResponse)
def update_workflow_policy(
    request: WorkflowPolicyUpdateRequest,
    control: WorkflowControlService = Depends(get_workflow_control_service),
) -> WorkflowPolicyResponse:
    updated = control.update_policy(request.model_dump(exclude_none=True))
    return WorkflowPolicyResponse.model_validate(updated)


@router.get("/workflow/schedules", response_model=List[WorkflowScheduleResponse])
def list_workflow_schedules(
    case_id: str | None = Query(default=None),
    control: WorkflowControlService = Depends(get_workflow_control_service),
) -> List[WorkflowScheduleResponse]:
    schedules = control.list_schedules(case_id=case_id)
    return [WorkflowScheduleResponse.model_validate(item) for item in schedules]


@router.post("/workflow/schedules", response_model=WorkflowScheduleResponse)
def create_workflow_schedule(
    request: WorkflowScheduleCreateRequest,
    control: WorkflowControlService = Depends(get_workflow_control_service),
) -> WorkflowScheduleResponse:
    schedule = control.create_schedule(request.model_dump())
    return WorkflowScheduleResponse.model_validate(schedule)


@router.patch("/workflow/schedules/{schedule_id}", response_model=WorkflowScheduleResponse)
def update_workflow_schedule(
    schedule_id: str,
    request: WorkflowScheduleUpdateRequest,
    control: WorkflowControlService = Depends(get_workflow_control_service),
) -> WorkflowScheduleResponse:
    try:
        schedule = control.update_schedule(schedule_id, request.model_dump(exclude_none=True))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return WorkflowScheduleResponse.model_validate(schedule)


@router.delete("/workflow/schedules/{schedule_id}")
def delete_workflow_schedule(
    schedule_id: str,
    control: WorkflowControlService = Depends(get_workflow_control_service),
) -> Dict[str, str]:
    control.delete_schedule(schedule_id)
    return {"status": "deleted"}


@router.post("/workflow/schedules/{schedule_id}/trigger", response_model=WorkflowScheduleResponse)
def trigger_workflow_schedule(
    schedule_id: str,
    control: WorkflowControlService = Depends(get_workflow_control_service),
) -> WorkflowScheduleResponse:
    try:
        schedule = control.trigger_schedule(schedule_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return WorkflowScheduleResponse.model_validate(schedule)
