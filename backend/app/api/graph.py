from fastapi import APIRouter, Depends, HTTPException, Query, Request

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
