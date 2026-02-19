import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import {
  createCustodyAttestation,
  CryptoTracingResult,
  CustodyAttestationPayload,
  CustodyProvider,
  ForensicsArtifactType,
  ForensicsHistoryPayload,
  ForensicsResponse,
  exportForensicsArtifact,
  getCustodyAttestations,
  getForensicArtifact,
  getCryptoTracing,
  getForensicAnalysis,
  getForensicsHistory,
} from '@/services/forensics_api';
import CryptoGraphViewer from '@/components/CryptoGraphViewer';

const ARTIFACT_LABELS: Record<ForensicsArtifactType, string> = {
  document: 'Document',
  image: 'Image',
  financial: 'Financial',
};

const CUSTODY_PROVIDERS: CustodyProvider[] = ['coinbase', 'coinbase_pro', 'kraken', 'binance', 'manual'];

const inferArtifactFromDocType = (docType?: string): ForensicsArtifactType => {
  const normalized = (docType ?? '').trim().toLowerCase();
  if (normalized.includes('image')) return 'image';
  if (normalized.includes('financial') || normalized.includes('ledger') || normalized.includes('csv')) return 'financial';
  return 'document';
};

const formatLabel = (input: string): string =>
  input
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (value) => value.toUpperCase());

const tryObject = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

