# Reproducibility Log

## 2026-02-09
- Applied halo command hub UI shell + theme tokens inspired by ref7–ref13 and stitch-3.
- Enabled Tailwind base/components/utilities in `frontend/src/styles/index.css` for consistent utility rendering.
- Added layout shell test and updated `frontend/index.html` to load Sora, IBM Plex Mono, Material Symbols, and Font Awesome.
- Tests: `cd frontend && npm test -- layoutShell.test.tsx`
- Installed Playwright Chromium and captured UI screenshots.
  - `cd frontend && npx playwright install chromium`
  - `node` script using `@playwright/test` to capture `dashboard`, `graph`, `trial-university`, `mock-trial`, `live-chat`, `upload`, `service-of-process`, `in-court-presentation`

## 2026-02-09 (Follow-up)
- Removed AppleDouble `._*` files under `frontend` and added `.gitignore` guard.
- Added `@radix-ui/react-scroll-area` and `@radix-ui/react-icons` deps; ran `cd frontend && npm install`.
- Added Vitest globals and excluded `._*` from Vite/Vitest.
- Fixed `Progress` indicator color support + tests.
- Fixed `Avatar` (ReadyPlayerMe + lipsync wiring), `KnowledgeGraphViewer` node lookup, `Layout` context usage, `useAppLayout` default, `ForensicsReportPage` params/import, and `Toast` displayName.
- Tests: `cd frontend && npx vitest run progress.test.tsx`
- Build: `cd frontend && npm run build`
- UI screenshots captured from `http://127.0.0.1:5176` into `logs/ui_screenshots/2026-02-09-fix/`.

## 2026-02-09 (Folder Ingestion Pipeline)
- Added manual stage trigger API (`/api/ingestion/{job_id}/stage/{stage}/run`) with stage-aware execution and status tracking.
- Added folder upload client (`startFolderUpload`) and UI surfaces for folder selection + pipeline controls.
- Added ingestion status stage details (`status_details.stages`) and stage lifecycle updates during runs.
- Tests:
  - `PYTHONPATH=/Volumes/MAC_DEV/REPOS/co-counsel_final/tools:/Volumes/MAC_DEV/REPOS/co-counsel_final pytest backend/tests/test_ingestion_stage_api.py -q`
  - `PYTHONPATH=/Volumes/MAC_DEV/REPOS/co-counsel_final/tools:/Volumes/MAC_DEV/REPOS/co-counsel_final pytest backend/tests/test_ingestion_status_details.py -q`
  - `cd frontend && npx vitest run tests/documentApiUpload.test.ts tests/folderUploadZone.test.tsx tests/ingestionPipelinePanel.test.tsx tests/uploadEvidencePage.test.tsx`

## 2026-02-09 (Chunked Upload Wiring)
- Added chunked file upload endpoints: start file, append chunk, complete file, complete folder.
- Upload service now records uploaded files and exposes folder payload + files dir.
- UI now performs chunked folder uploads end-to-end and auto-enqueues ingestion on completion.
- Tests:
  - `PYTHONPATH=/Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/tools:/Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final pytest backend/tests/test_ingestion_upload_api.py backend/tests/test_upload_service.py -q`
  - `cd frontend && npx vitest run tests/documentApiUpload.test.ts tests/uploadEvidencePage.test.tsx`

## 2026-02-13 (Operational Readiness Checkpoint)
- Mounted `graph` router in API bootstrap so graph endpoints are available in local/prod compose runs.
- Extended graph API models and payload generation with node/edge `citations`.
- Replaced court sync/search placeholders with service-backed connector flow and graph ingestion linkage.
- Hardened startup and graph initialization paths to avoid boot failures when optional dependencies are missing.
- Added local/community-mode fallback auth path for graph read routes to keep local UI operational while mTLS/OAuth are unprovisioned.
- Resolved Docker rebuild instability caused by Apple sidecar files by removing `._*` from backend/frontend before rebuilds.
- Verification commands:
  - `docker compose up -d --build api`
  - `curl -sS http://127.0.0.1:8000/health`
  - `curl -sS -X POST http://127.0.0.1:8000/courts/search -H 'Content-Type: application/json' -d '{"query":"Smith v Smith","providers":["courtlistener"],"jurisdiction":"CA"}'`
  - `curl -sS 'http://127.0.0.1:8000/courts/sync/status?case_id=CASE-042'`
  - `curl -sS 'http://127.0.0.1:8000/graph/search?query=CASE-042'`
  - `./scripts/smoke-operational.sh`
  - `sed -n '1,220p' logs/build_logs/smoke_report_20260213_070045.md`

