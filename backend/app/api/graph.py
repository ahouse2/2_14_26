import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from ..models.api import (
    GraphEdgeModel,
    GraphNeighborResponse,
    GraphNodeModel,
    GraphSearchResponse,
)
from ..config import get_settings
from ..services.graph import GraphService, get_graph_service
from ..services.supabase_client import SupabaseService
from ..services.timeline import TimelineService, get_timeline_service
from ..services.workflow_runs import WorkflowRunService, get_workflow_run_service
from ..security.authz import Principal
from ..security.dependencies import (
    authorize_graph_read,
)

router = APIRouter()
settings = get_settings()
SNAPSHOT_DIR = settings.workflow_storage_path / "graph_snapshots"
SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
AUTOMATION_RUN_DIR = settings.workflow_storage_path / "graph_automation_runs"
AUTOMATION_RUN_DIR.mkdir(parents=True, exist_ok=True)


class GraphQueryRequest(BaseModel):
    query: str = Field(min_length=2)
    case_id: str | None = None
    limit: int = Field(default=12, ge=1, le=100)


class GraphQueryResponse(BaseModel):
    query: str
    summary: str
    results: List[GraphNodeModel]
    citations: List[str]
    confidence: float


class GraphSnapshotResponse(BaseModel):
    snapshot_id: str
    case_id: str | None = None
    created_at: str
    node_count: int
    edge_count: int
    citations: List[str]


class GraphSnapshotDiffRequest(BaseModel):
    left_snapshot_id: str
    right_snapshot_id: str


class GraphSnapshotDiffResponse(BaseModel):
    left_snapshot_id: str
    right_snapshot_id: str
    nodes_added: int
    nodes_removed: int
    edges_added: int
    edges_removed: int


class GraphFactModel(BaseModel):
    id: str
    claim: str
    relation: str
    source_id: str
    target_id: str
    citations: List[str]
    confidence: float


class GraphFactExtractionResponse(BaseModel):
    generated_at: str
    case_id: str | None = None
    total: int
    facts: List[GraphFactModel]


class GraphAutomationRequest(BaseModel):
    case_id: str | None = None
    focus_query: str | None = Field(
        default="Find high-risk contradictions tied to key exhibits and witness statements."
    )
    cypher_queries: List[str] = Field(default_factory=list)
    cypher_parameters: Dict[str, Any] = Field(default_factory=dict)
    max_records: int = Field(default=50, ge=10, le=500)
    refine_iterations: int = Field(default=2, ge=1, le=8)
    run_pipeline: bool = True
    pipeline_phases: List[str] = Field(
        default_factory=lambda: ["fact_extraction", "timeline", "legal_theories", "strategy"]
    )
    communication_protocol: str = Field(default="handoff")
    orchestration_protocol: str = Field(default="hierarchical")
    clustering_mode: str = Field(default="community")
    seed_nodes: List[Dict[str, Any]] = Field(default_factory=list)
    seed_edges: List[Dict[str, Any]] = Field(default_factory=list)


class GraphAutomationResponse(BaseModel):
    case_id: str
    executed_queries: List[Dict[str, Any]]
    community_summary: Dict[str, Any]
    refinement_passes: List[Dict[str, int]]
    fact_extraction: Dict[str, Any]
    timeline_preview: Dict[str, Any]
    legal_theory_brief: Dict[str, Any]
    strategy_brief: Dict[str, Any]
    seeded_graph: Dict[str, Any]
    automation_profile: Dict[str, Any]
    workflow_run: Dict[str, Any] | None = None


class GraphAutomationRunRecord(BaseModel):
    run_id: str
    case_id: str
    created_at: str
    focus_query: str | None = None
    summary: Dict[str, Any]


class GraphAutomationRunListResponse(BaseModel):
    runs: List[GraphAutomationRunRecord]


