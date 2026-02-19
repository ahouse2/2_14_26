"""Provider health-check endpoint.

GET /api/providers/health  →  { "providers": { "<id>": { "status": "ok"|"unreachable"|"no_key", "latency_ms": int|null } } }

Pings each configured provider's base URL with a lightweight request and
returns reachability status for the Settings UI health indicators.
"""

from __future__ import annotations

import asyncio
import time
from typing import Any, Dict

import httpx
from fastapi import APIRouter, Depends

from ..config import Settings, get_settings

router = APIRouter()

# ── Provider probe configuration ─────────────────────────────

_PROVIDER_PROBES: Dict[str, Dict[str, Any]] = {
    "openrouter": {
        "display_name": "OpenRouter",
        "base_url_setting": "openrouter_base_url",
        "default_url": "https://openrouter.ai/api/v1",
        "probe_path": "/models",
        "key_setting": "openrouter_api_key",
        "signup_url": "https://openrouter.ai/keys",
    },
    "openai": {
        "display_name": "OpenAI",
        "base_url_setting": "openai_base_url",
        "default_url": "https://api.openai.com/v1",
        "probe_path": "/models",
        "key_setting": "openai_api_key",
        "signup_url": "https://platform.openai.com/api-keys",
    },
    "gemini": {
        "display_name": "Google Gemini",
        "base_url_setting": "gemini_base_url",
        "default_url": "https://generativelanguage.googleapis.com",
        "probe_path": "/v1beta/models",
        "key_setting": "gemini_api_key",
        "signup_url": "https://aistudio.google.com/apikey",
    },
    "ollama": {
        "display_name": "Ollama",
        "base_url_setting": "ollama_base_url",
        "default_url": "http://localhost:11434",
        "probe_path": "/api/tags",
        "key_setting": None,
        "signup_url": None,
        "setup_hint": "Install: curl -fsSL https://ollama.com/install.sh | sh\nThen run: ollama serve",
    },
    "lmstudio": {
        "display_name": "LM Studio",
        "base_url_setting": "lmstudio_base_url",
        "default_url": "http://localhost:1234",
        "probe_path": "/v1/models",
        "key_setting": None,
        "signup_url": None,
        "setup_hint": "Download from https://lmstudio.ai\nStart the local server from the LM Studio UI → Developer tab",
    },
    "localai": {
        "display_name": "LocalAI",
        "base_url_setting": "localai_base_url",
        "default_url": "http://localhost:8080",
        "probe_path": "/v1/models",
        "key_setting": None,
        "signup_url": None,
        "setup_hint": "Docker: docker run -p 8080:8080 localai/localai:latest",
    },
}

PROBE_TIMEOUT = 3.0  # seconds


async def _probe_provider(
    provider_id: str,
    probe: Dict[str, Any],
    settings: Settings,
) -> Dict[str, Any]:
    """Ping a single provider and return status dict."""
    base_url = getattr(settings, probe.get("base_url_setting", ""), None) or probe["default_url"]
    url = f"{base_url.rstrip('/')}{probe['probe_path']}"

    # Check for required key
    key_setting = probe.get("key_setting")
    api_key = None
    if key_setting:
        api_key = getattr(settings, key_setting, None)
        if not api_key:
            return {
                "status": "no_key",
                "latency_ms": None,
                "display_name": probe["display_name"],
                "signup_url": probe.get("signup_url"),
                "setup_hint": probe.get("setup_hint"),
            }

    headers = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    start = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=PROBE_TIMEOUT) as client:
            resp = await client.get(url, headers=headers)
            latency = round((time.monotonic() - start) * 1000)
            return {
                "status": "ok" if resp.status_code < 500 else "unreachable",
                "latency_ms": latency,
                "display_name": probe["display_name"],
                "signup_url": probe.get("signup_url"),
                "setup_hint": probe.get("setup_hint"),
            }
    except (httpx.ConnectError, httpx.TimeoutException, httpx.RequestError):
        latency = round((time.monotonic() - start) * 1000)
        return {
            "status": "unreachable",
            "latency_ms": latency,
            "display_name": probe["display_name"],
            "signup_url": probe.get("signup_url"),
            "setup_hint": probe.get("setup_hint"),
        }


@router.get("/providers/health")
async def get_provider_health(
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    """Return health status for all configured providers."""
    tasks = {
        pid: _probe_provider(pid, probe, settings)
        for pid, probe in _PROVIDER_PROBES.items()
    }
    results = await asyncio.gather(*tasks.values())
    return {
        "providers": dict(zip(tasks.keys(), results)),
    }
