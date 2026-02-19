import os
import random
import uuid
from datetime import datetime, timedelta, timezone
from typing import List

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.app.models.supabase import (
    Base,
    BillingUsage,
    CostEvent,
    ForensicsLedger,
    TimelineEventModel,
)

# Configuration
# Default to internal docker DNS name for db service on port 54322 (mapped internally)
DB_URL = os.getenv("DB_URL", "postgresql://postgres:your-super-secret-and-long-postgres-password@supabase-db:54322/postgres?sslmode=disable")
TENANT_IDS = ["tenant_alpha", "tenant_beta", "tenant_gamma"]
ACTORS = ["user_1", "user_2", "system_admin", "compliance_bot"]
CATEGORIES = ["ingestion", "inference", "storage", "vector_db"]
RISK_BANDS = ["low", "medium", "high", "critical"]

def get_engine():
    print(f"Connecting to database at {DB_URL}")
    return create_engine(DB_URL)

def seed_billing(session: Session):
    print("Seeding BillingUsage...")
    for tenant in TENANT_IDS:
        # Check if exists
        existing = session.execute(select(BillingUsage).where(BillingUsage.tenant_id == tenant)).scalar_one_or_none()
        if existing:
            continue
        
        usage = BillingUsage(
            tenant_id=tenant,
            plan_id="pro" if random.random() > 0.5 else "enterprise",
            support_tier="standard",
            total_events=random.randint(100, 5000),
            successful_events=random.randint(80, 4800),
            ingestion_jobs=random.randint(10, 100),
            ingestion_gb=random.uniform(0.1, 50.0),
            query_count=random.randint(50, 2000),
            seats_requested=random.randint(1, 20),
            onboarding_completed=True,
            last_event_at=datetime.now(timezone.utc),
        )
        session.add(usage)
    session.commit()

def seed_forensics(session: Session):
    print("Seeding ForensicsLedger...")
    # Check current count
    count = session.query(ForensicsLedger).count()
    if count > 50:
        print("Forensics data already exists, skipping.")
        return

    prev_hash = "00000000000000000000000000000000"
    for i in range(20):
        event_time = datetime.now(timezone.utc) - timedelta(days=random.randint(0, 30))
        # Unique digest using uuid
        digest = str(uuid.uuid4().hex)
        hash_bytes = uuid.uuid4().bytes
        
        ledger = ForensicsLedger(
            index=count + i + 1,
            timestamp=event_time,
            actor=random.choice(ACTORS),
            action=random.choice(["login", "view_document", "export_report", "update_settings"]),
            payload={"ip": "127.0.0.1", "device": "chrome"},
            prev_hash=prev_hash,
            digest=digest,
        )
        prev_hash = digest
        session.add(ledger)
    session.commit()

def seed_timeline(session: Session):
    print("Seeding TimelineEvents...")
    # Check current count
    count = session.query(TimelineEventModel).count()
    if count > 20:
        print("Timeline data already exists, skipping.")
        return

    for i in range(15):
        event_time = datetime.now(timezone.utc) - timedelta(days=random.randint(0, 60))
        risk_choice = random.choice(RISK_BANDS)
        score = random.uniform(0.1, 0.99)
        
        event = TimelineEventModel(
            id=str(uuid.uuid4()),
            ts=event_time,
            title=f"Event {i}: {random.choice(['Meeting', 'Email', 'Filing', 'Call'])}",
            summary="Automatically generated timeline event for visual testing.",
            citations=[f"Doc-{random.randint(100, 999)}"],
            risk_score=score,
            risk_band=risk_choice,
            confidence=random.uniform(0.7, 1.0),
            recommended_actions=["Review document", "Contact client"] if risk_choice in ["high", "critical"] else [],
        )
        session.add(event)
    session.commit()

def seed_costs(session: Session):
    print("Seeding CostEvents...")
    # Check cost count
    count = session.query(CostEvent).count()
    if count > 100:
        print("Cost data already exists, skipping.")
        return

    for i in range(50):
        event_time = datetime.now(timezone.utc) - timedelta(days=random.randint(0, 30))
        cat = random.choice(CATEGORIES)
        cost = CostEvent(
            event_id=str(uuid.uuid4()),
            timestamp=event_time,
            tenant_id=random.choice(TENANT_IDS),
            category=cat,
            name=f"{cat}_operation",
            amount=random.uniform(0.001, 0.5),
            unit="USD",
            metadata_={"model": "gpt-4"} if cat == "inference" else {}
        )
        session.add(cost)
    session.commit()

def main():
    print("Initializing Seed...")
    engine = get_engine()
    with Session(engine) as session:
        seed_billing(session)
        seed_forensics(session)
        seed_timeline(session)
        seed_costs(session)
    print("Seeding Complete.")

if __name__ == "__main__":
    main()
