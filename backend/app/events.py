import logging

from .services.agents import get_agents_service
from .services.ingestion import (
    get_ingestion_worker,
    shutdown_ingestion_worker,
)
from .services.graph_refinement import (
    get_graph_refinement_worker,
    shutdown_graph_refinement_worker,
)
from .services.settings import get_settings_service

logger = logging.getLogger(__name__)


def register_events(app):
    @app.on_event("startup")
    def start_background_workers() -> None:
        try:
            get_ingestion_worker()
        except Exception as exc:
            logger.warning("Ingestion worker startup skipped: %s", exc)
        try:
            get_agents_service()
        except Exception as exc:
            logger.warning("Agents service startup skipped: %s", exc)
        try:
            get_graph_refinement_worker()
        except Exception as exc:
            logger.warning("Graph refinement worker startup skipped: %s", exc)
        try:
            app.state.settings_service = get_settings_service()
        except Exception as exc:
            logger.warning("Settings service startup skipped: %s", exc)


    @app.on_event("shutdown")
    def stop_background_workers() -> None:
        shutdown_ingestion_worker(timeout=5.0)
        shutdown_graph_refinement_worker(timeout=5.0)
