export type Role = 'user' | 'assistant' | 'system';

export interface Citation {
  docId: string;
  span: string;
  uri?: string | null;
  title?: string;
  pageLabel?: string;
  chunkIndex?: number;
  pageNumber?: number;
  sourceType?: string | null;
  retrievers?: string[];
  fusionScore?: number | null;
  confidence?: number | null;
  entities?: EntityHighlight[];
}

export interface EntityHighlight {
  id: string;
  label: string;
  type: string;
}

export interface RelationTag {
  source: string;
  target: string;
  type: string;
  label: string;
  doc?: string | null;
}

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  citations: Citation[];
  createdAt: string;
  streaming?: boolean;
  error?: string;
  mode?: 'precision' | 'recall';
  llmProvider?: string;
  llmModel?: string;
}

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ProviderModelInfo {
  id: string;
  display_name: string;
  modalities: string[];
  capabilities: string[];
  context_window: number;
  availability: string;
}

export interface ProviderCatalogEntry {
  id: string;
  display_name: string;
  capabilities: string[];
  models: ProviderModelInfo[];
}

export interface ProviderSettingsSnapshot {
  primary: string;
  secondary: string | null;
  defaults: Record<string, string>;
  api_base_urls: Record<string, string>;
  local_runtime_paths: Record<string, string>;
  modules: string[];
  module_overrides: Record<string, Record<string, { provider_id: string; model_id: string }>>;
  available: ProviderCatalogEntry[];
}

export interface CredentialStatus {
  provider_id: string;
  has_api_key: boolean;
}

export interface CredentialsSnapshot {
  providers: CredentialStatus[];
  services: Record<string, boolean>;
}

export interface AppearanceSettingsSnapshot {
  theme: ThemePreference;
}

export interface SettingsSnapshot {
  providers: ProviderSettingsSnapshot;
  credentials: CredentialsSnapshot;
  appearance: AppearanceSettingsSnapshot;
  updated_at?: string | null;
}

export interface ProviderSettingsUpdatePayload {
  primary?: string | null;
  secondary?: string | null;
  defaults?: Record<string, string | null>;
  api_base_urls?: Record<string, string | null>;
  local_runtime_paths?: Record<string, string | null>;
  module_overrides?: Record<string, Record<string, { provider_id: string; model_id: string }>>;
}

export interface CredentialSettingsUpdatePayload {
  provider_api_keys?: Record<string, string | null>;
  courtlistener_token?: string | null;
  pacer_api_key?: string | null;
  unicourt_api_key?: string | null;
  lacs_api_key?: string | null;
  caselaw_api_key?: string | null;
  research_browser_api_key?: string | null;
  youcom_api_key?: string | null;
}

export interface AppearanceSettingsUpdatePayload {
  theme?: ThemePreference;
}

export interface SettingsUpdatePayload {
  providers?: ProviderSettingsUpdatePayload;
  credentials?: CredentialSettingsUpdatePayload;
  appearance?: AppearanceSettingsUpdatePayload;
}

export interface CourtProviderStatusEntry {
  provider_id: string;
  ready: boolean;
  reason?: string | null;
}

export interface CourtProviderStatusResponse {
  providers: CourtProviderStatusEntry[];
}

export interface CourtSearchRequestPayload {
  provider: string;
  provider_id?: string;
  query: string;
  case_id?: string | null;
  jurisdiction?: string | null;
  limit?: number;
  payment_token?: string | null;
}

export interface CourtPaymentQueueItem {
  queue_id: string;
  provider: string;
  case_id?: string | null;
  jurisdiction?: string | null;
  query: string;
  estimate_cents: number;
  status: string;
  created_at?: string | null;
  updated_at?: string | null;
  token_expires_at?: string | null;
}

export interface CourtPaymentQueuePayload {
  items: CourtPaymentQueueItem[];
  summary: {
    pending: number;
    authorized: number;
    consumed: number;
    expired: number;
    rejected: number;
    [key: string]: number;
  };
}

