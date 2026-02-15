from __future__ import annotations

from typing import Any, Dict, List

from pydantic import BaseModel, Field


class ChainRef(BaseModel):
    chain_id: int = Field(..., description="Numeric chain identifier when known.")
    name: str = Field(..., description="Canonical chain name.")
    family: str = Field(..., description="Execution family, e.g. evm or utxo.")


class AddressRef(BaseModel):
    address: str = Field(..., description="Wallet address.")
    chain: ChainRef
    labels: List[str] = Field(default_factory=list)


class ProvenanceRecord(BaseModel):
    source: str = Field(..., description="Where the evidence originated.")
    method: str = Field(..., description="How the inference was produced.")
    confidence: float = Field(..., ge=0.0, le=1.0)
    details: Dict[str, Any] = Field(default_factory=dict)


class ClusterResult(BaseModel):
    cluster_id: str
    addresses: List[AddressRef] = Field(default_factory=list)
    provenance: List[ProvenanceRecord] = Field(default_factory=list)
