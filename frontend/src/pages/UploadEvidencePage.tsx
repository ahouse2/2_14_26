import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DocumentUploadZone from '../components/DocumentUploadZone';
import { FolderUploadZone, type FolderUploadEntry } from '../components/FolderUploadZone';
import { IngestionPipelinePanel } from '../components/IngestionPipelinePanel';
import {
  completeFileUpload,
  completeFolderUpload,
  getIngestionStatus,
  startFileUpload,
  startFolderUpload,
  uploadFileChunk,
  type FolderUploadStartResponse,
  type IngestionStatusResponse,
} from '../services/document_api';
import { createWorkflowRun } from '@/services/workflow_api';
import { runGraphAutomation } from '@/services/graph_api';
import { fetchProviderHealth } from '@/utils/apiClient';
import { ProviderHealth } from '@/types';

interface UploadedDocument {
  job_id: string;
  doc_id: string;
  file_name: string;
  doc_type: string;
  ingestion_status: string;
  pipeline_result: string[];
}

const DEFAULT_SEED_NODES = [
  { id: 'timeline-anchor', type: 'Event', properties: { label: 'Primary Incident Anchor', priority: 'high' } },
];

const DEFAULT_SEED_EDGES = [
  { source: 'timeline-anchor', target: 'timeline-anchor', type: 'RELATED_TO', properties: { source: 'automation_bootstrap' } },
];

function parseJsonArrayInput(raw: string): Array<Record<string, unknown>> {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed);
  if (!Array.isArray(parsed)) {
    throw new Error('Expected a JSON array.');
  }
  return parsed.filter((value): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value));
}