export interface CourtPaymentAuthorizePayload {
  queue_id: string;
  provider: string;
  case_id?: string | null;
  jurisdiction?: string | null;
  query: string;
  estimate_cents: number;
  status: string;
  payment_token: string;
  token_expires_at?: string | null;
  authorized_at?: string | null;
}

export interface CourtSearchResultItem {
  provider: string;
  title: string;
  case_id: string;
  case_name?: string | null;
  name?: string | null;
  court?: string | null;
  jurisdiction?: string | null;
  docket_number?: string | null;
  date_filed?: string | null;
  date?: string | null;
  excerpt?: string | null;
  source_url?: string | null;
  metadata?: Record<string, unknown>;
}

export interface CourtSearchResponsePayload {
  query: string;
  provider: string;
  results: CourtSearchResultItem[];
  payment_queue?: {
    count: number;
    queue_ids: string[];
    pending: number;
    authorized: number;
  };
  graph_ingestion?: {
    nodes_upserted: number;
    edges_upserted: number;
  };
}

export interface CourtSyncCaseStatus {
  provider: string;
  case_id: string;
  documents_found: number;
  latest_filed_at?: string | null;
}

export interface CourtSyncStatusPayload {
  case_id: string;
  jurisdiction?: string | null;
  status: 'idle' | 'running' | 'completed' | 'failed';
  started_at?: string | null;
  completed_at?: string | null;
  payment_queue?: {
    pending: number;
    authorized: number;
    total: number;
  };
  cases: CourtSyncCaseStatus[];
}

export interface OutcomeProbability {
  label: string;
  probability: number;
}

export interface TimelineEvent {
  id: string;
  ts: string;
  title: string;
  summary: string;
  citations: string[];
  entity_highlights: EntityHighlight[];
  relation_tags: RelationTag[];
  confidence?: number | null;
  risk_score?: number | null;
  risk_band?: 'low' | 'medium' | 'high' | null;
  outcome_probabilities: OutcomeProbability[];
  recommended_actions: string[];
  motion_deadline?: string | null;
}

export interface TimelineResponse {
  events: TimelineEvent[];
  meta: {
    cursor?: string | null;
    limit: number;
    has_more: boolean;
  };
}

export type TimelineExportFormat = 'md' | 'pdf' | 'xlsx' | 'html';

export interface TimelineExportResponse {
  export_id: string;
  format: TimelineExportFormat;
  filename: string;
  download_url: string;
  created_at: string;
}

export interface StoryboardScene {
  id: string;
  title: string;
  narrative: string;
  citations: string[];
  visual_prompt?: string | null;
}

export interface StoryboardResponse {
  generated_at: string;
  scenes: StoryboardScene[];
}

export interface QueryResponse {
  answer: string;
  citations: Citation[];
  traces: {
    vector: unknown[];
    graph: Record<string, unknown>;
    forensics: unknown[];
  };
  meta: {
    page: number;
    page_size: number;
    total_items: number;
    has_next: boolean;
    mode: string;
    reranker: string;
    llm_provider: string;
    llm_model: string;
    embedding_provider: string;
    embedding_model: string;
  };
}

export interface BillingPlan {
  plan_id: string;
  label: string;
  monthly_price_usd: number;
  included_queries: number;
  included_ingest_gb: number;
  included_seats: number;
  support_tier: string;
  support_response_sla_hours: number;
  support_contact: string;
  overage_per_query_usd: number;
  overage_per_gb_usd: number;
  onboarding_sla_hours: number;
  description: string;
}

export interface BillingPlanListResponse {
  generated_at: string;
  plans: BillingPlan[];
}

