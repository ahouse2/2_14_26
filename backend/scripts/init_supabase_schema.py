import logging
import sys
import os
from pathlib import Path

# Add backend to path
sys.path.append(str(Path(__file__).parent.parent.parent))

from sqlalchemy import create_engine
from backend.app.models.supabase import Base

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Local Supabase DB Connection String
# Default: postgres://postgres:postgres@localhost:54322/postgres
DB_URL = os.getenv("DB_URL", "postgresql://postgres:your-super-secret-and-long-postgres-password@127.0.0.1:54320/postgres?sslmode=disable")

def main():
    logger.info("Connecting to database at %s...", DB_URL)
    try:
        engine = create_engine(DB_URL)
        
        logger.info("Registered tables: %s", Base.metadata.tables.keys())

        logger.info("Creating tables...")
        Base.metadata.create_all(engine)
        logger.info("Tables created successfully:")
        for table in Base.metadata.tables:
            logger.info(f" - {table}")
    except Exception as e:
        logger.error(f"Failed to create schema: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()
