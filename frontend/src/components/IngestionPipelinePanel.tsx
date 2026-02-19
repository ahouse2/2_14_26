import { useEffect, useState } from 'react';
import {
  enqueueIngestionSources,
  getIngestionConnectors,
  type IngestionConnector,
  runIngestionStage,
  type IngestionSourcePayload,
  type IngestionStatusResponse,
} from '@/services/document_api';

const STAGES = [
  { id: 'load', label: 'Preprocess' },
  { id: 'chunk', label: 'Chunk' },
  { id: 'embed', label: 'Embed' },
  { id: 'enrich', label: 'Enrich' },
  { id: 'forensics', label: 'Forensics' },
] as const;

interface IngestionPipelinePanelProps {
  jobId?: string | null;
  jobStatus?: IngestionStatusResponse | null;
  onJobStarted?: (jobId: string) => void;
}

const SOURCE_PROFILES = [
  { id: 'folder', label: 'Folder Upload' },
  { id: 'court', label: 'Court Pull' },
  { id: 'cloud', label: 'Cloud Drive' },
  { id: 'email', label: 'Email/O365' },
  { id: 'ocr', label: 'OCR Batch' },
] as const;

const DEFAULT_CONNECTOR_TYPES: IngestionConnector[] = [
  { id: 'local', label: 'Local Folder', hint: 'Materialized workspace or mounted path.', family: 'filesystem' },
  { id: 'courtlistener', label: 'CourtListener', hint: 'Case law/opinion pull by query string.', family: 'legal' },
  { id: 'websearch', label: 'Web Search', hint: 'External authority search ingestion.', family: 'research' },
  { id: 's3', label: 'S3 Bucket', hint: 'Bulk pull with credential reference.', family: 'cloud' },
  { id: 'sharepoint', label: 'SharePoint', hint: 'O365/SharePoint drive ingestion.', family: 'cloud' },
  { id: 'onedrive', label: 'OneDrive', hint: 'Microsoft OneDrive legal folder sync.', family: 'cloud' },
  { id: 'web', label: 'Web URL', hint: 'Single URL content capture.', family: 'web' },
] as const;

const PROFILE_CONNECTOR_DEFAULTS: Record<(typeof SOURCE_PROFILES)[number]['id'], string> = {
  folder: 'local',
  court: 'courtlistener',
  cloud: 'sharepoint',
  email: 'sharepoint',
  ocr: 'local',
};

type StageState = 'pending' | 'running' | 'succeeded' | 'failed';

