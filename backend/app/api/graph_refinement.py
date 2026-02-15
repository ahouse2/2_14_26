from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter

from ..services.graph_refinement import get_graph_refinement_worker

router = APIRouter()


@router.get("/graph/refinement/status")
def graph_refinement_status() -> Dict[str, Any]:
    worker = get_graph_refinement_worker()
    return worker.status()


@router.post("/graph/refinement/restart")
def graph_refinement_restart() -> Dict[str, Any]:
    worker = get_graph_refinement_worker()
    return worker.restart()

