from __future__ import annotations

from typing import Any, Dict, Iterable, List

from .bridge_registry import BridgeRegistry


def _normalise_amount(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _normalise_timestamp(value: Any) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def _relative_delta(left: float, right: float) -> float:
    baseline = max(abs(left), abs(right), 1e-9)
    return abs(left - right) / baseline


def _matches_token(source_token: str | None, destination_token: str | None) -> bool:
    if not source_token or not destination_token:
        return True
    return source_token.lower() == destination_token.lower()


def match_bridge_transfers(
    registry: BridgeRegistry,
    *,
    source_transfers: Iterable[Dict[str, Any]],
    dest_transfers: Iterable[Dict[str, Any]],
    source_chain: str = "unknown",
    destination_chain: str = "unknown",
) -> List[Dict[str, Any]]:
    """Best-effort transfer pairing for bridge movement hints.

    The output format is intentionally simple because downstream UI/graph code
    only needs stable bridge labels and confidence for display.
    """

    candidates = registry.for_pair(source_chain, destination_chain) or list(registry.all())
    matches: List[Dict[str, Any]] = []
    for bridge in candidates:
        for source in source_transfers:
            src_amount = _normalise_amount(source.get("amount"))
            src_timestamp = _normalise_timestamp(source.get("timestamp"))
            src_token = source.get("token")
            for destination in dest_transfers:
                dst_amount = _normalise_amount(destination.get("amount"))
                dst_timestamp = _normalise_timestamp(destination.get("timestamp"))
                dst_token = destination.get("token")

                if not _matches_token(src_token, dst_token):
                    continue
                if abs(dst_timestamp - src_timestamp) > bridge.seconds_window:
                    continue
                amount_delta = _relative_delta(src_amount, dst_amount)
                if amount_delta > bridge.amount_tolerance:
                    continue

                confidence = max(0.2, 1.0 - (amount_delta / max(bridge.amount_tolerance, 1e-6)))
                matches.append(
                    {
                        "bridge": bridge.name,
                        "source_chain": source_chain,
                        "destination_chain": destination_chain,
                        "source_amount": src_amount,
                        "destination_amount": dst_amount,
                        "source_timestamp": src_timestamp,
                        "destination_timestamp": dst_timestamp,
                        "token": src_token or dst_token,
                        "confidence": round(confidence, 3),
                    }
                )
    return matches
