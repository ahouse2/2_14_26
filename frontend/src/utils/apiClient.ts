import {
  BillingPlanListResponse,
  BillingUsageResponse,
  KnowledgeBookmarkResponse,
  KnowledgeLessonDetail,
  KnowledgeLessonListResponse,
  KnowledgeProgressUpdateResponse,
  KnowledgeSearchResponse,
  OnboardingSubmissionPayload,
  OnboardingSubmissionResponse,
  QueryResponse,
  ScenarioDefinition,
  ScenarioListResponse,
  ScenarioRunRequestPayload,
  ScenarioRunResponse,
  TextToSpeechResponsePayload,
  TimelineResponse,
  TimelineExportFormat,
  TimelineExportResponse,
  StoryboardResponse,
  VoicePersona,
  VoiceSession,
  VoiceSessionResponse,
  ProviderHealthResponse,
  DevAgentApplyResponse,
  DevAgentProposalListResponse,
  SettingsSnapshot,
  SettingsUpdatePayload,
  ProviderCatalogEntry,
} from '@/types';

const BASE = (() => {
  if (typeof __API_BASE__ !== 'undefined' && __API_BASE__) {
    return __API_BASE__.replace(/\/$/, '');
  }
  const envBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (envBase) {
    return envBase.replace(/\/$/, '');
  }
  return '/api';
})();

function isAbsoluteBase(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function withBase(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${BASE}${normalized}`;
}

export class HttpError extends Error {
  status: number;
  detail?: unknown;

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

async function readErrorDetail(response: Response): Promise<unknown> {
  const clone = response.clone();
  try {
    const contentType = clone.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      return await clone.json();
    }
    return await clone.text();
  } catch {
    try {
      return await clone.text();
    } catch {
      return undefined;
    }
  }
}

function isHtmlText(value: string): boolean {
  const trimmed = value.trim().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html');
}

async function parseJsonPayload<T>(response: Response, action: string): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const text = await response.text();
  if (!contentType.includes('application/json')) {
    if (isHtmlText(text)) {
      throw new Error(`${action} unavailable: received HTML instead of JSON. Check backend routing.`);
    }
    throw new Error(`${action} returned non-JSON payload.`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${action} returned malformed JSON.`);
  }
}

type QueryPayload = {
  q: string;
  filters?: Record<string, string>;
  mode?: 'precision' | 'recall';
  provider?: string;
  model?: string;
  embeddingProvider?: string;
  embeddingModel?: string;
};

export async function postQuery(payload: QueryPayload): Promise<QueryResponse> {
  const params = new URLSearchParams();
  params.set('q', payload.q);
  params.set('mode', payload.mode ?? 'precision');
  if (payload.provider) {
    params.set('provider', payload.provider);
  }
  if (payload.model) {
    params.set('model', payload.model);
  }
  if (payload.embeddingProvider) {
    params.set('embedding_provider', payload.embeddingProvider);
  }
  if (payload.embeddingModel) {
    params.set('embedding_model', payload.embeddingModel);
  }
  if (payload.filters) {
    Object.entries(payload.filters).forEach(([key, value]) => {
      if (value) {
        params.set(`filters[${key}]`, value);
      }
    });
  }
  const response = await fetch(withBase(`/query?${params.toString()}`));
  if (response.status === 204) {
    return {
      answer: 'No supporting evidence found for the supplied query.',
      citations: [],
      traces: { vector: [], graph: {}, forensics: [] },
      meta: {
        page: 1,
        page_size: 10,
        total_items: 0,
        has_next: false,
        mode: payload.mode ?? 'precision',
        reranker: 'rrf',
        llm_provider: payload.provider ?? 'gemini',
        llm_model: payload.model ?? 'gemini-2.5-flash',
        embedding_provider: payload.embeddingProvider ?? payload.provider ?? 'gemini',
        embedding_model: payload.embeddingModel ?? 'text-embedding-004',
      },
    };
  }
  if (!response.ok) {
    throw new Error(`Query request failed with status ${response.status}`);
  }
  return (await response.json()) as QueryResponse;
}

export async function fetchBillingPlans(): Promise<BillingPlanListResponse> {
  const response = await fetch(withBase('/billing/plans'));
  if (!response.ok) {
    throw new Error(`Failed to load billing plans (${response.status})`);
  }
  return (await response.json()) as BillingPlanListResponse;
}