## 2026-02-13 (Patch Stability Note)
- Confirmed `docs/logs/reproducibility.md` is UTF-8 with trailing newline and synchronized to latest working tree state.
- If `DiffHunksRenderer.processDiffResult` appears again for this file, refresh patch base against current HEAD before applying hunks.

## 2026-02-13 (Workspace Focus + Visual Map)
- Generated a full architecture visual map with runtime services, API domains, swarms/teams, and operational flow:
  - `docs/architecture/project_visual_map_2026-02-13.md`
- Reorganized workspace to reduce context drift and coding-in-circles risk by archiving non-current projects.
- Archive target:
  - `/Volumes/MAC_DEV/REPOS/archive.other/2026-02-13_workspace_cleanup/`
- Archive manifest:
  - `/Volumes/MAC_DEV/REPOS/archive.other/2026-02-13_workspace_cleanup/manifest.txt`
- Commands:
  - `ls -1 /Volumes/MAC_DEV/REPOS`
  - `ls -1 /Volumes/MAC_DEV/REPOS/2-4-26_tree`
  - `find /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final -name '._*' -type f -delete`

## 2026-02-13 (Ingestion UX Parity)
- Enhanced `IngestionPipelinePanel` with source profile selection, stage state badges, failed-stage retry, and active job metrics.
- Wired `UploadEvidencePage` to persist active job id and poll active ingestion status for panel telemetry.
- Extended `IngestionStatusResponse` typing for optional stage + validation payload support.
- Commands:
  - `cd frontend && npx vitest run tests/ingestionPipelinePanel.test.tsx`
  - `cd frontend && npx vitest run tests/uploadEvidencePage.test.tsx`
  - `cd frontend && npm run build`

## 2026-02-13 (Timeline Topic/Source Filters)
- Added topic/source filters to timeline query flow:
  - `frontend/src/context/QueryContext.tsx`
  - `frontend/src/components/TimelineView.tsx`
  - `frontend/src/utils/apiClient.ts`
  - `frontend/src/types.ts`
- Updated compatibility timeline backend to apply topic/source/entity/risk filtering and return richer sample timeline records:
  - `backend/app/api/compat.py`
- Commands:
  - `cd frontend && npm run build`
  - `python -m compileall backend/app`
  - `find backend -name '._*' -type f -delete`

## 2026-02-13 (OpenRouter OOB Bootstrap + Safe Fallback)
- Switched runtime defaults to OpenRouter-first with local fallback:
  - `backend/app/config.py` defaults:
    - `model_providers_primary=openrouter`
    - `model_providers_secondary=ollama`
    - `default_chat_model=openrouter/auto`
    - `default_vision_model=openrouter/openai/gpt-4o`
- Added `openrouter_api_key` runtime setting and OpenRouter-specific key wiring in LLM service.
- Implemented no-key fallback behavior:
  - If keyed remote providers are not configured, auto-fallback to reachable local providers (`ollama`, `localai`, `lmstudio`, `llama.cpp`).
  - If no local runtime is reachable, fallback to deterministic `HeuristicLlmService` offline mode.
- Hardened provider registry resolution to avoid empty-model candidate crashes for capability resolution.
- Updated startup scripts:
  - `scripts/start-stack-full.sh` now writes `infra/profiles/.runtime-provider.env` and auto-selects provider defaults at boot.
  - `scripts/bootstrap_full_stack.sh` now defaults to OpenRouter + Ollama and forwards `OPENROUTER_API_KEY` into runtime env overrides.
