# Contribution Checklist

Every change to CoCounsel must answer these questions before merge.
Reference: [PROJECT_CHARTER.md](../PROJECT_CHARTER.md)

---

## Required Checks

### 1. Charter Alignment
- [ ] Does this change align with the CoCounsel Project Charter?
- [ ] Does it respect the module boundary rules (API → Services → Agents → Ingestion)?

### 2. LlamaIndex Standard (ADR-001)
- [ ] If this change touches document processing, does it use LlamaIndex?
- [ ] No raw PDF parsing, custom chunkers, or direct Neo4j graph writes?

### 3. File Size Discipline
- [ ] No Python file exceeds 600 lines?
- [ ] No TypeScript/TSX file exceeds 700 lines?
- [ ] If a file is over-limit, has it been decomposed?

### 4. Security
- [ ] No hardcoded secrets, API keys, or passwords?
- [ ] All secrets sourced from environment variables?

### 5. Agent Registration
- [ ] If adding a new agent, is it registered to a team in `backend/app/agents/teams/`?
- [ ] Does `swarm_status.py` dynamically pick it up?

### 6. Automated Checks
- [ ] `python backend/drift_guard.py` exits 0
- [ ] `tsc --noEmit` passes (frontend)
- [ ] `pytest` passes with ≥75% coverage (backend)

### 7. Provider Compatibility
- [ ] If adding LLM calls, do they go through the multi-provider routing layer?
- [ ] Tested with at least one cloud provider AND one local provider?

---

## When to Update the Charter

If your change requires violating a Charter principle, **stop and discuss**.
The Charter changes require explicit approval — the code adapts to the Charter, not the other way around.
