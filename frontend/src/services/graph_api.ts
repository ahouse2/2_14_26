import axios from 'axios';

const BASE = (() => {
  if (typeof __API_BASE__ !== 'undefined' && __API_BASE__) {
    return __API_BASE__ as string;
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return '';
})();

function withBase(path: string): string {
  return `${BASE}${path}`;
}

export interface GraphNode {
  id: string;
  type: string;
  properties: Record<string, unknown>;
  citations?: string[];
}

export interface GraphEdge {
  source: string;
  target: string;
  type: string;
  properties: Record<string, unknown>;
  citations?: string[];
}

export interface GraphNeighborResponse {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphSearchResponse {
  nodes: GraphNode[];
}

export interface GraphFact {
  id: string;
  claim: string;
  relation: string;
  source_id: string;
  target_id: string;
  citations: string[];
  confidence: number;
}

export interface GraphFactExtractionResponse {
  generated_at: string;
  case_id?: string | null;
  total: number;
  facts: GraphFact[];
}

export interface GraphSnapshotRecord {
  snapshot_id: string;
  case_id?: string | null;
  created_at: string;
  node_count: number;
  edge_count: number;
  citations: string[];
}

export interface GraphSnapshotListResponse {
  snapshots: GraphSnapshotRecord[];
}

export interface GraphSnapshotDiffSummary {
  added_nodes: number;
  removed_nodes: number;
  added_edges: number;
  removed_edges: number;
}

export interface GraphSnapshotDiffResponse {
  left_snapshot_id: string;
  right_snapshot_id: string;
  nodes_added: number;
  nodes_removed: number;
  edges_added: number;
  edges_removed: number;
}

export interface GraphQueryResponse {
  query: string;
  summary: string;
  results: GraphNode[];
  citations: string[];
  confidence: number;
}

export interface GraphAutomationRunResponse {
  case_id: string;
  executed_queries: Array<Record<string, unknown>>;
  community_summary: Record<string, unknown>;
  refinement_passes: Array<Record<string, unknown>>;
  fact_extraction: Record<string, unknown>;
  timeline_preview: Record<string, unknown>;
  legal_theory_brief: Record<string, unknown>;
  strategy_brief: Record<string, unknown>;
  seeded_graph: Record<string, unknown>;
  automation_profile: Record<string, unknown>;
  workflow_run?: Record<string, unknown> | null;
}

export interface GraphAutomationRunRecord {
  run_id: string;
  case_id: string;
  created_at: string;
  focus_query?: string | null;
  summary: Record<string, unknown>;
}

export interface GraphAutomationRunListResponse {
  runs: GraphAutomationRunRecord[];
}

export interface GraphSnapshotDiffLegacyResponse {
  baseline_snapshot_id: string;
  candidate_snapshot_id: string;
  computed_at: string;
  summary: GraphSnapshotDiffSummary;
  added_nodes: Array<Record<string, unknown>>;
  removed_nodes: Array<Record<string, unknown>>;
  added_edges: Array<Record<string, unknown>>;
  removed_edges: Array<Record<string, unknown>>;
}

export async function fetchGraphOverview(params: {
  limit?: number;
  caseId?: string | null;
} = {}): Promise<GraphNeighborResponse> {
  const response = await axios.get<GraphNeighborResponse>(withBase('/graph/overview'), {
    params: {
      limit: params.limit,
      case_id: params.caseId || undefined,
    },
  });
  return response.data;
}

export async function fetchGraphNeighbors(nodeId: string): Promise<GraphNeighborResponse> {
  const response = await axios.get<GraphNeighborResponse>(withBase(`/graph/neighbors/${nodeId}`));
  return response.data;
}

export async function searchGraphNodes(params: {
  query: string;
  limit?: number;
  caseId?: string | null;
}): Promise<GraphSearchResponse> {
  const response = await axios.get<GraphSearchResponse>(withBase('/graph/search'), {
    params: {
      query: params.query,
      limit: params.limit,
      case_id: params.caseId || undefined,
    },
  });
  return response.data;
}

export async function fetchGraphFacts(params: {
  limit?: number;
  caseId?: string | null;
} = {}): Promise<GraphFactExtractionResponse> {
  const response = await axios.get<GraphFactExtractionResponse>(withBase('/graph/facts'), {
    params: {
      limit: params.limit,
      case_id: params.caseId || undefined,
    },
  });
  return response.data;
}

export async function createGraphSnapshot(payload: {
  caseId?: string | null;
  limit?: number;
  notes?: string;
}): Promise<GraphSnapshotRecord> {
  const response = await axios.post<GraphSnapshotRecord>(withBase('/graph/snapshots'), null, {
    params: {
      case_id: payload.caseId || undefined,
    },
  });
  return response.data;
}

export async function listGraphSnapshots(caseId?: string | null): Promise<GraphSnapshotListResponse> {
  const response = await axios.get<GraphSnapshotRecord[]>(withBase('/graph/snapshots'), {
    params: {
      case_id: caseId || undefined,
    },
  });
  return { snapshots: response.data };
}

export async function diffGraphSnapshots(payload: {
  baselineSnapshotId: string;
  candidateSnapshotId: string;
}): Promise<GraphSnapshotDiffResponse> {
  const response = await axios.post<GraphSnapshotDiffResponse>(withBase('/graph/snapshots/diff'), {
    left_snapshot_id: payload.baselineSnapshotId,
    right_snapshot_id: payload.candidateSnapshotId,
  });
  return response.data;
}

export async function queryGraph(payload: {
  query: string;
  caseId?: string | null;
  limit?: number;
}): Promise<GraphQueryResponse> {
  const response = await axios.post<GraphQueryResponse>(withBase('/graph/query'), {
    query: payload.query,
    case_id: payload.caseId || null,
    limit: payload.limit ?? 12,
  });
  return response.data;
}

export async function runGraphAutomation(payload: {
  caseId?: string | null;
  focusQuery?: string;
  cypherQueries?: string[];
  refineIterations?: number;
  runPipeline?: boolean;
  pipelinePhases?: string[];
  communicationProtocol?: string;
  orchestrationProtocol?: string;
  clusteringMode?: string;
  seedNodes?: Array<Record<string, unknown>>;
  seedEdges?: Array<Record<string, unknown>>;
}): Promise<GraphAutomationRunResponse> {
  const response = await axios.post<GraphAutomationRunResponse>(withBase('/graph/automation/run'), {
    case_id: payload.caseId || null,
    focus_query: payload.focusQuery || null,
    cypher_queries: payload.cypherQueries ?? [],
    refine_iterations: payload.refineIterations ?? 2,
    run_pipeline: payload.runPipeline ?? true,
    pipeline_phases: payload.pipelinePhases ?? ['fact_extraction', 'timeline', 'legal_theories', 'strategy'],
    communication_protocol: payload.communicationProtocol ?? 'handoff',
    orchestration_protocol: payload.orchestrationProtocol ?? 'hierarchical',
    clustering_mode: payload.clusteringMode ?? 'community',
    seed_nodes: payload.seedNodes ?? [],
    seed_edges: payload.seedEdges ?? [],
  });
  return response.data;
}

export async function listGraphAutomationRuns(params: {
  caseId?: string | null;
  limit?: number;
} = {}): Promise<GraphAutomationRunListResponse> {
  const response = await axios.get<GraphAutomationRunListResponse>(withBase('/graph/automation/runs'), {
    params: {
      case_id: params.caseId || undefined,
      limit: params.limit ?? 20,
    },
  });
  return response.data;
}
