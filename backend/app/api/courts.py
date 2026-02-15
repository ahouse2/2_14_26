from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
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
    payment_token: str | None = None


class CourtPaymentAuthorizeRequest(BaseModel):
    queue_id: str
    max_amount_cents: int | None = Field(default=None, ge=1)
    approved_by: str | None = None


class LacsScrapeRequest(BaseModel):
    case_id: str
    jurisdiction: str | None = None
    limit: int = Field(default=12, ge=1, le=50)
    payment_token: str | None = None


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
        payment_token=payload.payment_token,
    )
    return await service.search(request)


@router.get("/courts/sync/status")
async def court_sync_status(
    case_id: str,
    jurisdiction: str | None = None,
    service: CourtIntegrationService = Depends(get_court_integration_service),
) -> dict[str, Any]:
    return await service.sync_status(case_id=case_id, jurisdiction=jurisdiction)


@router.get("/courts/payments/queue")
async def list_court_payment_queue(
    case_id: str | None = None,
    statuses: str = Query(default="pending,authorized"),
    service: CourtIntegrationService = Depends(get_court_integration_service),
) -> dict[str, Any]:
    status_filter = tuple(item.strip().lower() for item in statuses.split(",") if item.strip())
    return service.list_payment_queue(case_id=case_id, statuses=status_filter)


@router.post("/courts/payments/authorize")
async def authorize_court_payment(
    payload: CourtPaymentAuthorizeRequest,
    service: CourtIntegrationService = Depends(get_court_integration_service),
) -> dict[str, Any]:
    try:
        return service.authorize_payment(
            queue_id=payload.queue_id,
            max_amount_cents=payload.max_amount_cents,
            approved_by=payload.approved_by,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.post("/courts/lacs/scrape")
async def lacs_scrape(
    payload: LacsScrapeRequest,
    service: CourtIntegrationService = Depends(get_court_integration_service),
) -> dict[str, Any]:
    return await service.scrape_lacs(
        case_id=payload.case_id,
        jurisdiction=payload.jurisdiction,
        limit=payload.limit,
        payment_token=payload.payment_token,
    )
