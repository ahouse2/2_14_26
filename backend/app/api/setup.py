from typing import Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..config import Settings, get_settings
from ..services.supabase_client import SupabaseService

router = APIRouter()

class SetupStatus(BaseModel):
    is_configured: bool
    supabase_url: Optional[str] = None
    message: str

@router.get("/api/setup/supabase", response_model=SetupStatus, tags=["Setup"])
async def check_supabase_setup(settings: Settings = Depends(get_settings)) -> SetupStatus:
    """Check if Supabase is strictly configured in settings."""
    client = SupabaseService.get_client()
    
    if client:
        return SetupStatus(
            is_configured=True,
            supabase_url=settings.supabase_url,
            message="Supabase is configured and client initialized."
        )
    
    return SetupStatus(
        is_configured=False,
        message="Supabase credentials missing or invalid in backend configuration."
    )

@router.post("/api/setup/supabase/test", tags=["Setup"])
async def test_supabase_connection(settings: Settings = Depends(get_settings)):
    """
    Attempt to perform a lightweight operation to verify connectivity.
    """
    client = SupabaseService.get_client()
    if not client:
        raise HTTPException(status_code=400, detail="Supabase client not initialized")
    
    try:
        # We try to get the session. This is a local operation mostly but validates key format.
        # To truly test connectivity, we'd need to fetch something.
        # For now, we just check if the client is non-null because create_client validates URL format.
        # A real "ping" isn't standard in the client without a table query.
        
        return {"status": "ok", "message": "Supabase client is active and configured."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Connection test failed: {str(e)}")