- Updated compose defaults:
  - `docker-compose.yml` now defaults to OpenRouter primary + Ollama secondary and passes `OPENROUTER_API_KEY`.
- Updated docs:
  - `docs/QUICKSTART.md`
  - `README.md`
- Validation:
  - `PYTHONPATH=.. pytest -q tests/test_llm_service.py tests/test_providers.py --rootdir=.`
  - `python -m compileall backend/app`
- Notes:
  - OpenRouter free keys cannot be safely auto-provisioned by app startup; BYOK is required for cloud calls.
  - OOB behavior now remains operational without keys via local-runtime detection or heuristic fallback.

## 2026-02-13 (Compatibility Export + Binder Operational Pass)
- Implemented operational compatibility endpoints for timeline/presentation exports with downloadable files:
  - `backend/app/api/compat.py`
  - Added:
    - `POST /timeline/export`
    - `GET /timeline/export/{export_id}`
    - `GET /timeline/storyboard`
    - `POST /presentation/export`
    - `GET /presentation/export/{export_id}`
- Added persistent export storage primitive used by timeline service paths:
  - `backend/app/storage/timeline_exports.py`
- Added missing binder storage implementation required by binder router:
  - `backend/app/storage/evidence_binder_store.py`
- Added lightweight binder API module and mounted it in app startup:
  - `backend/app/api/evidence_binders.py`
  - `backend/app/main.py`
- Mounted additional operational routers in main startup:
  - `cases`, `documents`, `evidence_binders`
- Added focused regression tests for new compatibility export paths and binder CRUD:
  - `backend/tests/test_compat_exports.py`
- Fixed test harness import gap discovered during validation:
  - `backend/tests/conftest.py` (`import importlib`)
- Housekeeping:
  - Cleared all Apple sidecar files to prevent null-byte compile/patch failures.
- Validation commands:
  - `find /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final -name '._*' -type f -delete`
  - `python -m compileall /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/backend/app`
  - `cd /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/backend && PYTHONPATH=.. pytest -q tests/test_compat_exports.py tests/test_llm_service.py tests/test_providers.py`
  - `python -m py_compile /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/backend/app/api/compat.py /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/backend/app/storage/timeline_exports.py /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/backend/app/storage/evidence_binder_store.py /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/backend/app/main.py /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/backend/app/api/evidence_binders.py /Volumes/MAC_DEV/REPOS/2-4-26_tree/co-counsel_final/backend/tests/test_compat_exports.py`

## 2026-02-13 (Docker Daemon Diagnostics + Startup Script Hardening)
- Investigated user-reported Docker startup regression.
- Findings:
  - `docker compose config --quiet` succeeds (compose syntax valid).
  - Runtime fails before service startup because Docker daemon socket is unavailable.
  - Current context points to `desktop-linux` (`unix:///Users/house/.docker/run/docker.sock`), and socket is missing.
  - `open -a Docker` fails on host with Launchd error (`RBSRequestErrorDomain Code=5`).
- Hardening changes:
  - `scripts/start-stack-full.sh` now fails fast with explicit daemon/context diagnostics (`ensure_docker_daemon`).
  - Fixed misleading profile log output that always printed `voice` even when disabled.
  - Default `DATA_DIR` changed to empty to avoid implicit ingest path assumptions during startup.
- Validation:
  - `bash -n scripts/start-stack-full.sh`
  - `./scripts/run-prod.sh --no-seed` now emits deterministic daemon/context diagnosis.

## 2026-02-13 (Docker Desktop Repair + Runtime Recovery)
- Repaired host Docker Desktop installation after signature corruption prevented daemon startup.
- Root cause evidence:
  - `codesign --verify --deep --strict /Applications/Docker.app` failed with:
    - `invalid resource directory ... Docker Desktop Helper (Renderer).app`
  - `docker info` failed because `desktop-linux` socket was missing.