async def _resolve_graph_principal(request: Request) -> Principal:
    try:
        return await authorize_graph_read(request)
    except HTTPException as exc:
        is_local_env = settings.telemetry_environment.lower() in {"local", "community", "dev", "development"}
        if is_local_env and exc.status_code in {401, 403}:
            # Local developer fallback so graph UI remains operational without mTLS/OAuth bootstrap.
            return Principal(
                client_id="local-dev",
                subject="local-dev",
                tenant_id="local",
                roles={"ResearchAnalyst", "CaseCoordinator", "PlatformEngineer"},
                token_roles=set(),
                certificate_roles=set(),
                scopes={"graph:read"},
                case_admin=True,
                attributes={"auth_mode": "local_fallback"},
            )
        raise


def _extract_citations(properties: dict | None) -> list[str]:
    if not properties:
        return []
    citations: list[str] = []

    def _add(value: object) -> None:
        if value is None:
            return
        if isinstance(value, (list, tuple, set)):
            for item in value:
                _add(item)
            return
        text = str(value).strip()
        if text and text not in citations:
            citations.append(text)

    _add(properties.get("citations"))
    _add(properties.get("doc_id"))
    evidence = properties.get("evidence")
    if isinstance(evidence, dict):
        _add(evidence.get("doc_id"))
        _add(evidence.get("citations"))
    else:
        _add(evidence)
    return citations


def _build_node_model(node) -> GraphNodeModel:
    properties = dict(node.properties)
    return GraphNodeModel(
        id=node.id,
        type=node.type,
        properties=properties,
        citations=_extract_citations(properties),
    )


def _build_edge_model(edge) -> GraphEdgeModel:
    properties = dict(edge.properties)
    return GraphEdgeModel(
        source=edge.source,
        target=edge.target,
        type=edge.type,
        properties=properties,
        citations=_extract_citations(properties),
    )


def _build_neighbor_response(nodes, edges) -> GraphNeighborResponse:
    return GraphNeighborResponse(
        nodes=[_build_node_model(node) for node in nodes],
        edges=[_build_edge_model(edge) for edge in edges],
    )


def _snapshot_path(snapshot_id: str) -> Path:
    return SNAPSHOT_DIR / f"{snapshot_id}.json"


def _automation_run_path(run_id: str) -> Path:
    return AUTOMATION_RUN_DIR / f"{run_id}.json"


def _write_automation_run(payload: Dict[str, Any]) -> None:
    run_id = str(payload.get("run_id") or "").strip()
    if not run_id:
        return
    _automation_run_path(run_id).write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _persist_automation_run_supabase(payload: Dict[str, Any]) -> None:
    if not settings.use_supabase_storage:
        return
    client = SupabaseService.get_service_role_client() or SupabaseService.get_client()
    if client is None:
        return
    try:
        client.table("graph_automation_runs").upsert(payload).execute()
    except Exception:
        # Best-effort persistence. Local JSON record remains authoritative for runtime.
        return


def _snapshot_payload(case_id: str | None, service: GraphService) -> Dict[str, Any]:
    graph = service.overview(limit=500, case_id=case_id)
    nodes = [_build_node_model(node).model_dump() for node in graph.nodes.values()]
    edges = [_build_edge_model(edge).model_dump() for edge in graph.edges.values()]
    citations = sorted(
        {
            citation
            for node in nodes
            for citation in node.get("citations", [])
        }
        | {
            citation
            for edge in edges
            for citation in edge.get("citations", [])
        }
    )
    created_at = datetime.now(timezone.utc).isoformat()
    snapshot_id = created_at.replace(":", "").replace("-", "").replace(".", "").replace("+00:00", "Z")
    return {
        "snapshot_id": snapshot_id,
        "case_id": case_id,
        "created_at": created_at,
        "node_count": len(nodes),
        "edge_count": len(edges),
        "citations": citations,
        "nodes": nodes,
        "edges": edges,
    }


@router.get("/graph/neighbors/{node_id}", response_model=GraphNeighborResponse)
def get_graph_neighbors(
    node_id: str,
    _principal: Principal = Depends(_resolve_graph_principal),
    service: GraphService = Depends(get_graph_service),
) -> GraphNeighborResponse:
    nodes, edges = service.neighbors(node_id)
    return _build_neighbor_response(nodes, edges)


