# CoCounsel — Project Charter

> **This document is the constitutional source of truth for the CoCounsel project.**
> Every PR, every agent turn, every architectural decision must align with this charter.
> If a proposed change contradicts this document, the change loses — not the charter.

---

## 1. What CoCounsel IS

CoCounsel is a **production-grade, AI-powered legal command platform** that:

- Automates document discovery, ingestion, analysis, and strategy generation for legal professionals
- Orchestrates **swarm-based agent teams** — specialized groups that collaborate on complex legal workflows
- Provides **multi-provider LLM routing** — OpenRouter-first with automatic fallback to local runtimes (Ollama, LM Studio, LocalAI)
- Builds and maintains a **legal knowledge graph** for entity extraction, relationship mapping, and case intelligence
- Delivers a **premium, dark-themed UI** (Apex design system) rivaling commercial SaaS products

## 2. What CoCounsel IS NOT

- ❌ A chatbot wrapper or prompt playground
- ❌ A demo, proof-of-concept, or MVP
- ❌ A monolithic application — it is modular by design
- ❌ Tied to any single LLM provider
- ❌ A project that tolerates technical debt accumulation

## 3. Non-Negotiable Principles

### 3.1 LlamaIndex Is THE Framework

All document processing — loading, parsing, chunking, embedding, classification, and knowledge graph upsert — **MUST** go through LlamaIndex and its plugin ecosystem.

- **No raw PDF parsing** outside LlamaIndex readers
- **No custom chunkers** — use `SentenceSplitter` or LlamaIndex node parsers
- **No direct Neo4j writes** for knowledge graph — use `llama-index-graph-stores-neo4j`
- **No custom embedding code** — use LlamaIndex embedding adapters
- Reference: `docs/ADR/001-llamaindex-standard.md`

### 3.2 Module Boundaries

Import direction flows **downward only**. Reverse imports are violations.

```
API Layer (backend/app/api/)
    ↓
Service Layer (backend/app/services/)
    ↓
Agent Layer (backend/app/agents/)
    ↓
Ingestion Layer (backend/ingestion/)
    ↓
Config / Models (backend/app/config.py, backend/app/models/)
```

- API modules may import from Services
- Services may import from Agents and Ingestion
- Agents may import from Ingestion
- **Nothing imports upward** (e.g., Ingestion must never import from API)

### 3.3 No Hardcoded Secrets

- All secrets come from environment variables or a secrets manager
- Default values for secrets in `config.py` must be `None`, never a real value
- Production/staging startup **must fail** if critical secrets are missing

### 3.4 File Size Discipline

- No single Python file exceeds **600 lines** without a documented justification
- No single TypeScript/TSX file exceeds **700 lines** without a documented justification
- When a file grows past its limit, it must be decomposed before new features are added

### 3.5 Every Agent Belongs to a Team

- All agents in `backend/app/agents/` must be registered to a team in `backend/app/agents/teams/`
- Orphan agents (not referenced by any team builder) are violations
- The swarm status API must dynamically discover agents from team modules

### 3.6 OpenRouter-First, Local-Fallback

- Default provider chain: OpenRouter → Ollama → LocalAI → LM Studio → heuristic offline
- Users can override this in Settings, but the default must be cloud-first with graceful degradation
- BYOK (Bring Your Own Key) is required for cloud providers — no anonymous API key provisioning

## 4. Tech Stack Decisions

| Layer | Technology | Status |
|-------|-----------|--------|
## 4. Technical Constraints

- **Vector Database**: Qdrant (via LlamaIndex `QdrantVectorStore`).
- **Data Framework**: LlamaIndex is the standard for all data ingestion, indexing, and retrieval (ADR-001).
- **Frontend**: React + Vite (TypeScript).
- **Backend**: FastAPI (Python 3.11+).
- **Design System**: Apex (dark, monochrome, clinical)
- **CI/CD**: GitHub Actions
- **Containerization**: Docker Compose (dev), Helm (prod)
- **Observability**: OpenTelemetry + Grafana

## 5. Architectural Boundaries Diagram

```
┌─────────────────────────────────────────────────────┐
│                   Frontend (React/TS)                │
│  SettingsPanel · Dashboard · SwarmWorldView · Cases  │
└───────────────────────┬─────────────────────────────┘
                        │ HTTP / WebSocket
┌───────────────────────▼─────────────────────────────┐
│              API Layer (FastAPI routers)              │
│  agents.py · cases.py · swarm_status.py · setup.py   │
├──────────────────────────────────────────────────────┤
│            Service Layer (business logic)             │
│  ingestion.py · retrieval.py · graph.py · knowledge  │
├──────────────────────────────────────────────────────┤
│            Agent Layer (swarm teams)                  │
│  6 teams: doc_ingestion · forensic · legal_research  │
│  litigation · software_dev · ai_qa_oversight         │
├──────────────────────────────────────────────────────┤
│          Ingestion Layer (LlamaIndex pipeline)        │
│  pipeline.py · loader_registry · llama_index_factory │
├──────────────────────────────────────────────────────┤
│              Data Layer                               │
│  Neo4j (graph) · Qdrant (vectors) · Supabase (RDBMS)│
└──────────────────────────────────────────────────────┘
```

## 6. Quality Gates

Every change to this codebase must pass:

1. **Charter Alignment** — Does it follow the principles in §3?
2. **Drift Guard** — `python backend/drift_guard.py` exits 0
3. **Type Safety** — `tsc --noEmit` (frontend), `mypy` (backend)
4. **Lint** — `ruff` (backend), `eslint` (frontend)
5. **Tests** — `pytest` with ≥75% coverage (backend), `vitest` (frontend)
6. **Build** — `npm run build` succeeds

## 7. Versioning

- This charter is versioned. Changes require explicit approval.
- **Charter v1.0** — Established 2026-02-16