export interface BillingTenantHealth {
  tenant_id: string;
  plan_id: string;
  plan_label: string;
  support_tier: string;
  support_sla_hours: number;
  support_channel: string;
  total_events: number;
  success_rate: number;
  usage_ratio: number;
  health_score: number;
  ingestion_jobs: number;
  ingestion_gb: number;
  query_count: number;
  average_query_latency_ms: number;
  timeline_requests: number;
  agent_runs: number;
  projected_monthly_cost: number;
  seats_requested: number;
  onboarding_completed: boolean;
  last_event_at: string;
  metadata: Record<string, unknown>;
}

export interface BillingUsageResponse {
  generated_at: string;
  tenants: BillingTenantHealth[];
}

export interface OnboardingSubmissionPayload {
  tenant_id: string;
  organization: string;
  contact_name: string;
  contact_email: string;
  seats: number;
  primary_use_case: string;
  departments: string[];
  estimated_matters_per_month: number;
  roi_baseline_hours_per_matter: number;
  automation_target_percent: number;
  go_live_date?: string | null;
  notes?: string | null;
  success_criteria: string[];
}

export interface OnboardingSubmissionResponse {
  tenant_id: string;
  recommended_plan: string;
  message: string;
  received_at: string;
}

export interface ScenarioParticipant {
  id: string;
  name: string;
  role: string;
  description: string;
  sprite: string;
  accent_color: string;
  voice?: string | null;
  default: boolean;
  optional: boolean;
}

export interface ScenarioVariable {
  name: string;
  description: string;
  required: boolean;
  default?: string | null;
}

export interface ScenarioEvidenceSpec {
  id: string;
  label: string;
  description?: string | null;
  required: boolean;
  type: string;
  document_id?: string | null;
}

export interface ScenarioBeatSpec {
  id: string;
  kind: 'scripted' | 'dynamic';
  speaker: string;
  stage_direction?: string | null;
  emphasis?: string | null;
  duration_ms?: number | null;
  fallback_text?: string | null;
  delegate?: string | null;
  top_k?: number | null;
}

export type ScenarioDirectorMotionDirection = 'none' | 'left' | 'right' | 'forward' | 'back';

export interface ScenarioDirectorMotion {
  direction: ScenarioDirectorMotionDirection;
  intensity: number;
  tempo: number;
}

export interface ScenarioDirectorLighting {
  preset: string;
  palette: string[];
  intensity: number;
  focus: number;
  ambient: number;
}

export interface ScenarioDirectorPersona {
  expression: string;
  vocal_register: string;
  confidence: number;
}

export interface ScenarioDirectorBeat {
  beat_id: string;
  emotional_tone: string;
  counter_argument?: string | null;
  lighting: ScenarioDirectorLighting;
  motion: ScenarioDirectorMotion;
  persona: ScenarioDirectorPersona;
}

export interface ScenarioDirectorManifest {
  version: string;
  beats: Record<string, ScenarioDirectorBeat>;
}

export interface ScenarioDefinition {
  scenario_id: string;
  title: string;
  description: string;
  category: string;
  difficulty: string;
  tags: string[];
  participants: ScenarioParticipant[];
  variables: Record<string, ScenarioVariable>;
  evidence: ScenarioEvidenceSpec[];
  beats: ScenarioBeatSpec[];
  director: ScenarioDirectorManifest;
}

export interface ScenarioMetadata {
  scenario_id: string;
  title: string;
  description: string;
  category: string;
  difficulty: string;
  tags: string[];
  participants: string[];
}

export interface ScenarioListResponse {
  scenarios: ScenarioMetadata[];
}

export interface ScenarioEvidenceBinding {
  value: string;
  document_id?: string | null;
  type?: string | null;
}

export interface ScenarioRunAudio {
  voice: string;
  mime_type: string;
  base64: string;
  cache_hit: boolean;
  sha256: string;
}

export interface ScenarioRunTurn {
  beat_id: string;
  speaker_id: string;
  speaker: ScenarioParticipant;
  text: string;
  kind: string;
  stage_direction?: string | null;
  emphasis?: string | null;
  duration_ms?: number | null;
  thread_id?: string | null;
  audio?: ScenarioRunAudio | null;
  director?: ScenarioDirectorBeat;
}

