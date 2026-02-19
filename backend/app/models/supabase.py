from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    ARRAY,
    JSON,
    Boolean,
    Column,
    DateTime,
    Float,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.sql import func


class Base(DeclarativeBase):
    pass


class BillingUsage(Base):
    __tablename__ = "billing_usage"

    tenant_id: Mapped[str] = mapped_column(Text, primary_key=True)
    plan_id: Mapped[str] = mapped_column(Text, nullable=False)
    support_tier: Mapped[str] = mapped_column(Text, nullable=False)
    total_events: Mapped[int] = mapped_column(Integer, default=0)
    successful_events: Mapped[int] = mapped_column(Integer, default=0)
    ingestion_jobs: Mapped[int] = mapped_column(Integer, default=0)
    ingestion_gb: Mapped[float] = mapped_column(Float, default=0.0)
    query_count: Mapped[int] = mapped_column(Integer, default=0)
    query_latency_ms_total: Mapped[float] = mapped_column(Float, default=0.0)
    timeline_requests: Mapped[int] = mapped_column(Integer, default=0)
    agent_runs: Mapped[int] = mapped_column(Integer, default=0)
    seats_requested: Mapped[int] = mapped_column(Integer, default=0)
    onboarding_completed: Mapped[bool] = mapped_column(Boolean, default=False)
    metadata_: Mapped[Dict[str, Any]] = mapped_column("metadata", JSON, default={})
    last_event_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class ForensicsLedger(Base):
    __tablename__ = "forensics_ledger"

    index: Mapped[int] = mapped_column(Integer, primary_key=True)  # BigInt in DB
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    actor: Mapped[str] = mapped_column(Text, nullable=False)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    payload: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False)
    prev_hash: Mapped[str] = mapped_column(Text, nullable=False)
    digest: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class TimelineEventModel(Base):
    __tablename__ = "timeline_events"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    citations: Mapped[List[str]] = mapped_column(ARRAY(Text), nullable=True)
    entity_highlights: Mapped[Dict[str, Any]] = mapped_column(JSON, default=list)
    relation_tags: Mapped[Dict[str, Any]] = mapped_column(JSON, default=list)
    confidence: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    risk_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    risk_band: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    outcome_probabilities: Mapped[Dict[str, Any]] = mapped_column(JSON, default=list)
    recommended_actions: Mapped[List[str]] = mapped_column(ARRAY(Text), nullable=True)
    motion_deadline: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class CostEvent(Base):
    __tablename__ = "cost_events"

    event_id: Mapped[str] = mapped_column(Text, primary_key=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    tenant_id: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_: Mapped[Dict[str, Any]] = mapped_column("metadata", JSON, default={})
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