@router.get("/graph/overview", response_model=GraphNeighborResponse)
def get_graph_overview(
    limit: int = Query(default=120, ge=1, le=500),
    case_id: str | None = None,
    _principal: Principal = Depends(_resolve_graph_principal),
    service: GraphService = Depends(get_graph_service),
) -> GraphNeighborResponse:
    subgraph = service.overview(limit=limit, case_id=case_id)
    return _build_neighbor_response(subgraph.nodes.values(), subgraph.edges.values())


@router.get("/graph/search", response_model=GraphSearchResponse)
def search_graph_nodes(
    query: str,
    limit: int = Query(default=8, ge=1, le=50),
    case_id: str | None = None,
    _principal: Principal = Depends(_resolve_graph_principal),
    service: GraphService = Depends(get_graph_service),
) -> GraphSearchResponse:
    nodes = service.search_entities(query, limit=limit, case_id=case_id)
    return GraphSearchResponse(nodes=[_build_node_model(node) for node in nodes])


@router.post("/graph/query", response_model=GraphQueryResponse)
def query_graph(
    request: GraphQueryRequest,
    _principal: Principal = Depends(_resolve_graph_principal),
    service: GraphService = Depends(get_graph_service),
) -> GraphQueryResponse:
    nodes = service.search_entities(request.query, limit=request.limit, case_id=request.case_id)
    models = [_build_node_model(node) for node in nodes]
    citations = sorted(
        {
            citation
            for node in models
            for citation in node.citations
            if citation
        }
    )
    confidence = round(min(0.99, 0.55 + (len(citations) * 0.02)), 2)
    summary = (
        f"Found {len(models)} graph node matches with {len(citations)} linked citation"
        f"{'' if len(citations) == 1 else 's'}."
    )
    return GraphQueryResponse(
        query=request.query,
        summary=summary,
        results=models,
        citations=citations,
        confidence=confidence,
    )


@router.get("/graph/facts", response_model=GraphFactExtractionResponse)
def extract_graph_facts(
    case_id: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    _principal: Principal = Depends(_resolve_graph_principal),
    service: GraphService = Depends(get_graph_service),
) -> GraphFactExtractionResponse:
    overview = service.overview(limit=max(200, limit), case_id=case_id)
    facts: List[GraphFactModel] = []
    for index, edge in enumerate(overview.edges.values()):
        if len(facts) >= limit:
            break
        predicate = str(edge.properties.get("predicate") or edge.type)
        citations = _extract_citations(dict(edge.properties))
        confidence = 0.5 + min(0.45, len(citations) * 0.08)
        facts.append(
            GraphFactModel(
                id=f"fact-{index+1}",
                claim=f"{edge.source} {predicate} {edge.target}",
                relation=predicate,
                source_id=edge.source,
                target_id=edge.target,
                citations=citations,
                confidence=round(confidence, 2),
            )
        )
    return GraphFactExtractionResponse(
        generated_at=datetime.now(timezone.utc).isoformat(),
        case_id=case_id,
        total=len(facts),
        facts=facts,
    )


@router.post("/graph/snapshots", response_model=GraphSnapshotResponse)
def create_graph_snapshot(
    case_id: str | None = None,
    _principal: Principal = Depends(_resolve_graph_principal),
    service: GraphService = Depends(get_graph_service),
) -> GraphSnapshotResponse:
    payload = _snapshot_payload(case_id, service)
    _snapshot_path(payload["snapshot_id"]).write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return GraphSnapshotResponse(
        snapshot_id=payload["snapshot_id"],
        case_id=payload["case_id"],
        created_at=payload["created_at"],
        node_count=payload["node_count"],
        edge_count=payload["edge_count"],
        citations=payload["citations"],
    )


@router.get("/graph/snapshots", response_model=List[GraphSnapshotResponse])
def list_graph_snapshots(
    case_id: str | None = None,
    _principal: Principal = Depends(_resolve_graph_principal),
) -> List[GraphSnapshotResponse]:
    snapshots: List[GraphSnapshotResponse] = []
    for path in sorted(SNAPSHOT_DIR.glob("*.json")):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        if case_id and payload.get("case_id") != case_id:
            continue
        snapshots.append(
            GraphSnapshotResponse(
                snapshot_id=str(payload.get("snapshot_id", path.stem)),
                case_id=payload.get("case_id"),
                created_at=str(payload.get("created_at")),
                node_count=int(payload.get("node_count", 0)),
                edge_count=int(payload.get("edge_count", 0)),
                citations=[str(item) for item in payload.get("citations", []) if item],
            )
        )
    return snapshots


