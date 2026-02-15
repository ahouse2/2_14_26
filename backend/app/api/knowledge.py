from fastapi import APIRouter, Depends, HTTPException, Request

from ..models.api import (
    KnowledgeBookmarkRequest,
    KnowledgeBookmarkResponse,
    KnowledgeLessonDetailResponse,
    KnowledgeLessonListResponse,
    KnowledgeProgressUpdateRequest,
    KnowledgeProgressUpdateResponse,
    KnowledgeSearchRequest,
    KnowledgeSearchResponse,
)
from ..services.knowledge import KnowledgeService, get_knowledge_service
from ..config import get_settings
from ..security.authz import Principal
from ..security.dependencies import (
    authorize_knowledge_read,
    authorize_knowledge_write,
)

router = APIRouter()
settings = get_settings()


async def _resolve_knowledge_read_principal(request: Request) -> Principal:
    try:
        return await authorize_knowledge_read(request)
    except HTTPException as exc:
        local = settings.telemetry_environment.lower() in {"local", "dev", "development", "community"}
        if local and exc.status_code in {401, 403}:
            return Principal(
                client_id="local-dev",
                subject="local-dev",
                tenant_id="local",
                roles={"ResearchAnalyst", "CaseCoordinator"},
                token_roles=set(),
                certificate_roles=set(),
                scopes={"knowledge:read"},
                case_admin=True,
                attributes={"auth_mode": "local_fallback"},
            )
        raise


async def _resolve_knowledge_write_principal(request: Request) -> Principal:
    try:
        return await authorize_knowledge_write(request)
    except HTTPException as exc:
        local = settings.telemetry_environment.lower() in {"local", "dev", "development", "community"}
        if local and exc.status_code in {401, 403}:
            return Principal(
                client_id="local-dev",
                subject="local-dev",
                tenant_id="local",
                roles={"ResearchAnalyst", "CaseCoordinator"},
                token_roles=set(),
                certificate_roles=set(),
                scopes={"knowledge:read", "knowledge:write"},
                case_admin=True,
                attributes={"auth_mode": "local_fallback"},
            )
        raise

@router.get("/knowledge/lessons", response_model=KnowledgeLessonListResponse)
def list_knowledge_lessons(
    _principal: Principal = Depends(_resolve_knowledge_read_principal),
    service: KnowledgeService = Depends(get_knowledge_service),
) -> KnowledgeLessonListResponse:
    return service.list_lessons()


@router.get("/knowledge/lessons/{lesson_id}", response_model=KnowledgeLessonDetailResponse)
def get_knowledge_lesson(
    lesson_id: str,
    _principal: Principal = Depends(_resolve_knowledge_read_principal),
    service: KnowledgeService = Depends(get_knowledge_service),
) -> KnowledgeLessonDetailResponse:
    return service.get_lesson(lesson_id)


@router.post("/knowledge/search", response_model=KnowledgeSearchResponse)
def search_knowledge(
    request: KnowledgeSearchRequest,
    _principal: Principal = Depends(_resolve_knowledge_read_principal),
    service: KnowledgeService = Depends(get_knowledge_service),
) -> KnowledgeSearchResponse:
    return service.search(request.query)


@router.post("/knowledge/bookmarks", response_model=KnowledgeBookmarkResponse)
def add_knowledge_bookmark(
    request: KnowledgeBookmarkRequest,
    _principal: Principal = Depends(_resolve_knowledge_write_principal),
    service: KnowledgeService = Depends(get_knowledge_service),
) -> KnowledgeBookmarkResponse:
    return service.add_bookmark(request.lesson_id)


@router.delete("/knowledge/bookmarks/{lesson_id}", response_model=KnowledgeBookmarkResponse)
def remove_knowledge_bookmark(
    lesson_id: str,
    _principal: Principal = Depends(_resolve_knowledge_write_principal),
    service: KnowledgeService = Depends(get_knowledge_service),
) -> KnowledgeBookmarkResponse:
    return service.remove_bookmark(lesson_id)


@router.put("/knowledge/progress", response_model=KnowledgeProgressUpdateResponse)
def update_knowledge_progress(
    request: KnowledgeProgressUpdateRequest,
    _principal: Principal = Depends(_resolve_knowledge_write_principal),
    service: KnowledgeService = Depends(get_knowledge_service),
) -> KnowledgeProgressUpdateResponse:
    return service.update_progress(request.lesson_id, request.progress)
