# Supabase Integration Setup Guide

CoCounsel uses **Supabase** for several advanced features:
- **Authentication** (Optional but recommended for multi-user deployments)
- **Vector Storage** (Alternative to Qdrant)
- **Real-time Subscriptions** (For agent thought streaming)
- **Storage** (For document uploads)

## 1. Prerequisites

- Docker & Docker Compose (for local setup)
- Python 3.11+

## 2. Choose Your Setup

### Option A: Local Development (Recommended for $0 Budget) 🏠

Run the entire Supabase stack locally on your machine.

1.  **Start Supabase**:
    ```bash
    chmod +x scripts/start_local_supabase.sh
    ./scripts/start_local_supabase.sh
    ```
    This will start Studio, Database, Auth, and APIs in Docker containers.

2.  **Access Dashboard**:
    Open [http://localhost:8000](http://localhost:8000) to view your local Supabase Studio.
    Default credentials: `dashboard_user` / `this_password_is_insecure_and_should_be_updated` (or check `supabase/.env`).

3.  **Get Credentials**:
    The script matches the credentials in `supabase/.env`.
    - URL: `http://localhost:8000`
    - Anon Key: (printed by script)
    - Service Role Key: (printed by script)

### Option B: Cloud Setup ☁️

1.  Go to [Supabase Dashboard](https://supabase.com/dashboard).
2.  Click **"New Project"**.
3.  Get URL and Keys from **Project Settings > API**.

## 3. Connect Backend

Once your instance (Local or Cloud) is running, configure the backend.

### Automated Setup

```bash
python3 scripts/setup_supabase.py
```
- Select **Local** or **Cloud**.
- Enter the URL and Keys from the previous step.
- The script will test the connection and update your `.env` file.

### Manual Configuration

Update `backend/app/.env` (or `.env` in root):

```env
# For Local
SUPABASE_URL=http://localhost:8000
SUPABASE_KEY=your-local-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-local-service-key

# For Cloud
# SUPABASE_URL=https://xyz.supabase.co
# ...
```

## 4. Verification

You can verify the connection by visiting the setup status endpoint:

```bash
curl http://localhost:8000/api/setup/supabase
```

Expect a response like:
```json
{
  "is_configured": true,
  "supabase_url": "https://xyz.supabase.co",
  "message": "Supabase is configured and client initialized."
}
```