@router.post("/graph/snapshots/diff", response_model=GraphSnapshotDiffResponse)
def diff_graph_snapshots(
    request: GraphSnapshotDiffRequest,
    _principal: Principal = Depends(_resolve_graph_principal),
) -> GraphSnapshotDiffResponse:
    left_path = _snapshot_path(request.left_snapshot_id)
    right_path = _snapshot_path(request.right_snapshot_id)
    if not left_path.exists() or not right_path.exists():
        raise HTTPException(status_code=404, detail="Snapshot not found")
    left = json.loads(left_path.read_text(encoding="utf-8"))
    right = json.loads(right_path.read_text(encoding="utf-8"))

    left_nodes = {str(node.get("id")) for node in left.get("nodes", []) if node.get("id")}
    right_nodes = {str(node.get("id")) for node in right.get("nodes", []) if node.get("id")}
    left_edges = {
        f"{edge.get('source')}::{edge.get('type')}::{edge.get('target')}"
        for edge in left.get("edges", [])
        if edge.get("source") and edge.get("target")
    }
    right_edges = {
        f"{edge.get('source')}::{edge.get('type')}::{edge.get('target')}"
        for edge in right.get("edges", [])
        if edge.get("source") and edge.get("target")
    }

    return GraphSnapshotDiffResponse(
        left_snapshot_id=request.left_snapshot_id,
        right_snapshot_id=request.right_snapshot_id,
        nodes_added=len(right_nodes - left_nodes),
        nodes_removed=len(left_nodes - right_nodes),
        edges_added=len(right_edges - left_edges),
        edges_removed=len(left_edges - right_edges),
    )


