import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createWorkflowRun,
  getWorkflowEvents,
  getWorkflowRun,
  pauseWorkflowRun,
  resumeWorkflowRun,
  retryWorkflowPhase,
  stopWorkflowRun,
  WorkflowRunState,
} from '@/services/workflow_api';
import { useSharedCaseId } from '@/hooks/useSharedCaseId';

const PHASES = [
  'ingestion',
  'preprocess',
  'forensics',
  'parsing_chunking',
  'indexing',
  'fact_extraction',
  'timeline',
  'legal_theories',
  'strategy',
  'drafting',
  'qa_review',
];

const PHASE_LABELS: Record<string, string> = {
  ingestion: 'Ingestion',
  preprocess: 'Preprocess',
  forensics: 'Forensics',
  parsing_chunking: 'Parsing + Chunking',
  indexing: 'Indexing',
  fact_extraction: 'Fact Extraction',
  timeline: 'Timeline',
  legal_theories: 'Legal Theories',
  strategy: 'Strategy',
  drafting: 'Drafting',
  qa_review: 'QA Review',
};

const TERMINAL_STATES = new Set(['succeeded', 'failed', 'stopped']);

const QUICK_LINKS = [
  { to: '/ingestion', label: 'Ingestion Console', hint: 'Folder/upload source ops' },
  { to: '/timeline', label: 'Timeline Builder', hint: 'Deadlines, storyboard, exports' },
  { to: '/graph', label: 'Graph Explorer', hint: '3D graph + citations' },
  { to: '/in-court-presentation', label: 'In-Court Presentation', hint: 'Exhibit binder playback' },
  { to: '/centcom', label: 'CENTCOM War Room', hint: 'Full orchestration console' },
  { to: '/parity-ops', label: 'Parity Ops', hint: 'Legacy workflow recovery' },
];

const statusLabel = (value?: string | null): string => {
  if (!value) return 'idle';
  return value.replace('_', ' ');
};