export function IngestionPipelinePanel({ jobId, jobStatus, onJobStarted }: IngestionPipelinePanelProps) {
  const [resumeDownstream, setResumeDownstream] = useState(true);
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [sourceProfile, setSourceProfile] = useState<(typeof SOURCE_PROFILES)[number]['id']>('folder');
  const [connectorOptions, setConnectorOptions] = useState<IngestionConnector[]>(DEFAULT_CONNECTOR_TYPES);
  const [profileConnectorDefaults, setProfileConnectorDefaults] = useState<Record<string, string>>(PROFILE_CONNECTOR_DEFAULTS);
  const [connectorType, setConnectorType] = useState<string>('local');
  const [connectorPath, setConnectorPath] = useState('');
  const [connectorCredRef, setConnectorCredRef] = useState('');
  const [connectorMetadata, setConnectorMetadata] = useState('{"jurisdiction":"CA"}');
  const [connectorBusy, setConnectorBusy] = useState(false);
  const [connectorError, setConnectorError] = useState<string | null>(null);
  const [autoRunningStage, setAutoRunningStage] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const loadConnectors = async () => {
      try {
        const catalog = await getIngestionConnectors();
        if (!isMounted) return;
        if (Array.isArray(catalog.connectors) && catalog.connectors.length > 0) {
          setConnectorOptions(catalog.connectors);
          const preferred = catalog.profile_defaults?.[sourceProfile] || catalog.connectors[0].id;
          setConnectorType(preferred);
        }
        if (catalog.profile_defaults) {
          setProfileConnectorDefaults(catalog.profile_defaults);
        }
      } catch {
        // Keep fallback connector list when connector catalog endpoint is unavailable.
      }
    };
    void loadConnectors();
    return () => {
      isMounted = false;
    };
  }, [sourceProfile]);

  const handleRun = async (stage: (typeof STAGES)[number]['id']) => {
    if (!jobId) return;
    setIsRunning(true);
    await runIngestionStage(jobId, stage, resumeDownstream);
    setLastRun(stage);
    setIsRunning(false);
  };

  const handleRunAll = async () => {
    if (!jobId) return;
    setIsRunning(true);
    for (const stage of STAGES) {
      setAutoRunningStage(stage.id);
      try {
        await runIngestionStage(jobId, stage.id, false);
        setLastRun(stage.id);
      } catch {
        setAutoRunningStage(null);
        setIsRunning(false);
        return;
      }
    }
    setAutoRunningStage(null);
    setIsRunning(false);
  };

  const handleProfileChange = (profile: (typeof SOURCE_PROFILES)[number]['id']) => {
    setSourceProfile(profile);
    setConnectorType(profileConnectorDefaults[profile] ?? PROFILE_CONNECTOR_DEFAULTS[profile]);
  };

  const handleConnectorEnqueue = async () => {
    setConnectorBusy(true);
    setConnectorError(null);
    try {
      let metadata: Record<string, unknown> | undefined;
      if (connectorMetadata.trim()) {
        metadata = JSON.parse(connectorMetadata) as Record<string, unknown>;
      }
      const payload: IngestionSourcePayload = {
        type: connectorType,
      };
      if (connectorPath.trim()) payload.path = connectorPath.trim();
      if (connectorCredRef.trim()) payload.credRef = connectorCredRef.trim();
      if (metadata) payload.metadata = metadata;
      const response = await enqueueIngestionSources([payload]);
      onJobStarted?.(response.job_id);
      setLastRun(`source:${connectorType}`);
    } catch (error: any) {
      setConnectorError(error?.response?.data?.detail || error?.message || 'Failed to enqueue source ingestion.');
    } finally {
      setConnectorBusy(false);
    }
  };

  const stageMap = Array.isArray(jobStatus?.status_details?.stages)
    ? jobStatus?.status_details?.stages.reduce<Record<string, string>>((acc, stage) => {
      if (!stage?.name || !stage.status) return acc;
      acc[stage.name] = stage.status;
      return acc;
    }, {})
    : typeof jobStatus?.status_details?.stages === 'object' && jobStatus?.status_details?.stages
      ? Object.entries(jobStatus.status_details.stages).reduce<Record<string, string>>((acc, [name, stage]) => {
        const status = stage?.status;
        if (typeof status === 'string') {
          acc[name] = status;
        }
        return acc;
      }, {})
      : {};
  const fallbackStates: Record<(typeof STAGES)[number]['id'], StageState> = {
    load: jobStatus?.status_details.ingestion.documents ? 'succeeded' : 'pending',
    chunk: jobStatus?.status === 'running' || jobStatus?.status === 'succeeded' ? 'succeeded' : 'pending',
    embed: jobStatus?.status_details.graph.nodes ? 'succeeded' : 'pending',
    enrich: jobStatus?.status_details.timeline.events ? 'succeeded' : 'pending',
    forensics: jobStatus?.status_details.forensics.artifacts.length ? 'succeeded' : 'pending',
  };

  const getStageState = (stageId: (typeof STAGES)[number]['id']): StageState => {
    const explicit = stageMap?.[stageId];
    if (explicit === 'completed') return 'succeeded';
    if (explicit === 'running' || explicit === 'succeeded' || explicit === 'failed' || explicit === 'pending') {
      return explicit;
    }
    return fallbackStates[stageId];
  };

  const failedStage = STAGES.find((stage) => getStageState(stage.id) === 'failed')?.id ?? null;
  const validation = jobStatus?.status_details.validation;
  const processedFiles = validation?.processed_files ?? jobStatus?.status_details.ingestion.documents ?? 0;
  const skippedFiles = validation?.skipped_files ?? jobStatus?.status_details.ingestion.skipped.length ?? 0;
  const totalFiles = validation?.total_files ?? processedFiles + skippedFiles;
  const coverageRatio = validation?.coverage_ratio ?? (totalFiles > 0 ? processedFiles / totalFiles : 0);
  const ocrRequired =
    validation?.ocr_required ??
    (jobStatus?.documents ?? []).filter((doc) => ['image', 'pdf'].includes(doc.type)).length;
  const ocrCompleted =
    validation?.ocr_completed ??
    (jobStatus?.documents ?? []).filter((doc) => doc.metadata?.ocr_engine || doc.metadata?.ocr_confidence !== undefined)
      .length;
  const ocrPending = validation?.ocr_pending ?? Math.max(ocrRequired - ocrCompleted, 0);
  const ocrCompletionRatio = validation?.ocr_completion_ratio ?? (ocrRequired > 0 ? ocrCompleted / ocrRequired : 1);
  const sourceBreakdown = validation?.by_source ?? {};

  const stageBadgeClass = (state: StageState) => {
    if (state === 'succeeded') return 'bg-green-500/20 text-green-300 border-green-400/30';
    if (state === 'failed') return 'bg-red-500/20 text-red-300 border-red-400/30';
    if (state === 'running') return 'bg-cyan-500/20 text-cyan-300 border-cyan-400/30';
    return 'bg-slate-500/20 text-slate-300 border-slate-400/30';
  };

  return (
    <div className="panel-shell">
      <h3 className="text-lg font-semibold">Pipeline</h3>
      <p className="text-sm text-text-secondary mt-2">
        Trigger or resume specific stages in the ingestion pipeline.
      </p>
      <div className="mt-3">
        <label htmlFor="sourceProfile" className="block text-xs font-medium text-text-secondary mb-1">
          Source Profile
        </label>
        <select
          id="sourceProfile"
          value={sourceProfile}
          onChange={(event) => handleProfileChange(event.target.value as (typeof SOURCE_PROFILES)[number]['id'])}
          className="w-full rounded-md border border-border bg-background-surface px-2 py-2 text-sm"
        >
          {SOURCE_PROFILES.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.label}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-3 rounded-md border border-border/70 bg-black/20 p-3">
        <p className="mb-2 text-[11px] uppercase tracking-wide text-text-muted">Remote Connector Trigger</p>
        <div className="grid gap-2">
          <select
            value={connectorType}
            onChange={(event) => setConnectorType(event.target.value)}
            className="w-full rounded-md border border-border bg-background-surface px-2 py-2 text-sm"
          >
            {connectorOptions.map((connector) => (
              <option key={connector.id} value={connector.id}>
                {connector.label}
              </option>
            ))}
          </select>
          <input
            className="w-full rounded-md border border-border bg-background-surface px-2 py-2 text-sm"
            value={connectorPath}
            onChange={(event) => setConnectorPath(event.target.value)}
            placeholder="Source path/query/url"
          />
          <input
            className="w-full rounded-md border border-border bg-background-surface px-2 py-2 text-sm"
            value={connectorCredRef}
            onChange={(event) => setConnectorCredRef(event.target.value)}
            placeholder="Credential reference (optional)"
          />
          <textarea
            rows={2}
            className="w-full rounded-md border border-border bg-background-surface px-2 py-2 text-sm"
            value={connectorMetadata}
            onChange={(event) => setConnectorMetadata(event.target.value)}
            placeholder='{"jurisdiction":"CA"}'
          />
        </div>
        <p className="mt-2 text-[11px] text-text-muted">
          {connectorOptions.find((connector) => connector.id === connectorType)?.hint}
        </p>
        {connectorError && <p className="mt-2 text-xs text-red-300">{connectorError}</p>}
        <button
          type="button"
          className="mt-2 px-3 py-2 rounded-md border border-border bg-background-surface text-sm disabled:opacity-50"
          onClick={() => void handleConnectorEnqueue()}
          disabled={connectorBusy}
        >
          {connectorBusy ? 'Queuing...' : 'Queue Source Ingestion'}
        </button>
      </div>
      <div className="mt-4">
        <button
          type="button"
          className="pipeline-auto-run-btn"
          disabled={!jobId || isRunning}
          onClick={() => void handleRunAll()}
        >
          <i className="fa-solid fa-bolt" />
          {autoRunningStage
            ? `Running: ${STAGES.find((s) => s.id === autoRunningStage)?.label ?? autoRunningStage}...`
            : 'Auto-Run All Stages'}
        </button>
        {autoRunningStage && (
          <div className="pipeline-progress-stepper">
            {STAGES.map((stage, idx) => {
              const currentIdx = STAGES.findIndex((s) => s.id === autoRunningStage);
              let stepState: 'done' | 'active' | 'pending' = 'pending';
              if (idx < currentIdx) stepState = 'done';
              else if (idx === currentIdx) stepState = 'active';
              return (
                <div key={stage.id} className={`pipeline-step pipeline-step--${stepState}`}>
                  <div className="pipeline-step-dot">
                    {stepState === 'done' ? <i className="fa-solid fa-check" /> : (idx + 1)}
                  </div>
                  <span className="pipeline-step-label">{stage.label}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs text-text-secondary">
        <input
          id="resumeDownstream"
          type="checkbox"
          checked={resumeDownstream}
          onChange={(event) => setResumeDownstream(event.target.checked)}
        />
        <label htmlFor="resumeDownstream">Resume downstream stages (manual mode)</label>
      </div>
      <p className="mt-2 text-[11px] text-text-muted">Or run stages individually:</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {STAGES.map((stage) => (
          <div key={stage.id} className="flex items-center gap-2">
            <button
              type="button"
              className="px-3 py-2 rounded-md border border-border bg-background-surface text-sm disabled:opacity-50"
              disabled={!jobId || isRunning}
              onClick={() => handleRun(stage.id)}
            >
              {stage.label}
            </button>
            <span
              className={`rounded border px-2 py-1 text-[11px] uppercase tracking-wide ${stageBadgeClass(
                getStageState(stage.id)
              )}`}
            >
              {getStageState(stage.id)}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="px-3 py-2 rounded-md border border-border bg-background-surface text-sm disabled:opacity-50"
          disabled={!jobId || !failedStage || isRunning}
          onClick={() => failedStage && handleRun(failedStage)}
        >
          Retry Failed Stage
        </button>
      </div>
      {!jobId && (
        <p className="mt-3 text-xs text-text-secondary">
          Start an ingestion job to enable manual stage controls.
        </p>
      )}
      {jobStatus && (
        <div className="mt-4 space-y-3 rounded-md border border-border bg-background-surface p-3 text-xs text-text-secondary">
          <p>
            Job status: <span className="font-semibold text-text-primary">{jobStatus.status}</span>
          </p>
          <p>Files processed: {processedFiles}</p>
          <p>Files skipped: {skippedFiles}</p>
          <p>Graph nodes: {jobStatus.status_details.graph.nodes}</p>
          <p>Timeline events: {jobStatus.status_details.timeline.events}</p>

          <div className="rounded-md border border-border/70 bg-black/20 p-3">
            <p className="mb-2 text-[11px] uppercase tracking-wide text-text-muted">Validation Report</p>
            <div className="space-y-2">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span>Coverage</span>
                  <strong className="text-text-primary">{Math.round(coverageRatio * 100)}%</strong>
                </div>
                <div className="h-2 w-full overflow-hidden rounded bg-slate-700/50">
                  <div
                    className="h-full rounded bg-cyan-400/80"
                    style={{ width: `${Math.max(0, Math.min(100, Math.round(coverageRatio * 100)))}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-text-muted">
                  {processedFiles}/{totalFiles} files processed
                </p>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span>OCR Completion</span>
                  <strong className="text-text-primary">{Math.round(ocrCompletionRatio * 100)}%</strong>
                </div>
                <div className="h-2 w-full overflow-hidden rounded bg-slate-700/50">
                  <div
                    className="h-full rounded bg-emerald-400/80"
                    style={{ width: `${Math.max(0, Math.min(100, Math.round(ocrCompletionRatio * 100)))}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-text-muted">
                  OCR complete: {ocrCompleted} · pending: {ocrPending} · required: {ocrRequired}
                </p>
              </div>
            </div>
          </div>

          {Object.keys(sourceBreakdown).length > 0 && (
            <div className="rounded-md border border-border/70 bg-black/20 p-3">
              <p className="mb-2 text-[11px] uppercase tracking-wide text-text-muted">Coverage by Source</p>
              <ul className="space-y-1">
                {Object.entries(sourceBreakdown)
                  .sort((a, b) => b[1] - a[1])
                  .map(([source, count]) => (
                    <li key={source} className="flex items-center justify-between">
                      <span>{source}</span>
                      <strong className="text-text-primary">{count}</strong>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {lastRun && (
        <p className="mt-2 text-xs text-text-secondary">
          Last triggered: {lastRun}
        </p>
      )}
    </div>
  );
}
