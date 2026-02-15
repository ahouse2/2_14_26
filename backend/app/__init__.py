"""Backend application package exports."""
from __future__ import annotations

from functools import lru_cache
import logging
from pathlib import Path
from typing import TYPE_CHECKING, Mapping
from urllib.error import URLError
from urllib.parse import urljoin
from urllib.request import Request, urlopen

from .config import Settings, get_settings

if TYPE_CHECKING:
    from .providers.catalog import ProviderCapability
    from .providers.registry import ProviderRegistry

from .providers.catalog import ProviderCapability

logger = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def get_provider_registry() -> "ProviderRegistry":
    """Return the configured provider registry."""

    from .providers.catalog import ProviderCapability
    from .providers.registry import get_provider_registry as _get_provider_registry
    from .services.settings import SettingsService

    settings = get_settings()
    settings_service = SettingsService(runtime_settings=settings)
    provider_snapshot = settings_service.snapshot().providers
    model_overrides: Mapping[ProviderCapability, str | None] = {
        ProviderCapability.CHAT: provider_snapshot.defaults.get("chat"),
        ProviderCapability.EMBEDDINGS: provider_snapshot.defaults.get("embeddings"),
        ProviderCapability.VISION: provider_snapshot.defaults.get("vision"),
    }
    runtime_paths = {
        provider_id: Path(path)
        for provider_id, path in provider_snapshot.local_runtime_paths.items()
        if path
    }
    configured_primary = provider_snapshot.primary or settings.model_providers_primary
    configured_secondary = provider_snapshot.secondary or settings.model_providers_secondary

    def _provider_has_key(provider_id: str) -> bool:
        if settings_service.get_provider_api_key(provider_id):
            return True
        if provider_id == "openrouter":
            return bool(settings.openrouter_api_key or settings.ingestion_openai_api_key)
        if provider_id == "openai":
            return bool(settings.ingestion_openai_api_key)
        if provider_id == "azure-openai":
            return bool(settings.ingestion_openai_api_key)
        if provider_id == "gemini":
            return bool(settings.gemini_api_key)
        return False

    def _reachable(url: str, timeout: float = 0.5) -> bool:
        try:
            req = Request(url, method="GET")
            with urlopen(req, timeout=timeout) as response:
                return bool(getattr(response, "status", 200) < 500)
        except (URLError, TimeoutError, ValueError):
            return False
        except Exception:
            return False

    def _provider_ready(provider_id: str) -> bool:
        if provider_id in {"openrouter", "openai", "azure-openai", "gemini"}:
            return _provider_has_key(provider_id)
        if provider_id in {"huggingface"}:
            return bool(settings_service.get_provider_api_key(provider_id))
        if provider_id == "ollama":
            base = provider_snapshot.api_base_urls.get("ollama") or settings.ingestion_ollama_base
            if not base:
                return False
            return _reachable(urljoin(base.rstrip("/") + "/", "api/tags"))
        if provider_id in {"localai", "lmstudio"}:
            base = provider_snapshot.api_base_urls.get(provider_id)
            if not base:
                return False
            root = base.rstrip("/") + "/"
            return _reachable(urljoin(root, "models")) or _reachable(urljoin(root, "v1/models"))
        if provider_id == "llama.cpp":
            base = settings.llamacpp_server_url
            if not base:
                return False
            root = base.rstrip("/") + "/"
            return _reachable(urljoin(root, "health")) or _reachable(root)
        if provider_id == "gguf-local":
            runtime_path = runtime_paths.get("gguf-local")
            return runtime_path is not None and runtime_path.exists()
        return True

    candidate_chain = []
    for provider_id in (
        configured_primary,
        configured_secondary,
        "openrouter",
        "ollama",
        "localai",
        "lmstudio",
        "gemini",
        "openai",
        "azure-openai",
        "huggingface",
        "llama.cpp",
        "gguf-local",
    ):
        if provider_id and provider_id not in candidate_chain:
            candidate_chain.append(provider_id)

    ready_chain = [provider_id for provider_id in candidate_chain if _provider_ready(provider_id)]
    resolved_primary = ready_chain[0] if ready_chain else configured_primary
    resolved_secondary = next(
        (provider_id for provider_id in ready_chain if provider_id != resolved_primary),
        configured_secondary,
    )
    if resolved_primary != configured_primary:
        logger.info(
            "Provider registry primary adjusted from '%s' to '%s' based on runtime readiness.",
            configured_primary,
            resolved_primary,
        )

    return _get_provider_registry(
        primary_provider=resolved_primary,
        secondary_provider=resolved_secondary,
        api_base_urls=provider_snapshot.api_base_urls,
        runtime_paths=runtime_paths,
        model_overrides=model_overrides,
    )


def reset_provider_registry_cache() -> None:
    """Clear the cached registry factory for testing."""

    from .providers.registry import reset_provider_registry_cache as _reset_registry_cache

    _reset_registry_cache()
    get_provider_registry.cache_clear()


__all__ = [
    "Settings",
    "get_settings",
    "ProviderCapability",
    "ProviderRegistry",
    "get_provider_registry",
    "reset_provider_registry_cache",
]
