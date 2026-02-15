from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from backend.app.config import Settings
from backend.app.services.court_integration import CourtIntegrationService, CourtSearchPayload


@pytest.fixture()
def court_service(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> CourtIntegrationService:
    settings = Settings()
    settings.court_payment_ledger_path = tmp_path / "court_payments" / "ledger.jsonl"
    settings.settings_store_path = tmp_path / "settings" / "settings.enc.json"
    settings.manifest_encryption_key_path = tmp_path / "settings" / "manifest.key"
    settings.pacer_endpoint = "https://example.test/pacer"
    settings.unicourt_endpoint = "https://example.test/unicourt"
    settings.lacs_endpoint = "https://example.test/lacs"
    settings.prepare_directories()

    service = CourtIntegrationService(settings=settings)

    def _credentials() -> dict[str, str | None]:
        return {
            "courtlistener_token": None,
            "caselaw_api_key": None,
            "pacer_api_key": "pacer-key",
            "unicourt_api_key": "unicourt-key",
            "lacs_api_key": "lacs-key",
        }

    async def _fake_request_json(**_: object) -> dict[str, object]:
        return {
            "results": [
                {
                    "id": "row-1",
                    "title": "Order Granting Motion",
                    "case_name": "Acme v. Beta",
                    "court": "Superior Court",
                    "jurisdiction": "CA",
                    "docket_number": "24-CV-1100",
                    "date_filed": "2026-02-14",
                    "summary": "Motion granted with findings.",
                    "url": "https://example.test/doc/row-1",
                }
            ]
        }

    monkeypatch.setattr(service, "_credential_state", _credentials)
    monkeypatch.setattr(service, "_request_json", _fake_request_json)
    return service


def test_paid_provider_requires_authorization_then_returns_live_records(
    court_service: CourtIntegrationService,
) -> None:
    first = asyncio.run(
        court_service.search(
            CourtSearchPayload(
                provider="pacer",
                query="recent motion ruling",
                case_id="CASE-042",
                jurisdiction="CA",
                limit=5,
            )
        )
    )
    assert first["payment_queue"]["pending"] == 1
    queue_id = first["payment_queue"]["queue_ids"][0]

    approval = court_service.authorize_payment(queue_id=queue_id, max_amount_cents=2000)
    assert approval["status"] == "authorized"
    assert approval["payment_token"]

    second = asyncio.run(
        court_service.search(
            CourtSearchPayload(
                provider="pacer",
                query="recent motion ruling",
                case_id="CASE-042",
                jurisdiction="CA",
                limit=5,
                payment_token=approval["payment_token"],
            )
        )
    )
    assert second["results"]
    metadata = second["results"][0]["metadata"]
    assert metadata["charge_required"] is True
    assert metadata["charge_authorized"] is True
    assert metadata["mode"] == "live-authorized"

    consumed = court_service.list_payment_queue(case_id="CASE-042", statuses=("consumed",))
    assert any(item["queue_id"] == queue_id for item in consumed["items"])


def test_lacs_scrape_returns_docket_and_calendar_entries(
    court_service: CourtIntegrationService,
) -> None:
    initial = asyncio.run(court_service.scrape_lacs(case_id="CASE-777", jurisdiction="CA", limit=4))
    assert initial["payment_queue"]["pending"] == 1
    queue_id = initial["payment_queue"]["queue_ids"][0]

    approval = court_service.authorize_payment(queue_id=queue_id, max_amount_cents=2000)
    live = asyncio.run(
        court_service.scrape_lacs(
            case_id="CASE-777",
            jurisdiction="CA",
            limit=4,
            payment_token=approval["payment_token"],
        )
    )

    assert live["records"]
    assert live["docket_entries"]
    assert live["calendar_entries"]
    assert live["graph_ingestion"]["nodes_upserted"] >= 0


def test_leginfo_provider_returns_statute_records(court_service: CourtIntegrationService) -> None:
    payload = asyncio.run(
        court_service.search(
            CourtSearchPayload(
                provider="leginfo",
                query="civil discovery sanctions",
                case_id="CASE-STATUTE",
                jurisdiction="CA",
                limit=3,
            )
        )
    )
    assert payload["provider"] == "leginfo"
    assert len(payload["results"]) == 3
    assert all(row["source_url"] for row in payload["results"])
    assert payload["payment_queue"]["pending"] == 0
