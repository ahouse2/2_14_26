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


async def _resolve_settings_read_principal(request: Request) -> Principal:
    try:
        return await authorize_settings_read(request)
    except HTTPException as exc:
        local = settings.telemetry_environment.lower() in {"local", "dev", "development", "community"}
        if local and exc.status_code in {401, 403}:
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
        local = settings.telemetry_environment.lower() in {"local", "dev", "development", "community"}
        if local and exc.status_code in {401, 403}:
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