@router.post("/graph/automation/run", response_model=GraphAutomationResponse)
def run_graph_automation(
    request: GraphAutomationRequest,
    _principal: Principal = Depends(_resolve_graph_principal),
    service: GraphService = Depends(get_graph_service),
    timeline_service: TimelineService = Depends(get_timeline_service),
    workflow_service: WorkflowRunService = Depends(get_workflow_run_service),
) -> GraphAutomationResponse:
    case_id = (request.case_id or "default").strip() or "default"
    run_id = datetime.now(timezone.utc).strftime("graph-auto-%Y%m%d%H%M%S%f")
    queries = [item.strip() for item in request.cypher_queries if item and item.strip()]
    executed_queries: List[Dict[str, Any]] = []
    warnings: List[str] = []
    seeded_nodes_count = 0
    seeded_edges_count = 0

    if request.seed_nodes:
        try:
            service.upsert_nodes(request.seed_nodes)
            seeded_nodes_count = len(request.seed_nodes)
        except Exception as exc:
            warnings.append(f"seed_nodes_failed: {exc}")
    if request.seed_edges:
        try:
            service.upsert_relations(request.seed_edges)
            seeded_edges_count = len(request.seed_edges)
        except Exception as exc:
            warnings.append(f"seed_edges_failed: {exc}")

    if not queries and request.focus_query:
        generated = service.text_to_cypher(request.focus_query.strip())
        if generated.cypher:
            queries.append(generated.cypher)
        warnings.extend(generated.warnings)

    if not queries:
        queries = ["MATCH (n) RETURN n LIMIT 25"]

    for index, query in enumerate(queries):
        question = request.focus_query or f"Automation query {index + 1}"
        try:
            result = service.execute_agent_cypher(
                question=question,
                cypher=query,
                parameters=request.cypher_parameters,
                sandbox=True,
                limit=request.max_records,
            )
            payload = result.to_dict()
            if warnings:
                payload.setdefault("warnings", [])
                payload["warnings"] = list({*payload["warnings"], *warnings})
            executed_queries.append(payload)
        except Exception as exc:
            executed_queries.append(
                {
                    "question": question,
                    "cypher": query,
                    "records": [],
                    "summary": {"error": str(exc)},
                    "documents": [],
                    "evidence_nodes": [],
                    "warnings": warnings,
                }
            )

    community = service.compute_community_summary().to_dict()

    refinement_passes: List[Dict[str, int]] = []
    for _ in range(request.refine_iterations):
        refinement_passes.append(service.refine_schema(max_new_edges=10))

    overview = service.overview(limit=300, case_id=case_id)
    fact_count = len(list(overview.edges.values()))
    timeline_result = timeline_service.list_events(limit=25)
    timeline_preview = {
        "event_count": len(timeline_result.events),
        "next_cursor": timeline_result.next_cursor,
        "highlights": [event.title for event in timeline_result.events[:5]],
    }
    strategy = service.synthesize_strategy_brief(limit=6).to_dict()

    workflow_run: Dict[str, Any] | None = None
    if request.run_pipeline:
        requested = [phase.strip().lower() for phase in request.pipeline_phases if phase]
        workflow_state = workflow_service.create_run(case_id, requested)
        workflow_run = {
            "run_id": workflow_state.get("run_id"),
            "status": workflow_state.get("status"),
            "requested_phases": workflow_state.get("requested_phases", []),
        }

    response = GraphAutomationResponse(
        case_id=case_id,
        executed_queries=executed_queries,
        community_summary=community,
        refinement_passes=refinement_passes,
        fact_extraction={
            "edge_fact_candidates": fact_count,
            "query_documents": sorted(
                {
                    doc
                    for query in executed_queries
                    for doc in (query.get("documents") or [])
                    if doc
                }
            ),
        },
        timeline_preview=timeline_preview,
        legal_theory_brief={
            "summary": strategy.get("summary"),
            "argument_count": len(strategy.get("argument_map", [])),
            "contradiction_count": len(strategy.get("contradictions", [])),
        },
        strategy_brief={
            "leverage_points": strategy.get("leverage_points", []),
            "focus_nodes": strategy.get("focus_nodes", []),
        },
        seeded_graph={
            "nodes_upserted": seeded_nodes_count,
            "edges_upserted": seeded_edges_count,
        },
        automation_profile={
            "communication_protocol": request.communication_protocol,
            "orchestration_protocol": request.orchestration_protocol,
            "clustering_mode": request.clustering_mode,
        },
        workflow_run=workflow_run,
    )
    run_summary = {
        "executed_queries": len(executed_queries),
        "community_count": len(community.get("communities", [])),
        "refinement_iterations": len(refinement_passes),
        "timeline_events": timeline_preview.get("event_count", 0),
        "seeded_nodes": seeded_nodes_count,
        "seeded_edges": seeded_edges_count,
        "communication_protocol": request.communication_protocol,
        "orchestration_protocol": request.orchestration_protocol,
        "clustering_mode": request.clustering_mode,
        "workflow_run_id": workflow_run.get("run_id") if workflow_run else None,
    }
    run_payload = {
        "run_id": run_id,
        "case_id": case_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "focus_query": request.focus_query,
        "summary": run_summary,
        "result": response.model_dump(),
    }
    _write_automation_run(run_payload)
    _persist_automation_run_supabase(run_payload)
    return response


@router.get("/graph/automation/runs", response_model=GraphAutomationRunListResponse)
def list_graph_automation_runs(
    case_id: str | None = None,
    limit: int = Query(default=20, ge=1, le=100),
    _principal: Principal = Depends(_resolve_graph_principal),
) -> GraphAutomationRunListResponse:
    rows: List[GraphAutomationRunRecord] = []
    for path in sorted(AUTOMATION_RUN_DIR.glob("*.json"), reverse=True):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        payload_case_id = str(payload.get("case_id") or "").strip()
        if case_id and payload_case_id != case_id:
            continue
        rows.append(
            GraphAutomationRunRecord(
                run_id=str(payload.get("run_id") or path.stem),
                case_id=payload_case_id or "default",
                created_at=str(payload.get("created_at") or ""),
                focus_query=(str(payload.get("focus_query")) if payload.get("focus_query") is not None else None),
                summary=dict(payload.get("summary") or {}),
            )
        )
        if len(rows) >= limit:
            break
    return GraphAutomationRunListResponse(runs=rows)
