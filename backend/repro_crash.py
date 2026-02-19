import sys
import logging

logging.basicConfig(level=logging.DEBUG)

print("Attempting to import app.config...")
try:
    from app.config import get_settings
    print("Import successful.")
except Exception as e:
    print(f"Failed to import app.config: {e}")
    sys.exit(1)

print("Getting settings...")
try:
    settings = get_settings()
    print("Settings loaded.")
    print(f"Primary Provider: {settings.model_providers_primary}")
    print(f"Provider API Base URLs: {settings.provider_api_base_urls}")
except Exception as e:
    print(f"Failed to get settings: {e}")
    sys.exit(1)

print("Attempting to build runtime config (simulating request)...")
try:
    from ingestion.settings import build_llm_config, build_embedding_config
    
    print("Building LLM config for update...")
    llm_config = build_llm_config(settings, settings.default_chat_model)
    print(f"LLM Config: {llm_config}")

    print("Building Embedding config...")
    emb_config = build_embedding_config(settings, settings.default_embedding_model)
    print(f"Embedding Config: {emb_config}")

except Exception as e:
    print(f"Failed during runtime config build: {e}")
    import traceback
    traceback.print_exc()
    sys.exit(1)

print("Success!")