export interface ScenarioRunResponse {
  run_id: string;
  scenario: ScenarioDefinition;
  transcript: ScenarioRunTurn[];
  telemetry: Record<string, unknown>;
}

export interface ScenarioRunRequestPayload {
  scenario_id: string;
  case_id: string;
  participants: string[];
  variables: Record<string, string>;
  evidence: Record<string, ScenarioEvidenceBinding>;
  enable_tts: boolean;
  director_overrides?: Record<string, ScenarioDirectorBeatOverride>;
}

export interface ScenarioDirectorBeatOverride {
  emotional_tone?: string;
  counter_argument?: string | null;
  lighting?: Partial<ScenarioDirectorLighting>;
  motion?: Partial<ScenarioDirectorMotion>;
  persona?: Partial<ScenarioDirectorPersona>;
}

export interface TextToSpeechResponsePayload {
  voice: string;
  mime_type: string;
  base64: string;
  cache_hit: boolean;
  sha256: string;
}
export interface KnowledgeMedia {
  type: string;
  title: string;
  url: string;
  provider?: string | null;
}

export interface GraphNodeSummary {
  id: string;
  type: string;
  properties: Record<string, unknown>;
}

export interface GraphArgumentLink {
  node: GraphNodeSummary;
  relation: string;
  stance: 'support' | 'contradiction' | 'neutral';
  documents: string[];
  weight?: number | null;
}

export interface GraphArgumentEntry {
  node: GraphNodeSummary;
  supporting: GraphArgumentLink[];
  opposing: GraphArgumentLink[];
  neutral: GraphArgumentLink[];
  documents: string[];
}

export interface GraphContradictionEntry {
  source: GraphNodeSummary;
  target: GraphNodeSummary;
  relation: string;
  documents: string[];
  weight?: number | null;
}

export interface GraphLeveragePoint {
  node: GraphNodeSummary;
  influence: number;
  connections: number;
  documents: string[];
  reason: string;
}

export interface GraphStrategyBrief {
  generated_at: string;
  summary: string;
  focus_nodes: GraphNodeSummary[];
  argument_map: GraphArgumentEntry[];
  contradictions: GraphContradictionEntry[];
  leverage_points: GraphLeveragePoint[];
}

export interface KnowledgeProgress {
  completed_sections: string[];
  total_sections: number;
  percent_complete: number;
  last_viewed_at?: string | null;
}

export interface KnowledgeLessonSection {
  id: string;
  title: string;
  content: string;
  completed: boolean;
}

export interface KnowledgeLessonSummary {
  lesson_id: string;
  title: string;
  summary: string;
  tags: string[];
  difficulty: string;
  estimated_minutes: number;
  jurisdictions: string[];
  media: KnowledgeMedia[];
  progress: KnowledgeProgress;
  bookmarked: boolean;
}

export interface KnowledgeLessonDetail extends KnowledgeLessonSummary {
  sections: KnowledgeLessonSection[];
  strategy_brief?: GraphStrategyBrief | null;
}

export interface KnowledgeLessonListResponse {
  lessons: KnowledgeLessonSummary[];
  filters: {
    tags: string[];
    difficulty: string[];
    media_types: string[];
  };
}

export interface KnowledgeSearchResult {
  lesson_id: string;
  lesson_title: string;
  section_id: string;
  section_title: string;
  snippet: string;
  score: number;
  tags: string[];
  difficulty: string;
  media: KnowledgeMedia[];
}

export interface KnowledgeSearchResponse {
  results: KnowledgeSearchResult[];
  elapsed_ms: number;
  applied_filters: Record<string, string[]>;
}

export interface KnowledgeProgressUpdateResponse extends KnowledgeProgress {
  lesson_id: string;
  section_id: string;
}