const ForensicsReportPage: React.FC = () => {
  const { caseId, docType, docId } = useParams<'caseId' | 'docType' | 'docId'>();
  const [selectedArtifact, setSelectedArtifact] = useState<ForensicsArtifactType>(() => inferArtifactFromDocType(docType));
  const [forensicResults, setForensicResults] = useState<ForensicsResponse | null>(null);
  const [history, setHistory] = useState<ForensicsHistoryPayload | null>(null);
  const [custody, setCustody] = useState<CustodyAttestationPayload | null>(null);
  const [cryptoTracingResults, setCryptoTracingResults] = useState<CryptoTracingResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);
  const [attesting, setAttesting] = useState<boolean>(false);
  const [custodyForm, setCustodyForm] = useState({
    provider: 'coinbase' as CustodyProvider,
    accountRef: '',
    externalRef: '',
    notes: '',
  });

  useEffect(() => {
    setSelectedArtifact(inferArtifactFromDocType(docType));
  }, [docType]);

  useEffect(() => {
    const fetchResults = async () => {
      setLoading(true);
      setError(null);
      try {
        let forensicData: ForensicsResponse;
        try {
          forensicData = await getForensicAnalysis(caseId!, docType!, docId!, undefined, selectedArtifact);
        } catch (primaryError) {
          forensicData = await getForensicArtifact(selectedArtifact, docId!);
          console.warn('Fell back to direct forensics artifact endpoint:', primaryError);
        }
        setForensicResults(forensicData);
        const historyData = await getForensicsHistory(docId!, selectedArtifact, 20);
        setHistory(historyData);
        const custodyData = await getCustodyAttestations(docId!, 20);
        setCustody(custodyData);

        if (selectedArtifact === 'document') {
          try {
            const cryptoData = await getCryptoTracing(caseId!, docType!, docId!);
            setCryptoTracingResults(cryptoData);
          } catch (cryptoError) {
            console.warn('Crypto tracing unavailable for current document context:', cryptoError);
            setCryptoTracingResults(null);
          }
        } else {
          setCryptoTracingResults(null);
        }
      } catch (err) {
        console.error('Failed to fetch forensic data:', err);
        setError('Failed to load forensic report. Please try again.');
        setForensicResults(null);
        setCryptoTracingResults(null);
        setHistory(null);
        setCustody(null);
      } finally {
        setLoading(false);
      }
    };

    if (caseId && docType && docId) {
      fetchResults();
    }
  }, [caseId, docType, docId, selectedArtifact]);

  if (loading) {
    return <div className="forensics-report">Loading forensic report...</div>;
  }

  if (error) {
    return <div className="forensics-report">{error}</div>;
  }

  if (!forensicResults && !cryptoTracingResults) {
    return <div className="forensics-report">No forensic or crypto tracing results found for this document.</div>;
  }

  const hashes = forensicResults?.data?.hashes as { sha256?: string } | undefined;
  const analysis = tryObject(forensicResults?.data?.analysis);
  const authenticity = tryObject(forensicResults?.data?.authenticity);
  const metadata = forensicResults?.metadata ?? {};
  const metadataEntries = Object.entries(metadata);
  const stageCount = forensicResults?.stages.length ?? 0;
  const signalCount = forensicResults?.signals.length ?? 0;

  const handleExport = async () => {
    if (!docId) return;
    setExporting(true);
    try {
      const payload = await exportForensicsArtifact(docId, selectedArtifact);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${docId}-${selectedArtifact}-forensics.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      console.error('Failed to export forensics artifact:', exportError);
      setError('Failed to export current forensics artifact.');
    } finally {
      setExporting(false);
    }
  };

  const handleAttestCustody = async () => {
    if (!docId || !custodyForm.accountRef.trim() || !custodyForm.externalRef.trim()) {
      setError('Provider account reference and external reference are required.');
      return;
    }
    setAttesting(true);
    setError(null);
    try {
      await createCustodyAttestation(docId, {
        provider: custodyForm.provider,
        account_ref: custodyForm.accountRef.trim(),
        external_ref: custodyForm.externalRef.trim(),
        notes: custodyForm.notes.trim() || undefined,
      });
      setCustodyForm((prev) => ({ ...prev, notes: '' }));
      const next = await getCustodyAttestations(docId, 20);
      setCustody(next);
    } catch (attestError) {
      console.error('Failed to record custody attestation:', attestError);
      setError('Failed to record custody attestation.');
    } finally {
      setAttesting(false);
    }
  };

  return (
    <div className="forensics-report">
      <section className="forensics-report__header">
        <div>
          <p className="field-label">Forensics Module</p>
          <h1 className="panel-title">Forensics Report: {docId}</h1>
          <p className="panel-subtitle">Case `{caseId}` • Collection `{docType}`</p>
        </div>
        <div className="button-cluster">
          <Link className="btn-cinematic btn-cinematic--small" to="/graph">Graph Explorer</Link>
          <Link className="btn-cinematic btn-cinematic--small" to="/mock-trial">Mock Trial</Link>
          <Link className="btn-cinematic btn-cinematic--small" to="/trial-university">Trial University</Link>
        </div>
        <div className="forensics-report__artifact-switch" role="tablist" aria-label="Artifact type">
          {(Object.keys(ARTIFACT_LABELS) as ForensicsArtifactType[]).map((artifact) => (
            <button
              key={artifact}
              type="button"
              className={artifact === selectedArtifact ? 'forensics-action forensics-pill is-active' : 'forensics-action forensics-pill'}
              onClick={() => setSelectedArtifact(artifact)}
            >
              {ARTIFACT_LABELS[artifact]}
            </button>
          ))}
          <button
            type="button"
            className="forensics-action forensics-pill"
            onClick={() => void handleExport()}
            disabled={exporting}
          >
            {exporting ? 'Exporting...' : 'Export JSON'}
          </button>
        </div>
      </section>

      {forensicResults && (
        <Card className="forensics-report__card">
          <CardHeader>
            <CardTitle>Forensic Analysis</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="forensics-report__summary">{forensicResults.summary}</p>
            <div className="forensics-report__meta-row">
              <span className="status-pill neutral">Artifact: {selectedArtifact}</span>
              <span className="status-pill neutral">Schema: {forensicResults.schema_version}</span>
              <span className={forensicResults.fallback_applied ? 'status-pill warning' : 'status-pill success'}>
                Fallback: {forensicResults.fallback_applied ? 'Applied' : 'None'}
              </span>
              <span className="status-pill neutral">Stages: {stageCount}</span>
              <span className="status-pill neutral">Signals: {signalCount}</span>
            </div>

            {hashes?.sha256 && (
              <>
                <Separator className="my-4" />
                <h3 className="field-label">Hashes</h3>
                <p><strong>SHA-256:</strong> {hashes.sha256}</p>
              </>
            )}

            {metadataEntries.length > 0 && (
              <>
                <Separator className="my-4" />
                <h3 className="field-label">Metadata</h3>
                <div className="forensics-report__metadata">
                  {metadataEntries.slice(0, 24).map(([key, value]) => (
                    <div key={key} className="forensics-report__metadata-row">
                      <span>{formatLabel(key)}</span>
                      <span>{String(value)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {analysis && (
              <>
                <Separator className="my-4" />
                <h3 className="field-label">Analysis Highlights</h3>
                <pre className="forensics-report__code">
                  {JSON.stringify(analysis, null, 2)}
                </pre>
              </>
            )}

            {authenticity && (
              <>
                <Separator className="my-4" />
                <h3 className="field-label">Authenticity</h3>
                <pre className="forensics-report__code">
                  {JSON.stringify(authenticity, null, 2)}
                </pre>
              </>
            )}

            {forensicResults.stages.length > 0 && (
              <>
                <Separator className="my-4" />
                <h3 className="field-label">Pipeline Stages</h3>
                <div className="forensics-report__stages">
                  {forensicResults.stages.map((stage) => (
                    <div key={`${stage.name}-${stage.started_at}`} className="forensics-report__stage">
                      <div>
                        <strong>{formatLabel(stage.name)}</strong>
                        <p>{new Date(stage.completed_at).toLocaleString()}</p>
                      </div>
                      <span className={stage.status === 'succeeded' ? 'status-pill success' : 'status-pill warning'}>
                        {stage.status}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {forensicResults.signals.length > 0 && (
              <>
                <Separator className="my-4" />
                <h3 className="field-label">Signals</h3>
                <div className="forensics-report__signals">
                  {forensicResults.signals.map((signal, index) => (
                    <div key={`${signal.type}-${index}`} className="forensics-report__signal">
                      <span className={`status-pill ${signal.level === 'error' || signal.level === 'critical' ? 'danger' : signal.level === 'warning' ? 'warning' : signal.level === 'info' ? 'success' : 'neutral'}`}>
                        {signal.level}
                      </span>
                      <div>
                        <strong>{signal.type}</strong>
                        <p>{signal.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {history && (
        <Card className="forensics-report__card">
          <CardHeader>
            <CardTitle>Report History</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="forensics-report__summary">
              {history.count} ledger event(s) captured for `{history.file_id}`.
            </p>
            {history.entries.length === 0 ? (
              <p className="panel-subtitle">No persisted entries yet for this artifact.</p>
            ) : (
              <div className="forensics-report__signals">
                {history.entries.map((entry) => (
                  <div key={`${entry.index}-${entry.timestamp}`} className="forensics-report__signal">
                    <span className="status-pill neutral">{entry.artifact}</span>
                    <div>
                      <strong>{entry.action}</strong>
                      <p>{new Date(entry.timestamp).toLocaleString()}</p>
                      {entry.checksum_sha256 && <p>{entry.checksum_sha256}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="forensics-report__card">
        <CardHeader>
          <CardTitle>Custody Attestations</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="forensics-report__custody-form">
            <select
              value={custodyForm.provider}
              onChange={(event) =>
                setCustodyForm((prev) => ({ ...prev, provider: event.target.value as CustodyProvider }))
              }
              className="forensics-input"
            >
              {CUSTODY_PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {formatLabel(provider)}
                </option>
              ))}
            </select>
            <input
              className="forensics-input"
              placeholder="Account reference"
              value={custodyForm.accountRef}
              onChange={(event) => setCustodyForm((prev) => ({ ...prev, accountRef: event.target.value }))}
            />
            <input
              className="forensics-input"
              placeholder="External ref (txn / statement / hash)"
              value={custodyForm.externalRef}
              onChange={(event) => setCustodyForm((prev) => ({ ...prev, externalRef: event.target.value }))}
            />
            <input
              className="forensics-input"
              placeholder="Optional notes"
              value={custodyForm.notes}
              onChange={(event) => setCustodyForm((prev) => ({ ...prev, notes: event.target.value }))}
            />
            <button
              type="button"
              className="forensics-action"
              onClick={() => void handleAttestCustody()}
              disabled={attesting}
            >
              {attesting ? 'Saving...' : 'Record Attestation'}
            </button>
          </div>
          {custody && custody.entries.length > 0 ? (
            <div className="forensics-report__signals">
              {custody.entries.map((entry) => (
                <div key={`${entry.index}-${entry.timestamp}`} className="forensics-report__signal">
                  <span className="status-pill neutral">{entry.provider}</span>
                  <div>
                    <strong>{entry.account_ref}</strong>
                    <p>{entry.external_ref}</p>
                    {entry.notes ? <p>{entry.notes}</p> : null}
                    <p>{new Date(entry.timestamp).toLocaleString()}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="panel-subtitle">No custody attestations recorded yet.</p>
          )}
        </CardContent>
      </Card>

      {cryptoTracingResults && (
        <Card className="forensics-report__card">
          <CardHeader>
            <CardTitle>Cryptocurrency Tracing</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="forensics-report__summary">{cryptoTracingResults.details}</p>

            {cryptoTracingResults.wallets_found.length > 0 && (
              <div className="forensics-report__section">
                <h3 className="field-label">Wallets Found</h3>
                <ul>
                  {cryptoTracingResults.wallets_found.map((wallet, index) => (
                    <li key={index} className="mb-1">
                      <strong>Address:</strong> {wallet.address} ({wallet.blockchain}, {wallet.currency}) - {wallet.is_valid ? 'Valid' : 'Unverified'}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {cryptoTracingResults.clusters.length > 0 && (
              <div className="forensics-report__section">
                <h3 className="field-label">Clusters</h3>
                {cryptoTracingResults.clusters.map((cluster) => (
                  <div key={cluster.cluster_id} className="mb-3 text-sm">
                    <div className="font-semibold">{cluster.cluster_id}</div>
                    <div>Members: {cluster.addresses.length}</div>
                    <div>Provenance: {cluster.provenance.map((prov) => prov.method).join(', ')}</div>
                  </div>
                ))}
              </div>
            )}

            {cryptoTracingResults.transactions_traced.length > 0 && (
              <div className="forensics-report__section">
                <h3 className="field-label">Transactions Traced</h3>
                <ul>
                  {cryptoTracingResults.transactions_traced.map((tx, index) => (
                    <li key={index} className="mb-1 text-sm">
                      <strong>Tx ID:</strong> {tx.tx_id} <br />
                      <strong>From:</strong> {tx.sender} <br />
                      <strong>To:</strong> {tx.receiver} <br />
                      <strong>Amount:</strong> {tx.amount} {tx.currency} ({tx.blockchain}) <br />
                      <strong>Timestamp:</strong> {new Date(tx.timestamp).toLocaleString()}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {cryptoTracingResults.bridge_matches.length > 0 && (
              <div className="forensics-report__section">
                <h3 className="field-label">Bridge Matches</h3>
                <pre className="forensics-report__code">
                  {JSON.stringify(cryptoTracingResults.bridge_matches, null, 2)}
                </pre>
              </div>
            )}

            {cryptoTracingResults.visual_graph_mermaid && (
              <div className="forensics-report__section">
                <h3 className="field-label">Transaction Graph</h3>
                <CryptoGraphViewer mermaidDefinition={cryptoTracingResults.visual_graph_mermaid} />
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default ForensicsReportPage;
