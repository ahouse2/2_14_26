from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Set


@dataclass(frozen=True)
class BridgeDescriptor:
    name: str
    source_chains: Set[str] = field(default_factory=set)
    destination_chains: Set[str] = field(default_factory=set)
    seconds_window: int = 1800
    amount_tolerance: float = 0.03

    def supports(self, source_chain: str, destination_chain: str) -> bool:
        return (
            source_chain.lower() in self.source_chains
            and destination_chain.lower() in self.destination_chains
        )


class BridgeRegistry:
    """Small in-process bridge registry used by crypto tracing heuristics."""

    def __init__(self) -> None:
        self._bridges: List[BridgeDescriptor] = [
            BridgeDescriptor(
                name="LayerZero",
                source_chains={"ethereum", "arbitrum", "optimism", "base", "polygon"},
                destination_chains={"ethereum", "arbitrum", "optimism", "base", "polygon"},
                seconds_window=2400,
                amount_tolerance=0.035,
            ),
            BridgeDescriptor(
                name="Wormhole",
                source_chains={"ethereum", "arbitrum", "optimism", "base", "polygon"},
                destination_chains={"ethereum", "arbitrum", "optimism", "base", "polygon"},
                seconds_window=3000,
                amount_tolerance=0.04,
            ),
            BridgeDescriptor(
                name="BitcoinGateway",
                source_chains={"bitcoin"},
                destination_chains={"ethereum", "arbitrum", "optimism", "base", "polygon"},
                seconds_window=5400,
                amount_tolerance=0.05,
            ),
        ]

    def all(self) -> Iterable[BridgeDescriptor]:
        return self._bridges

    def for_pair(self, source_chain: str, destination_chain: str) -> List[BridgeDescriptor]:
        src = source_chain.lower()
        dst = destination_chain.lower()
        return [bridge for bridge in self._bridges if bridge.supports(src, dst)]

    def as_metadata(self) -> List[Dict[str, object]]:
        return [
            {
                "name": bridge.name,
                "source_chains": sorted(bridge.source_chains),
                "destination_chains": sorted(bridge.destination_chains),
                "seconds_window": bridge.seconds_window,
                "amount_tolerance": bridge.amount_tolerance,
            }
            for bridge in self._bridges
        ]
