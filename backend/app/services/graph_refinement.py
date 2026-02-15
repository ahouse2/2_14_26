from __future__ import annotations

import threading
from typing import Any, Dict

from ..config import get_settings
from .graph import GraphService, get_graph_service


class GraphRefinementWorker:
    """Background graph schema refinement with explicit stop criteria."""

    def __init__(self, graph_service: GraphService | None = None) -> None:
        settings = get_settings()
        self.graph_service = graph_service or get_graph_service()
        self.enabled = bool(settings.graph_refinement_enabled)
        self.interval_seconds = float(settings.graph_refinement_interval_seconds)
        self.idle_limit = int(settings.graph_refinement_idle_limit)
        self.min_new_edges = int(settings.graph_refinement_min_new_edges)

        self.running = False
        self.stop_requested = False
        self.idle_runs = 0
        self.last_result: Dict[str, Any] | None = None
        self._thread: threading.Thread | None = None
        self._wake = threading.Event()
        self._lock = threading.Lock()

    def ensure_running(self) -> None:
        if not self.enabled:
            return
        with self._lock:
            if self._thread and self._thread.is_alive():
                return
            self.stop_requested = False
            self.running = True
            self._thread = threading.Thread(
                target=self._run,
                daemon=True,
                name="graph-refinement-worker",
            )
            self._thread.start()

    def restart(self) -> Dict[str, Any]:
        with self._lock:
            self.stop_requested = True
            self.running = False
            self.idle_runs = 0
            self._wake.set()
        self.ensure_running()
        return self.status()

    def request_stop(self) -> None:
        with self._lock:
            self.stop_requested = True
            self.running = False
            self._wake.set()

    def status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "running": self.running,
                "idle_runs": self.idle_runs,
                "interval_seconds": self.interval_seconds,
                "idle_limit": self.idle_limit,
                "min_new_edges": self.min_new_edges,
                "stop_requested": self.stop_requested,
                "enabled": self.enabled,
                "last_result": self.last_result or {},
            }

    def _run(self) -> None:
        while True:
            with self._lock:
                if self.stop_requested:
                    self.running = False
                    return
            try:
                result = self.graph_service.refine_schema(max_new_edges=8)
            except Exception as exc:  # pragma: no cover - runtime guard
                result = {"new_edges": 0, "new_nodes": 0, "new_clusters": 0, "error": str(exc)}

            new_edges = int(result.get("new_edges", 0) or 0)
            with self._lock:
                self.last_result = result
                if new_edges <= self.min_new_edges:
                    self.idle_runs += 1
                else:
                    self.idle_runs = 0
                if self.idle_runs >= self.idle_limit:
                    self.stop_requested = True
                    self.running = False
                    return

            self._wake.clear()
            self._wake.wait(timeout=self.interval_seconds)


_graph_refinement_worker: GraphRefinementWorker | None = None


def get_graph_refinement_worker() -> GraphRefinementWorker:
    global _graph_refinement_worker
    if _graph_refinement_worker is None:
        _graph_refinement_worker = GraphRefinementWorker()
    _graph_refinement_worker.ensure_running()
    return _graph_refinement_worker


def shutdown_graph_refinement_worker(timeout: float = 5.0) -> None:
    worker = _graph_refinement_worker
    if worker is None:
        return
    worker.request_stop()
    thread = worker._thread
    if thread and thread.is_alive():
        thread.join(timeout=timeout)

