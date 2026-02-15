from fastapi import APIRouter, Depends, HTTPException, status
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

from backend.app.config import Settings, get_settings
from backend.app.forensics.models import CryptoTracingResult
from backend.app.models.api import ForensicsResponse
from backend.app.services.forensics import ForensicsService, get_forensics_service
from backend.app.storage.document_store import DocumentStore

router = APIRouter()

try:
    from backend.app.forensics.crypto_tracer import CryptoTracer, get_crypto_tracer as _get_crypto_tracer
except Exception:  # pylint: disable=broad-except
    CryptoTracer = Any  # type: ignore[assignment]

    def _get_crypto_tracer() -> Any:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Crypto tracing dependencies are unavailable.",
        )


def get_crypto_tracer() -> Any:
    return _get_crypto_tracer()


ForensicsArtifactType = Literal["auto", "document", "image", "financial"]


class CustodyAttestationRequest(BaseModel):
    provider: Literal["coinbase", "coinbase_pro", "kraken", "binance", "manual"]
    account_ref: str = Field(min_length=2, max_length=256)
    external_ref: str = Field(min_length=2, max_length=256)
    notes: str | None = Field(default=None, max_length=500)


def _resolve_artifact(doc_type: str, artifact: ForensicsArtifactType) -> Literal["document", "image", "financial"]:
    if artifact != "auto":
        return artifact
    token = (doc_type or "").strip().lower()
    if token in {"image", "images", "photo", "picture"}:
        return "image"
    if token in {"financial", "finance", "ledger", "csv"}:
        return "financial"
    return "document"


def get_document_store(settings: Settings = Depends(get_settings)) -> DocumentStore:
    encryption_key = settings.encryption_key
    if not encryption_key:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Encryption key not configured.")
    return DocumentStore(base_dir=settings.document_storage_path, encryption_key=encryption_key)

@router.get(
    "/{case_id}/{doc_type}/{doc_id}/forensics",
    response_model=ForensicsResponse,
    summary="Retrieve forensic analysis results for a document"
)
async def get_forensic_analysis_results(
    case_id: str,
    doc_type: str,
    doc_id: str,
    version: Optional[str] = None,
    artifact: ForensicsArtifactType = "auto",
    forensics_service: ForensicsService = Depends(get_forensics_service),
):
    selected_artifact = _resolve_artifact(doc_type, artifact)
    try:
        if selected_artifact == "image":
            return forensics_service.get_image_forensics(doc_id)
        if selected_artifact == "financial":
            return forensics_service.get_financial_forensics(doc_id)
        return forensics_service.get_document_forensics(doc_id)
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Forensics report not found.")

@router.get(
    "/{case_id}/{doc_type}/{doc_id}/crypto-tracing",
    response_model=CryptoTracingResult,
    summary="Retrieve cryptocurrency tracing results for a document"
)
async def get_crypto_tracing_results(
    case_id: str,
    doc_type: str,
    doc_id: str,
    version: Optional[str] = None,
    document_store: DocumentStore = Depends(get_document_store),
    crypto_tracer: CryptoTracer = Depends(get_crypto_tracer)
):
    if doc_type != "opposition_documents":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Crypto tracing is only available for opposition documents.")

    document_content = document_store.get_document(doc_type, case_id, doc_id, version)
    if not document_content:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    if isinstance(document_content, bytes):
        text = document_content.decode("utf-8", errors="ignore")
    else:
        text = str(document_content)
    return crypto_tracer.trace_document_for_crypto(
        document_content=text,
        document_id=doc_id,
    )


@router.get(
    "/artifact/{artifact}/{doc_id}",
    response_model=ForensicsResponse,
    summary="Retrieve forensic analysis by artifact type and document identifier",
)
async def get_forensic_artifact(
    artifact: Literal["document", "image", "financial"],
    doc_id: str,
    forensics_service: ForensicsService = Depends(get_forensics_service),
):
    try:
        if artifact == "image":
            return forensics_service.get_image_forensics(doc_id)
        if artifact == "financial":
            return forensics_service.get_financial_forensics(doc_id)
        return forensics_service.get_document_forensics(doc_id)
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Forensics report not found.")


@router.get(
    "/{doc_id}/history",
    summary="List tamper-evident forensics history entries for a document",
)
async def get_forensics_history(
    doc_id: str,
    artifact: Literal["all", "document", "image", "financial"] = "all",
    limit: int = 40,
    forensics_service: ForensicsService = Depends(get_forensics_service),
):
    selected_artifact = None if artifact == "all" else artifact
    entries = forensics_service.list_artifact_history(doc_id, selected_artifact, limit=limit)
    return {
        "file_id": doc_id,
        "artifact": artifact,
        "count": len(entries),
        "entries": entries,
    }


@router.get(
    "/{doc_id}/export",
    summary="Export forensics artifact report payload",
)
async def export_forensics_artifact(
    doc_id: str,
    artifact: Literal["document", "image", "financial"] = "document",
    forensics_service: ForensicsService = Depends(get_forensics_service),
):
    try:
        return forensics_service.export_artifact(doc_id, artifact)
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Forensics report not found.")


@router.get(
    "/{doc_id}/custody",
    summary="List chain-of-custody attestations for a document",
)
async def list_custody_attestations(
    doc_id: str,
    limit: int = 40,
    forensics_service: ForensicsService = Depends(get_forensics_service),
):
    entries = forensics_service.list_custody_attestations(doc_id, limit=limit)
    return {
        "file_id": doc_id,
        "count": len(entries),
        "entries": entries,
    }


@router.post(
    "/{doc_id}/custody/attest",
    summary="Record a custody attestation for a document",
)
async def attest_custody(
    doc_id: str,
    request: CustodyAttestationRequest,
    forensics_service: ForensicsService = Depends(get_forensics_service),
):
    entry = forensics_service.record_custody_attestation(
        file_id=doc_id,
        provider=request.provider,
        account_ref=request.account_ref,
        external_ref=request.external_ref,
        notes=request.notes,
    )
    return {
        "file_id": doc_id,
        "entry": entry,
    }