export async function fetchBillingUsage(token?: string): Promise<BillingUsageResponse> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(withBase('/billing/usage'), { headers });
  if (response.status === 401) {
    throw new Error('Unauthorized: billing usage requires a bearer token with billing:read scope');
  }
  if (!response.ok) {
    throw new Error(`Failed to load billing usage (${response.status})`);
  }
  return (await response.json()) as BillingUsageResponse;
}

function normalizeCatalogEntry(entry: any): ProviderCatalogEntry {
  const modelsRaw = Array.isArray(entry?.models) ? entry.models : [];
  const models = modelsRaw.map((model: any) => ({
    id: model?.id ?? model?.model_id ?? '',
    display_name: model?.display_name ?? model?.id ?? model?.model_id ?? 'Model',
    modalities: Array.isArray(model?.modalities) ? model.modalities : [],
    capabilities: Array.isArray(model?.capabilities) ? model.capabilities : [],
    context_window: Number(model?.context_window ?? 0),
    availability: model?.availability ?? 'unknown',
  }));
  return {
    id: entry?.id ?? entry?.provider_id ?? '',
    display_name: entry?.display_name ?? entry?.id ?? entry?.provider_id ?? 'Provider',
    capabilities: Array.isArray(entry?.capabilities) ? entry.capabilities : [],
    models,
  };
}

function normalizeSettingsSnapshot(snapshot: any): SettingsSnapshot {
  const availableRaw = Array.isArray(snapshot?.providers?.available) ? snapshot.providers.available : [];
  const available = availableRaw.map(normalizeCatalogEntry);
  const modules = Array.isArray(snapshot?.providers?.modules) ? snapshot.providers.modules : [];
  const moduleOverrides =
    snapshot?.providers?.module_overrides && typeof snapshot.providers.module_overrides === 'object'
      ? snapshot.providers.module_overrides
      : {};
  return {
    providers: {
      ...snapshot.providers,
      modules,
      module_overrides: moduleOverrides,
      available,
    },
    credentials: snapshot.credentials,
    appearance: snapshot.appearance,
    updated_at: snapshot.updated_at,
  } as SettingsSnapshot;
}

export async function fetchSettingsSnapshot(): Promise<SettingsSnapshot> {
  const response = await fetch(withBase('/settings'));
  if (response.status === 401 || response.status === 403) {
    throw new HttpError('Settings access denied.', response.status, await readErrorDetail(response));
  }
  if (!response.ok) {
    throw new HttpError('Failed to load application settings.', response.status, await readErrorDetail(response));
  }
  const payload = await response.json();
  return normalizeSettingsSnapshot(payload);
}

export async function updateSettingsSnapshot(payload: SettingsUpdatePayload): Promise<SettingsSnapshot> {
  const response = await fetch(withBase('/settings'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (response.status === 401 || response.status === 403) {
    throw new HttpError('Settings update denied.', response.status, await readErrorDetail(response));
  }
  if (response.status === 422) {
    throw new HttpError('Settings validation failed.', response.status, await readErrorDetail(response));
  }
  if (!response.ok) {
    throw new HttpError('Failed to persist settings.', response.status, await readErrorDetail(response));
  }
  const data = await response.json();
  return normalizeSettingsSnapshot(data);
}

export async function fetchModelCatalog(): Promise<ProviderCatalogEntry[]> {
  const response = await fetch(withBase('/settings/models'));
  if (response.status === 401 || response.status === 403) {
    throw new HttpError('Model catalog access denied.', response.status, await readErrorDetail(response));
  }
  if (!response.ok) {
    throw new HttpError('Failed to load model catalog.', response.status, await readErrorDetail(response));
  }
  const payload = (await response.json()) as { providers: any[] };
  return (payload.providers ?? []).map(normalizeCatalogEntry);
}

export async function refreshModelCatalog(providerId: string): Promise<ProviderCatalogEntry[]> {
  const response = await fetch(withBase('/settings/models/refresh'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider_id: providerId }),
  });
  if (response.status === 401 || response.status === 403) {
    throw new HttpError('Model catalog refresh denied.', response.status, await readErrorDetail(response));
  }
  if (response.status === 422) {
    throw new HttpError('Model catalog refresh failed.', response.status, await readErrorDetail(response));
  }
  if (!response.ok) {
    throw new HttpError('Failed to refresh model catalog.', response.status, await readErrorDetail(response));
  }
  const payload = (await response.json()) as { providers: any[] };
  return (payload.providers ?? []).map(normalizeCatalogEntry);
}

