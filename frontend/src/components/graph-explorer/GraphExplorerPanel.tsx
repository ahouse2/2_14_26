import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';

import { useScenario } from '@/context/ScenarioContext';
import {
  createGraphSnapshot,
  diffGraphSnapshots,
  fetchGraphFacts,
  fetchGraphNeighbors,
  fetchGraphOverview,
  GraphFact,
  GraphAutomationRunRecord,
  runGraphAutomation,
  listGraphAutomationRuns,
  searchGraphNodes,
  queryGraph,
  listGraphSnapshots,
  GraphEdge,
  GraphNode,
} from '@/services/graph_api';

import { Graph3DScene } from './Graph3DScene';
import { GraphDetailPanel, GraphDetailNode } from './GraphDetailPanel';
import { buildOrbitalLayout, LayoutDensity } from './graphLayout';

interface SceneNode {
  id: string;
  label: string;
  type: string;
  cluster: string;
  properties: Record<string, unknown>;
  degree: number;
  x: number;
  y: number;
  z: number;
  size: number;
  color: string;
  connections: string[];
  dimmed?: boolean;
  active?: boolean;
}

const CLUSTER_COLORS: Record<string, string> = {
  document: '#f4f4f4',
  entity: '#d8d8d8',
  person: '#cfcfcf',
  organization: '#c4c4c4',
  contract: '#bbbbbb',
  event: '#b0b0b0',
  timeline: '#a6a6a6',
};

const QUERY_TEMPLATES = [
  'Show contradictions tied to Exhibit B citations.',
  'Find weak links between timeline events and witness statements.',
  'Summarize high-confidence entities connected to sanctions risk.',
] as const;

const normalizeCluster = (node: GraphNode) => {
  const raw = String(
    (node.properties?.type as string | undefined) || node.type || 'Entity'
  ).toLowerCase();
  return raw;
};

const getLabel = (node: GraphNode) => {
  const props = node.properties ?? {};
  return (
    (props.label as string | undefined) ||
    (props.title as string | undefined) ||
    (props.name as string | undefined) ||
    node.id
  );
};

const buildEdgeKey = (edge: GraphEdge) => {
  const doc = edge.properties?.doc_id;
  const docKey = Array.isArray(doc) ? doc.join('|') : doc ?? '';
  return `${edge.source}::${edge.type}::${edge.target}::${docKey}`;
};

const extractDocuments = (nodeId: string, edges: GraphEdge[]) => {
  const documents = new Set<string>();
  edges.forEach((edge) => {
    if (edge.source !== nodeId && edge.target !== nodeId) return;
    const doc = edge.properties?.doc_id;
    if (Array.isArray(doc)) {
      doc.forEach((item) => documents.add(String(item)));
    } else if (doc) {
      documents.add(String(doc));
    }
    const evidence = edge.properties?.evidence;
    if (Array.isArray(evidence)) {
      evidence.forEach((item) => documents.add(String(item)));
    } else if (typeof evidence === 'string') {
      documents.add(evidence);
    } else if (evidence && typeof evidence === 'object') {
      const evidenceDoc = (evidence as Record<string, unknown>).doc_id;
      if (evidenceDoc) documents.add(String(evidenceDoc));
    }
  });
  return Array.from(documents);
};

const extractNodeCitations = (node: GraphNode | null | undefined): string[] => {
  if (!node) return [];
  const citations = new Set<string>();
  const direct = node.citations;
  if (Array.isArray(direct)) {
    direct.forEach((value) => {
      if (value) citations.add(String(value));
    });
  }
  const fromProps = (node.properties?.citations as unknown) ?? null;
  if (Array.isArray(fromProps)) {
    fromProps.forEach((value) => {
      if (value) citations.add(String(value));
    });
  } else if (typeof fromProps === 'string' && fromProps.trim()) {
    citations.add(fromProps.trim());
  }
  return Array.from(citations);
};

