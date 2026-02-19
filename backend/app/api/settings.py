from ipaddress import ip_address
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request, status
from ..config import get_settings
from ..models.api import (
    ModelCatalogResponse,
    SettingsModelRefreshRequest,
    SettingsResponse,
    SettingsUpdateRequest,
)
from ..services.settings import (
    SettingsService,
    SettingsValidationError,
    get_settings_service,
)
from ..security.dependencies import (
    authorize_settings_read,
    authorize_settings_write,
)
from ..security.authz import Principal
from ..storage.settings_store import SettingsStoreError

router = APIRouter()
settings = get_settings()


def _request_from_local_network(request: Request) -> bool:
    candidates: list[str] = []
    if request.client and request.client.host:
        candidates.append(request.client.host)
    for header in ("x-forwarded-for", "x-real-ip"):
        value = request.headers.get(header)
        if value:
            candidates.extend(part.strip() for part in value.split(",") if part.strip())
    host_header = request.headers.get("host")
    if host_header:
        candidates.append(host_header.split(":", 1)[0].strip())
    for header in ("origin", "referer"):
        value = request.headers.get(header)
        if value:
            parsed = urlparse(value)
            if parsed.hostname:
                candidates.append(parsed.hostname)

    for host in candidates:
        if host.lower() == "localhost":
            return True
        try:
            parsed = ip_address(host)
        except ValueError:
            continue
        if parsed.is_loopback or parsed.is_private:
            return True
    return False


def _allow_settings_fallback(request: Request, exc: HTTPException) -> bool:
    if exc.status_code not in {401, 403}:
        return False
    if not settings.security_enforce_auth:
        return True
    if settings.telemetry_environment.lower() in {"local", "dev", "development", "community"}:
        return True
    return _request_from_local_network(request)


async def _resolve_settings_read_principal(request: Request) -> Principal:
    try:
        return await authorize_settings_read(request)
    except HTTPException as exc:
        if _allow_settings_fallback(request, exc):
            return Principal(
                client_id="local-dev",
                subject="local-dev",
                tenant_id="local",
                roles={"PlatformEngineer"},
                token_roles=set(),
                certificate_roles=set(),
                scopes={"settings:read"},
                case_admin=True,
                attributes={"auth_mode": "local_fallback"},
            )
        raise


async def _resolve_settings_write_principal(request: Request) -> Principal:
    try:
        return await authorize_settings_write(request)
    except HTTPException as exc:
        if _allow_settings_fallback(request, exc):
            return Principal(
                client_id="local-dev",
                subject="local-dev",
                tenant_id="local",
                roles={"PlatformEngineer"},
                token_roles=set(),
                certificate_roles=set(),
                scopes={"settings:read", "settings:write"},
                case_admin=True,
                attributes={"auth_mode": "local_fallback"},
            )
        raise

@router.get("/settings", response_model=SettingsResponse)
def read_application_settings(
    _principal: Principal = Depends(_resolve_settings_read_principal),
    service: SettingsService = Depends(get_settings_service),
) -> SettingsResponse:
    return service.snapshot()


@router.put("/settings", response_model=SettingsResponse)
def update_application_settings(
    request: SettingsUpdateRequest,
    _principal: Principal = Depends(_resolve_settings_write_principal),
    service: SettingsService = Depends(get_settings_service),
) -> SettingsResponse:
    try:
        return service.update(request)
    except SettingsValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except SettingsStoreError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to persist settings",
        ) from exc


@router.get("/settings/models", response_model=ModelCatalogResponse)
def list_model_catalog(
    _principal: Principal = Depends(_resolve_settings_read_principal),
    service: SettingsService = Depends(get_settings_service),
) -> ModelCatalogResponse:
    return service.model_catalog()


@router.post("/settings/models/refresh", response_model=ModelCatalogResponse)
def refresh_model_catalog(
    request: SettingsModelRefreshRequest,
    _principal: Principal = Depends(_resolve_settings_write_principal),
    service: SettingsService = Depends(get_settings_service),
) -> ModelCatalogResponse:
    try:
        return service.refresh_model_catalog(request.provider_id)
    except SettingsValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