export async function submitOnboarding(
  payload: OnboardingSubmissionPayload
): Promise<OnboardingSubmissionResponse> {
  const response = await fetch(withBase('/onboarding'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Onboarding submission failed (${response.status}): ${detail}`);
  }
  return (await response.json()) as OnboardingSubmissionResponse;
}

export async function fetchTimeline(
  params: {
    cursor?: string | null;
    entity?: string | null;
    topic?: string | null;
    source?: string | null;
    from_ts?: string | null;
    to_ts?: string | null;
    limit?: number;
    risk_band?: 'low' | 'medium' | 'high' | null;
    motion_due_before?: string | null;
    motion_due_after?: string | null;
  } = {}
): Promise<TimelineResponse> {
  const search = new URLSearchParams();
  if (params.cursor) search.set('cursor', params.cursor);
  if (params.entity) search.set('entity', params.entity);
  if (params.topic) search.set('topic', params.topic);
  if (params.source) search.set('source', params.source);
  if (params.from_ts) search.set('from_ts', params.from_ts);
  if (params.to_ts) search.set('to_ts', params.to_ts);
  if (typeof params.limit === 'number') search.set('limit', String(params.limit));
  if (params.risk_band) search.set('risk_band', params.risk_band);
  if (params.motion_due_before) search.set('motion_due_before', params.motion_due_before);
  if (params.motion_due_after) search.set('motion_due_after', params.motion_due_after);
  const response = await fetch(withBase(`/timeline?${search.toString()}`));
  if (!response.ok) {
    throw new Error(`Timeline request failed with status ${response.status}`);
  }
  return parseJsonPayload<TimelineResponse>(response, 'Timeline request');
}

export async function exportTimeline(payload: {
  format: TimelineExportFormat;
  case_id?: string | null;
  entity?: string | null;
  from_ts?: string | null;
  to_ts?: string | null;
  risk_band?: 'low' | 'medium' | 'high' | null;
  motion_due_before?: string | null;
  motion_due_after?: string | null;
  storyboard?: boolean;
}): Promise<TimelineExportResponse> {
  const response = await fetch(withBase('/timeline/export'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`Timeline export failed (${response.status})`);
  }
  return parseJsonPayload<TimelineExportResponse>(response, 'Timeline export');
}

export async function fetchStoryboard(
  params: {
    cursor?: string | null;
    limit?: number;
    entity?: string | null;
    risk_band?: 'low' | 'medium' | 'high' | null;
  } = {}
): Promise<StoryboardResponse> {
  const search = new URLSearchParams();
  if (params.cursor) search.set('cursor', params.cursor);
  if (params.entity) search.set('entity', params.entity);
  if (params.risk_band) search.set('risk_band', params.risk_band);
  if (typeof params.limit === 'number') search.set('limit', String(params.limit));
  const response = await fetch(withBase(`/timeline/storyboard?${search.toString()}`));
  if (!response.ok) {
    throw new Error(`Storyboard request failed (${response.status})`);
  }
  return parseJsonPayload<StoryboardResponse>(response, 'Storyboard request');
}

export async function exportStoryboardWeb(payload: {
  case_id?: string | null;
  entity?: string | null;
  risk_band?: 'low' | 'medium' | 'high' | null;
  limit?: number;
}): Promise<TimelineExportResponse> {
  const response = await fetch(withBase('/timeline/storyboard/export'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`Storyboard export failed (${response.status})`);
  }
  return parseJsonPayload<TimelineExportResponse>(response, 'Storyboard export');
}

export async function fetchDevAgentBacklog(): Promise<DevAgentProposalListResponse> {
  let response = await fetch(withBase('/dev_agent/proposals'));
  if (response.status === 404) {
    // Backward-compatible fallback for older route naming.
    response = await fetch(withBase('/dev-agent/proposals'));
  }
  if (response.status === 404) {
    return {
      backlog: [],
      metrics: {
        generated_at: new Date().toISOString(),
        total_tasks: 0,
        triaged_tasks: 0,
        rollout_pending: 0,
        validated_proposals: 0,
        quality_gate_pass_rate: 0,
        velocity_per_day: 0,
        active_rollouts: 0,
        ci_workflows: [],
        feature_toggles: [],
      },
    };
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError('Dev Team backlog access denied.', response.status, await readErrorDetail(response));
  }
  if (!response.ok) {
    throw new HttpError(
      `Failed to load Dev Team backlog (${response.status})`,
      response.status,
      await readErrorDetail(response)
    );
  }
  return (await response.json()) as DevAgentProposalListResponse;
}

export async function applyDevAgentProposal(proposalId: string): Promise<DevAgentApplyResponse> {
  let response = await fetch(withBase(`/dev_agent/proposals/${proposalId}/apply`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (response.status === 404) {
    // Backward-compatible fallback for older route naming.
    response = await fetch(withBase('/dev-agent/apply'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proposal_id: proposalId }),
    });
  }
  if (response.status === 404) {
    throw new HttpError(
      'Dev Team apply endpoint is unavailable in this environment.',
      response.status,
      await readErrorDetail(response)
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError('Dev Team approvals require elevated access.', response.status, await readErrorDetail(response));
  }
  if (response.status === 422) {
    throw new HttpError('Proposal validation failed.', response.status, await readErrorDetail(response));
  }
  if (!response.ok) {
    throw new HttpError(
      `Failed to approve proposal (${response.status})`,
      response.status,
      await readErrorDetail(response)
    );
  }
  return (await response.json()) as DevAgentApplyResponse;
}

export function buildStreamUrl(params?: {
  mode?: string;
  provider?: string;
  model?: string;
  embeddingProvider?: string;
  embeddingModel?: string;
  filters?: Record<string, string>;
}): string {
  const search = new URLSearchParams();
  if (params?.mode) {
    search.set('mode', params.mode);
  }
  if (params?.provider) {
    search.set('provider', params.provider);
  }
  if (params?.model) {
    search.set('model', params.model);
  }
  if (params?.embeddingProvider) {
    search.set('embedding_provider', params.embeddingProvider);
  }
  if (params?.embeddingModel) {
    search.set('embedding_model', params.embeddingModel);
  }
  if (params?.filters) {
    Object.entries(params.filters).forEach(([key, value]) => {
      if (value) {
        search.set(`filters[${key}]`, value);
      }
    });
  }

  if (isAbsoluteBase(BASE)) {
    const url = new URL(BASE);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.pathname = '/query/stream';
    url.search = search.toString();
    return url.toString();
  }

  if (typeof window === 'undefined') {
    const suffix = search.toString();
    return suffix ? `${withBase('/query/stream')}?${suffix}` : withBase('/query/stream');
  }

  const url = new URL(window.location.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = withBase('/query/stream');
  url.search = search.toString();
  return url.toString();
}

export async function fetchScenarioMetadata(): Promise<ScenarioListResponse> {
  const response = await fetch(withBase('/scenarios'));
  if (response.status === 404) {
    return { scenarios: [] };
  }
  if (!response.ok) {
    throw new Error(`Failed to load scenarios (${response.status})`);
  }
  return (await response.json()) as ScenarioListResponse;
}

export async function fetchScenarioDefinition(id: string): Promise<ScenarioDefinition> {
  const response = await fetch(withBase(`/scenarios/${encodeURIComponent(id)}`));
  if (response.status === 404) {
    throw new Error(`Scenario ${id} was not found`);
  }
  if (!response.ok) {
    throw new Error(`Failed to load scenario ${id} (${response.status})`);
  }
  return (await response.json()) as ScenarioDefinition;
}

export async function runScenarioSimulation(payload: ScenarioRunRequestPayload): Promise<ScenarioRunResponse> {
  const response = await fetch(withBase('/scenarios/run'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Scenario run failed (${response.status}): ${detail}`);
  }
  return (await response.json()) as ScenarioRunResponse;
}

