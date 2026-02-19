# Co-Counsel Legal Command Hub

Co-Counsel is an agentic legal operations platform for evidence ingestion, timeline/storyboard generation, graph-native analysis, courtroom presentation support, and multi-provider LLM orchestration.

This repository is tuned for operational use first: one-command Docker startup, OpenRouter-first defaults, local runtime fallback, and production-minded runbooks.

## Core Capabilities

- Ingestion pipeline with manual stage triggers, source connectors, folder/file workflows, and status telemetry.
- Evidence graph workflows with citation-aware query responses and graph search integration.
- Timeline + storyboard exports with operational endpoints for courtroom and prep workflows.
- In-court presentation tooling with live binder controls and exhibit workflow support.
- Forensics and compatibility endpoints for document/image analysis and report retrieval.
- Multi-provider model routing with OpenRouter, OpenAI, Gemini, Ollama, LM Studio, LocalAI, and Hugging Face support.

## Architecture Snapshot

- Frontend: React + Vite (`frontend/`)
- Backend: FastAPI (`backend/app/`)
- Graph + vector: Neo4j + Qdrant (Docker Compose)
- Runtime orchestration: scripts under `scripts/` for startup, smoke checks, and operational diagnostics
- Docs + runbooks: `docs/` and `docs/logs/reproducibility.md`

## Quick Start (Recommended: Docker)

1. Configure environment values (example in `docs/QUICKSTART.md`).
2. Start stack:

```bash
./scripts/run-prod.sh
```

3. Optional voice profile:

```bash
./scripts/run-prod.sh --voice
```

4. Run operational smoke check:

```bash
./scripts/smoke-operational.sh
```

Primary references:
- `docs/QUICKSTART.md`
- `docs/QUICKSTART.md`
- `docs/SETUP_AND_START.md`
- `docs/SUPABASE_SETUP.md`

## Local Python Setup (When Needed)

Use Python 3.11 or 3.12. Python 3.13 is not supported by pinned backend wheels (notably `torch`).

```bash
./scripts/bootstrap-python-env.sh
source .venv/bin/activate
python --version
```

If you are on a macOS external volume and see `Ignoring invalid distribution -...`, clear AppleDouble sidecar files and rebuild:

```bash
find . -name '._*' -type f -delete
rm -rf .venv
./scripts/bootstrap-python-env.sh
```

## Model Providers and OOB Behavior

- Default runtime strategy is OpenRouter-first when `OPENROUTER_API_KEY` is present.
- If cloud key is absent, runtime attempts local providers (Ollama/LocalAI/LM Studio).
- If no provider is reachable, backend can still boot in offline heuristic mode for degraded operation.
- Full provider/model selection is exposed in Settings UI with per-module overrides.

## Operational Checklist

- Health endpoint: `GET /health`
- Ingestion status: `GET /api/ingestion/{job_id}/status`
- Stage trigger: `POST /api/ingestion/{job_id}/stage/{stage}/run`
- Source ingestion enqueue: `POST /api/ingestion/sources`
- Timeline export endpoints: `POST /timeline/export`, `POST /timeline/storyboard/export`
- Presentation export endpoint: `POST /presentation/export`

## Repository Layout

- `backend/`: API, services, models, storage, tests
- `frontend/`: UI app, components, pages, tests, design refs
- `scripts/`: startup/bootstrap/smoke/dev tooling
- `docs/`: setup guides, architecture, plans, reproducibility logs
- `docker-compose.yml`: local/prod service topology

## Git and Branching

- Default integration target is `main`.
- Feature work should land via focused commits and verified operational checks.
- Recommended completion flow:
  - Run verification (`frontend build`, backend compile/tests, smoke as needed)
  - Commit only intended project files
  - Push and merge to `main`
- This project may be developed from larger multi-repo workspaces; always confirm git root before staging.

## .gitignore Policy

The repository excludes generated/host-local artifacts, including:
- Python caches and virtual environments (`__pycache__/`, `.venv/`)
- Node build outputs (`node_modules/`, `dist/`, `frontend/dist/`)
- Local env files (`.env*`) and ephemeral runtime storage (`storage/`, `var/`)
- Local logs, coverage files, and macOS metadata (`**/._*`, `.DS_Store`)

See `.gitignore` for canonical rules:
- `.gitignore`

## Troubleshooting

- Python wheel mismatch errors (`cp313`): use Python 3.11/3.12 and rebuild `.venv`.
- Voice image pull failures: run `./scripts/run-prod.sh --voice` and override images only if needed.
- Docker daemon/context issues: verify Docker Desktop is healthy, then rerun `./scripts/run-prod.sh`.
- DiffHunksRenderer mismatch errors: refresh patch base and avoid stale sidecar/hidden files before patching.

## License

MIT (project-level licensing policy applies).
