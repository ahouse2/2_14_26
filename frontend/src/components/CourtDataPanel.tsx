import { useEffect, useMemo, useState } from 'react';
import { useSharedCaseId } from '@/hooks/useSharedCaseId';
import { fetchCourtProviderStatus, fetchCourtSyncStatus } from '@/services/courts_api';
import { CourtProviderStatusEntry, CourtSyncStatusPayload, TimelineEvent } from '@/types';
import { fetchTimeline } from '@/utils/apiClient';

export default function CourtDataPanel(): JSX.Element {
  const { caseId, setCaseId } = useSharedCaseId();
  const [jurisdiction, setJurisdiction] = useState('CA');
  const [providers, setProviders] = useState<CourtProviderStatusEntry[]>([]);
  const [syncStatus, setSyncStatus] = useState<CourtSyncStatusPayload | null>(null);
  const [deadlines, setDeadlines] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalFilings = useMemo(
    () => (syncStatus?.cases ?? []).reduce((sum, item) => sum + item.documents_found, 0),
    [syncStatus]
  );

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const [providerPayload, syncPayload, timelinePayload] = await Promise.all([
        fetchCourtProviderStatus(),
        fetchCourtSyncStatus(caseId, jurisdiction.trim() || undefined),
        fetchTimeline({
          limit: 16,
          motion_due_after: new Date().toISOString(),
        }),
      ]);
      const dueSoon = (timelinePayload.events ?? [])
        .filter((event) => Boolean(event.motion_deadline))
        .sort((left, right) => {
          const leftTs = new Date(left.motion_deadline as string).getTime();
          const rightTs = new Date(right.motion_deadline as string).getTime();
          return leftTs - rightTs;
        })
        .slice(0, 6);
      setProviders(providerPayload.providers ?? []);
      setSyncStatus(syncPayload);
      setDeadlines(dueSoon);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to load court operational status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, [caseId]);

  return (
    <div className="panel-shell ds-card-cinematic court-data-panel">
      <header className="court-data-panel__header">
        <div>
          <h2>Court Data Hub</h2>
          <p>Live sync status for providers, filings, and near-term motion deadlines.</p>
        </div>
        <div className="court-data-panel__controls">
          <input
            className="centcom-input"
            value={caseId}
            onChange={(event) => setCaseId(event.target.value)}
            placeholder="Case ID"
            aria-label="Case ID"
          />
          <input
            className="centcom-input"
            value={jurisdiction}
            onChange={(event) => setJurisdiction(event.target.value)}
            placeholder="Jurisdiction"
            aria-label="Jurisdiction"
          />
          <button type="button" className="centcom-btn" onClick={() => void refresh()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {error && <p className="centcom-error">{error}</p>}

      <section className="centcom-court-grid">
        <article className="centcom-court-card">
          <h3>Provider Readiness</h3>
          <ul className="centcom-court-list">
            {providers.map((provider) => (
              <li key={provider.provider_id}>
                <div>
                  <strong>{provider.provider_id.toUpperCase()}</strong>
                  <span>{provider.ready ? 'Ready for retrieval.' : provider.reason ?? 'Needs setup'}</span>
                </div>
                <em>{provider.ready ? 'ONLINE' : 'SETUP'}</em>
              </li>
            ))}
            {providers.length === 0 && <li>No provider status data returned.</li>}
          </ul>
        </article>

        <article className="centcom-court-card">
          <h3>Sync Overview</h3>
          <div className="centcom-court-highlight">
            <span>Current Sync State</span>
            <strong>{syncStatus?.status?.toUpperCase() ?? 'UNKNOWN'}</strong>
            <p>
              Filings indexed: {totalFilings} • Payment queue pending:{' '}
              {syncStatus?.payment_queue?.pending ?? 0}
            </p>
          </div>
          <ul className="centcom-court-list">
            {(syncStatus?.cases ?? []).map((entry) => (
              <li key={`${entry.provider}-${entry.case_id}`}>
                <div>
                  <strong>{entry.provider.toUpperCase()}</strong>
                  <span>{entry.documents_found} filings</span>
                </div>
                <em>{entry.latest_filed_at ?? 'No filing date'}</em>
              </li>
            ))}
            {!syncStatus?.cases?.length && <li>No sync cases reported yet.</li>}
          </ul>
        </article>

        <article className="centcom-court-card">
          <h3>Deadlines Feed</h3>
          <ul className="centcom-court-list">
            {deadlines.map((event) => (
              <li key={event.id}>
                <div>
                  <strong>{event.title}</strong>
                  <span>{event.summary}</span>
                </div>
                <em>{new Date(event.motion_deadline as string).toLocaleDateString()}</em>
              </li>
            ))}
            {deadlines.length === 0 && <li>No upcoming motion deadlines detected.</li>}
          </ul>
        </article>
      </section>
    </div>
  );
}
