from fastapi import APIRouter, Depends, HTTPException, status

from ..models.api import (
    DevAgentApplyRequest,
    DevAgentApplyResponse,
    DevAgentMetricsModel,
    DevAgentProposalListResponse,
    DevAgentProposalModel,
    DevAgentTaskModel,
    SandboxCommandResultModel,
    SandboxExecutionModel,
)
from ..security.authz import Principal
from ..security.dependencies import authorize_dev_agent_admin
from ..services.dev_agent import DevAgentService, get_dev_agent_service
from ..storage.agent_memory_store import ImprovementTaskRecord, PatchProposalRecord

router = APIRouter()


def _proposal_model(task: ImprovementTaskRecord, proposal: PatchProposalRecord) -> DevAgentProposalModel:
    return DevAgentProposalModel(
        proposal_id=proposal.proposal_id,
        task_id=proposal.task_id,
        feature_request_id=task.feature_request_id,
        title=proposal.title,
        summary=proposal.summary,
        diff=proposal.diff,
        status=proposal.status,
        created_at=proposal.created_at,
        created_by=dict(proposal.created_by),
        validation=dict(proposal.validation),
        approvals=[dict(entry) for entry in proposal.approvals],
        rationale=list(proposal.rationale),
        validated_at=proposal.validated_at,
        governance=dict(proposal.governance),
    )


def _task_model(task: ImprovementTaskRecord) -> DevAgentTaskModel:
    return DevAgentTaskModel(
        task_id=task.task_id,
        feature_request_id=task.feature_request_id,
        title=task.title,
        description=task.description,
        priority=task.priority,
        status=task.status,
        created_at=task.created_at,
        updated_at=task.updated_at,
        planner_notes=list(task.planner_notes),
        risk_score=task.risk_score,
        metadata=dict(task.metadata),
        proposals=[_proposal_model(task, proposal) for proposal in task.proposals],
    )


def _execution_model(payload: dict) -> SandboxExecutionModel:
    return SandboxExecutionModel(
        success=bool(payload.get("success", False)),
        workspace_id=str(payload.get("workspace_id", "")),
        commands=[
            SandboxCommandResultModel(
                command=[str(item) for item in command.get("command", [])],
                return_code=int(command.get("return_code", 0)),
                stdout=str(command.get("stdout", "")),
                stderr=str(command.get("stderr", "")),
                duration_ms=float(command.get("duration_ms", 0.0)),
            )
            for command in payload.get("commands", [])
            if isinstance(command, dict)
        ],
    )


@router.get("/dev_agent/metrics", response_model=DevAgentMetricsModel)
async def get_dev_agent_metrics(
    _principal: Principal = Depends(authorize_dev_agent_admin),
    service: DevAgentService = Depends(get_dev_agent_service),
) -> DevAgentMetricsModel:
    return DevAgentMetricsModel.model_validate(service.metrics())


@router.get("/dev_agent/proposals", response_model=DevAgentProposalListResponse)
async def list_dev_agent_proposals(
    _principal: Principal = Depends(authorize_dev_agent_admin),
    service: DevAgentService = Depends(get_dev_agent_service),
) -> DevAgentProposalListResponse:
    tasks = service.list_backlog()
    return DevAgentProposalListResponse(
        backlog=[_task_model(task) for task in tasks],
        metrics=DevAgentMetricsModel.model_validate(service.metrics()),
    )


@router.get("/dev_agent/proposals/{proposal_id}", response_model=DevAgentProposalModel)
async def get_dev_agent_proposal(
    proposal_id: str,
    _principal: Principal = Depends(authorize_dev_agent_admin),
    service: DevAgentService = Depends(get_dev_agent_service),
) -> DevAgentProposalModel:
    for task in service.list_backlog():
        for proposal in task.proposals:
            if proposal.proposal_id == proposal_id:
                return _proposal_model(task, proposal)
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proposal not found")


@router.post("/dev_agent/proposals/{proposal_id}/apply", response_model=DevAgentApplyResponse)
async def apply_dev_agent_proposal(
    proposal_id: str,
    _request: DevAgentApplyRequest,
    principal: Principal = Depends(authorize_dev_agent_admin),
    service: DevAgentService = Depends(get_dev_agent_service),
) -> DevAgentApplyResponse:
    result = service.apply_proposal(proposal_id, principal)
    return DevAgentApplyResponse(
        proposal=_proposal_model(result.task, result.proposal),
        task=_task_model(result.task),
        execution=_execution_model(result.execution.to_json()),
        metrics=DevAgentMetricsModel.model_validate(service.metrics()),
    )


@router.get("/dev_agent/tasks/{task_id}", response_model=DevAgentTaskModel)
async def get_dev_agent_task(
    task_id: str,
    _principal: Principal = Depends(authorize_dev_agent_admin),
    service: DevAgentService = Depends(get_dev_agent_service),
) -> DevAgentTaskModel:
    for task in service.list_backlog():
        if task.task_id == task_id:
            return _task_model(task)
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
