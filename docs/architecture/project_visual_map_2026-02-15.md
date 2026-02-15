# Co-Counsel Project Visual Map (2026-02-15)

This map reflects the current reconstructed runtime and parity slices: ingestion, swarms orchestration, graph/timeline, court integrations, and operator UX.

## Runtime Services

```mermaid
flowchart LR
  UI["Frontend (React/Vite)"] --> API["Backend API (FastAPI)"]
  API --> SW["Swarms Orchestrator"]
  API --> ING["Ingestion + LlamaIndex"]
  API --> KG["Knowledge Graph Service"]
  API --> TL["Timeline + Storyboard Service"]
  API --> FR["Forensics Service"]
  API --> PR["Presentation/Binder Service"]
  API --> CR["Court Integration Service"]
  API --> WF["Workflow Runs + Schedules + Policy"]
  CR --> CP["Payment Queue (PACER/UniCourt/LACS)"]
  CR --> EXT["Court Sources (CourtListener/CaseLaw/PACER/UniCourt/LACS/LegInfo)"]
  ING --> VS["Vector Store (Qdrant/Chroma)"]
  KG --> GDB["Graph Store (Neo4j-compatible API)"]
  TL --> EXP["Timeline Exporters (MD/HTML/PDF/XLSX/Web Storyboard)"]
  FR --> RPT["Forensics Reports + Audit Trail"]
```

## Operator Surfaces

```mermaid
flowchart TD
  NAV["Main Navigation"] --> DASH["Dashboard / Discovery"]
  NAV --> CENT["CENTCOM War Room"]
  NAV --> GRAPH["3D Graph Explorer"]
  NAV --> WORK["Workflow Flight Deck"]
  NAV --> TLV["Timeline Builder"]
  NAV --> PRES["In-Court Presentation"]
  NAV --> RS["Research + Theory + Strategy Hub"]
  NAV --> TU["Trial University + Onboarding"]
  NAV --> VOICE["Voice Console"]
  CENT --> WF
  GRAPH --> KG
  TLV --> TL
  PRES --> PR
  RS --> SW
```

## Swarm Execution Path

```mermaid
flowchart LR
  START["Run Trigger (Manual or Scheduled)"] --> P1["ingestion"]
  P1 --> P2["preprocess"]
  P2 --> P3["forensics"]
  P3 --> P4["parsing_chunking"]
  P4 --> P5["indexing"]
  P5 --> P6["fact_extraction"]
  P6 --> P7["timeline"]
  P7 --> P8["legal_theories"]
  P8 --> P9["strategy"]
  P9 --> P10["drafting"]
  P10 --> P11["qa_review"]
  P11 --> OUT["Artifacts + Graph + Timeline + Briefs"]
  OUT --> AUDIT["Audit Log + Mission Checklist + Readiness Gate"]
```
