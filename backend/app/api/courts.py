from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..services.court_integration import (
    CourtIntegrationService,
    CourtSearchPayload,
    get_court_integration_service,
)

router = APIRouter()


class CourtSearchRequest(BaseModel):
    provider: str = Field(default="courtlistener")
    query: str
    case_id: str | None = None
    jurisdiction: str | None = None
    limit: int = Field(default=8, ge=1, le=50)


@router.get("/courts/providers")
async def court_provider_status(
    service: CourtIntegrationService = Depends(get_court_integration_service),
) -> dict[str, Any]:
    return service.provider_status()


@router.post("/courts/search")
async def search_courts(
    payload: CourtSearchRequest,
    service: CourtIntegrationService = Depends(get_court_integration_service),
) -> dict[str, Any]:
    request = CourtSearchPayload(
        provider=payload.provider,
        query=payload.query,
        case_id=payload.case_id,
        jurisdiction=payload.jurisdiction,
        limit=payload.limit,
    )
    return await service.search(request)


@router.get("/courts/sync/status")
async def court_sync_status(
    case_id: str,
    jurisdiction: str | None = None,
    service: CourtIntegrationService = Depends(get_court_integration_service),
) -> dict[str, Any]:
    return await service.sync_status(case_id=case_id, jurisdiction=jurisdiction)