- Repair workflow:
  - Downloaded fresh arm64 installer:
    - `curl -fL -o /tmp/Docker.dmg https://desktop.docker.com/mac/main/arm64/Docker.dmg`
  - Mounted DMG and replaced app bundle in `/Applications`:
    - Backup created: `/Applications/Docker.app.broken-20260213-150832`
  - Verified new install signature passes.
  - Relaunched Docker Desktop and confirmed daemon health.
- Post-repair verification:
  - `docker info` succeeds.
  - `./scripts/run-prod.sh --no-seed` completes successfully.
  - Runtime checks:
    - `docker compose --profile prod ps` shows `api` and `frontend-prod` healthy.
    - `curl -fsS http://localhost:8000/health` returns `{"status":"ok"}`.
    - `curl -I http://localhost` returns `HTTP/1.1 200 OK`.

## 2026-02-13 (Timeline Storyboard Web Export Parity Slice)
- Implemented dedicated storyboard web export endpoint (cinematic HTML output) to close the checklist gap:
  - `POST /timeline/storyboard/export`
  - Files:
    - `backend/app/api/compat.py`
    - `frontend/src/utils/apiClient.ts`
    - `frontend/src/components/TimelineView.tsx`
    - `backend/tests/test_compat_exports.py`
- UI additions:
  - New Timeline action in Story Mode: `Export Storyboard Web`.
  - Exports a themed standalone HTML storyboard page with scene cards, citations, and visual prompts.
- Reliability hardening:
  - Purged Apple sidecar files (`._*`) after Docker build failure caused by `frontend/._tsconfig.tsbuildinfo`.
  - Re-ran stack startup and verified endpoint in live container.
- Validation:
  - `PYTHONPATH=.. pytest -q tests/test_compat_exports.py`
  - `cd frontend && npm run build`
  - `./scripts/run-prod.sh --no-seed`
  - `curl -X POST http://localhost:8000/timeline/storyboard/export ...`
  - `curl http://localhost:8000/timeline/export/<export_id>`

## 2026-02-13 (In-Court Presentation Controls + Live Binder View)
- Enhanced in-court presentation UX for courtroom execution flow:
  - Active exhibit queue index and next-exhibit preview.
  - Live binder controls (`Previous`, `Next`, `Mark Admitted`) with keyboard shortcuts:
    - `←` previous exhibit
    - `→` next exhibit
    - `A` mark active exhibit admitted
  - Launch flow now enters live deck mode and syncs selected exhibit.
  - Added visual state for admitted exhibits in binder deck.
- Files:
  - `frontend/src/pages/InCourtPresentationPage.tsx`
  - `frontend/src/styles/index.css`
  - `docs/plans/2026-02-09_gap_checklist_live.md` (`In-court mode` marked complete)
- Validation:
  - `cd frontend && npm run build`
  - `API_BASE_URL=http://localhost:8000 CASE_ID=CASE-042 ./scripts/smoke-operational.sh`
- Stability note:
  - Purged newly introduced Apple sidecars (`find . -name '._*' -type f -delete`) after Docker build context xattr failure.

## 2026-02-13 (Presentation Export Citations End-to-End)
- Closed presentation citation export gap across binder -> API -> export formats:
  - Binder API now accepts and stores citation arrays on evidence items.
  - In-court UI now captures comma-separated citation tags before adding exhibits to binder.
  - Export payload now forwards binder item citations instead of hardcoded empty arrays.
  - PDF renderer now prints citation lines for each exhibit item.
- Files:
  - `backend/app/evidence_binder/router.py`
  - `backend/app/api/compat.py`
  - `backend/tests/test_compat_exports.py`
  - `frontend/src/services/evidence_binder_api.ts`
  - `frontend/src/pages/InCourtPresentationPage.tsx`
  - `docs/plans/2026-02-09_gap_checklist_live.md` (`Export to PDF/XLSX/HTML with citations` + `Full exhibit presentation builder UI` marked complete)
