import logging
from typing import Optional
from supabase import create_client, Client
from ..config import get_settings

logger = logging.getLogger(__name__)

class SupabaseService:
    _instance: Optional[Client] = None
    
    @classmethod
    def get_client(cls) -> Optional[Client]:
        """
        Returns the singleton Supabase client instance.
        If not initialized, attempts to initialize it from settings.
        Returns None if credentials are missing.
        """
        if cls._instance:
            return cls._instance
            
        settings = get_settings()
        
        if not settings.supabase_url or not settings.supabase_key:
            logger.debug("Supabase credentials not configured.")
            return None
            
        try:
            cls._instance = create_client(settings.supabase_url, settings.supabase_key)
            logger.info(f"Supabase client initialized for URL: {settings.supabase_url}")
            return cls._instance
        except Exception as e:
            logger.error(f"Failed to initialize Supabase client: {e}")
            return None

    @classmethod
    def get_service_role_client(cls) -> Optional[Client]:
        """
        Returns a Supabase client with the SERVICE ROLE key (admin privileges).
        Use with caution.
        """
        settings = get_settings()
        
        if not settings.supabase_url or not settings.supabase_service_role_key:
            logger.warning("Supabase service role credentials not configured.")
            return None
            
        try:
            return create_client(settings.supabase_url, settings.supabase_service_role_key)
        except Exception as e:
            logger.error(f"Failed to initialize Supabase service role client: {e}")
            return None

def get_supabase() -> Optional[Client]:
    """Dependency for FastAPI route handlers."""
    return SupabaseService.get_client()
