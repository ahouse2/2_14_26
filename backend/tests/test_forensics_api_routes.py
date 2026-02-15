from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app.api import forensics as forensics_api


class _StubForensicsService:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    @staticmethod
    def _payload(kind: str, doc_id: str) -> dict:
        return {
            "summary": f"{kind}:{doc_id}",
            "data": {"kind": kind},
            "metadata": {"doc_id": doc_id},
            "signals": [],
            "stages": [],
            "fallback_applied": False,
            "schema_version": "test",
            "generated_at": None,
        }

    def get_document_forensics(self, doc_id: str) -> dict:
        self.calls.append(("document", doc_id))
        return self._payload("document", doc_id)

    def get_image_forensics(self, doc_id: str) -> dict:
        self.calls.append(("image", doc_id))
        return self._payload("image", doc_id)

    def get_financial_forensics(self, doc_id: str) -> dict:
        self.calls.append(("financial", doc_id))
        return self._payload("financial", doc_id)

    def list_artifact_history(self, file_id: str, artifact: str | None = None, limit: int = 40) -> list[dict]:
        return [
            {
                "index": 1,
                "timestamp": "2026-02-15T00:00:00Z",
                "artifact": artifact or "document",
                "action": "persist:document",
                "checksum_sha256": "abc123",
                "report_path": f"/tmp/{file_id}/report.json",
            }
        ][:limit]

    def export_artifact(self, file_id: str, artifact: str) -> dict:
        return {
            "file_id": file_id,
            "artifact": artifact,
            "exported_at": "2026-02-15T00:00:00Z",
            "report": self._payload(artifact, file_id),
        }

    def list_custody_attestations(self, file_id: str, limit: int = 40) -> list[dict]:
        return [
            {
                "index": 5,
                "timestamp": "2026-02-15T12:00:00Z",
                "provider": "coinbase",
                "account_ref": "acct-1",
                "external_ref": "tx-1",
                "notes": "",
                "digest": "digest-1",
            }
        ][:limit]

    def record_custody_attestation(
        self,
        file_id: str,
        provider: str,
        account_ref: str,
        external_ref: str,
        notes: str | None = None,
    ) -> dict:
        return {
            "index": 6,
            "timestamp": "2026-02-15T12:05:00Z",
            "provider": provider,
            "account_ref": account_ref,
            "external_ref": external_ref,
            "notes": notes or "",
            "digest": "digest-2",
        }


def _make_client(stub: _StubForensicsService) -> TestClient:
    app = FastAPI()
    app.include_router(forensics_api.router, prefix="/forensics")
    app.dependency_overrides[forensics_api.get_forensics_service] = lambda: stub
    return TestClient(app)


def test_case_scoped_route_resolves_image_artifact_from_doc_type() -> None:
    stub = _StubForensicsService()
    client = _make_client(stub)

    response = client.get("/forensics/case-1/image/doc-1/forensics")

    assert response.status_code == 200
    assert response.json()["data"]["kind"] == "image"
    assert stub.calls == [("image", "doc-1")]


def test_case_scoped_route_honors_explicit_artifact_override() -> None:
    stub = _StubForensicsService()
    client = _make_client(stub)

    response = client.get(
        "/forensics/case-1/opposition_documents/doc-2/forensics",
        params={"artifact": "financial"},
    )

    assert response.status_code == 200
    assert response.json()["data"]["kind"] == "financial"
    assert stub.calls == [("financial", "doc-2")]


def test_direct_artifact_route_returns_document_payload() -> None:
    stub = _StubForensicsService()
    client = _make_client(stub)

    response = client.get("/forensics/artifact/document/doc-9")

    assert response.status_code == 200
    assert response.json()["data"]["kind"] == "document"
    assert stub.calls == [("document", "doc-9")]


def test_history_route_returns_entries() -> None:
    stub = _StubForensicsService()
    client = _make_client(stub)

    response = client.get("/forensics/doc-11/history", params={"artifact": "document", "limit": 5})

    assert response.status_code == 200
    payload = response.json()
    assert payload["file_id"] == "doc-11"
    assert payload["count"] == 1
    assert payload["entries"][0]["artifact"] == "document"


def test_export_route_returns_payload() -> None:
    stub = _StubForensicsService()
    client = _make_client(stub)

    response = client.get("/forensics/doc-12/export", params={"artifact": "financial"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["artifact"] == "financial"
    assert payload["report"]["data"]["kind"] == "financial"


def test_list_custody_route_returns_entries() -> None:
    stub = _StubForensicsService()
    client = _make_client(stub)

    response = client.get("/forensics/doc-13/custody", params={"limit": 5})

    assert response.status_code == 200
    payload = response.json()
    assert payload["file_id"] == "doc-13"
    assert payload["count"] == 1
    assert payload["entries"][0]["provider"] == "coinbase"


def test_attest_custody_route_records_entry() -> None:
    stub = _StubForensicsService()
    client = _make_client(stub)

    response = client.post(
        "/forensics/doc-13/custody/attest",
        json={
            "provider": "coinbase",
            "account_ref": "acct-123",
            "external_ref": "tx-456",
            "notes": "proof attached",
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["file_id"] == "doc-13"
    assert payload["entry"]["provider"] == "coinbase"
    assert payload["entry"]["external_ref"] == "tx-456"
