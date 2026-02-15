#!/usr/bin/env bash
set -euo pipefail

print_usage() {
  cat << 'USAGE'
Usage: ./scripts/start-stack-full.sh [--mode dev|prod] [--seed] [--no-seed] [--data-dir <path>] [--e2e] [--voice]
  --mode           Compose profile to start (dev or prod; default: prod)
  --seed           Seed the Neo4j graph with initial data (default: enabled)
  --no-seed        Do not seed the database
  --data-dir       Path to local data directory to ingest after startup
  --e2e            Run frontend UI end-to-end tests after startup (if possible)
  --voice          Enable optional voice services (stt/tts)
USAGE
}

MODE="prod"
SEED=true
NOSEED=false
RUN_E2E=false
DATA_DIR=""
VOICE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode) MODE="$2"; shift 2 ;;
    --seed) SEED=true; shift ;;
    --no-seed) SEED=false; shift ;;
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --e2e) RUN_E2E=true; shift ;;
    --voice) VOICE=true; shift ;;
    --help) print_usage; exit 0 ;;
    *) echo "Unknown option: $1"; print_usage; exit 1 ;;
  esac
done

ENV_FILE="infra/profiles/${MODE}.env"
RUNTIME_ENV_FILE="infra/profiles/.runtime-provider.env"
if [ ! -f "${ENV_FILE}" ]; then
  echo "Profile env file not found: ${ENV_FILE}" >&2
  exit 1
fi

PROFILE_FLAGS=(--profile "${MODE}")
if [ "$VOICE" = true ]; then
  PROFILE_FLAGS+=(--profile voice)
fi

ensure_docker_daemon() {
  if ! command -v docker >/dev/null 2>&1; then
    echo "Docker CLI is not installed or not on PATH." >&2
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "Docker daemon is not reachable. Please start Docker and retry." >&2
    echo "Current docker contexts:" >&2
    docker context ls >&2 || true
    exit 1
  fi
}

cleanup_sidecar_files() {
  if ! command -v find >/dev/null 2>&1; then
    return 0
  fi
  # On macOS external volumes, AppleDouble files can appear as both ._* and .__*
  # and break docker context packing.
  find . -name '._*' -type f -delete >/dev/null 2>&1 || true
  find . -name '.__*' -type f -delete >/dev/null 2>&1 || true
  find . -name '.__*' -type d -prune -exec rm -rf {} + >/dev/null 2>&1 || true
  find . -type d -name '__pycache__' -prune -exec rm -rf {} + >/dev/null 2>&1 || true
}

resolve_provider_defaults() {
  local primary="${MODEL_PROVIDERS_PRIMARY:-}"
  local secondary="${MODEL_PROVIDERS_SECONDARY:-}"
  local chat_model="${DEFAULT_CHAT_MODEL:-}"
  local vision_model="${DEFAULT_VISION_MODEL:-}"

  if [ -n "$primary" ]; then
    :
  elif [ -n "${OPENROUTER_API_KEY:-}" ]; then
    primary="openrouter"
    secondary="${secondary:-ollama}"
    chat_model="${chat_model:-openrouter/auto}"
    vision_model="${vision_model:-openrouter/openai/gpt-4o}"
  elif command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "http://127.0.0.1:11434/api/tags" >/dev/null 2>&1; then
    primary="ollama"
    secondary="${secondary:-openrouter}"
    chat_model="${chat_model:-llama3.1}"
    vision_model="${vision_model:-llava:7b}"
  elif command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "http://127.0.0.1:8080/v1/models" >/dev/null 2>&1; then
    primary="localai"
    secondary="${secondary:-openrouter}"
    chat_model="${chat_model:-localai/gpt-4o-mini}"
  elif command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "http://127.0.0.1:1234/v1/models" >/dev/null 2>&1; then
    primary="lmstudio"
    secondary="${secondary:-openrouter}"
    chat_model="${chat_model:-lmstudio/local-model}"
  else
    primary="openrouter"
    secondary="${secondary:-ollama}"
    chat_model="${chat_model:-openrouter/auto}"
    vision_model="${vision_model:-openrouter/openai/gpt-4o}"
  fi

  {
    echo "MODEL_PROVIDERS_PRIMARY=${primary}"
    echo "MODEL_PROVIDERS_SECONDARY=${secondary}"
    echo "DEFAULT_CHAT_MODEL=${chat_model}"
    [ -n "${vision_model}" ] && echo "DEFAULT_VISION_MODEL=${vision_model}"
    [ -n "${OPENROUTER_API_KEY:-}" ] && echo "OPENROUTER_API_KEY=${OPENROUTER_API_KEY}"
  } > "${RUNTIME_ENV_FILE}"
  return 0
}

ensure_docker_daemon
cleanup_sidecar_files
resolve_provider_defaults

echo "Runtime provider defaults: $(grep -E '^MODEL_PROVIDERS_PRIMARY=' "${RUNTIME_ENV_FILE}" | cut -d= -f2-) (secondary: $(grep -E '^MODEL_PROVIDERS_SECONDARY=' "${RUNTIME_ENV_FILE}" | cut -d= -f2-))"
VOICE_NOTE=""
if [ "$VOICE" = true ]; then
  VOICE_NOTE=", voice"
fi
echo "Starting stack via docker compose (profile: ${MODE}${VOICE_NOTE})..."
docker compose --env-file "${ENV_FILE}" --env-file "${RUNTIME_ENV_FILE}" "${PROFILE_FLAGS[@]}" up -d --build
echo "Waiting for services to become healthy..."
./scripts/wait-for-docker-compose.sh 600 --profile "${MODE}"

if [ "$SEED" = true ]; then
  echo "Applying Neo4j seed data..."
  if [ -f docker/seeds/neo4j_seed.cql ]; then
    if docker ps | grep -q cocounsel_neo4j; then
      docker cp docker/seeds/neo4j_seed.cql cocounsel_neo4j:/tmp/neo4j_seed.cql
      PASSWORD="neo4j"
      if docker exec cocounsel_neo4j printenv NEO4J_PASSWORD &>/dev/null; then
        PASSWORD=$(docker exec cocounsel_neo4j printenv NEO4J_PASSWORD)
      fi
      docker exec cocounsel_neo4j cypher-shell -u neo4j -p "$PASSWORD" < /tmp/neo4j_seed.cql
      echo "Neo4j seed applied."
    else
      echo "Neo4j container not ready; skipping seed."
    fi
  else
    echo "No seed file found at docker/seeds/neo4j_seed.cql; skipping seed."
  fi
fi

if [ -n "$DATA_DIR" ]; then
  echo "Ingesting user data from $DATA_DIR..."
  if [ -d "$DATA_DIR" ]; then
    (cd backend && python3 scripts/ingest_local_folder.py "$DATA_DIR") || true
  else
    echo "Data directory not found: $DATA_DIR"
  fi
fi

if [ "$RUN_E2E" = true ]; then
  echo "Running frontend end-to-end tests..."
  if command -v npm >/dev/null 2>&1; then
    (cd frontend && npm ci --silent || true)
    (cd frontend && npm run test:e2e --silent || true)
  else
    echo "Node not installed; skipping E2E tests."
  fi
fi

echo "Startup complete."
