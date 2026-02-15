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
from ..security.authz import Principal
from ..security.dependencies import (
    authorize_graph_read,
)

router = APIRouter()
settings = get_settings()
SNAPSHOT_DIR = settings.workflow_storage_path / "graph_snapshots"
SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)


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