export function GraphExplorerPanel() {
  const { state } = useScenario();
  const [graphData, setGraphData] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GraphNode[]>([]);
  const [searching, setSearching] = useState(false);
  const [density, setDensity] = useState<LayoutDensity>('medium');
  const [cinematicMode, setCinematicMode] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [edgeOpacity, setEdgeOpacity] = useState(0.68);
  const [queryText, setQueryText] = useState('');
  const [querySummary, setQuerySummary] = useState<string | null>(null);
  const [queryCitations, setQueryCitations] = useState<string[]>([]);
  const [queryConfidence, setQueryConfidence] = useState<number | null>(null);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [facts, setFacts] = useState<GraphFact[]>([]);
  const [automationFocus, setAutomationFocus] = useState(
    'Find contradiction clusters, evidence gaps, and witness-timeline conflicts.'
  );
  const [automationRunning, setAutomationRunning] = useState(false);
  const [automationError, setAutomationError] = useState<string | null>(null);
  const [automationSummary, setAutomationSummary] = useState<string | null>(null);
  const [automationRunId, setAutomationRunId] = useState<string | null>(null);
  const [automationRuns, setAutomationRuns] = useState<GraphAutomationRunRecord[]>([]);
  const [snapshots, setSnapshots] = useState<Array<{ snapshot_id: string; created_at: string; node_count: number; edge_count: number }>>([]);
  const [baselineSnapshot, setBaselineSnapshot] = useState('');
  const [candidateSnapshot, setCandidateSnapshot] = useState('');
  const [snapshotDiff, setSnapshotDiff] = useState<{
    nodes_added: number;
    nodes_removed: number;
    edges_added: number;
    edges_removed: number;
  } | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);

  const caseId = useMemo(() => {
    const configured =
      typeof state?.configuration?.caseId === 'string'
        ? state.configuration.caseId.trim()
        : '';
    const scenarioId =
      state?.scenario && typeof state.scenario === 'object' && 'scenario_id' in state.scenario
        ? String((state.scenario as { scenario_id?: string }).scenario_id ?? '')
        : '';
    return configured || scenarioId || null;
  }, [state]);

  const mergeGraph = useCallback((base: { nodes: GraphNode[]; edges: GraphEdge[] } | null, incoming: { nodes: GraphNode[]; edges: GraphEdge[] }) => {
    if (!base) return incoming;
    const nodeMap = new Map(base.nodes.map((node) => [node.id, node]));
    incoming.nodes.forEach((node) => nodeMap.set(node.id, node));
    const edgeMap = new Map(base.edges.map((edge) => [buildEdgeKey(edge), edge]));
    incoming.edges.forEach((edge) => edgeMap.set(buildEdgeKey(edge), edge));
    return {
      nodes: Array.from(nodeMap.values()),
      edges: Array.from(edgeMap.values()),
    };
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchGraphOverview({ caseId, limit: 120 });
      const normalizedNodes = Array.isArray(response?.nodes) ? response.nodes : [];
      const normalizedEdges = Array.isArray(response?.edges) ? response.edges : [];
      setGraphData({ nodes: normalizedNodes, edges: normalizedEdges });
      setSelectedId((current) => {
        if (current && normalizedNodes.some((node) => node.id === current)) {
          return current;
        }
        return normalizedNodes[0]?.id ?? null;
      });
    } catch (err) {
      setError((err as Error).message || 'Failed to load graph overview.');
      setGraphData({ nodes: [], edges: [] });
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  const refreshAutomationRuns = useCallback(async () => {
    try {
      const response = await listGraphAutomationRuns({ caseId, limit: 10 });
      setAutomationRuns(response.runs ?? []);
    } catch {
      setAutomationRuns([]);
    }
  }, [caseId]);

  useEffect(() => {
    void refreshAutomationRuns();
  }, [refreshAutomationRuns]);

  const loadNeighbors = useCallback(
    async (nodeId: string) => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetchGraphNeighbors(nodeId);
        const normalizedNodes = Array.isArray(response?.nodes) ? response.nodes : [];
        const normalizedEdges = Array.isArray(response?.edges) ? response.edges : [];
        setGraphData((current) => mergeGraph(current, { nodes: normalizedNodes, edges: normalizedEdges }));
      } catch (err) {
        setError((err as Error).message || 'Failed to expand node.');
      } finally {
        setLoading(false);
      }
    },
    [mergeGraph]
  );

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const refreshSnapshots = useCallback(async () => {
    try {
      const response = await listGraphSnapshots(caseId);
      const normalizedSnapshots = Array.isArray(response?.snapshots)
        ? response.snapshots
        : Array.isArray(response as unknown)
          ? (response as unknown as Array<{ snapshot_id: string; created_at: string; node_count: number; edge_count: number }>)
          : [];
      setSnapshots(normalizedSnapshots);
      if (!baselineSnapshot && normalizedSnapshots[0]) {
        setBaselineSnapshot(normalizedSnapshots[0].snapshot_id);
      }
      if (!candidateSnapshot && normalizedSnapshots[1]) {
        setCandidateSnapshot(normalizedSnapshots[1].snapshot_id);
      }
    } catch {
      setSnapshots([]);
    }
  }, [baselineSnapshot, candidateSnapshot, caseId]);

  useEffect(() => {
    void refreshSnapshots();
  }, [refreshSnapshots]);

  useEffect(() => {
    let cancelled = false;
    fetchGraphFacts({ caseId, limit: 8 })
      .then((payload) => {
        if (!cancelled) setFacts(payload.facts ?? []);
      })
      .catch(() => {
        if (!cancelled) setFacts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [caseId]);

  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const response = await searchGraphNodes({ query: searchQuery.trim(), limit: 8, caseId });
        if (active) setSearchResults(Array.isArray(response?.nodes) ? response.nodes : []);
      } catch (err) {
        if (active) setSearchResults([]);
      } finally {
        if (active) setSearching(false);
      }
    }, 320);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [caseId, searchQuery]);

  const { sceneNodes, nodeIndex } = useMemo(() => {
    if (!graphData) {
      return { sceneNodes: [] as SceneNode[], nodeIndex: new Map<string, SceneNode>() };
    }
    const degreeMap = new Map<string, number>();
    graphData.edges.forEach((edge) => {
      degreeMap.set(edge.source, (degreeMap.get(edge.source) ?? 0) + 1);
      degreeMap.set(edge.target, (degreeMap.get(edge.target) ?? 0) + 1);
    });

    const clusterInputs = graphData.nodes.map((node) => ({
      id: node.id,
      cluster: normalizeCluster(node),
      degree: degreeMap.get(node.id) ?? 0,
    }));

    const positions = buildOrbitalLayout(clusterInputs, density);

    const connections = new Map<string, Set<string>>();
    graphData.edges.forEach((edge) => {
      if (!connections.has(edge.source)) connections.set(edge.source, new Set());
      if (!connections.has(edge.target)) connections.set(edge.target, new Set());
      connections.get(edge.source)?.add(edge.target);
      connections.get(edge.target)?.add(edge.source);
    });

    const scene = graphData.nodes.map((node) => {
      const cluster = normalizeCluster(node);
      const degree = degreeMap.get(node.id) ?? 0;
      const color = CLUSTER_COLORS[cluster] ?? '#d6d6d6';
      const position = positions[node.id] ?? { x: 0, y: 0, z: 0 };
      return {
        id: node.id,
        label: getLabel(node),
        type: node.type,
        cluster,
        properties: node.properties ?? {},
        degree,
        x: position.x,
        y: position.y,
        z: position.z,
        size: 0.16 + Math.min(degree * 0.05, 0.3),
        color,
        connections: Array.from(connections.get(node.id) ?? []),
        dimmed: Boolean(selectedId) && selectedId !== node.id,
        active: selectedId === node.id,
      } as SceneNode;
    });

    const index = new Map(scene.map((node) => [node.id, node]));
    return { sceneNodes: scene, nodeIndex: index };
  }, [density, graphData, selectedId]);

  const selectedNode = selectedId ? nodeIndex.get(selectedId) ?? null : null;
  const citationCoverage = useMemo(() => {
    if (!graphData || graphData.nodes.length === 0) return 0;
    const cited = graphData.nodes.filter((node) => extractNodeCitations(node).length > 0).length;
    return Math.round((cited / graphData.nodes.length) * 100);
  }, [graphData]);

  const selectedDocuments = useMemo(() => {
    if (!selectedId || !graphData) return [];
    const edgeDocs = extractDocuments(selectedId, graphData.edges);
    const node = graphData.nodes.find((entry) => entry.id === selectedId);
    const citations = extractNodeCitations(node);
    return Array.from(new Set([...edgeDocs, ...citations]));
  }, [graphData, selectedId]);

  const handleSelectNode = (nodeId: string) => {
    setSelectedId(nodeId);
    setSearchResults([]);
    setSearchQuery('');
    loadNeighbors(nodeId);
  };

  const handleRunQuery = async () => {
    const trimmed = queryText.trim();
    if (trimmed.length < 2) return;
    setQueryLoading(true);
    setQueryError(null);
    try {
      const response = await queryGraph({ query: trimmed, caseId, limit: 12 });
      setQuerySummary(response.summary);
      setQueryCitations(response.citations ?? []);
      setQueryConfidence(response.confidence ?? null);
      if (response.results?.[0]) {
        handleSelectNode(response.results[0].id);
      }
    } catch (err) {
      setQueryError((err as Error).message || 'Graph query failed.');
    } finally {
      setQueryLoading(false);
    }
  };

  const handleUseTemplate = (template: string) => {
    setQueryText(template);
  };

  const handleRunAutomation = async () => {
    setAutomationRunning(true);
    setAutomationError(null);
    setAutomationSummary(null);
    try {
      const response = await runGraphAutomation({
        caseId,
        focusQuery: automationFocus.trim(),
        refineIterations: density === 'high' ? 4 : density === 'medium' ? 3 : 2,
        runPipeline: true,
      });
      const communityCount = Array.isArray((response.community_summary as { communities?: unknown[] })?.communities)
        ? ((response.community_summary as { communities?: unknown[] }).communities?.length ?? 0)
        : 0;
      const timelineCount = Number((response.timeline_preview as { event_count?: number })?.event_count ?? 0);
      const workflowRunId = String((response.workflow_run as { run_id?: string } | undefined)?.run_id ?? '');
      setAutomationRunId(workflowRunId || null);
      setAutomationSummary(
        `Automation completed: ${communityCount} community clusters, ${timelineCount} timeline events, ${response.executed_queries.length} cypher run(s).`
      );
      await Promise.all([loadOverview(), refreshAutomationRuns()]);
    } catch (err) {
      setAutomationError((err as Error).message || 'Automation run failed.');
    } finally {
      setAutomationRunning(false);
    }
  };

  const handleSnapshot = async () => {
    setSnapshotLoading(true);
    try {
      await createGraphSnapshot({ caseId });
      await refreshSnapshots();
    } finally {
      setSnapshotLoading(false);
    }
  };

  const handleDiffSnapshots = async () => {
    if (!baselineSnapshot || !candidateSnapshot) return;
    setSnapshotLoading(true);
    try {
      const response = await diffGraphSnapshots({
        baselineSnapshotId: baselineSnapshot,
        candidateSnapshotId: candidateSnapshot,
      });
      setSnapshotDiff({
        nodes_added: response.nodes_added,
        nodes_removed: response.nodes_removed,
        edges_added: response.edges_added,
        edges_removed: response.edges_removed,
      });
    } finally {
      setSnapshotLoading(false);
    }
  };

  return (
    <motion.section
      className="graph-3d-explorer"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
    >
      <header className="graph-3d-header">
        <div>
          <h2>Graph Explorer</h2>
          <p>Explore the evolving knowledge graph powering every swarm and strategy pipeline.</p>
          <div className="graph-3d-metrics">
            <div>
              <span>Citation Coverage</span>
              <strong>{citationCoverage}%</strong>
            </div>
            <div>
              <span>Active Cluster</span>
              <strong>{selectedNode?.cluster ?? 'overview'}</strong>
            </div>
            <div>
              <span>Scene Density</span>
              <strong>{density}</strong>
            </div>
          </div>
        </div>
        <div className="graph-3d-toolbar">
          <button type="button" className="ghost" onClick={loadOverview}>
            Overview
          </button>
          <button type="button" className="ghost" onClick={() => selectedId && loadNeighbors(selectedId)}>
            Expand
          </button>
          <button type="button" className="ghost" onClick={() => void handleSnapshot()} disabled={snapshotLoading}>
            {snapshotLoading ? 'Capturing...' : 'Capture Snapshot'}
          </button>
          <div className="graph-density">
            <span>Density</span>
            {(['low', 'medium', 'high'] as LayoutDensity[]).map((level) => (
              <button
                key={level}
                type="button"
                className={density === level ? 'active' : ''}
                onClick={() => setDensity(level)}
              >
                {level}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`ghost ${cinematicMode ? 'active' : ''}`}
            onClick={() => setCinematicMode((value) => !value)}
          >
            {cinematicMode ? 'Cinematic On' : 'Cinematic Off'}
          </button>
          <button
            type="button"
            className={`ghost ${showLabels ? 'active' : ''}`}
            onClick={() => setShowLabels((value) => !value)}
          >
            {showLabels ? 'Labels On' : 'Labels Off'}
          </button>
        </div>
      </header>

      <div className="graph-3d-body">
        <div className="graph-3d-canvas">
          {loading && <div className="graph-3d-overlay">Loading graph...</div>}
          {error && <div className="graph-3d-overlay error">{error}</div>}
          <Graph3DScene
            nodes={sceneNodes}
            onNodeClick={(node) => handleSelectNode(node.id)}
            className="graph-3d-stage"
            cinematicMode={cinematicMode}
            showLabels={showLabels}
            edgeOpacity={edgeOpacity}
          />
          <div className="graph-3d-stage-controls">
            <label htmlFor="graph-edge-opacity">Edge Glow</label>
            <input
              id="graph-edge-opacity"
              type="range"
              min={0.25}
              max={1}
              step={0.05}
              value={edgeOpacity}
              onChange={(event) => setEdgeOpacity(Number(event.target.value))}
            />
          </div>
        </div>

        <aside className="graph-3d-sidebar">
          <div className="graph-3d-search">
            <label htmlFor="graph-search">Search nodes</label>
            <input
              id="graph-search"
              type="search"
              placeholder="Search nodes"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            {searching && <span className="graph-search-status">Searching...</span>}
            {searchResults.length > 0 && (
              <ul className="graph-search-results">
                {searchResults.map((node) => {
                  const citationCount = extractNodeCitations(node).length;
                  return (
                    <li key={node.id}>
                      <button type="button" onClick={() => handleSelectNode(node.id)}>
                        <span>{getLabel(node)}</span>
                        {citationCount > 0 && (
                          <span className="graph-search-citation">
                            {citationCount} citation{citationCount === 1 ? '' : 's'}
                          </span>
                        )}
                        <span className="tag">{normalizeCluster(node)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="graph-query-builder">
            <label htmlFor="graph-query">Query builder</label>
            <div className="graph-query-templates">
              {QUERY_TEMPLATES.map((template) => (
                <button key={template} type="button" onClick={() => handleUseTemplate(template)}>
                  {template}
                </button>
              ))}
            </div>
            <div className="graph-query-row">
              <input
                id="graph-query"
                type="text"
                value={queryText}
                onChange={(event) => setQueryText(event.target.value)}
                placeholder="e.g. contradictions around Exhibit B"
              />
              <button type="button" className="ghost" onClick={() => void handleRunQuery()} disabled={queryLoading}>
                {queryLoading ? 'Running...' : 'Run'}
              </button>
            </div>
            {queryError && <p className="graph-query-error">{queryError}</p>}
            {querySummary && <p className="graph-query-summary">{querySummary}</p>}
            {queryConfidence !== null && (
              <p className="graph-query-confidence">Confidence: {(queryConfidence * 100).toFixed(0)}%</p>
            )}
            {queryCitations.length > 0 && (
              <ul className="graph-query-citations">
                {queryCitations.slice(0, 6).map((citation) => (
                  <li key={citation}>{citation}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="graph-query-builder">
            <label htmlFor="graph-automation-focus">Automation Pipeline</label>
            <div className="graph-query-row">
              <input
                id="graph-automation-focus"
                type="text"
                value={automationFocus}
                onChange={(event) => setAutomationFocus(event.target.value)}
                placeholder="Describe the analysis objective..."
              />
              <button
                type="button"
                className="ghost"
                onClick={() => void handleRunAutomation()}
                disabled={automationRunning}
              >
                {automationRunning ? 'Running...' : 'Auto Run'}
              </button>
            </div>
            {automationSummary && <p className="graph-query-summary">{automationSummary}</p>}
            {automationRunId && <p className="graph-query-confidence">Workflow run: {automationRunId}</p>}
            {automationError && <p className="graph-query-error">{automationError}</p>}
            {automationRuns.length > 0 && (
              <ul className="graph-query-citations">
                {automationRuns.slice(0, 4).map((run) => (
                  <li key={run.run_id}>
                    {run.run_id} • {new Date(run.created_at).toLocaleString()}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <GraphDetailPanel
            node={selectedNode as GraphDetailNode | null}
            documents={selectedDocuments}
            onFocus={selectedId ? () => loadNeighbors(selectedId) : undefined}
          />

          <div className="graph-snapshot-panel">
            <h4>Snapshot Diff</h4>
            <div className="graph-query-row">
              <select value={baselineSnapshot} onChange={(event) => setBaselineSnapshot(event.target.value)}>
                <option value="">Baseline</option>
                {snapshots.map((snapshot) => (
                  <option key={`base-${snapshot.snapshot_id}`} value={snapshot.snapshot_id}>
                    {snapshot.snapshot_id}
                  </option>
                ))}
              </select>
              <select value={candidateSnapshot} onChange={(event) => setCandidateSnapshot(event.target.value)}>
                <option value="">Candidate</option>
                {snapshots.map((snapshot) => (
                  <option key={`cand-${snapshot.snapshot_id}`} value={snapshot.snapshot_id}>
                    {snapshot.snapshot_id}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="ghost" onClick={() => void handleDiffSnapshots()} disabled={snapshotLoading}>
              Compare snapshots
            </button>
            {snapshotDiff && (
              <ul className="graph-diff-summary">
                <li>Nodes +{snapshotDiff.nodes_added} / -{snapshotDiff.nodes_removed}</li>
                <li>Edges +{snapshotDiff.edges_added} / -{snapshotDiff.edges_removed}</li>
              </ul>
            )}
          </div>

          <div className="graph-facts-panel">
            <h4>Fact extraction</h4>
            <ul>
              {facts.map((fact) => (
                <li key={fact.id}>
                  <strong>{fact.relation}</strong>
                  <p>{fact.claim}</p>
                  <span>{(fact.confidence * 100).toFixed(0)}%</span>
                </li>
              ))}
              {facts.length === 0 && <li>No extracted facts yet.</li>}
            </ul>
          </div>

          <div className="graph-3d-legend">
            <h4>Legend</h4>
            <div className="legend-grid">
              {Object.entries(CLUSTER_COLORS).map(([key, color]) => (
                <div key={key}>
                  <span style={{ background: color }} />
                  {key}
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      <footer className="graph-3d-status">
        <div>
          <strong>{graphData?.nodes.length ?? 0}</strong> nodes
        </div>
        <div>
          <strong>{graphData?.edges.length ?? 0}</strong> edges
        </div>
        <div>
          Case: <strong>{caseId ?? 'global'}</strong>
        </div>
      </footer>
    </motion.section>
  );
}
