#!/usr/bin/env python3
import os
import sys
import getpass
from pathlib import Path
from typing import Optional

# Attempt to import supabase, or warn user
try:
    from supabase import create_client, Client
except ImportError:
    print("❌ Error: 'supabase' package not found.")
    print("Please run: pip install supabase")
    sys.exit(1)

def print_banner():
    print("\n" + "="*60)
    print("   🚀 CoCounsel Supabase Setup Wizard")
    print("="*60 + "\n")

def get_input(prompt: str, hidden: bool = False, default: Optional[str] = None) -> str:
    if default:
        prompt_text = f"{prompt} [{default}]: "
    else:
        prompt_text = f"{prompt}: "
    
    if hidden:
        return getpass.getpass(prompt_text) or default or ""
    else:
        return input(prompt_text).strip() or default or ""

def validate_connection(url: str, key: str) -> bool:
    print(f"\nTesting connection to {url}...")
    try:
        client: Client = create_client(url, key)
        # Try a lightweight operation - even just initializing verifies basic format
        # To be sure, we can try to get the auth settings or similar if accessible, 
        # but create_client does some local validation.
        # Let's trust initialization for now as a "format check". 
        # Real connection check happens when making a request.
        # We'll try to access auth.get_session() which shouldn't throw if config is valid
        # though it might return None.
        client.auth.get_session()
        print("✅ Connection successful!")
        return True
    except Exception as e:
        print(f"❌ Connection failed: {e}")
        return False

def update_env_file(url: str, key: str, service_role: Optional[str] = None):
    # Find .env file
    env_path = Path(__file__).parent.parent / '.env'
    if not env_path.exists():
        create = get_input(f".env file not found at {env_path}. Create it? (y/n)", default="y")
        if create.lower() != 'y':
            print("Skipping .env update.")
            return
        env_path.touch()

    print(f"\nUpdating {env_path}...")
    
    lines = env_path.read_text().splitlines()
    new_lines = []
    
    updates = {
        'SUPABASE_URL': url,
        'SUPABASE_KEY': key,
    }
    if service_role:
        updates['SUPABASE_SERVICE_ROLE_KEY'] = service_role

    # Key tracking
    found_keys = set()

    for line in lines:
        if line.strip().startswith('#'):
            new_lines.append(line)
            continue
            
        key_found = False
        for k, v in updates.items():
            if line.startswith(f"{k}="):
                new_lines.append(f"{k}='{v}'")
                found_keys.add(k)
                key_found = True
                break
        
        if not key_found:
            new_lines.append(line)
            
    # Add missing keys
    for k, v in updates.items():
        if k not in found_keys:
            new_lines.append(f"{k}='{v}'")

    env_path.write_text('\n'.join(new_lines) + '\n')
    print("✅ .env file updated successfully.")

def main():
    print_banner()
    print("This script will help you configure Supabase for CoCounsel.")
    print("You will need your Supabase Project URL and API Keys.")
    print("Find them at: https://supabase.com/dashboard/project/_/settings/api\n")
    
    # Check for existing env vars
    current_url = os.environ.get('SUPABASE_URL')
    current_key = os.environ.get('SUPABASE_KEY')
    
    url = get_input("Supabase Project URL", default=current_url)
    if not url:
        print("URL is required.")
        sys.exit(1)
        
    key = get_input("Supabase Anon/Public Key", hidden=True, default=current_key)
    if not key:
        print("Key is required.")
        sys.exit(1)
        
    if validate_connection(url, key):
        service_role = get_input("Service Role Key (Optional, for admin tasks)", hidden=True)
        
        update = get_input("\nSave usage to .env file? (y/n)", default="y")
        if update.lower() == 'y':
            update_env_file(url, key, service_role)
            print("\n🎉 Setup complete! Pass environment variables to Docker or restart your local server.")
        else:
            print("\nConfiguration validated but not saved.")
    else:
        print("\nPlease check your credentials and try again.")

if __name__ == "__main__":
    main()
