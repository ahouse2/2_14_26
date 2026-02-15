import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createWorkflowSchedule,
  createWorkflowRun,
  deleteWorkflowSchedule,
  getWorkflowEvents,
  getWorkflowPolicy,
  getWorkflowRun,
  listWorkflowSchedules,
  pauseWorkflowRun,
  resumeWorkflowRun,
  retryWorkflowPhase,
  stopWorkflowRun,
  triggerWorkflowSchedule,
  updateWorkflowPolicy,
  updateWorkflowSchedule,
  WorkflowRunEventsResponse,
  WorkflowSchedule,
  WorkflowRunState,
} from '@/services/workflow_api';
import {
  getGraphRefinementStatus,
  restartGraphRefinement,
  GraphRefinementStatus,
} from '@/services/graph_refinement_api';
import {
  authorizeCourtPayment,
  fetchCourtPaymentQueue,
  fetchCourtProviderStatus,
  fetchCourtSyncStatus,
  searchCourtRecords,
} from '@/services/courts_api';
import {
  CourtPaymentQueueItem,
  CourtProviderStatusEntry,
  CourtSearchResultItem,
  CourtSyncStatusPayload,
  TimelineEvent,
} from '@/types';
import { fetchTimeline } from '@/utils/apiClient';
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

const STATIONS = [
  {
    id: 'ingestion',
    label: 'Ingestion Ops',
    phases: ['ingestion', 'preprocess', 'parsing_chunking', 'indexing'],
    focus: 'Sources → normalized corpus',
  },
  {
    id: 'forensics',
    label: 'Forensics Suite',
    phases: ['forensics'],
    focus: 'Authenticity, crypto, custody',
  },
  {
    id: 'graph',
    label: 'Graph Intelligence',
    phases: ['fact_extraction'],
    focus: 'Claims, entities, relationships',
  },
  {
    id: 'timeline',
    label: 'Timeline Builder',
    phases: ['timeline'],
    focus: 'Chronology, deadlines, story mode',
  },
  {
    id: 'theory',
    label: 'Legal Theory',
    phases: ['legal_theories'],
    focus: 'Claims, elements, burdens',
  },
  {
    id: 'strategy',
    label: 'Strategic Desk',
    phases: ['strategy'],
    focus: 'Hearing & trial posture',
  },
  {
    id: 'drafting',
    label: 'Drafting Bay',
    phases: ['drafting'],
    focus: 'Motions, briefs, exhibits',
  },
  {
    id: 'qa',
    label: 'QA & Review',
    phases: ['qa_review'],
    focus: 'Quality gates and sign-off',
  },
];

const QUEUE_ITEMS = [
  { id: 'q1', title: 'Generate courtroom storyboard pack', owner: 'Timeline swarm', eta: '4m', priority: 'high' },
  { id: 'q2', title: 'Validate key exhibit citations', owner: 'QA swarm', eta: '8m', priority: 'medium' },
  { id: 'q3', title: 'Run gap scan on trial narrative', owner: 'Strategy swarm', eta: '12m', priority: 'low' },
];

const AUTO_CHECKS = [
  { id: 'ingest', label: 'Ingestion & preprocessing complete', phases: ['ingestion', 'preprocess', 'parsing_chunking', 'indexing'] },
  { id: 'forensics', label: 'Forensics suite run', phases: ['forensics'] },
  { id: 'timeline', label: 'Timeline published', phases: ['timeline'] },
  { id: 'strategy', label: 'Strategy brief generated', phases: ['strategy'] },
  { id: 'drafting', label: 'Draft package ready', phases: ['drafting'] },
  { id: 'qa', label: 'QA review passed', phases: ['qa_review'] },
];

const MANUAL_CHECKS = [
  { id: 'court_sync', label: 'Courtroom sync verified' },
  { id: 'client_signoff', label: 'Client sign-off recorded' },
  { id: 'trial_pack', label: 'Trial pack sent to counsel table' },
];

const statusTone = (status?: string) => {
  switch (status) {
    case 'running':
      return 'tone-running';
    case 'paused':
      return 'tone-paused';
    case 'failed':
      return 'tone-failed';
    case 'succeeded':
      return 'tone-success';
    case 'stopped':
      return 'tone-stopped';
    default:
      return 'tone-queued';
  }
};

const PAID_COURT_PROVIDERS = new Set(['pacer', 'unicourt', 'lacs']);

function paymentQueueIdFromResult(result: CourtSearchResultItem): string | null {
  const metadata = result.metadata;
  if (!metadata || typeof metadata !== 'object') {
    return null;
  }
  const queueId = (metadata as Record<string, unknown>).payment_queue_id;
  return typeof queueId === 'string' && queueId.trim().length > 0 ? queueId : null;
}