- Validation:
  - `PYTHONPATH=.. pytest -q tests/test_compat_exports.py`
  - `cd frontend && npm run build`
  - `API_BASE_URL=http://localhost:8000 CASE_ID=CASE-042 ./scripts/smoke-operational.sh`
  - Live endpoint verification:
    - `POST /presentation/export` with citations
    - downloaded HTML includes `Citations: DEP-042, EXH-B-119`

## 2026-02-13 (Court Sync Operations Panel Closure)
- Rebuilt `CourtDataPanel` from provider-only card into operational control surface:
  - Shared `case_id` + `jurisdiction` inputs with explicit refresh action.
  - Provider readiness list.
  - Court sync overview (`status`, filing totals, payment queue pending).
  - Per-provider filing cards (documents found + latest filing date).
  - Upcoming deadline feed sourced from timeline motion deadlines.
- Files:
  - `frontend/src/components/CourtDataPanel.tsx`
  - `frontend/src/styles/index.css`
  - `docs/plans/2026-02-09_gap_checklist_live.md` (`UI for court sync status, cases, deadlines, and filings` marked complete)
- Validation:
  - `cd frontend && npm run build`
  - `API_BASE_URL=http://localhost:8000 CASE_ID=CASE-042 ./scripts/smoke-operational.sh`

## 2026-02-13 (Visual Aid Generation Hooks + Docker Sidecar Guard)
- Added presentation visual-aid generation hooks for image + video workflows:
  - `POST /presentation/visual-aid/generate`
  - `GET /presentation/visual-aid/{asset_id}`
  - Image mode emits SVG visual concept artifact.
  - Video mode emits markdown storyboard/shot-list artifact.
- Wired in-court UI controls:
  - `Generate Visual Aid` and `Generate Video Outline` actions with prompt field.
  - Inline preview/link of generated assets.
- Added startup resilience guard:
  - `scripts/start-stack-full.sh` now purges Apple sidecar files (`._*`) before compose build to prevent xattr context failures.
- Files:
  - `backend/app/api/compat.py`
  - `backend/tests/test_compat_exports.py`
  - `frontend/src/services/presentation_api.ts`
  - `frontend/src/pages/InCourtPresentationPage.tsx`
  - `frontend/src/styles/index.css`
  - `scripts/start-stack-full.sh`
  - `docs/plans/2026-02-09_gap_checklist_live.md` (`Video/image generation hooks for exhibits and visual aids` marked complete)
- Validation:
  - `PYTHONPATH=.. pytest -q tests/test_compat_exports.py` (`6 passed`)
  - `./scripts/run-prod.sh --no-seed`
  - `POST /presentation/visual-aid/generate` returned `completed` with asset URL
  - `GET /presentation/visual-aid/<asset_id>` returned SVG payload
  - `API_BASE_URL=http://localhost:8000 CASE_ID=CASE-042 ./scripts/smoke-operational.sh`

## 2026-02-14 (Ingestion Validation Report Slice)
- Completed ingestion validation report wiring across backend job manifests and ingestion control UI.
- Backend updates:
  - Added `status_details.validation` payload with:
    - `total_files`, `processed_files`, `skipped_files`, `coverage_ratio`
    - `ocr_required`, `ocr_completed`, `ocr_pending`, `ocr_completion_ratio`
    - `by_source`
  - Validation metrics recompute after each source and final stage commit.
- Frontend updates:
  - Ingestion pipeline panel now displays:
    - Coverage progress bar
    - OCR completion progress bar
    - Source coverage breakdown
  - Stage state handling now maps backend `completed` to UI `succeeded` and supports both list/map stage payload formats.
- Files:
  - `backend/app/services/ingestion.py`
  - `backend/app/models/api.py`
  - `backend/tests/test_api.py`
  - `frontend/src/components/IngestionPipelinePanel.tsx`
  - `frontend/src/services/document_api.ts`
  - `docs/plans/2026-02-09_gap_checklist_live.md`
