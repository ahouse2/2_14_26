from __future__ import annotations

import hashlib
import json
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING, Any, Iterable, Sequence
from uuid import uuid4

import httpx

from ..config import Settings, get_settings
from ..storage.settings_store import SettingsStore

if TYPE_CHECKING:
    from .graph import GraphService

_PAID_PROVIDERS = {"pacer", "unicourt", "lacs"}
_PAYMENT_TOKEN_TTL_MINUTES = 20
_PAYMENT_DEFAULT_STATUS_FILTER = ("pending", "authorized")
_PROVIDER_ESTIMATED_CENTS = {
    "pacer": 40,
    "unicourt": 30,
    "lacs": 20,
}


@dataclass(slots=True)
class CourtSearchPayload:
    provider: str
    query: str
    case_id: str | None = None
    jurisdiction: str | None = None
    limit: int = 8
    payment_token: str | None = None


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
        self._payment_lock = Lock()
        self._payment_ledger_path = Path(self.settings.court_payment_ledger_path).expanduser().resolve()
        self._payment_ledger_path.parent.mkdir(parents=True, exist_ok=True)
        if not self._payment_ledger_path.exists():
            self._payment_ledger_path.write_text("", encoding="utf-8")

    def provider_status(self) -> dict[str, Any]:
        credentials = self._credential_state()
        providers = []
        for provider_id in ("courtlistener", "caselaw", "pacer", "unicourt", "lacs", "leginfo"):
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
            payment_token=payload.payment_token,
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
            "payment_queue": self._extract_payment_queue(records),
            "graph_ingestion": graph_summary,
        }

    async def sync_status(self, case_id: str, jurisdiction: str | None = None) -> dict[str, Any]:
        credentials = self._credential_state()
        sync_started = datetime.now(timezone.utc)
        providers = ("courtlistener", "caselaw", "pacer", "unicourt", "lacs", "leginfo")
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
                payment_token=None,
            )

        combined = [item for items in all_results.values() for item in items]
        graph_summary = self._ingest_into_graph(
            provider="multi-provider-sync",
            case_anchor=case_id,
            jurisdiction=jurisdiction,
            records=combined,
        )

        queue_snapshot = self.list_payment_queue(case_id=case_id, statuses=_PAYMENT_DEFAULT_STATUS_FILTER)
        summary = queue_snapshot.get("summary", {}) if isinstance(queue_snapshot, dict) else {}
        pending = int(summary.get("pending", 0))
        authorized = int(summary.get("authorized", 0))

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

    async def scrape_lacs(
        self,
        *,
        case_id: str,
        jurisdiction: str | None = None,
        limit: int = 12,
        payment_token: str | None = None,
    ) -> dict[str, Any]:
        credentials = self._credential_state()
        query = f"{case_id} {jurisdiction or ''} calendar docket hearing filing minute order".strip()
        records = await self._fetch_provider_records(
            provider="lacs",
            query=query,
            case_id=case_id,
            jurisdiction=jurisdiction,
            limit=max(1, min(limit, 50)),
            credentials=credentials,
            payment_token=payment_token,
        )
        graph_summary = self._ingest_into_graph(
            provider="lacs",
            case_anchor=case_id,
            jurisdiction=jurisdiction,
            records=records,
        )

        docket_entries: list[dict[str, Any]] = []
        calendar_entries: list[dict[str, Any]] = []
        for index, item in enumerate(records):
            filed_at = self._first_text(item.get("date_filed"), item.get("date"))
            title = self._first_text(item.get("title"), item.get("case_name"), f"LACS item {index + 1}")
            docket_entries.append(
                {
                    "entry_id": f"docket-{index + 1}",
                    "title": title,
                    "docket_number": item.get("docket_number"),
                    "filed_at": filed_at,
                    "source_url": item.get("source_url"),
                }
            )
            if filed_at:
                calendar_entries.append(
                    {
                        "event_id": f"calendar-{index + 1}",
                        "date": filed_at,
                        "label": title,
                        "case_id": item.get("case_id") or case_id,
                    }
                )

        payment_queue = self._extract_payment_queue(records)
        return {
            "provider": "lacs",
            "case_id": case_id,
            "jurisdiction": jurisdiction or "CA",
            "query": query,
            "records": records,
            "docket_entries": docket_entries,
            "calendar_entries": calendar_entries,
            "payment_queue": payment_queue,
            "graph_ingestion": graph_summary,
        }

    def list_payment_queue(
        self,
        *,
        case_id: str | None = None,
        statuses: Sequence[str] = _PAYMENT_DEFAULT_STATUS_FILTER,
    ) -> dict[str, Any]:
        normalized_statuses = {item.strip().lower() for item in statuses if item and item.strip()}
        states = list(self._load_payment_states().values())
        states.sort(
            key=lambda item: self._parse_iso(item.get("updated_at") or item.get("created_at")) or datetime.min.replace(tzinfo=timezone.utc),
            reverse=True,
        )

        items: list[dict[str, Any]] = []
        summary: dict[str, int] = {"pending": 0, "authorized": 0, "consumed": 0, "expired": 0, "rejected": 0}
        now = datetime.now(timezone.utc)

        for state in states:
            status = str(state.get("status") or "pending").lower()
            if status == "authorized" and self._is_authorization_expired(state, now=now):
                status = "expired"
            summary[status] = summary.get(status, 0) + 1

            state_case_id = self._first_text(state.get("case_id"))
            if case_id and state_case_id != case_id:
                continue
            if normalized_statuses and status not in normalized_statuses:
                continue

            items.append(
                {
                    "queue_id": state.get("queue_id"),
                    "provider": state.get("provider"),
                    "case_id": state_case_id,
                    "jurisdiction": state.get("jurisdiction"),
                    "query": state.get("query"),
                    "estimate_cents": int(state.get("estimate_cents") or 0),
                    "status": status,
                    "created_at": state.get("created_at"),
                    "updated_at": state.get("updated_at"),
                    "token_expires_at": state.get("token_expires_at"),
                }
            )

        return {
            "items": items,
            "summary": summary,
        }

    def authorize_payment(
        self,
        *,
        queue_id: str,
        max_amount_cents: int | None = None,
        approved_by: str | None = None,
    ) -> dict[str, Any]:
        states = self._load_payment_states()
        state = states.get(queue_id)
        if state is None:
            raise ValueError(f"Unknown payment queue id '{queue_id}'")

        status = str(state.get("status") or "pending").lower()
        now = datetime.now(timezone.utc)

        if status == "authorized" and not self._is_authorization_expired(state, now=now):
            return self._authorize_response(state)

        if status not in {"pending", "authorized"}:
            raise ValueError(f"Queue entry '{queue_id}' is not pending authorization")

        estimate = int(state.get("estimate_cents") or 0)
        if max_amount_cents is not None and estimate > max_amount_cents:
            raise ValueError(
                f"Estimated charge ({estimate} cents) exceeds approved cap ({max_amount_cents} cents)"
            )

        token = secrets.token_urlsafe(24)
        expires_at = now + timedelta(minutes=_PAYMENT_TOKEN_TTL_MINUTES)
        next_state = dict(state)
        next_state.update(
            {
                "status": "authorized",
                "payment_token": token,
                "token_expires_at": expires_at.isoformat(),
                "authorized_at": now.isoformat(),
                "approved_by": approved_by or "manual-operator",
                "updated_at": now.isoformat(),
            }
        )
        self._append_payment_state(next_state)
        return self._authorize_response(next_state)

    async def _fetch_provider_records(
        self,
        *,
        provider: str,
        query: str,
        case_id: str | None,
        jurisdiction: str | None,
        limit: int,
        credentials: dict[str, str | None],
        payment_token: str | None,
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

        if provider == "leginfo":
            records = self._leginfo_records(query=query, case_id=case_id, jurisdiction=jurisdiction, limit=limit)
            if records:
                return records
            return self._fallback_records(provider, query, case_id, jurisdiction, limit, live=False)

        endpoint = {
            "pacer": self.settings.pacer_endpoint,
            "unicourt": self.settings.unicourt_endpoint,
            "lacs": self.settings.lacs_endpoint,
        }.get(provider)
        token = credentials.get(f"{provider}_api_key")
        if not endpoint or not token:
            return self._fallback_records(
                provider,
                query,
                case_id,
                jurisdiction,
                limit,
                live=False,
                reason="Provider endpoint/API key not configured.",
            )

        queue_item = self._ensure_payment_request(
            provider=provider,
            query=query,
            case_id=case_id,
            jurisdiction=jurisdiction,
            limit=limit,
        )

        auth_state = self._validate_payment_token(
            provider=provider,
            query=query,
            case_id=case_id,
            jurisdiction=jurisdiction,
            limit=limit,
            payment_token=payment_token,
        )
        if auth_state is None:
            return self._fallback_records(
                provider,
                query,
                case_id,
                jurisdiction,
                limit,
                live=True,
                payment_queue_id=str(queue_item.get("queue_id") or ""),
                reason="Payment authorization required for this provider query.",
            )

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
        self._mark_payment_consumed(
            queue_id=str(auth_state.get("queue_id") or ""),
            payment_token=str(auth_state.get("payment_token") or ""),
        )

        records = self._normalise_records(
            provider=provider,
            payload=payload,
            case_id=case_id,
            jurisdiction=jurisdiction,
            limit=limit,
        )
        if not records:
            return self._fallback_records(
                provider,
                query,
                case_id,
                jurisdiction,
                limit,
                live=True,
                payment_queue_id=str(auth_state.get("queue_id") or ""),
                reason="Query succeeded but returned no records.",
                charge_authorized=True,
            )

        queue_id = str(auth_state.get("queue_id") or "")
        for record in records:
            metadata = record.get("metadata")
            if not isinstance(metadata, dict):
                metadata = {}
                record["metadata"] = metadata
            metadata["charge_required"] = True
            metadata["charge_authorized"] = True
            metadata["payment_queue_id"] = queue_id
            metadata["mode"] = "live-authorized"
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

    def _leginfo_records(
        self,
        *,
        query: str,
        case_id: str | None,
        jurisdiction: str | None,
        limit: int,
    ) -> list[dict[str, Any]]:
        query_text = (query or "").strip()
        topic = query_text if query_text else "California statutes"
        base_url = "https://leginfo.legislature.ca.gov/faces/codes.xhtml"
        rows = [
            {
                "title": "California Code of Civil Procedure",
                "excerpt": f"Relevant statute lookup for: {topic}",
                "docket": "CCP",
            },
            {
                "title": "California Evidence Code",
                "excerpt": f"Evidence authority scan for: {topic}",
                "docket": "EVID",
            },
            {
                "title": "California Civil Code",
                "excerpt": f"Substantive authority scan for: {topic}",
                "docket": "CIV",
            },
        ]
        records: list[dict[str, Any]] = []
        for index, row in enumerate(rows[:limit]):
            records.append(
                {
                    "provider": "leginfo",
                    "title": row["title"],
                    "case_id": case_id or "STATUTE-REFERENCE",
                    "case_name": row["title"],
                    "court": "California Legislature",
                    "jurisdiction": jurisdiction or "CA",
                    "docket_number": row["docket"],
                    "date_filed": datetime.now(timezone.utc).date().isoformat(),
                    "excerpt": row["excerpt"],
                    "source_url": base_url,
                    "metadata": {
                        "mode": "statute-reference",
                        "charge_required": False,
                        "charge_authorized": True,
                        "raw_id": f"leginfo-{index + 1}",
                    },
                }
            )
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
        payment_queue_id: str | None = None,
        reason: str | None = None,
        charge_authorized: bool = False,
    ) -> list[dict[str, Any]]:
        mode = "fallback-live" if live else "fallback-offline"
        charge_required = provider in _PAID_PROVIDERS
        fallback_excerpt = f"Fallback result for query '{query}'. Configure provider credentials for live fetches."
        if reason:
            fallback_excerpt = reason
        metadata: dict[str, Any] = {
            "mode": mode,
            "charge_required": charge_required,
            "charge_authorized": charge_authorized if charge_required else True,
        }
        if payment_queue_id:
            metadata["payment_queue_id"] = payment_queue_id
        if reason:
            metadata["reason"] = reason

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
                "excerpt": fallback_excerpt,
                "source_url": None,
                "metadata": metadata,
            }
        ][:limit]

    def _extract_payment_queue(self, records: Iterable[dict[str, Any]]) -> dict[str, Any]:
        pending = 0
        authorized = 0
        queue_ids: list[str] = []
        seen: set[str] = set()
        for record in records:
            metadata = record.get("metadata")
            if not isinstance(metadata, dict):
                continue
            if not metadata.get("charge_required"):
                continue
            if metadata.get("charge_authorized"):
                authorized += 1
            else:
                pending += 1
            queue_id = self._first_text(metadata.get("payment_queue_id"))
            if queue_id and queue_id not in seen:
                seen.add(queue_id)
                queue_ids.append(queue_id)
        return {
            "pending": pending,
            "authorized": authorized,
            "total": pending + authorized,
            "queue_ids": queue_ids,
        }

    def _estimate_charge_cents(self, *, provider: str, limit: int) -> int:
        unit_cost = _PROVIDER_ESTIMATED_CENTS.get(provider, 25)
        estimate = unit_cost * max(1, min(limit, 25))
        return max(100, min(5000, estimate))

    def _payment_request_hash(
        self,
        *,
        provider: str,
        query: str,
        case_id: str | None,
        jurisdiction: str | None,
        limit: int,
    ) -> str:
        joined = "|".join(
            [
                provider.strip().lower(),
                (case_id or "").strip().upper(),
                (jurisdiction or "").strip().upper(),
                query.strip().lower(),
                str(limit),
            ]
        )
        return hashlib.sha1(joined.encode("utf-8")).hexdigest()

    def _load_payment_states(self) -> dict[str, dict[str, Any]]:
        with self._payment_lock:
            if not self._payment_ledger_path.exists():
                return {}
            lines = self._payment_ledger_path.read_text(encoding="utf-8").splitlines()

        states: dict[str, dict[str, Any]] = {}
        for line in lines:
            if not line.strip():
                continue
            try:
                payload = json.loads(line)
            except json.JSONDecodeError:
                continue
            if not isinstance(payload, dict):
                continue
            queue_id = self._first_text(payload.get("queue_id"))
            if not queue_id:
                continue
            states[queue_id] = payload
        return states

    def _append_payment_state(self, state: dict[str, Any]) -> None:
        payload = dict(state)
        payload.setdefault("event_id", f"payevt-{uuid4().hex[:12]}")
        payload.setdefault("created_at", datetime.now(timezone.utc).isoformat())
        payload["updated_at"] = datetime.now(timezone.utc).isoformat()
        line = json.dumps(payload, separators=(",", ":"))
        with self._payment_lock:
            with self._payment_ledger_path.open("a", encoding="utf-8") as handle:
                handle.write(line + "\n")

    def _ensure_payment_request(
        self,
        *,
        provider: str,
        query: str,
        case_id: str | None,
        jurisdiction: str | None,
        limit: int,
    ) -> dict[str, Any]:
        request_hash = self._payment_request_hash(
            provider=provider,
            query=query,
            case_id=case_id,
            jurisdiction=jurisdiction,
            limit=limit,
        )
        now = datetime.now(timezone.utc)
        states = self._load_payment_states()
        for state in states.values():
            if state.get("request_hash") != request_hash:
                continue
            status = str(state.get("status") or "pending").lower()
            if status == "pending":
                return state
            if status == "authorized" and not self._is_authorization_expired(state, now=now):
                return state

        queue_id = f"cq-{uuid4().hex[:12]}"
        state = {
            "queue_id": queue_id,
            "status": "pending",
            "provider": provider,
            "query": query,
            "case_id": case_id,
            "jurisdiction": jurisdiction,
            "request_hash": request_hash,
            "estimate_cents": self._estimate_charge_cents(provider=provider, limit=limit),
            "created_at": now.isoformat(),
        }
        self._append_payment_state(state)
        return state

    def _validate_payment_token(
        self,
        *,
        provider: str,
        query: str,
        case_id: str | None,
        jurisdiction: str | None,
        limit: int,
        payment_token: str | None,
    ) -> dict[str, Any] | None:
        token = (payment_token or "").strip()
        if not token:
            return None
        request_hash = self._payment_request_hash(
            provider=provider,
            query=query,
            case_id=case_id,
            jurisdiction=jurisdiction,
            limit=limit,
        )
        now = datetime.now(timezone.utc)
        states = self._load_payment_states()
        for state in states.values():
            if state.get("request_hash") != request_hash:
                continue
            if str(state.get("status") or "").lower() != "authorized":
                continue
            if str(state.get("payment_token") or "") != token:
                continue
            if self._is_authorization_expired(state, now=now):
                self._mark_payment_expired(queue_id=str(state.get("queue_id") or ""))
                return None
            return state
        return None

    def _mark_payment_consumed(self, *, queue_id: str, payment_token: str) -> None:
        if not queue_id:
            return
        state = self._load_payment_states().get(queue_id)
        if not state:
            return
        if str(state.get("status") or "").lower() != "authorized":
            return
        if str(state.get("payment_token") or "") != payment_token:
            return
        next_state = dict(state)
        next_state.update(
            {
                "status": "consumed",
                "consumed_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        self._append_payment_state(next_state)

    def _mark_payment_expired(self, *, queue_id: str) -> None:
        if not queue_id:
            return
        state = self._load_payment_states().get(queue_id)
        if not state:
            return
        if str(state.get("status") or "").lower() != "authorized":
            return
        next_state = dict(state)
        next_state.update(
            {
                "status": "expired",
                "expired_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        self._append_payment_state(next_state)

    def _is_authorization_expired(self, state: dict[str, Any], *, now: datetime | None = None) -> bool:
        expires_at = self._parse_iso(state.get("token_expires_at"))
        if expires_at is None:
            return True
        reference = now or datetime.now(timezone.utc)
        return expires_at <= reference

    def _authorize_response(self, state: dict[str, Any]) -> dict[str, Any]:
        return {
            "queue_id": state.get("queue_id"),
            "provider": state.get("provider"),
            "case_id": state.get("case_id"),
            "jurisdiction": state.get("jurisdiction"),
            "query": state.get("query"),
            "estimate_cents": int(state.get("estimate_cents") or 0),
            "status": state.get("status"),
            "payment_token": state.get("payment_token"),
            "token_expires_at": state.get("token_expires_at"),
            "authorized_at": state.get("authorized_at"),
        }

    @staticmethod
    def _parse_iso(value: Any) -> datetime | None:
        if not isinstance(value, str) or not value.strip():
            return None
        try:
            parsed = datetime.fromisoformat(value)
        except ValueError:
            return None
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=timezone.utc)
        return parsed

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
        try:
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
        except Exception:
            # Court sync should remain available even if graph backend is offline.
            return {"nodes_upserted": 0, "edges_upserted": 0}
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
        if provider_id == "leginfo":
            return True, None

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
        if normalized in {"ca-leginfo", "leg_info", "ca_leginfo"}:
            return "leginfo"
        return normalized or "courtlistener"


@lru_cache
def get_court_integration_service() -> CourtIntegrationService:
    return CourtIntegrationService()