export default function CaseWorkflowPage() {
  const { caseId, setCaseId } = useSharedCaseId();
  const [selectedPhases, setSelectedPhases] = useState<string[]>(PHASES);
  const [runState, setRunState] = useState<WorkflowRunState | null>(null);
  const [events, setEvents] = useState<Array<{ event: string; timestamp: string; payload: Record<string, unknown> }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const cursorRef = useRef(0);

  const refreshRunState = async (nextRunId?: string) => {
    const activeRunId = nextRunId ?? runState?.run_id;
    if (!activeRunId) {
      return;
    }
    const updated = await getWorkflowRun(caseId, activeRunId);
    setRunState(updated);
  };

  const refreshEvents = async (nextRunId?: string) => {
    const activeRunId = nextRunId ?? runState?.run_id;
    if (!activeRunId) {
      return;
    }
    const response = await getWorkflowEvents(caseId, activeRunId, cursorRef.current);
    if (response.events.length > 0) {
      setEvents((current) => [...response.events, ...current].slice(0, 40));
      cursorRef.current = response.cursor;
    }
  };

  useEffect(() => {
    if (!runState || TERMINAL_STATES.has(runState.status)) {
      return;
    }
    const interval = window.setInterval(() => {
      void refreshRunState();
      void refreshEvents();
    }, 2000);
    return () => window.clearInterval(interval);
  }, [runState?.run_id, runState?.status, caseId]);

  const handleRunSelected = async () => {
    setError(null);
    setRunning(true);
    setStatus('Launching workflow run...');
    setEvents([]);
    cursorRef.current = 0;
    try {
      const run = await createWorkflowRun(caseId, selectedPhases);
      setRunState(run);
      setStatus(`Run ${run.run_id.slice(0, 8)} started.`);
      await refreshEvents(run.run_id);
    } catch (error: any) {
      const message = error?.message ?? 'unknown error';
      setError(message);
      setStatus(`Workflow failed: ${message}`);
    } finally {
      setRunning(false);
    }
  };

  const handleRunAllPhases = () => {
    setSelectedPhases(PHASES);
  };

  const handleClearPhases = () => {
    setSelectedPhases([]);
  };

  const togglePhase = (phase: string) => {
    setSelectedPhases((current) => {
      if (current.includes(phase)) {
        return current.filter((entry) => entry !== phase);
      }
      return [...current, phase];
    });
  };

  const handlePause = async () => {
    if (!runState?.run_id) return;
    setError(null);
    setRunning(true);
    try {
      const updated = await pauseWorkflowRun(caseId, runState.run_id);
      setRunState(updated);
      setStatus('Run paused.');
    } catch (error: any) {
      setError(error?.message ?? 'Failed to pause run');
    } finally {
      setRunning(false);
    }
  };

  const handleResume = async () => {
    if (!runState?.run_id) return;
    setError(null);
    setRunning(true);
    try {
      const updated = await resumeWorkflowRun(caseId, runState.run_id);
      setRunState(updated);
      setStatus('Run resumed.');
    } catch (error: any) {
      setError(error?.message ?? 'Failed to resume run');
    } finally {
      setRunning(false);
    }
  };

  const handleStop = async () => {
    if (!runState?.run_id) return;
    setError(null);
    setRunning(true);
    try {
      const updated = await stopWorkflowRun(caseId, runState.run_id);
      setRunState(updated);
      setStatus('Run stopped.');
    } catch (error: any) {
      setError(error?.message ?? 'Failed to stop run');
    } finally {
      setRunning(false);
    }
  };

  const handleRetry = async (phase?: string) => {
    if (!runState?.run_id) return;
    setError(null);
    setRunning(true);
    try {
      const updated = await retryWorkflowPhase(caseId, runState.run_id, phase);
      setRunState(updated);
      setStatus(phase ? `Retrying ${PHASE_LABELS[phase] ?? phase}.` : 'Retrying workflow.');
    } catch (error: any) {
      setError(error?.message ?? 'Failed to retry run');
    } finally {
      setRunning(false);
    }
  };

  const runProgress = useMemo(() => {
    if (!runState) return 0;
    const total = runState.phases.length || 1;
    const complete = runState.phases.filter((phase) => phase.status === 'succeeded').length;
    return Math.round((complete / total) * 100);
  }, [runState]);

  const failedPhase = useMemo(() => {
    return runState?.phases.find((phase) => phase.status === 'failed')?.phase ?? null;
  }, [runState?.phases]);

  return (
    <section className="panel-shell workflow-page">
      <header>
        <h2>Workflow Flight Deck</h2>
        <p className="panel-subtitle">One launch surface for execution, monitoring, and handoff to specialist stations.</p>
      </header>

      <div className="workflow-controls">
        <div className="field-group">
          <label htmlFor="caseId">Case ID</label>
          <input
            id="caseId"
            type="text"
            className="input-cinematic"
            value={caseId}
            onChange={(event) => setCaseId(event.target.value)}
          />
        </div>
        <button className="btn-cinematic btn-secondary" onClick={handleRunAllPhases} disabled={running}>
          Select All
        </button>
        <button className="btn-cinematic btn-secondary" onClick={handleClearPhases} disabled={running}>
          Clear
        </button>
        <button className="btn-cinematic" onClick={handleRunSelected} disabled={running || selectedPhases.length === 0}>
          Launch Selected
        </button>
      </div>

      <div className="workflow-chip-row">
        {PHASES.map((phase) => {
          const selected = selectedPhases.includes(phase);
          const phaseStatus = runState?.phases.find((entry) => entry.phase === phase)?.status ?? null;
          return (
            <button
              key={phase}
              className={`workflow-chip ${selected ? 'active' : ''}`}
              onClick={() => togglePhase(phase)}
              disabled={running}
            >
              <span>{PHASE_LABELS[phase] ?? phase}</span>
              {phaseStatus && <small className={`chip-status chip-status--${phaseStatus}`}>{statusLabel(phaseStatus)}</small>}
            </button>
          );
        })}
      </div>

      {status && <p className="workflow-status">{status}</p>}
      {error && <p className="workflow-error">{error}</p>}

      <div className="workflow-layout">
        <article className="workflow-card">
          <h3>Run Control</h3>
          <div className="workflow-run-meta">
            <span>Run ID: {runState?.run_id ?? 'none'}</span>
            <span>Status: {statusLabel(runState?.status)}</span>
            <span>Progress: {runProgress}%</span>
          </div>
          <div className="workflow-progress-track">
            <div className="workflow-progress-fill" style={{ width: `${runProgress}%` }} />
          </div>
          <div className="workflow-action-row">
            <button className="btn-cinematic btn-secondary" onClick={handlePause} disabled={running || !runState || runState.status !== 'running'}>
              Pause
            </button>
            <button className="btn-cinematic btn-secondary" onClick={handleResume} disabled={running || !runState || runState.status !== 'paused'}>
              Resume
            </button>
            <button className="btn-cinematic btn-secondary" onClick={handleStop} disabled={running || !runState || TERMINAL_STATES.has(runState.status)}>
              Stop
            </button>
            <button className="btn-cinematic" onClick={() => handleRetry(failedPhase ?? undefined)} disabled={running || !runState}>
              Retry
            </button>
          </div>
        </article>

        <article className="workflow-card">
          <h3>Phase Matrix</h3>
          <div className="workflow-phase-list">
            {(runState?.phases ?? []).map((phase) => (
              <div key={phase.phase} className={`workflow-phase-row workflow-phase-row--${phase.status}`}>
                <div>
                  <strong>{PHASE_LABELS[phase.phase] ?? phase.phase}</strong>
                  <span>{statusLabel(phase.status)}</span>
                </div>
                <button
                  className="btn-cinematic btn-secondary"
                  onClick={() => handleRetry(phase.phase)}
                  disabled={running}
                >
                  Retry Phase
                </button>
              </div>
            ))}
            {!runState && <p className="workflow-empty">Launch a run to populate phase telemetry.</p>}
          </div>
        </article>

        <article className="workflow-card">
          <h3>Event Stream</h3>
          <div className="workflow-event-list">
            {events.map((entry, index) => (
              <div key={`${entry.timestamp}-${index}`} className="workflow-event-item">
                <span>{entry.timestamp}</span>
                <strong>{entry.event}</strong>
              </div>
            ))}
            {events.length === 0 && <p className="workflow-empty">No events yet.</p>}
          </div>
        </article>

        <article className="workflow-card">
          <h3>Station Shortcuts</h3>
          <div className="workflow-shortcut-grid">
            {QUICK_LINKS.map((link) => (
              <Link key={link.to} to={link.to} className="workflow-shortcut">
                <strong>{link.label}</strong>
                <span>{link.hint}</span>
              </Link>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}