export interface KnowledgeBookmarkResponse {
  lesson_id: string;
  bookmarked: boolean;
  bookmarks: string[];
}
export interface VoicePersona {
  persona_id: string;
  label: string;
  description?: string | null;
  speaker_id?: string | null;
}

export interface VoiceSentiment {
  label: 'positive' | 'negative' | 'neutral';
  score: number;
  pace: number;
}

export interface VoiceSegment {
  start: number;
  end: number;
  text: string;
  confidence: number;
}

export interface VoicePersonaDirective {
  persona_id: string;
  speaker_id?: string | null;
  tone: string;
  language: string;
  pace: number;
  glossary: Record<string, string>;
  rationale: string;
}

export interface VoiceSentimentArcPoint {
  offset: number;
  score: number;
  label: 'positive' | 'negative' | 'neutral';
}

export interface VoicePersonaShift {
  at: number;
  persona_id: string;
  tone: string;
  language: string;
  pace: number;
  trigger: string;
}

export interface VoiceTranslation {
  source_language: string;
  target_language: string;
  translated_text: string;
  bilingual_text: string;
  glossary: Record<string, string>;
}

export interface VoiceSession {
  session_id: string;
  thread_id: string;
  case_id: string;
  persona_id: string;
  transcript: string;
  sentiment: VoiceSentiment;
  persona_directive: VoicePersonaDirective;
  sentiment_arc: VoiceSentimentArcPoint[];
  persona_shifts: VoicePersonaShift[];
  translation: VoiceTranslation;
  segments: VoiceSegment[];
  created_at: string;
  updated_at: string;
  voice_memory?: Record<string, unknown>;
}

export interface VoiceSessionResponse extends VoiceSession {
  assistant_text: string;
  audio_url: string;
}

export interface SandboxCommandResult {
  command: string[];
  return_code: number;
  stdout: string;
  stderr: string;
  duration_ms: number;
}

export interface SandboxExecution {
  success: boolean;
  workspace_id: string;
  commands: SandboxCommandResult[];
}

export interface DevAgentApprovalRecord {
  actor: {
    client_id?: string;
    subject?: string;
    roles?: string[];
    [key: string]: unknown;
  };
  timestamp: string;
  outcome: string;
  [key: string]: unknown;
}

export interface DevAgentProposal {
  proposal_id: string;
  task_id: string;
  feature_request_id: string;
  title: string;
  summary: string;
  diff: string;
  status: string;
  created_at: string;
  created_by: Record<string, unknown>;
  validation: Record<string, unknown> | SandboxExecution;
  approvals: DevAgentApprovalRecord[];
  rationale: string[];
  validated_at: string | null;
  governance: Record<string, unknown>;
}

export interface DevAgentTask {
  task_id: string;
  feature_request_id: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  created_at: string;
  updated_at: string;
  planner_notes: string[];
  risk_score: number | null;
  metadata: Record<string, unknown>;
  proposals: DevAgentProposal[];
}

export interface DevAgentFeatureToggle {
  stage?: string;
  toggle: string;
  status: string;
}

export interface DevAgentMetrics {
  generated_at: string;
  total_tasks: number;
  triaged_tasks: number;
  rollout_pending: number;
  validated_proposals: number;
  quality_gate_pass_rate: number;
  velocity_per_day: number;
  active_rollouts: number;
  ci_workflows: string[];
  feature_toggles: DevAgentFeatureToggle[];
}

export interface DevAgentProposalListResponse {
  backlog: DevAgentTask[];
  metrics: DevAgentMetrics;
}

export interface DevAgentApplyResponse {
  proposal: DevAgentProposal;
  task: DevAgentTask;
  execution: SandboxExecution;
  metrics: DevAgentMetrics;
}

export interface ProviderHealth {
  status: 'ok' | 'unreachable' | 'no_key';
  latency_ms: number | null;
  display_name: string;
  signup_url?: string | null;
  setup_hint?: string | null;
}

export interface ProviderHealthResponse {
  providers: Record<string, ProviderHealth>;
}