const WORKFLOW_AUTORUN_PHASES = [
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

const UploadEvidencePage: React.FC = () => {
  const [caseId, setCaseId] = useState('default');
  const [uploadedDocuments, setUploadedDocuments] = useState<UploadedDocument[]>([]);
  const [folderSession, setFolderSession] = useState<FolderUploadStartResponse | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeJobStatus, setActiveJobStatus] = useState<IngestionStatusResponse | null>(null);
  const [autoWorkflowSourceJobId, setAutoWorkflowSourceJobId] = useState<string | null>(null);
  const [autoWorkflowState, setAutoWorkflowState] = useState<'idle' | 'starting' | 'started' | 'error'>('idle');
  const [autoWorkflowRunId, setAutoWorkflowRunId] = useState<string | null>(null);
  const [graphAutomationState, setGraphAutomationState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [graphAutomationSummary, setGraphAutomationSummary] = useState<string | null>(null);
  const [seedNodesJson, setSeedNodesJson] = useState<string>(JSON.stringify(DEFAULT_SEED_NODES, null, 2));
  const [seedEdgesJson, setSeedEdgesJson] = useState<string>(JSON.stringify(DEFAULT_SEED_EDGES, null, 2));
  const [communicationProtocol, setCommunicationProtocol] = useState<'handoff' | 'broadcast' | 'consensus'>('handoff');
  const [orchestrationProtocol, setOrchestrationProtocol] = useState<'hierarchical' | 'mesh' | 'pipeline'>('hierarchical');
  const [clusteringMode, setClusteringMode] = useState<'community' | 'density' | 'hybrid'>('community');
  const [folderProgress, setFolderProgress] = useState<{
    status: 'idle' | 'uploading' | 'complete' | 'error';
    totalFiles: number;
    uploadedFiles: number;
    totalBytes: number;
    uploadedBytes: number;
    currentFileBytes?: number;
    currentFileTotalBytes?: number;
    currentFile?: string;
  }>({ status: 'idle', totalFiles: 0, uploadedFiles: 0, totalBytes: 0, uploadedBytes: 0 });
  const [providerHealth, setProviderHealth] = useState<Record<string, ProviderHealth>>({});
  const [healthLoadedAt, setHealthLoadedAt] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleUploadSuccess = (response: any) => {
    setActiveJobId(response.data.job_id);
    setUploadedDocuments((prevDocs) => [
      ...prevDocs,
      {
        job_id: response.data.job_id,
        doc_id: response.data.doc_id,
        file_name: response.data.file_name,
        doc_type: response.data.doc_type,
        ingestion_status: response.data.ingestion_status,
        pipeline_result: response.data.pipeline_result,
      },
    ]);
    setMessage({ type: 'success', text: response.message });
  };

  const handleUploadError = (error: any) => {
    console.error('Upload error:', error);
    const detail = error.response?.data?.detail || error.message;
    if (typeof detail === 'string' && (detail.includes('Client certificate required') || detail.includes('Bearer token required'))) {
      setMessage({
        type: 'error',
        text: 'Upload blocked by security gateway. Restart backend with SECURITY_ENFORCE_AUTH=false for local operational mode.',
      });
      return;
    }
    setMessage({ type: 'error', text: `Upload failed: ${detail}` });
  };

  const handleFolderStart = async (
    folderName: string,
    docType: 'my_documents' | 'opposition_documents',
    files: FolderUploadEntry[]
  ) => {
    try {
      if (!files.length) {
        setMessage({ type: 'error', text: 'No files detected. Drag a folder, or choose one from Finder.' });
        return;
      }
      const response = await startFolderUpload(folderName, docType, caseId.trim() || undefined);
      setFolderSession(response);
      setCaseId(response.case_id);
      setFolderProgress({
        status: 'uploading',
        totalFiles: files.length,
        uploadedFiles: 0,
        totalBytes: files.reduce((sum, entry) => sum + entry.file.size, 0),
        uploadedBytes: 0,
      });
      setMessage({ type: 'success', text: `Folder session started for ${folderName}` });

      for (const entry of files) {
        const file = entry.file;
        const relativePath = entry.relativePath || file.name;
        setFolderProgress((prev) => ({
          ...prev,
          currentFile: relativePath,
        }));
        const fileSession = await startFileUpload(response.folder_id, relativePath, file.size);
        const chunkSize = fileSession.chunk_size || response.chunk_size;
        let offset = 0;
        let chunkIndex = 0;
        while (offset < file.size) {
          const slice = file.slice(offset, offset + chunkSize);
          await uploadFileChunk(fileSession.upload_id, chunkIndex, slice);
          offset += chunkSize;
          chunkIndex += 1;
          setFolderProgress((prev) => ({
            ...prev,
            currentFileBytes: Math.min(offset, file.size),
            currentFileTotalBytes: file.size,
          }));
        }
        await completeFileUpload(fileSession.upload_id);
        setFolderProgress((prev) => ({
          ...prev,
          uploadedFiles: prev.uploadedFiles + 1,
          uploadedBytes: prev.uploadedBytes + file.size,
          currentFileBytes: file.size,
          currentFileTotalBytes: file.size,
        }));
      }

      const ingestion = await completeFolderUpload(response.folder_id);
      setActiveJobId(ingestion.job_id);
      setActiveJobStatus(null);
      setAutoWorkflowSourceJobId(ingestion.job_id);
      setAutoWorkflowState('idle');
      setAutoWorkflowRunId(null);
      setGraphAutomationState('idle');
      setGraphAutomationSummary(null);
      setMessage({
        type: 'success',
        text: `Folder upload complete. Ingestion job ${ingestion.job_id} queued. Graph automation + full workflow will auto-start after ingestion succeeds.`,
      });
      setFolderProgress((prev) => ({ ...prev, status: 'complete' }));
    } catch (error: any) {
      console.error('Folder upload start error:', error);
      setFolderProgress((prev) => ({ ...prev, status: 'error' }));
      setMessage({ type: 'error', text: `Folder upload failed: ${error.response?.data?.detail || error.message}` });
    }
  };

  useEffect(() => {
    if (!activeJobId) return;
    const interval = setInterval(async () => {
      try {
        const status = await getIngestionStatus(activeJobId);
        setActiveJobStatus(status);
      } catch (error) {
        console.error('Active job status check error:', error);
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [activeJobId]);

  useEffect(() => {
    if (!activeJobId || !activeJobStatus) return;
    if (autoWorkflowSourceJobId !== activeJobId) return;
    if (activeJobStatus.status !== 'succeeded') return;
    if (autoWorkflowState !== 'idle') return;

    let cancelled = false;
    setAutoWorkflowState('starting');
    setGraphAutomationState('running');
    setGraphAutomationSummary(null);
    void (async () => {
      try {
        const seedNodes = parseJsonArrayInput(seedNodesJson);
        const seedEdges = parseJsonArrayInput(seedEdgesJson);
        const graphRun = await runGraphAutomation({
          caseId,
          focusQuery: 'Promote extracted facts into clustered graph lanes, derive timeline anchors, and surface legal theory signals.',
          refineIterations: 3,
          runPipeline: false,
          communicationProtocol,
          orchestrationProtocol,
          clusteringMode,
          seedNodes,
          seedEdges,
        });
        if (cancelled) return;
        const communityCount = Array.isArray((graphRun.community_summary as { communities?: unknown[] })?.communities)
          ? ((graphRun.community_summary as { communities?: unknown[] }).communities?.length ?? 0)
          : 0;
        const timelineCount = Number((graphRun.timeline_preview as { event_count?: number })?.event_count ?? 0);
        const seededNodes = Number((graphRun.seeded_graph as { nodes_upserted?: number })?.nodes_upserted ?? 0);
        const seededEdges = Number((graphRun.seeded_graph as { edges_upserted?: number })?.edges_upserted ?? 0);
        setGraphAutomationState('done');
        setGraphAutomationSummary(
          `Graph automation complete: ${communityCount} clusters, ${timelineCount} timeline events, seeded ${seededNodes} node(s)/${seededEdges} edge(s).`
        );

        const run = await createWorkflowRun(caseId, WORKFLOW_AUTORUN_PHASES);
        if (cancelled) return;
        setAutoWorkflowRunId(run.run_id);
        setAutoWorkflowState('started');
        setMessage({
          type: 'success',
          text: `Ingestion complete. Graph automation + end-to-end workflow started (${run.run_id}).`,
        });
      } catch (error: any) {
        if (cancelled) return;
        setGraphAutomationState('error');
        setAutoWorkflowState('error');
        setMessage({
          type: 'error',
          text: `Ingestion completed, but automation/workflow start failed: ${error?.message || 'invalid automation JSON or unknown error'}`,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeJobId, activeJobStatus, autoWorkflowSourceJobId, autoWorkflowState, caseId]);

  useEffect(() => {
    const activeJobs = uploadedDocuments.filter(
      (doc) => doc.ingestion_status === 'queued' || doc.ingestion_status === 'running'
    );
    if (activeJobs.length === 0) return;

    const interval = setInterval(async () => {
      await Promise.all(
        activeJobs.map(async (doc) => {
          try {
            const status = await getIngestionStatus(doc.job_id);
            setUploadedDocuments((prevDocs) =>
              prevDocs.map((prevDoc) =>
                prevDoc.job_id === doc.job_id ? { ...prevDoc, ingestion_status: status.status } : prevDoc
              )
            );
          } catch (error) {
            console.error('Status check error:', error);
          }
        })
      );
    }, 3000);

    return () => clearInterval(interval);
  }, [uploadedDocuments]);

  useEffect(() => {
    let mounted = true;
    const pollHealth = async () => {
      try {
        const data = await fetchProviderHealth();
        if (!mounted) return;
        setProviderHealth(data.providers || {});
        setHealthLoadedAt(new Date().toLocaleTimeString());
      } catch (error) {
        console.warn('Provider health unavailable:', error);
      }
    };
    void pollHealth();
    const interval = setInterval(() => {
      void pollHealth();
    }, 30000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  const overallProgressPercent = folderProgress.totalBytes
    ? Math.round((folderProgress.uploadedBytes / folderProgress.totalBytes) * 100)
    : 0;
  const currentFileProgressPercent =
    folderProgress.currentFileTotalBytes && folderProgress.currentFileBytes !== undefined
      ? Math.round((folderProgress.currentFileBytes / folderProgress.currentFileTotalBytes) * 100)
      : 0;
  const llmProvidersOnline = Object.entries(providerHealth).filter(([, value]) => value.status === 'ok');

  return (
    <section className="panel-shell upload-page">
      <header>
        <h2>Upload Evidence</h2>
        <p className="panel-subtitle">Upload files or folders and launch full ingestion + workflow automation in one pass.</p>
      </header>

      {message && (
        <p className={`status-banner ${message.type === 'success' ? 'status-banner--success' : 'status-banner--error'}`}>
          {message.text}
        </p>
      )}

      <div className="upload-grid">
        <article className="upload-zone">
          <div className="status-card">
            <p>Quick Start</p>
            <ul>
              <li>1. Set your case ID (or keep <strong>default</strong>).</li>
              <li>2. Use <strong>Upload Folder</strong> for full-case intake (recommended), or <strong>Single File Intake</strong> for one doc.</li>
              <li>3. Once ingestion succeeds, graph automation (seed nodes/edges + Cypher + clustering) runs, then workflow auto-starts.</li>
            </ul>
          </div>
          <div className="status-card">
            <p>LLM Presence</p>
            <ul>
              <li>
                Providers online: {llmProvidersOnline.length}/{Object.keys(providerHealth).length || 0}
              </li>
              {llmProvidersOnline.slice(0, 4).map(([providerId, details]) => (
                <li key={providerId}>
                  {providerId}: {details.latency_ms !== null ? `${details.latency_ms}ms` : 'healthy'}
                </li>
              ))}
              <li>Last health check: {healthLoadedAt ?? 'pending'}</li>
            </ul>
          </div>
          <div className="field-group">
            <label htmlFor="caseId">Case ID</label>
            <input
              type="text"
              id="caseId"
              className="input-cinematic"
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
            />
            {folderSession && <small>Folder session case ID: {folderSession.case_id}</small>}
          </div>
          <DocumentUploadZone
            caseId={caseId}
            onUploadSuccess={handleUploadSuccess}
            onUploadError={handleUploadError}
            onFolderDetected={handleFolderStart}
          />
          <section className="upload-zone" aria-label="Automation profile">
            <header className="upload-folder__header">
              <h3>Automation Profile</h3>
              <p>Optional advanced controls for graph bootstrapping and swarm orchestration mode.</p>
            </header>
            <div className="upload-grid" style={{ gap: '0.9rem' }}>
              <div className="field-group">
                <label htmlFor="commProtocol">Communication Protocol</label>
                <select
                  id="commProtocol"
                  className="input-cinematic"
                  value={communicationProtocol}
                  onChange={(event) => setCommunicationProtocol(event.target.value as 'handoff' | 'broadcast' | 'consensus')}
                >
                  <option value="handoff">Handoff</option>
                  <option value="broadcast">Broadcast</option>
                  <option value="consensus">Consensus</option>
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="orchProtocol">Orchestration Protocol</label>
                <select
                  id="orchProtocol"
                  className="input-cinematic"
                  value={orchestrationProtocol}
                  onChange={(event) => setOrchestrationProtocol(event.target.value as 'hierarchical' | 'mesh' | 'pipeline')}
                >
                  <option value="hierarchical">Hierarchical</option>
                  <option value="mesh">Mesh</option>
                  <option value="pipeline">Pipeline</option>
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="clusterMode">Clustering Mode</label>
                <select
                  id="clusterMode"
                  className="input-cinematic"
                  value={clusteringMode}
                  onChange={(event) => setClusteringMode(event.target.value as 'community' | 'density' | 'hybrid')}
                >
                  <option value="community">Community</option>
                  <option value="density">Density</option>
                  <option value="hybrid">Hybrid</option>
                </select>
              </div>
            </div>
            <div className="field-group">
              <label htmlFor="seedNodesJson">Seed Nodes (JSON array)</label>
              <textarea
                id="seedNodesJson"
                className="input-cinematic"
                rows={6}
                value={seedNodesJson}
                onChange={(event) => setSeedNodesJson(event.target.value)}
              />
            </div>
            <div className="field-group">
              <label htmlFor="seedEdgesJson">Seed Edges (JSON array)</label>
              <textarea
                id="seedEdgesJson"
                className="input-cinematic"
                rows={6}
                value={seedEdgesJson}
                onChange={(event) => setSeedEdgesJson(event.target.value)}
              />
            </div>
          </section>
        </article>

        <aside className="upload-folder">
          <FolderUploadZone onFolderStart={handleFolderStart} />
          {folderProgress.status !== 'idle' && (
            <div className="status-card">
              <p>Folder Upload Status</p>
              <ul>
                <li>Overall progress: {overallProgressPercent}%</li>
                <li>
                  Files uploaded: {folderProgress.uploadedFiles}/{folderProgress.totalFiles}
                </li>
                {folderProgress.totalBytes > 0 && (
                  <li>
                    Bytes transferred: {folderProgress.uploadedBytes.toLocaleString()}/{folderProgress.totalBytes.toLocaleString()}
                  </li>
                )}
                {folderProgress.currentFile && <li>Current file: {folderProgress.currentFile}</li>}
                {folderProgress.currentFile && folderProgress.currentFileTotalBytes && (
                  <li>Current file progress: {currentFileProgressPercent}%</li>
                )}
                {folderProgress.status === 'complete' && <li>Upload complete. Ingestion started.</li>}
                {folderProgress.status === 'error' && <li>Upload encountered an error.</li>}
                {graphAutomationState === 'running' && <li>Running graph automation (Cypher + clustering)...</li>}
                {graphAutomationState === 'done' && graphAutomationSummary && <li>{graphAutomationSummary}</li>}
                {graphAutomationState === 'error' && <li>Graph automation failed. Continue from Graph Explorer automation panel.</li>}
                {autoWorkflowState === 'starting' && <li>Ingestion complete. Launching downstream workflow...</li>}
                {autoWorkflowState === 'started' && autoWorkflowRunId && <li>Workflow auto-run started: {autoWorkflowRunId}</li>}
                {autoWorkflowState === 'error' && <li>Workflow auto-run failed. Continue from Workflow Flight Deck.</li>}
              </ul>
              <div className="upload-progress-bars">
                <div className="upload-progress-row">
                  <span>Overall</span>
                  <div className="upload-progress-track">
                    <div className="upload-progress-fill" style={{ width: `${overallProgressPercent}%` }} />
                  </div>
                </div>
                {folderProgress.currentFile && (
                  <div className="upload-progress-row">
                    <span>Current file</span>
                    <div className="upload-progress-track">
                      <div className="upload-progress-fill" style={{ width: `${currentFileProgressPercent}%` }} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      <div className="upload-zone">
        <IngestionPipelinePanel
          jobId={activeJobId}
          jobStatus={activeJobStatus}
          onJobStarted={(jobId) => setActiveJobId(jobId)}
        />
      </div>

      <section className="upload-zone">
        <header className="upload-folder__header">
          <h3>Uploaded Documents</h3>
          <p>Live ledger of ingested files and pipeline outcomes.</p>
        </header>
        {uploadedDocuments.length === 0 ? (
          <p>No documents uploaded yet.</p>
        ) : (
          <div className="data-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">File Name</th>
                  <th scope="col">Type</th>
                  <th scope="col">Status</th>
                  <th scope="col">Categories</th>
                  <th scope="col">Doc ID</th>
                  <th scope="col">Job ID</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {uploadedDocuments.map((doc) => (
                  <tr key={doc.doc_id}>
                    <td>{doc.file_name}</td>
                    <td>{doc.doc_type.replace('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())}</td>
                    <td>{doc.ingestion_status}</td>
                    <td>{doc.pipeline_result.join(', ') || '—'}</td>
                    <td>{doc.doc_id}</td>
                    <td>{doc.job_id}</td>
                    <td>
                      <div className="button-cluster">
                        <Link className="btn-cinematic btn-cinematic--small" to={`/forensics/${caseId}/${doc.doc_type}/${doc.doc_id}`}>
                          Forensics
                        </Link>
                        <Link className="btn-cinematic btn-cinematic--small" to="/graph">
                          Graph
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
};

export default UploadEvidencePage;
