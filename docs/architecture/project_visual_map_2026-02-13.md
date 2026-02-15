# Project Visual Map (2026-02-13)

This is the current reconstructed architecture snapshot for `co-counsel_final`.

## 1) Runtime Topology (Docker Compose)

```mermaid
flowchart LR
  U["User Browser"] --> FE["frontend / frontend-prod"]
  FE --> API["FastAPI API :8000"]

  API --> N4J["Neo4j :7687/:7474"]
  API --> QDR["Qdrant :6333/:6334"]
  API --> STT["STT (faster-whisper) :9000 (voice profile)"]
  API --> TTS["TTS (Larynx) :5002 (voice profile)"]

  API --> DOCS["Document Storage"]
  API --> WORK["Workflow + Jobs + Workspaces"]
  API --> FOREN["Forensics Storage"]
  API --> TL["Timeline Storage"]
  API --> GSNAP["Graph Snapshots"]
  API --> TELE["Telemetry Buffer"]
  API --> BILL["Billing Usage Store"]

  OTEL["OpenTelemetry Collector (prod)"] --> GRAF["Grafana (prod)"]
  API -. traces/metrics .-> OTEL
  BAK["Storage Backup (prod)"] --> BKVOL["Backup Volume"]
```

## 2) Backend Capability Map

```mermaid
flowchart TB
  API["FastAPI app/main.py"] --> R1["health / parity / compat / workflow control"]
  API --> R2["graph / courts / voice"]
  API --> R3["ingestion / retrieval / timeline / presentation"]
  API --> R4["forensics / evidence_binder / legal_research / legal_theory"]
  API --> R5["automation / scenarios / settings / billing / cost"]

  R2 --> GS["GraphService"]
  R2 --> CIS["CourtIntegrationService"]
  R2 --> VS["VoiceService"]
  R1 --> WF["WorkflowControlService"]
  R1 --> PO["ParityOpsService"]

  GS --> N4J["Neo4j"]
  GS --> QDR["Qdrant / Vector backend"]
  CIS --> KG["Knowledge Graph Ingestion"]
  VS --> STT["STT Provider"]
  VS --> TTS["TTS Provider"]
```

## 3) Swarms / Teams / Orchestration

```mermaid
flowchart LR
  ORCH["SwarmsOrchestrator + AgentsService"] --> T0["Base Agent Graph"]
  ORCH --> T1["Document Ingestion Team"]
  ORCH --> T2["Forensic Analysis Team"]
  ORCH --> T3["Legal Research Team"]
  ORCH --> T4["Litigation Support Team"]
  ORCH --> T5["Software Development Team"]
  ORCH --> T6["AI QA Oversight Committee"]

  T1 --> TOOL1["Ingestion + Indexing + KG Tools"]
  T2 --> TOOL2["Document/Image/Financial Forensics Tools"]
  T3 --> TOOL3["Case Law + Research Tools"]
  T4 --> TOOL4["Timeline + Presentation + Drafting Tools"]
  T6 --> QA["Validator / Critic / Refinement QA"]
```

## 4) Core Operational Flow

```mermaid
sequenceDiagram
  participant User
  participant UI as Frontend
  participant API as API
  participant ING as Ingestion Pipeline
  participant KG as Graph/Vector Layer
  participant SW as Swarms
  participant OUT as Timeline/Presentation/Reports

  User->>UI: Upload files / ask legal question
  UI->>API: Ingestion + query requests
  API->>ING: Parse/chunk/embed/extract
  ING->>KG: Upsert entities/edges + vectors
  API->>SW: Run multi-agent workflow
  SW->>KG: Retrieve citations + supporting facts
  SW->>OUT: Build strategy/timeline/presentation artifacts
  OUT-->>UI: Rendered insights with citations
```

## 5) Source Pointers

- Runtime services: `docker-compose.yml`
- API bootstrap/router inclusion: `backend/app/main.py`
- Router domains: `backend/app/api/`
- Workflow control-plane: `backend/app/api/workflow.py`, `backend/app/services/workflow_control.py`
- Parity inventory + workflow migration: `backend/app/api/parity.py`, `backend/app/services/parity_ops.py`
- Swarms runner/orchestrator: `backend/app/agents/runner.py`
- Graph API + citation payloads: `backend/app/api/graph.py`
- Court integration flow: `backend/app/services/court_integration.py`
- Frontend routes: `frontend/src/App.tsx`
