from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
from typing import TYPE_CHECKING, Any, Iterable

import httpx

from ..config import Settings, get_settings
from ..storage.settings_store import SettingsStore

if TYPE_CHECKING:
    from .graph import GraphService

_PAID_PROVIDERS = {"pacer", "unicourt", "lacs"}


@dataclass(slots=True)
class CourtSearchPayload:
    provider: str
    query: str
    case_id: str | None = None
    jurisdiction: str | None = None
    limit: int = 8


class CourtIntegrationService:
    """Fetches court records and maps results into the knowledge graph."""

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        graph_service: "GraphService | None" = None,
    ) -> None:
        self.settings = settings or get_settings()
        self._graph_service = graph_service
        self._store = SettingsStore(
            self.settings.settings_store_path,
            self.settings.manifest_encryption_key_path,
        )

    def provider_status(self) -> dict[str, Any]:
        credentials = self._credential_state()
        providers = []
        for provider_id in ("courtlistener", "caselaw", "pacer", "unicourt", "lacs"):
            ready, reason = self._provider_readiness(provider_id, credentials)
            providers.append({"provider_id": provider_id, "ready": ready, "reason": reason})
        return {"providers": providers}

    async def search(self, payload: CourtSearchPayload) -> dict[str, Any]:
        provider = self._normalise_provider(payload.provider)
        credentials = self._credential_state()
        records = await self._fetch_provider_records(
            provider=provider,
            query=payload.query,
            case_id=payload.case_id,
            jurisdiction=payload.jurisdiction,
            limit=payload.limit,
            credentials=credentials,
        )
        graph_summary = self._ingest_into_graph(
            provider=provider,
            case_anchor=payload.case_id,
            jurisdiction=payload.jurisdiction,
            records=records,
        )
        return {
            "query": payload.query,
            "provider": provider,
            "results": records,
            "graph_ingestion": graph_summary,
        }

    async def sync_status(self, case_id: str, jurisdiction: str | None = None) -> dict[str, Any]:
        credentials = self._credential_state()
        sync_started = datetime.now(timezone.utc)
        providers = ("courtlistener", "caselaw", "pacer", "unicourt", "lacs")
        all_results: dict[str, list[dict[str, Any]]] = {}
        for provider in providers:
            ready, _ = self._provider_readiness(provider, credentials)
            if provider in _PAID_PROVIDERS and not ready:
                all_results[provider] = []
                continue
            query = f"{case_id} {jurisdiction or ''} ruling order docket".strip()
            all_results[provider] = await self._fetch_provider_records(
                provider=provider,
                query=query,
                case_id=case_id,
                jurisdiction=jurisdiction,
                limit=6,
                credentials=credentials,
            )

        combined = [item for items in all_results.values() for item in items]
        graph_summary = self._ingest_into_graph(
            provider="multi-provider-sync",
            case_anchor=case_id,
            jurisdiction=jurisdiction,
            records=combined,
        )
        pending = 0
        authorized = 0
        for record in combined:
            metadata = record.get("metadata") or {}
            if not isinstance(metadata, dict):
                continue
            if metadata.get("charge_required"):
                if metadata.get("charge_authorized"):
                    authorized += 1
                else:
                    pending += 1
        cases = []
        for provider, items in all_results.items():
            latest = None
            for item in items:
                candidate = item.get("date_filed") or item.get("date")
                if isinstance(candidate, str):
                    latest = candidate
                    break
            cases.append(
                {
                    "provider": provider,
                    "case_id": case_id,
                    "documents_found": len(items),
                    "latest_filed_at": latest,
                }
            )
        return {
            "case_id": case_id,
            "jurisdiction": jurisdiction or "CA",
            "status": "completed",
            "started_at": sync_started.isoformat(),
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "payment_queue": {
                "pending": pending,
                "authorized": authorized,
                "total": pending + authorized,
            },
            "cases": cases,
            "graph_ingestion": graph_summary,
        }

    async def _fetch_provider_records(
        self,
        *,
        provider: str,
        query: str,
        case_id: str | None,
        jurisdiction: str | None,
        limit: int,
        credentials: dict[str, str | None],
    ) -> list[dict[str, Any]]:
        limit = max(1, min(limit, 50))
        if provider == "courtlistener":
            payload = await self._request_json(
                endpoint=self.settings.courtlistener_endpoint,
                params={"q": query, "page_size": limit},
                token=credentials.get("courtlistener_token"),
                token_prefix="Token",
            )
            records = self._normalise_records(
                provider=provider,
                payload=payload,
                case_id=case_id,
                jurisdiction=jurisdiction,
                limit=limit,
            )
            if not records:
                return self._fallback_records(provider, query, case_id, jurisdiction, limit, live=False)
            return records
        if provider == "caselaw":
            payload = await self._request_json(
                endpoint=self.settings.caselaw_endpoint,
                params={"search": query, "page_size": limit},
                token=credentials.get("caselaw_api_key"),
                token_prefix="Token",
            )
            records = self._normalise_records(
                provider=provider,
                payload=payload,
                case_id=case_id,
                jurisdiction=jurisdiction,
                limit=limit,
            )
            if not records:
                return self._fallback_records(provider, query, case_id, jurisdiction, limit, live=False)
            return records

        endpoint = {
            "pacer": self.settings.pacer_endpoint,
            "unicourt": self.settings.unicourt_endpoint,
            "lacs": self.settings.lacs_endpoint,
        }.get(provider)
        token = credentials.get(f"{provider}_api_key")
        if not endpoint or not token:
            return self._fallback_records(provider, query, case_id, jurisdiction, limit, live=False)
        payload = await self._request_json(
            endpoint=endpoint,
            params={
                "q": query,
                "query": query,
                "jurisdiction": jurisdiction,
                "case_id": case_id,
                "limit": limit,
            },
            token=token,
            token_prefix="Bearer",
        )
        records = self._normalise_records(
            provider=provider,
            payload=payload,
            case_id=case_id,
            jurisdiction=jurisdiction,
            limit=limit,
        )
        if not records:
            return self._fallback_records(provider, query, case_id, jurisdiction, limit, live=True)
        return records

    async def _request_json(
        self,
        *,
        endpoint: str | None,
        params: dict[str, Any],
        token: str | None,
        token_prefix: str,
    ) -> dict[str, Any] | list[Any]:
        if not endpoint:
            return {}
        headers = {"Accept": "application/json", "User-Agent": "CoCounsel-CourtSync/1.0"}
        if token:
            headers["Authorization"] = f"{token_prefix} {token}"
        clean_params = {key: value for key, value in params.items() if value not in (None, "")}
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                response = await client.get(endpoint, params=clean_params, headers=headers)
                if response.status_code >= 400:
                    return {"error": {"status_code": response.status_code, "message": response.text[:500]}}
                return response.json()
        except Exception:
            return {}

    def _normalise_records(
        self,
        *,
        provider: str,
        payload: dict[str, Any] | list[Any],
        case_id: str | None,
        jurisdiction: str | None,
        limit: int,
    ) -> list[dict[str, Any]]:
        if isinstance(payload, list):
            rows = payload
        else:
            rows = (
                payload.get("results")
                or payload.get("items")
                or payload.get("data")
                or payload.get("rows")
                or []
            )
        if not isinstance(rows, list):
            return []

        records: list[dict[str, Any]] = []
        for item in rows:
            if not isinstance(item, dict):
                continue
            title = self._first_text(
                item.get("title"),
                item.get("case_name"),
                item.get("name"),
                item.get("caption"),
            )
            case_name = self._first_text(item.get("case_name"), item.get("name"), title)
            source_url = self._first_text(item.get("source_url"), item.get("absolute_url"), item.get("url"))
            record_case_id = self._first_text(
                item.get("case_id"),
                item.get("cluster"),
                item.get("id"),
                case_id,
            ) or "UNKNOWN-CASE"
            docket = self._first_text(item.get("docket_number"), item.get("docket"))
            date_filed = self._first_text(item.get("date_filed"), item.get("date"))
            excerpt = self._first_text(
                item.get("excerpt"),
                item.get("snippet"),
                item.get("summary"),
                item.get("plain_text"),
            )
            charge_required = provider in _PAID_PROVIDERS
            charge_authorized = False if charge_required else True
            records.append(
                {
                    "provider": provider,
                    "title": title or f"{provider.upper()} court record",
                    "case_id": record_case_id,
                    "case_name": case_name,
                    "court": self._first_text(item.get("court"), item.get("court_name")),
                    "jurisdiction": self._first_text(item.get("jurisdiction"), jurisdiction),
                    "docket_number": docket,
                    "date_filed": date_filed,
                    "excerpt": excerpt,
                    "source_url": source_url,
                    "metadata": {
                        "mode": "live",
                        "charge_required": charge_required,
                        "charge_authorized": charge_authorized,
                        "raw_id": self._first_text(item.get("id"), item.get("cluster"), source_url),
                    },
                }
            )
            if len(records) >= limit:
                break
        return records

    def _fallback_records(
        self,
        provider: str,
        query: str,
        case_id: str | None,
        jurisdiction: str | None,
        limit: int,
        *,
        live: bool,
    ) -> list[dict[str, Any]]:
        mode = "fallback-live" if live else "fallback-offline"
        charge_required = provider in _PAID_PROVIDERS
        return [
            {
                "provider": provider,
                "title": f"{provider.upper()} placeholder ruling",
                "case_id": case_id or f"{provider.upper()}-CASE-001",
                "case_name": f"{provider.title()} v. Example",
                "court": "Trial Court",
                "jurisdiction": jurisdiction or "CA",
                "docket_number": "24-CV-0199",
                "date_filed": datetime.now(timezone.utc).date().isoformat(),
                "excerpt": f"Fallback result for query '{query}'. Configure provider credentials for live fetches.",
                "source_url": None,
                "metadata": {
                    "mode": mode,
                    "charge_required": charge_required,
                    "charge_authorized": False,
                },
            }
        ][:limit]

    def _ingest_into_graph(
        self,
        *,
        provider: str,
        case_anchor: str | None,
        jurisdiction: str | None,
        records: Iterable[dict[str, Any]],
    ) -> dict[str, int]:
        graph = self._get_graph_service()
        if graph is None:
            return {"nodes_upserted": 0, "edges_upserted": 0}
        rows = list(records)
        if not rows:
            return {"nodes_upserted": 0, "edges_upserted": 0}

        nodes_upserted = 0
        edges_upserted = 0
        provider_node_id = f"courtprovider::{self._slug(provider)}"
        graph.upsert_entity(
            provider_node_id,
            "CourtProvider",
            {"label": provider.upper(), "provider": provider},
        )
        nodes_upserted += 1

        matter_node_id = None
        if case_anchor:
            matter_node_id = f"matter::{self._slug(case_anchor)}"
            graph.upsert_entity(
                matter_node_id,
                "Matter",
                {"label": case_anchor, "case_id": case_anchor, "jurisdiction": jurisdiction},
            )
            nodes_upserted += 1

        for record in rows:
            record_case_id = str(record.get("case_id") or "UNKNOWN-CASE")
            case_node_id = f"courtcase::{self._slug(provider)}::{self._slug(record_case_id)}"
            citation_doc_id = (
                f"court::{self._slug(provider)}::{self._slug(record_case_id)}::{self._slug(str(record.get('docket_number') or record.get('title') or 'ruling'))}"
            )
            ruling_seed = str(record.get("source_url") or record.get("title") or citation_doc_id)
            ruling_hash = hashlib.sha1(ruling_seed.encode("utf-8")).hexdigest()[:16]
            ruling_node_id = f"courtruling::{self._slug(provider)}::{ruling_hash}"

            graph.upsert_entity(
                case_node_id,
                "CourtCase",
                {
                    "label": record.get("case_name") or record_case_id,
                    "case_id": record_case_id,
                    "court": record.get("court"),
                    "jurisdiction": record.get("jurisdiction") or jurisdiction,
                    "provider": provider,
                },
            )
            graph.upsert_entity(
                ruling_node_id,
                "CourtRuling",
                {
                    "label": record.get("title") or "Court ruling",
                    "summary": record.get("excerpt"),
                    "source_url": record.get("source_url"),
                    "date_filed": record.get("date_filed"),
                    "docket_number": record.get("docket_number"),
                    "provider": provider,
                    "citations": [citation_doc_id],
                },
            )
            nodes_upserted += 2

            edge_properties = {
                "doc_id": citation_doc_id,
                "citations": [citation_doc_id],
                "provider": provider,
                "source_url": record.get("source_url"),
            }
            graph.merge_relation(provider_node_id, "INDEXES", case_node_id, edge_properties)
            graph.merge_relation(case_node_id, "HAS_RULING", ruling_node_id, edge_properties)
            edges_upserted += 2
            if matter_node_id:
                graph.merge_relation(
                    matter_node_id,
                    "REFERENCES_CASE",
                    case_node_id,
                    {
                        "doc_id": citation_doc_id,
                        "citations": [citation_doc_id],
                        "provider": provider,
                    },
                )
                edges_upserted += 1
        return {"nodes_upserted": nodes_upserted, "edges_upserted": edges_upserted}

    def _get_graph_service(self) -> "GraphService | None":
        if self._graph_service is not None:
            return self._graph_service
        try:
            from .graph import get_graph_service

            self._graph_service = get_graph_service()
        except Exception:
            self._graph_service = None
        return self._graph_service

    def _provider_readiness(self, provider_id: str, credentials: dict[str, str | None]) -> tuple[bool, str | None]:
        if provider_id == "courtlistener":
            if self.settings.courtlistener_endpoint:
                return True, None
            return False, "CourtListener endpoint not configured"
        if provider_id == "caselaw":
            if self.settings.caselaw_endpoint:
                return True, None
            return False, "Case.law endpoint not configured"

        endpoint = {
            "pacer": self.settings.pacer_endpoint,
            "unicourt": self.settings.unicourt_endpoint,
            "lacs": self.settings.lacs_endpoint,
        }.get(provider_id)
        if not endpoint:
            return False, "Endpoint not configured"
        if not credentials.get(f"{provider_id}_api_key"):
            return False, "API key required"
        return True, None

    def _credential_state(self) -> dict[str, str | None]:
        payload = self._store.load()
        credentials = payload.get("credentials", {}) if isinstance(payload, dict) else {}
        result = {
            "courtlistener_token": self.settings.courtlistener_token,
            "caselaw_api_key": self.settings.caselaw_api_key,
            "pacer_api_key": None,
            "unicourt_api_key": None,
            "lacs_api_key": None,
        }
        if isinstance(credentials, dict):
            for key in result:
                raw = credentials.get(key)
                if isinstance(raw, str) and raw.strip():
                    result[key] = raw.strip()
        return result

    @staticmethod
    def _first_text(*values: Any) -> str | None:
        for value in values:
            if value is None:
                continue
            text = str(value).strip()
            if text:
                return text
        return None

    @staticmethod
    def _slug(value: str) -> str:
        return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "unknown"

    @staticmethod
    def _normalise_provider(provider: str) -> str:
        normalized = (provider or "").strip().lower()
        if normalized in {"court-listener", "court_listener"}:
            return "courtlistener"
        if normalized in {"case-law", "case_law"}:
            return "caselaw"
        return normalized or "courtlistener"


@lru_cache
def get_court_integration_service() -> CourtIntegrationService:
    return CourtIntegrationService()