export async function synthesiseSpeech(payload: {
  text: string;
  voice?: string;
}): Promise<TextToSpeechResponsePayload> {
  const response = await fetch(withBase('/tts/speak'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (response.status === 503) {
    throw new Error('TTS service is not available in this environment.');
  }
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`TTS request failed (${response.status}): ${detail}`);
  }
  return (await response.json()) as TextToSpeechResponsePayload;
}
export async function fetchKnowledgeLessons(): Promise<KnowledgeLessonListResponse> {
  const response = await fetch(withBase('/knowledge/lessons'));
  if (!response.ok) {
    throw new Error(`Failed to load knowledge lessons (${response.status})`);
  }
  return (await response.json()) as KnowledgeLessonListResponse;
}

export async function fetchKnowledgeLesson(lessonId: string): Promise<KnowledgeLessonDetail> {
  const response = await fetch(withBase(`/knowledge/lessons/${lessonId}`));
  if (response.status === 404) {
    throw new Error('Lesson not found');
  }
  if (!response.ok) {
    throw new Error(`Failed to load lesson ${lessonId} (${response.status})`);
  }
  return (await response.json()) as KnowledgeLessonDetail;
}

type KnowledgeSearchPayload = {
  query: string;
  limit?: number;
  filters?: {
    tags?: string[];
    difficulty?: string[];
    media_types?: string[];
  };
};

