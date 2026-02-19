import asyncio
import json
import logging
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

# Add backend directory to path so we can import app modules
sys.path.append(str(Path(__file__).parent.parent.parent))

from backend.app.config import get_settings
from backend.app.services.supabase_client import SupabaseService

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


async def migrate_billing():
    settings = get_settings()
    path = settings.billing_usage_path
    if not path.exists():
        logger.warning(f"Billing file not found at {path}, skipping.")
        return

    logger.info(f"Migrating billing data from {path}...")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        tenants = data.get("tenants", [])
    except json.JSONDecodeError:
        logger.error("Failed to decode billing JSON.")
        return

    records = []
    for t in tenants:
        # Transform keys if necessary, or pass as is if they match schema
        # Schema: tenant_id, plan_id, support_tier, ... (matches JSON keys)
        # JSON has 'last_event_at' which needs to be passed.
        # Add 'updated_at' = now()
        record = t.copy()
        record["updated_at"] = datetime.utcnow().isoformat()
        records.append(record)

    if not records:
        logger.info("No billing records to migrate.")
        return

    client = SupabaseService.get_service_role_client()
    try:
        response = client.table("billing_usage").upsert(records).execute()
        logger.info(f"Successfully migrated {len(response.data)} billing records.")
    except Exception as e:
        logger.error(f"Failed to migrate billing data: {e}")


async def migrate_forensics():
    settings = get_settings()
    path = settings.forensics_chain_path
    if not path.exists():
        logger.warning(f"Forensics ledger not found at {path}, skipping.")
        return

    logger.info(f"Migrating forensics ledger from {path}...")
    records = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            try:
                record = json.loads(line)
                # Schema: index, timestamp, actor, action, payload, prev_hash, digest
                records.append(record)
            except json.JSONDecodeError:
                continue

    if not records:
        logger.info("No forensics records to migrate.")
        return

    client = get_supabase_client(use_service_role=True)
    # Batch insert in chunks of 1000 to avoid payload limits
    batch_size = 1000
    for i in range(0, len(records), batch_size):
        batch = records[i : i + batch_size]
        try:
            response = client.table("forensics_ledger").upsert(batch).execute()
            logger.info(f"Migrated batch {i}-{i+len(batch)} of forensics records.")
        except Exception as e:
            logger.error(f"Failed to migrate forensics batch {i}: {e}")


async def migrate_timeline():
    settings = get_settings()
    path = settings.timeline_path
    if not path.exists():
        logger.warning(f"Timeline store not found at {path}, skipping.")
        return

    logger.info(f"Migrating timeline events from {path}...")
    records = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            try:
                record = json.loads(line)
                # Schema matches: id, ts, title, summary, citations, etc.
                records.append(record)
            except json.JSONDecodeError:
                continue

    if not records:
        logger.info("No timeline records to migrate.")
        return

    client = get_supabase_client(use_service_role=True)
    batch_size = 1000
    for i in range(0, len(records), batch_size):
        batch = records[i : i + batch_size]
        try:
            response = client.table("timeline_events").upsert(batch).execute()
            logger.info(f"Migrated batch {i}-{i+len(batch)} of timeline events.")
        except Exception as e:
            logger.error(f"Failed to migrate timeline batch {i}: {e}")


async def migrate_costs():
    settings = get_settings()
    path = settings.cost_tracking_path
    if not path.exists():
        logger.warning(f"Cost tracking file not found at {path}, skipping.")
        return

    logger.info(f"Migrating cost events from {path}...")
    records = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            try:
                val = json.loads(line)
                # CostEventRecord.to_dict() keys: event_id, timestamp, tenant_id, category, name, amount, unit, metadata
                # Supabase table: event_id, timestamp, tenant_id, category, name, amount, unit, metadata
                records.append(val)
            except json.JSONDecodeError:
                continue

    if not records:
        logger.info("No cost records to migrate.")
        return

    client = get_supabase_client(use_service_role=True)
    batch_size = 1000
    for i in range(0, len(records), batch_size):
        batch = records[i : i + batch_size]
        try:
            response = client.table("cost_events").upsert(batch).execute()
            logger.info(f"Migrated batch {i}-{i+len(batch)} of cost events.")
        except Exception as e:
            logger.error(f"Failed to migrate cost batch {i}: {e}")


async def main():
    logger.info("Starting Supabase migration...")
    await migrate_billing()
    await migrate_forensics()
    await migrate_timeline()
    await migrate_costs()
    logger.info("Migration completed.")


if __name__ == "__main__":
    asyncio.run(main())