export default function CentcomWarRoomPage() {
  const { caseId, setCaseId } = useSharedCaseId();
  const [selectedPhases, setSelectedPhases] = useState<string[]>(PHASES);
  const [runState, setRunState] = useState<WorkflowRunState | null>(null);
  const [events, setEvents] = useState<WorkflowRunEventsResponse['events']>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [graphStatus, setGraphStatus] = useState<GraphRefinementStatus | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [graphLoading, setGraphLoading] = useState(false);
  const [manualChecklist, setManualChecklist] = useState<Record<string, boolean>>(() =>
    MANUAL_CHECKS.reduce((acc, item) => ({ ...acc, [item.id]: false }), {})
  );
  const [autonomyMode, setAutonomyMode] = useState<'low' | 'balanced' | 'high'>('balanced');
  const [priorityMode, setPriorityMode] = useState<'precision' | 'balanced' | 'speed'>('balanced');
  const [manualPhaseGate, setManualPhaseGate] = useState(true);
  const [trustThreshold, setTrustThreshold] = useState(0.35);
  const [explorationProbability, setExplorationProbability] = useState(0.05);
  const [policyUpdatedAt, setPolicyUpdatedAt] = useState<string | null>(null);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [scheduleName, setScheduleName] = useState('Hourly Litigation Loop');
  const [scheduleInterval, setScheduleInterval] = useState(60);
  const [scheduleManualGate, setScheduleManualGate] = useState(true);
  const [schedules, setSchedules] = useState<WorkflowSchedule[]>([]);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleLoadingId, setScheduleLoadingId] = useState<string | null>(null);
  const [courtProviders, setCourtProviders] = useState<CourtProviderStatusEntry[]>([]);
  const [courtLoading, setCourtLoading] = useState(false);
  const [courtError, setCourtError] = useState<string | null>(null);
  const [deadlineEvents, setDeadlineEvents] = useState<TimelineEvent[]>([]);
  const [deadlineLoading, setDeadlineLoading] = useState(false);
  const [deadlineError, setDeadlineError] = useState<string | null>(null);
  const [courtSearchProvider, setCourtSearchProvider] = useState('courtlistener');
  const [courtSearchQuery, setCourtSearchQuery] = useState('recent family law hearing rulings');
  const [courtSearchJurisdiction, setCourtSearchJurisdiction] = useState('CA');
  const [courtSearchLoading, setCourtSearchLoading] = useState(false);
  const [courtSearchError, setCourtSearchError] = useState<string | null>(null);
  const [courtSearchResults, setCourtSearchResults] = useState<CourtSearchResultItem[]>([]);
  const [courtPaymentQueue, setCourtPaymentQueue] = useState<CourtPaymentQueueItem[]>([]);
  const [courtPaymentError, setCourtPaymentError] = useState<string | null>(null);
  const [courtPaymentLoadingId, setCourtPaymentLoadingId] = useState<string | null>(null);
  const [courtSync, setCourtSync] = useState<CourtSyncStatusPayload | null>(null);
  const cursorRef = useRef(0);

  const runId = runState?.run_id;

  const totals = useMemo(() => {
    if (!runState) {
      return { nodes: 0, edges: 0, timeline: 0, citations: 0, forensics: 0 };
    }
    return runState.phases.reduce(
      (acc, phase) => {
        const summary = phase.summary || {};
        acc.nodes += Number(summary.new_nodes ?? 0);
        acc.edges += Number(summary.new_edges ?? 0);
        acc.timeline += Number(summary.timeline_events ?? 0);
        acc.citations += Number(summary.citations ?? 0);
        acc.forensics += Number(summary.forensics_artifacts ?? 0);
        return acc;
      },
      { nodes: 0, edges: 0, timeline: 0, citations: 0, forensics: 0 }
    );
  }, [runState]);

  const lastError = useMemo(() => {
    if (!runState) {
      return null;
    }
    const failedPhase = runState.phases.find((phase) => phase.status === 'failed');
    return failedPhase?.error ?? null;
  }, [runState]);

  const phaseStatusMap = useMemo(() => {
    return new Map(runState?.phases.map((phase) => [phase.phase, phase.status]) ?? []);
  }, [runState?.phases]);

  const stationSnapshots = useMemo(() => {
    return STATIONS.map((station) => {
      const statuses = station.phases.map((phase) => phaseStatusMap.get(phase) ?? 'queued');
      const total = statuses.length;
      const succeeded = statuses.filter((status) => status === 'succeeded').length;
      const running = statuses.some((status) => status === 'running');
      const failed = statuses.some((status) => status === 'failed');
      const paused = statuses.some((status) => status === 'paused');
      const status = failed
        ? 'failed'
        : running
          ? 'running'
          : paused
            ? 'paused'
            : total > 0 && succeeded === total
              ? 'succeeded'
              : 'queued';
      const progress = total > 0 ? Math.round((succeeded / total) * 100) : 0;
      return { ...station, status, progress, succeeded, total };
    });
  }, [phaseStatusMap]);

  const autoChecklist = useMemo(() => {
    return AUTO_CHECKS.map((item) => {
      const done = item.phases.every((phase) => phaseStatusMap.get(phase) === 'succeeded');
      return { ...item, done };
    });
  }, [phaseStatusMap]);

  const readiness = useMemo(() => {
    const autoDone = autoChecklist.filter((item) => item.done).length;
    const manualDone = MANUAL_CHECKS.filter((item) => manualChecklist[item.id]).length;
    const totalChecks = autoChecklist.length + MANUAL_CHECKS.length;
    const checksRatio = totalChecks > 0 ? (autoDone + manualDone) / totalChecks : 0;

    const totalPhases = runState?.phases.length ?? selectedPhases.length;
    const completedPhases = runState?.phases.filter((phase) => phase.status === 'succeeded').length ?? 0;
    const phaseRatio = totalPhases > 0 ? completedPhases / totalPhases : 0;

    const providerReady =
      courtProviders.length > 0
        ? courtProviders.filter((provider) => provider.ready).length / courtProviders.length
        : 0;
    const graphHealthy = graphStatus?.enabled ? 1 : 0;

    const score = Math.round(checksRatio * 55 + phaseRatio * 25 + providerReady * 12 + graphHealthy * 8);
    const state = score >= 85 ? 'ready' : score >= 65 ? 'watch' : 'blocked';
    return {
      score,
      autoDone,
      manualDone,
      totalChecks,
      completedPhases,
      totalPhases,
      providerReadyCount: courtProviders.filter((provider) => provider.ready).length,
      providerTotalCount: courtProviders.length,
      state,
    };
  }, [autoChecklist, courtProviders, graphStatus?.enabled, manualChecklist, runState?.phases, selectedPhases.length]);

  const nearestDeadline = useMemo(() => {
    const sorted = [...deadlineEvents]
      .filter((event) => Boolean(event.motion_deadline))
      .sort((left, right) => {
        const leftTs = new Date(left.motion_deadline as string).getTime();
        const rightTs = new Date(right.motion_deadline as string).getTime();
        return leftTs - rightTs;
      });
    return sorted[0] ?? null;
  }, [deadlineEvents]);

  const refreshRun = async () => {
    if (!runId) {
      return;
    }
    try {
      const updated = await getWorkflowRun(caseId, runId);
      setRunState(updated);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to refresh run');
    }
  };

  const refreshEvents = async () => {
    if (!runId) {
      return;
    }
    try {
      const response = await getWorkflowEvents(caseId, runId, cursorRef.current);
      cursorRef.current = response.cursor;
      if (response.events.length) {
        setEvents((prev) => [...prev, ...response.events]);
      }
    } catch (err: any) {
      setError(err?.message ?? 'Failed to load events');
    }
  };

  useEffect(() => {
    if (!runId) {
      return;
    }
    const interval = window.setInterval(() => {
      refreshRun();
      refreshEvents();
    }, 3000);
    return () => window.clearInterval(interval);
  }, [runId, caseId]);

  const togglePhase = (phase: string) => {
    setSelectedPhases((prev) =>
      prev.includes(phase) ? prev.filter((item) => item !== phase) : [...prev, phase]
    );
  };

  const handleStartRun = async () => {
    setLoading(true);
    setError(null);
    try {
      const run = await createWorkflowRun(caseId, selectedPhases);
      setRunState(run);
      setEvents([]);
      cursorRef.current = 0;
    } catch (err: any) {
      setError(err?.message ?? 'Failed to start run');
    } finally {
      setLoading(false);
    }
  };

  const handlePause = async () => {
    if (!runId) return;
    setLoading(true);
    try {
      const run = await pauseWorkflowRun(caseId, runId);
      setRunState(run);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to pause run');
    } finally {
      setLoading(false);
    }
  };

  const handleResume = async () => {
    if (!runId) return;
    setLoading(true);
    try {
      const run = await resumeWorkflowRun(caseId, runId);
      setRunState(run);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to resume run');
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async () => {
    if (!runId) return;
    setLoading(true);
    try {
      const run = await stopWorkflowRun(caseId, runId);
      setRunState(run);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to stop run');
    } finally {
      setLoading(false);
    }
  };

  const handleRetry = async () => {
    if (!runId) return;
    setLoading(true);
    try {
      const run = await retryWorkflowPhase(caseId, runId);
      setRunState(run);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to retry run');
    } finally {
      setLoading(false);
    }
  };

  const handleRetryPhase = async (phase: string) => {
    if (!runId) return;
    setLoading(true);
    try {
      const run = await retryWorkflowPhase(caseId, runId, phase);
      setRunState(run);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to retry phase');
    } finally {
      setLoading(false);
    }
  };

  const refreshGraphStatus = async () => {
    try {
      const status = await getGraphRefinementStatus();
      setGraphStatus(status);
      setGraphError(null);
    } catch (err: any) {
      setGraphError(err?.message ?? 'Failed to load graph refinement status');
    }
  };

  const refreshWorkflowPolicy = async () => {
    try {
      const policy = await getWorkflowPolicy();
      setAutonomyMode(policy.autonomy_mode);
      setPriorityMode(policy.priority_mode);
      setManualPhaseGate(policy.manual_phase_gate);
      setTrustThreshold(policy.trust_threshold);
      setExplorationProbability(policy.exploration_probability);
      setPolicyUpdatedAt(policy.updated_at);
      setPolicyError(null);
    } catch (err: any) {
      setPolicyError(err?.message ?? 'Failed to load workflow policy');
    }
  };

  const refreshSchedules = async () => {
    try {
      const payload = await listWorkflowSchedules(caseId);
      const normalized = Array.isArray(payload)
        ? payload
        : Array.isArray((payload as unknown as { schedules?: WorkflowSchedule[] })?.schedules)
          ? (payload as unknown as { schedules: WorkflowSchedule[] }).schedules
          : [];
      setSchedules(normalized);
      setScheduleError(null);
    } catch (err: any) {
      setSchedules([]);
      setScheduleError(err?.message ?? 'Failed to load workflow schedules');
    }
  };

  const refreshCourtStatus = async () => {
    setCourtLoading(true);
    try {
      const payload = await fetchCourtProviderStatus();
      setCourtProviders(payload.providers ?? []);
      const syncPayload = await fetchCourtSyncStatus(caseId, courtSearchJurisdiction.trim() || undefined);
      setCourtSync(syncPayload);
      setCourtError(null);
    } catch (err: any) {
      setCourtError(err?.message ?? 'Failed to load court provider status');
    } finally {
      setCourtLoading(false);
    }
  };

  const refreshCourtPayments = async () => {
    try {
      const payload = await fetchCourtPaymentQueue(caseId);
      setCourtPaymentQueue(payload.items ?? []);
      setCourtPaymentError(null);
    } catch (err: any) {
      setCourtPaymentError(err?.message ?? 'Failed to load court payment queue');
    }
  };

  const refreshDeadlineFeed = async () => {
    setDeadlineLoading(true);
    const nowIso = new Date().toISOString();
    try {
      const payload = await fetchTimeline({
        limit: 12,
        motion_due_after: nowIso,
      });
      const events = (payload.events ?? [])
        .filter((event) => Boolean(event.motion_deadline))
        .sort((left, right) => {
          const leftTs = new Date(left.motion_deadline as string).getTime();
          const rightTs = new Date(right.motion_deadline as string).getTime();
          return leftTs - rightTs;
        });
      setDeadlineEvents(events);
      setDeadlineError(null);
    } catch (err: any) {
      setDeadlineError(err?.message ?? 'Failed to load deadline feed');
    } finally {
      setDeadlineLoading(false);
    }
  };

  const runCourtSearch = async (paymentToken?: string) => {
    if (!courtSearchQuery.trim()) return;
    setCourtSearchLoading(true);
    setCourtSearchError(null);
    try {
      const payload = await searchCourtRecords({
        provider: courtSearchProvider,
        query: courtSearchQuery.trim(),
        jurisdiction: courtSearchJurisdiction.trim() || undefined,
        limit: 8,
        payment_token: paymentToken ?? null,
      });
      setCourtSearchResults(payload.results ?? []);
      if (
        PAID_COURT_PROVIDERS.has(courtSearchProvider) &&
        !paymentToken &&
        (payload.payment_queue?.pending ?? 0) > 0
      ) {
        setCourtSearchError('Payment authorization required. Approve the queued charge below and rerun.');
      }
      await refreshCourtPayments();
      await refreshCourtStatus();
    } catch (err: any) {
      setCourtSearchError(err?.message ?? 'Court search failed');
      setCourtSearchResults([]);
    } finally {
      setCourtSearchLoading(false);
    }
  };

  const handleAuthorizeCourtPayment = async (queueId: string) => {
    setCourtPaymentLoadingId(queueId);
    setCourtSearchError(null);
    try {
      const authorization = await authorizeCourtPayment(queueId);
      const providerMatches = authorization.provider === courtSearchProvider;
      const queryMatches = authorization.query === courtSearchQuery.trim();
      if (providerMatches && queryMatches) {
        await runCourtSearch(authorization.payment_token);
      } else {
        await refreshCourtPayments();
        await refreshCourtStatus();
      }
    } catch (err: any) {
      setCourtPaymentError(err?.message ?? 'Failed to authorize payment');
    } finally {
      setCourtPaymentLoadingId(null);
    }
  };

  const handleGraphRestart = async () => {
    setGraphLoading(true);
    try {
      const status = await restartGraphRefinement();
      setGraphStatus(status);
      setGraphError(null);
    } catch (err: any) {
      setGraphError(err?.message ?? 'Failed to restart graph refinement');
    } finally {
      setGraphLoading(false);
    }
  };

  const handlePolicyDeploy = async () => {
    setPolicySaving(true);
    setPolicyError(null);
    try {
      const updated = await updateWorkflowPolicy({
        autonomy_mode: autonomyMode,
        priority_mode: priorityMode,
        manual_phase_gate: manualPhaseGate,
        trust_threshold: trustThreshold,
        exploration_probability: explorationProbability,
        default_phases: selectedPhases,
      });
      setPolicyUpdatedAt(updated.updated_at);
    } catch (err: any) {
      setPolicyError(err?.message ?? 'Failed to deploy policy');
    } finally {
      setPolicySaving(false);
    }
  };

  const handleScheduleCreate = async () => {
    if (!scheduleName.trim()) {
      return;
    }
    setScheduleLoadingId('creating');
    setScheduleError(null);
    try {
      await createWorkflowSchedule({
        name: scheduleName.trim(),
        case_id: caseId,
        phases: selectedPhases,
        interval_minutes: scheduleInterval,
        enabled: true,
        manual_phase_gate: scheduleManualGate,
      });
      await refreshSchedules();
    } catch (err: any) {
      setScheduleError(err?.message ?? 'Failed to create schedule');
    } finally {
      setScheduleLoadingId(null);
    }
  };

  const handleScheduleToggle = async (schedule: WorkflowSchedule) => {
    setScheduleLoadingId(schedule.schedule_id);
    setScheduleError(null);
    try {
      await updateWorkflowSchedule(schedule.schedule_id, {
        enabled: !schedule.enabled,
        reset_timer: true,
      });
      await refreshSchedules();
    } catch (err: any) {
      setScheduleError(err?.message ?? 'Failed to update schedule');
    } finally {
      setScheduleLoadingId(null);
    }
  };

  const handleScheduleTrigger = async (schedule: WorkflowSchedule) => {
    setScheduleLoadingId(schedule.schedule_id);
    setScheduleError(null);
    try {
      const updated = await triggerWorkflowSchedule(schedule.schedule_id);
      await refreshSchedules();
      if (updated.last_run_id) {
        const run = await getWorkflowRun(updated.case_id, updated.last_run_id);
        setRunState(run);
      }
    } catch (err: any) {
      setScheduleError(err?.message ?? 'Failed to trigger schedule');
    } finally {
      setScheduleLoadingId(null);
    }
  };

  const handleScheduleDelete = async (schedule: WorkflowSchedule) => {
    setScheduleLoadingId(schedule.schedule_id);
    setScheduleError(null);
    try {
      await deleteWorkflowSchedule(schedule.schedule_id);
      await refreshSchedules();
    } catch (err: any) {
      setScheduleError(err?.message ?? 'Failed to delete schedule');
    } finally {
      setScheduleLoadingId(null);
    }
  };

  useEffect(() => {
    refreshGraphStatus();
    void refreshWorkflowPolicy();
    void refreshSchedules();
    const interval = window.setInterval(refreshGraphStatus, 10000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    void refreshCourtStatus();
    void refreshDeadlineFeed();
    void refreshCourtPayments();
    const interval = window.setInterval(() => {
      void refreshCourtStatus();
      void refreshDeadlineFeed();
      void refreshCourtPayments();
    }, 30000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    void refreshSchedules();
  }, [caseId]);

  return (
    <div className="centcom-shell">
      <section className="centcom-header">
        <div>
          <p className="centcom-eyebrow">CENTCOM</p>
          <h1 className="centcom-title">War Room Orchestration</h1>
          <p className="centcom-subtitle">Command, monitor, and audit every swarm phase in real time.</p>
          <div className="centcom-readiness-strip">
            <div>
              <span>Mission Readiness</span>
              <strong>{readiness.score}%</strong>
            </div>
            <div>
              <span>Checks</span>
              <strong>
                {readiness.autoDone + readiness.manualDone}/{readiness.totalChecks}
              </strong>
            </div>
            <div>
              <span>Provider Readiness</span>
              <strong>
                {readiness.providerReadyCount}/{readiness.providerTotalCount || 0}
              </strong>
            </div>
          </div>
        </div>
        <div className="centcom-status-stack">
          <div className={`centcom-status ${statusTone(runState?.status)}`}>
            {runState?.status ?? 'idle'}
          </div>
          <div className={`centcom-status mission-${readiness.state}`}>
            {readiness.state === 'ready'
              ? 'mission ready'
              : readiness.state === 'watch'
                ? 'watchlist'
                : 'blocked'}
          </div>
        </div>
      </section>

      <section className="centcom-grid">
        <aside className="centcom-panel centcom-panel--controls">
          <h2>Run Command</h2>
          <label className="centcom-label">Case ID</label>
          <input
            className="centcom-input"
            value={caseId || 'default'}
            onChange={(event) => setCaseId(event.target.value)}
          />

          <div className="centcom-phase-list">
            {PHASES.map((phase) => (
              <button
                key={phase}
                type="button"
                className={selectedPhases.includes(phase) ? 'phase-chip active' : 'phase-chip'}
                onClick={() => togglePhase(phase)}
              >
                {phase.replace('_', ' ')}
              </button>
            ))}
          </div>

          <div className="centcom-controls">
            <button className="centcom-btn primary" onClick={handleStartRun} disabled={loading}>
              Start Run
            </button>
            <button className="centcom-btn" onClick={handlePause} disabled={!runId || loading}>
              Pause
            </button>
            <button className="centcom-btn" onClick={handleResume} disabled={!runId || loading}>
              Resume
            </button>
            <button className="centcom-btn danger" onClick={handleStop} disabled={!runId || loading}>
              Stop
            </button>
            <button className="centcom-btn" onClick={handleRetry} disabled={!runId || loading}>
              Retry Failed Phase
            </button>
          </div>

          {error && <p className="centcom-error">{error}</p>}
          {runState?.run_id && (
            <div className="centcom-run-meta">
              <div><span>Run ID</span> {runState.run_id}</div>
              <div><span>Current Phase</span> {runState.current_phase ?? '—'}</div>
            </div>
          )}
        </aside>

        <div className="centcom-panel centcom-panel--timeline">
          <h2>Phase Timeline</h2>
          <div className="centcom-phase-timeline">
            {runState?.phases?.map((phase) => (
              <div key={phase.phase} className={`phase-row ${statusTone(phase.status)}`}>
                <div>
                  <div className="phase-title">{phase.phase.replace('_', ' ')}</div>
                  <div className="phase-meta">
                    <span>Status: {phase.status}</span>
                    <span>Updated: {phase.completed_at ?? phase.started_at ?? '—'}</span>
                  </div>
                  {phase.error && <div className="phase-error">{phase.error}</div>}
                </div>
                <button
                  className="centcom-btn ghost"
                  onClick={() => handleRetryPhase(phase.phase)}
                  disabled={!runId || loading}
                >
                  Re-run
                </button>
              </div>
            ))}
          </div>
        </div>

        <aside className="centcom-panel centcom-panel--telemetry">
          <h2>Telemetry & Yield</h2>
          <div className="centcom-telemetry-grid">
            <div className="telemetry-card">
              <span>Graph Nodes</span>
              <strong>{totals.nodes}</strong>
            </div>
            <div className="telemetry-card">
              <span>Graph Edges</span>
              <strong>{totals.edges}</strong>
            </div>
            <div className="telemetry-card">
              <span>Timeline Events</span>
              <strong>{totals.timeline}</strong>
            </div>
            <div className="telemetry-card">
              <span>Citations</span>
              <strong>{totals.citations}</strong>
            </div>
            <div className="telemetry-card">
              <span>Forensics Artifacts</span>
              <strong>{totals.forensics}</strong>
            </div>
          </div>
          {lastError && (
            <div className="centcom-alert">
              <span>Last Error</span>
              <p>{lastError}</p>
            </div>
          )}
          <div className="centcom-readiness-card">
            <header>
              <span>Release Gate</span>
              <strong>{readiness.score}%</strong>
            </header>
            <div className="centcom-readiness-meter" role="presentation">
              <div style={{ width: `${Math.max(0, Math.min(readiness.score, 100))}%` }} />
            </div>
            <p className="centcom-muted">
              {readiness.completedPhases}/{readiness.totalPhases} phases complete ·{' '}
              {readiness.autoDone + readiness.manualDone}/{readiness.totalChecks} checks cleared
            </p>
          </div>
        </aside>

        <section className="centcom-panel centcom-panel--wide centcom-panel--stations">
          <div className="centcom-panel-header">
            <div>
              <h2>Swarm Stations</h2>
              <p className="centcom-muted">Live phase health across all mission-critical swarms.</p>
            </div>
            <div className="centcom-panel-actions">
              <button className="centcom-btn ghost">Snapshot</button>
              <button className="centcom-btn ghost">Assign</button>
            </div>
          </div>
          <div className="centcom-station-grid">
            {stationSnapshots.map((station) => (
              <article key={station.id} className={`centcom-station-card ${statusTone(station.status)}`}>
                <header>
                  <div>
                    <h3>{station.label}</h3>
                    <p>{station.focus}</p>
                  </div>
                  <span className={`station-status ${statusTone(station.status)}`}>{station.status}</span>
                </header>
                <div className="station-progress">
                  <div style={{ width: `${station.progress}%` }} />
                </div>
                <div className="station-meta">
                  <span>{station.succeeded}/{station.total} phases</span>
                  <span>{station.progress}% complete</span>
                </div>
                <div className="station-tags">
                  {station.phases.map((phase) => (
                    <span key={`${station.id}-${phase}`}>{phase.replace('_', ' ')}</span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="centcom-panel centcom-panel--wide centcom-panel--queue">
          <div className="centcom-panel-header">
            <div>
              <h2>Priority Queue</h2>
              <p className="centcom-muted">Next critical runs and human checkpoints.</p>
            </div>
            <div className="centcom-panel-actions">
              <button className="centcom-btn ghost">Reorder</button>
              <button className="centcom-btn ghost">Add Task</button>
            </div>
          </div>
          <div className="centcom-queue">
            {QUEUE_ITEMS.map((item) => (
              <div key={item.id} className={`centcom-queue-item priority-${item.priority}`}>
                <div>
                  <strong>{item.title}</strong>
                  <span>{item.owner}</span>
                </div>
                <div className="queue-meta">
                  <span>{item.priority.toUpperCase()}</span>
                  <span>ETA {item.eta}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <aside className="centcom-panel centcom-panel--controls">
          <h2>Command Deck</h2>
          <div className="centcom-deck">
            <div className="centcom-deck-row">
              <span>Autonomy</span>
              <select
                className="centcom-input"
                value={autonomyMode}
                onChange={(event) => setAutonomyMode(event.target.value as 'low' | 'balanced' | 'high')}
              >
                <option value="low">Low</option>
                <option value="balanced">Balanced</option>
                <option value="high">High</option>
              </select>
            </div>
            <div className="centcom-deck-row">
              <span>Priority Mode</span>
              <select
                className="centcom-input"
                value={priorityMode}
                onChange={(event) => setPriorityMode(event.target.value as 'precision' | 'balanced' | 'speed')}
              >
                <option value="precision">Precision</option>
                <option value="balanced">Balanced</option>
                <option value="speed">Speed</option>
              </select>
            </div>
            <div className="centcom-deck-row">
              <span>Manual Phase Gate</span>
              <label className="centcom-switch">
                <input
                  type="checkbox"
                  checked={manualPhaseGate}
                  onChange={(event) => setManualPhaseGate(event.target.checked)}
                />
                <strong>{manualPhaseGate ? 'Enabled' : 'Disabled'}</strong>
              </label>
            </div>
            <div className="centcom-deck-row">
              <span>Trust Threshold</span>
              <input
                className="centcom-input"
                type="number"
                min={0}
                max={1.5}
                step={0.01}
                value={Number.isFinite(trustThreshold) ? trustThreshold : 0.35}
                onChange={(event) => setTrustThreshold(Number(event.target.value))}
              />
            </div>
            <div className="centcom-deck-row">
              <span>Exploration Probability</span>
              <input
                className="centcom-input"
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={Number.isFinite(explorationProbability) ? explorationProbability : 0.05}
                onChange={(event) => setExplorationProbability(Number(event.target.value))}
              />
            </div>
            <div className="centcom-deck-actions">
              <button className="centcom-btn primary" onClick={() => void handlePolicyDeploy()} disabled={policySaving}>
                {policySaving ? 'Deploying...' : 'Deploy Pulse'}
              </button>
              <button className="centcom-btn">Send Status Brief</button>
            </div>
            {policyUpdatedAt && (
              <p className="centcom-muted">Policy updated {new Date(policyUpdatedAt).toLocaleString()}</p>
            )}
            {policyError && <p className="centcom-error">{policyError}</p>}
          </div>
          <div className="centcom-schedule-panel">
            <h3>Scheduled Triggers</h3>
            <div className="centcom-deck-row">
              <span>Name</span>
              <input
                className="centcom-input"
                value={scheduleName}
                onChange={(event) => setScheduleName(event.target.value)}
              />
            </div>
            <div className="centcom-deck-row">
              <span>Interval (min)</span>
              <input
                className="centcom-input"
                type="number"
                min={1}
                max={1440}
                value={scheduleInterval}
                onChange={(event) => setScheduleInterval(Math.max(1, Number(event.target.value) || 1))}
              />
            </div>
            <div className="centcom-deck-row">
              <span>Gate Runs For Manual Resume</span>
              <label className="centcom-switch">
                <input
                  type="checkbox"
                  checked={scheduleManualGate}
                  onChange={(event) => setScheduleManualGate(event.target.checked)}
                />
                <strong>{scheduleManualGate ? 'Enabled' : 'Disabled'}</strong>
              </label>
            </div>
            <div className="centcom-deck-actions">
              <button
                className="centcom-btn primary"
                onClick={() => void handleScheduleCreate()}
                disabled={scheduleLoadingId === 'creating'}
              >
                {scheduleLoadingId === 'creating' ? 'Creating...' : 'Create Schedule'}
              </button>
            </div>
            {scheduleError && <p className="centcom-error">{scheduleError}</p>}
            <div className="centcom-schedule-list">
              {schedules.length === 0 && <p className="centcom-muted">No schedules configured for this case.</p>}
              {schedules.map((schedule) => (
                <div key={schedule.schedule_id} className="centcom-schedule-item">
                  <div>
                    <strong>{schedule.name}</strong>
                    <p className="centcom-muted">
                      Every {schedule.interval_minutes}m · next {schedule.next_run_at ? new Date(schedule.next_run_at).toLocaleString() : 'n/a'}
                    </p>
                    <p className="centcom-muted">
                      Last run: {schedule.last_run_at ? new Date(schedule.last_run_at).toLocaleString() : 'none'}
                    </p>
                  </div>
                  <div className="centcom-schedule-actions">
                    <button
                      className="centcom-btn ghost"
                      onClick={() => void handleScheduleToggle(schedule)}
                      disabled={scheduleLoadingId === schedule.schedule_id}
                    >
                      {schedule.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      className="centcom-btn ghost"
                      onClick={() => void handleScheduleTrigger(schedule)}
                      disabled={scheduleLoadingId === schedule.schedule_id}
                    >
                      Trigger
                    </button>
                    <button
                      className="centcom-btn danger"
                      onClick={() => void handleScheduleDelete(schedule)}
                      disabled={scheduleLoadingId === schedule.schedule_id}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <aside className="centcom-panel centcom-panel--controls">
          <h2>Mission Checklist</h2>
          <div className="centcom-checklist">
            {autoChecklist.map((item) => (
              <label key={item.id} className={`check-row ${item.done ? 'done' : ''}`}>
                <input type="checkbox" checked={item.done} readOnly />
                <span>{item.label}</span>
                <em>auto</em>
              </label>
            ))}
            {MANUAL_CHECKS.map((item) => (
              <label key={item.id} className={`check-row ${manualChecklist[item.id] ? 'done' : ''}`}>
                <input
                  type="checkbox"
                  checked={manualChecklist[item.id]}
                  onChange={(event) =>
                    setManualChecklist((prev) => ({ ...prev, [item.id]: event.target.checked }))
                  }
                />
                <span>{item.label}</span>
                <em>manual</em>
              </label>
            ))}
          </div>
        </aside>

        <aside className="centcom-panel centcom-panel--telemetry">
          <h2>Graph Refinement Swarm</h2>
          {graphError && <p className="centcom-error">{graphError}</p>}
          {graphStatus ? (
            <div className="centcom-run-meta">
              <div><span>Status</span> {graphStatus.running ? 'running' : 'idle'}</div>
              <div><span>Enabled</span> {graphStatus.enabled ? 'yes' : 'no'}</div>
              <div><span>Idle runs</span> {graphStatus.idle_runs} / {graphStatus.idle_limit}</div>
              <div><span>Interval (s)</span> {graphStatus.interval_seconds}</div>
              <div><span>Min new edges</span> {graphStatus.min_new_edges}</div>
              <div><span>Stop requested</span> {graphStatus.stop_requested ? 'yes' : 'no'}</div>
            </div>
          ) : (
            <p className="centcom-muted">Status unavailable.</p>
          )}
          <div className="centcom-controls">
            <button className="centcom-btn" onClick={handleGraphRestart} disabled={graphLoading}>
              Restart Refinement
            </button>
          </div>
        </aside>

        <section className="centcom-panel centcom-panel--wide centcom-panel--court">
          <div className="centcom-panel-header">
            <div>
              <h2>Court Sync Desk</h2>
              <p className="centcom-muted">Provider readiness and upcoming motion-deadline radar.</p>
            </div>
            <div className="centcom-panel-actions">
              <button className="centcom-btn ghost" onClick={() => void refreshCourtStatus()} disabled={courtLoading}>
                Refresh Providers
              </button>
              <button className="centcom-btn ghost" onClick={() => void refreshDeadlineFeed()} disabled={deadlineLoading}>
                Refresh Deadlines
              </button>
            </div>
          </div>
          <div className="centcom-court-grid">
            <article className="centcom-court-card">
              <h3>Provider Health</h3>
              {courtLoading && <p className="centcom-muted">Loading provider status...</p>}
              {courtError && <p className="centcom-error">{courtError}</p>}
              {!courtLoading && !courtError && courtProviders.length === 0 && (
                <p className="centcom-muted">No provider metadata available.</p>
              )}
              {!courtLoading && !courtError && courtProviders.length > 0 && (
                <ul className="centcom-court-list">
                  {courtProviders.map((provider) => (
                    <li key={provider.provider_id}>
                      <div>
                        <strong>{provider.provider_id.toUpperCase()}</strong>
                        <span>{provider.ready ? 'Ready for sync' : provider.reason ?? 'Needs credentials'}</span>
                      </div>
                      <em className={provider.ready ? 'tone-success' : 'tone-paused'}>
                        {provider.ready ? 'ONLINE' : 'SETUP'}
                      </em>
                    </li>
                  ))}
                </ul>
              )}
              {courtSync && (
                <div className="centcom-court-highlight">
                  <span>Payment queue</span>
                  <strong>
                    {courtSync.payment_queue?.pending ?? 0} pending · {courtSync.payment_queue?.authorized ?? 0} authorized
                  </strong>
                  <p>Total events: {courtSync.payment_queue?.total ?? 0}</p>
                </div>
              )}
              {courtPaymentError && <p className="centcom-error">{courtPaymentError}</p>}
              {courtPaymentQueue.length > 0 && (
                <div className="centcom-court-payment-list">
                  <h4 className="centcom-muted">Payment Approvals</h4>
                  <ul className="centcom-court-list">
                    {courtPaymentQueue.slice(0, 5).map((item) => (
                      <li key={item.queue_id}>
                        <div>
                          <strong>{item.provider.toUpperCase()} · {item.case_id || 'Unscoped'}</strong>
                          <span>{item.query}</span>
                        </div>
                        <div className="centcom-court-payment-actions">
                          <em>{(item.estimate_cents / 100).toLocaleString(undefined, { style: 'currency', currency: 'USD' })}</em>
                          {item.status === 'pending' && (
                            <button
                              type="button"
                              className="centcom-btn ghost"
                              onClick={() => void handleAuthorizeCourtPayment(item.queue_id)}
                              disabled={courtPaymentLoadingId === item.queue_id}
                            >
                              {courtPaymentLoadingId === item.queue_id ? 'Authorizing…' : 'Authorize'}
                            </button>
                          )}
                          {item.status !== 'pending' && <span className="centcom-muted">{item.status.toUpperCase()}</span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="centcom-court-search">
                <label className="centcom-label" htmlFor="court-provider">Provider</label>
                <select
                  id="court-provider"
                  className="centcom-input"
                  value={courtSearchProvider}
                  onChange={(event) => setCourtSearchProvider(event.target.value)}
                >
                  <option value="courtlistener">CourtListener</option>
                  <option value="caselaw">CaseLaw (Appeals/Supreme)</option>
                  <option value="pacer">PACER</option>
                  <option value="unicourt">UniCourt</option>
                  <option value="lacs">LACS</option>
                  <option value="leginfo">CA LegInfo Statutes</option>
                </select>
                <label className="centcom-label" htmlFor="court-jurisdiction">Jurisdiction</label>
                <input
                  id="court-jurisdiction"
                  className="centcom-input"
                  value={courtSearchJurisdiction}
                  onChange={(event) => setCourtSearchJurisdiction(event.target.value)}
                  placeholder="e.g. CA"
                />
                <label className="centcom-label" htmlFor="court-query">Court Search</label>
                <textarea
                  id="court-query"
                  className="centcom-input centcom-textarea"
                  value={courtSearchQuery}
                  onChange={(event) => setCourtSearchQuery(event.target.value)}
                  placeholder="Search dockets, rulings, or case references..."
                />
                <button type="button" className="centcom-btn primary" onClick={() => void runCourtSearch()} disabled={courtSearchLoading}>
                  {courtSearchLoading ? 'Searching...' : 'Run Court Search'}
                </button>
                {courtSearchError && <p className="centcom-error">{courtSearchError}</p>}
                {!courtSearchLoading && courtSearchResults.length > 0 && (
                  <ul className="centcom-court-list">
                    {courtSearchResults.slice(0, 5).map((item, index) => {
                      const queueId = paymentQueueIdFromResult(item);
                      const metadata =
                        item.metadata && typeof item.metadata === 'object'
                          ? (item.metadata as Record<string, unknown>)
                          : {};
                      const chargeRequired = Boolean(metadata.charge_required);
                      const chargeAuthorized = Boolean(metadata.charge_authorized);
                      const title =
                        (item.case_name as string) ||
                        (item.title as string) ||
                        (item.name as string) ||
                        `Result ${index + 1}`;
                      const detail =
                        (item.court as string) ||
                        (item.jurisdiction as string) ||
                        (item.docket_number as string) ||
                        (item.date_filed as string) ||
                        'No metadata';
                      const displayDetail = queueId ? `${detail} · Queue ${queueId}` : detail;
                      return (
                        <li key={`court-result-${index}`}>
                          <div>
                            <strong>{title}</strong>
                            <span>{displayDetail}</span>
                          </div>
                          <em>
                            {chargeRequired && !chargeAuthorized ? 'PAYMENT REQUIRED' : 'MATCH'}
                          </em>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </article>
            <article className="centcom-court-card">
              <h3>Deadline Radar</h3>
              {deadlineLoading && <p className="centcom-muted">Loading upcoming deadlines...</p>}
              {deadlineError && <p className="centcom-error">{deadlineError}</p>}
              {!deadlineLoading && !deadlineError && nearestDeadline && (
                <div className="centcom-court-highlight">
                  <span>Nearest deadline</span>
                  <strong>{new Date(nearestDeadline.motion_deadline as string).toLocaleString()}</strong>
                  <p>{nearestDeadline.title}</p>
                </div>
              )}
              {!deadlineLoading && !deadlineError && deadlineEvents.length === 0 && (
                <p className="centcom-muted">No upcoming motion deadlines found.</p>
              )}
              {!deadlineLoading && !deadlineError && deadlineEvents.length > 0 && (
                <ul className="centcom-court-list">
                  {deadlineEvents.slice(0, 6).map((event) => (
                    <li key={event.id}>
                      <div>
                        <strong>{event.title}</strong>
                        <span>{event.summary}</span>
                      </div>
                      <em>{new Date(event.motion_deadline as string).toLocaleDateString()}</em>
                    </li>
                  ))}
                </ul>
              )}
              {courtSync && courtSync.cases.length > 0 && (
                <>
                  <h4 className="centcom-muted">Case Sync Preview</h4>
                  <ul className="centcom-court-list">
                    {courtSync.cases.slice(0, 4).map((item, index) => (
                      <li key={`case-sync-${item.provider}-${index}`}>
                        <div>
                          <strong>{item.provider.toUpperCase()}</strong>
                          <span>{item.documents_found} documents indexed for {item.case_id}</span>
                        </div>
                        <em>SYNCED</em>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </article>
          </div>
        </section>
      </section>

      <section className="centcom-panel centcom-panel--audit">
        <div className="centcom-audit-header">
          <h2>Audit Log</h2>
          <button className="centcom-btn ghost" onClick={refreshEvents} disabled={!runId}>
            Refresh
          </button>
        </div>
        <div className="centcom-audit-stream">
          {events.length === 0 && <p className="centcom-muted">No events yet.</p>}
          {events.map((event, index) => (
            <div key={`${event.timestamp}-${index}`} className="audit-row">
              <span className="audit-time">{new Date(event.timestamp).toLocaleString()}</span>
              <span className="audit-event">{event.event}</span>
              <span className="audit-payload">{JSON.stringify(event.payload)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