export async function searchKnowledge(payload: KnowledgeSearchPayload): Promise<KnowledgeSearchResponse> {
  const response = await fetch(withBase('/knowledge/search'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: payload.query,
      limit: payload.limit ?? 10,
      filters: payload.filters,
    }),
  });
  if (!response.ok) {
    throw new Error(`Knowledge search failed (${response.status})`);
  }
  return (await response.json()) as KnowledgeSearchResponse;
}

export async function updateKnowledgeProgress(
  lessonId: string,
  sectionId: string,
  completed = true
): Promise<KnowledgeProgressUpdateResponse> {
  const response = await fetch(withBase(`/knowledge/lessons/${lessonId}/progress`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ section_id: sectionId, completed }),
  });
  if (response.status === 404) {
    throw new Error('Lesson section not found');
  }
  if (!response.ok) {
    throw new Error(`Failed to update progress (${response.status})`);
  }
  return (await response.json()) as KnowledgeProgressUpdateResponse;
}

export async function updateKnowledgeBookmark(
  lessonId: string,
  bookmarked: boolean
): Promise<KnowledgeBookmarkResponse> {
  const response = await fetch(withBase(`/knowledge/lessons/${lessonId}/bookmark`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookmarked }),
  });
  if (response.status === 404) {
    throw new Error('Lesson not found');
  }
  if (!response.ok) {
    throw new Error(`Failed to update bookmark (${response.status})`);
  }
  return (await response.json()) as KnowledgeBookmarkResponse;
}
export async function fetchVoicePersonas(): Promise<VoicePersona[]> {
  const response = await fetch(withBase('/voice/personas'));
  if (response.status === 401) {
    throw new Error('Voice personas require agents:run scope');
  }
  if (!response.ok) {
    throw new Error(`Failed to load voice personas (${response.status})`);
  }
  const payload = (await response.json()) as { personas: VoicePersona[] };
  return payload.personas;
}

export async function createVoiceSession(formData: FormData): Promise<VoiceSessionResponse> {
  const response = await fetch(withBase('/voice/sessions'), {
    method: 'POST',
    body: formData,
  });
  if (response.status === 401) {
    throw new Error('Voice session creation requires agents:run scope');
  }
  if (response.status === 400) {
    const detail = await response.text();
    throw new Error(detail || 'Voice session rejected');
  }
  if (!response.ok) {
    throw new Error(`Voice session failed (${response.status})`);
  }
  return (await response.json()) as VoiceSessionResponse;
}

export async function fetchVoiceSession(sessionId: string): Promise<VoiceSession> {
  const response = await fetch(withBase(`/voice/sessions/${sessionId}`));
  if (response.status === 404) {
    throw new Error('Voice session not found');
  }
  if (response.status === 401) {
    throw new Error('Voice session requires agents:read scope');
  }
  if (!response.ok) {
    throw new Error(`Failed to load voice session (${response.status})`);
  }
  return (await response.json()) as VoiceSession;
}

export async function fetchProviderHealth(): Promise<ProviderHealthResponse> {
  const response = await fetch(withBase('/providers/health'));
  if (!response.ok) {
    throw new Error(`Failed to load provider health (${response.status})`);
  }
  return (await response.json()) as ProviderHealthResponse;
}
