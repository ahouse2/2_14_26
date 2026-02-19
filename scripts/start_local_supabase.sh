#!/bin/bash
set -e

# Change to project root directory
cd "$(dirname "$0")/.."

if [ ! -f "supabase/docker-compose.yml" ]; then
    echo "Error: supabase/docker-compose.yml not found. Please run this script from the project root."
    exit 1
fi

echo "Starting local Supabase instance..."
cd supabase

# Ensure .env exists
if [ ! -f ".env" ]; then
    echo "Creating .env from .env.example..."
    cp .env.example .env
fi

# Pull latest images (optional, can be skipped to speed up)
# docker compose pull

# Start services
docker compose up -d

# Extract keys for display
ANON_KEY=$(grep "^ANON_KEY=" .env | cut -d '=' -f 2)
SERVICE_KEY=$(grep "^SERVICE_ROLE_KEY=" .env | cut -d '=' -f 2)

echo ""
echo "================================================================"
echo "  Supabase is running! 🚀"
echo "================================================================"
echo ""
echo "  Dashboard (Studio): http://localhost:8000"
echo "  API URL:            http://localhost:8000"
echo "  DB Host:            localhost"
echo "  DB Port:            5432"
echo "  DB User:            postgres"
echo "  DB Password:        your-super-secret-and-long-postgres-password"
echo ""
echo "  Anon Key:           $ANON_KEY"
echo "  Service Role Key:   $SERVICE_KEY"
echo ""
echo "================================================================"
echo "To stop: cd supabase && docker compose down"
echo "================================================================"