- Validation:
  - `cd frontend && npm run build` -> success
  - `cd backend && python -m py_compile app/services/ingestion.py app/models/api.py` -> success
  - `cd backend && PYTHONPATH=.. pytest -q tests/test_compat_exports.py` -> `6 passed`
  - `cd backend && PYTHONPATH=.. pytest -q tests/test_api.py::test_ingestion_and_retrieval` -> blocked by local sqlite path (`/var/cocounsel/app.db`) in current test env setup.

## 2026-02-14 (Connector Trigger UI Exposure + Source Ingestion Endpoint)
- Added manual source-ingestion enqueue path to reduce ingestion tool sprawl and keep operations panel-centric:
  - Backend endpoint: `POST /api/ingestion/sources` accepting `IngestionRequest`.
  - Frontend API client: `enqueueIngestionSources(...)`.
  - Ingestion panel now includes a **Remote Connector Trigger** section with:
    - connector type (`local`, `courtlistener`, `websearch`, `s3`, `sharepoint`, `onedrive`, `web`)
    - source path/query/url
    - credential reference
    - metadata JSON
  - Source profile now auto-selects sensible connector defaults.
  - New source jobs can feed back active job tracking via `onJobStarted` callback on upload page.
- Files:
  - `backend/app/api/ingestion.py`
  - `backend/tests/test_ingestion_stage_api.py`
  - `frontend/src/services/document_api.ts`
  - `frontend/src/components/IngestionPipelinePanel.tsx`
  - `frontend/src/pages/UploadEvidencePage.tsx`
- Validation:
  - `cd backend && python -m py_compile app/api/ingestion.py app/services/ingestion.py app/models/api.py` -> success
  - `cd frontend && npm run build` -> success
  - `API_BASE_URL=http://localhost:8000 CASE_ID=CASE-042 ./scripts/smoke-operational.sh` -> success (`smoke_report_20260213_162010.md`)

## 2026-02-14 (Research/Theory/Strategy Parity Polish)
- Upgraded `ResearchStrategyHubPage` to complete citation-chain and summary-panel parity:
  - Added grouped citation chains by source with confidence and deep-link actions.
  - Added actionable summary cards per panel (authority coverage, counterpoint risk, next moves).
  - Retained swarm/index dual run model and argument-map refresh workflow.
- Added styles for citation chain cards and summary insight cards in shared design system CSS.
- Checklist updates:
  - Marked legal research, legal theory builder, and trial strategy/argument mapping UI items as complete.
- Files:
  - `frontend/src/pages/ResearchStrategyHubPage.tsx`
  - `frontend/src/styles/index.css`
  - `docs/plans/2026-02-09_gap_checklist_live.md`
- Validation:
  - `cd frontend && npm run build` -> success
  - `API_BASE_URL=http://localhost:8000 CASE_ID=CASE-042 ./scripts/smoke-operational.sh` -> success (`smoke_report_20260213_162509.md`)

## 2026-02-14 (Python 3.13 Install Guardrails + Bootstrap)
- Root cause validated: local `.venv` was created on Python 3.13, which is incompatible with pinned wheels (`torch==2.4.0`, legacy `coqui-tts` pin); also observed uv sidecar-copy issues on external volume mounts.
- Dependency updates:
  - `backend/requirements.txt`: pinned `swarms==9.0.0` for deterministic resolver behavior.
  - `backend/requirements.txt`: `coqui-tts` pinned to `0.27.5` (valid release line).
- Added one-command bootstrap for reproducible local env setup:
  - `scripts/bootstrap-python-env.sh`
- Updated startup/setup docs with explicit recovery flow and Python-version troubleshooting:
  - `docs/QUICKSTART.md`
  - `docs/SETUP_AND_START.md`
  - `README.md`
- Verified resolver on supported runtime:
  - `uv pip install --python /opt/homebrew/bin/python3.11 --dry-run -r backend/requirements.txt` (resolved successfully)
- Local `.venv` from failed interrupted installs was removed to avoid carrying corrupt package metadata; bootstrap script should be re-run from clean state.
- Added explicit AppleDouble (`._*`) cleanup guidance in setup docs after reproducing `Ignoring invalid distribution -...` behavior on `/Volumes` workspace mounts.
