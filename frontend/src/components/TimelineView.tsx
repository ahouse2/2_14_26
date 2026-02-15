import { useEffect, useMemo, useState } from 'react';
import { EvidenceModal } from '@/components/EvidenceModal';
import { useQueryContext } from '@/context/QueryContext';
import {
  Citation,
  EntityHighlight,
  OutcomeProbability,
  RelationTag,
  TimelineEvent,
  TimelineExportFormat,
  StoryboardScene,
} from '@/types';
import { exportStoryboardWeb, exportTimeline, fetchStoryboard } from '@/utils/apiClient';

export function TimelineView(): JSX.Element {
  const {
    timelineEvents,
    timelineMeta,
    timelineLoading,
    loadMoreTimeline,
    timelineEntityFilter,
    setTimelineEntityFilter,
    timelineTopicFilter,
    setTimelineTopicFilter,
    timelineSourceFilter,
    setTimelineSourceFilter,
    timelineRiskBand,
    setTimelineRiskBand,
    timelineDeadline,
    setTimelineDeadline,
    citations,
    setActiveCitation,
  } = useQueryContext();
  const [activeIndex, setActiveIndex] = useState(0);
  const [expandedEvent, setExpandedEvent] = useState<TimelineEvent | null>(null);
  const [storyboardMode, setStoryboardMode] = useState(false);
  const [storyboard, setStoryboard] = useState<StoryboardScene[]>([]);
  const [storyboardLoading, setStoryboardLoading] = useState(false);
  const [storyboardError, setStoryboardError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<TimelineExportFormat | null>(null);
  const [storyboardExporting, setStoryboardExporting] = useState(false);
  const [deadlineWindow, setDeadlineWindow] = useState<'all' | '7d' | '30d'>('all');
  const [citationsOnly, setCitationsOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const visibleEvents = useMemo(() => {
    const now = Date.now();
    const horizonDays = deadlineWindow === '7d' ? 7 : deadlineWindow === '30d' ? 30 : null;
    const horizon = horizonDays ? now + horizonDays * 24 * 60 * 60 * 1000 : null;
    const filtered = timelineEvents.filter((event) => {
      if (citationsOnly && event.citations.length === 0) return false;
      if (!horizon) return true;
      if (!event.motion_deadline) return false;
      const deadlineTs = new Date(event.motion_deadline).getTime();
      return Number.isFinite(deadlineTs) && deadlineTs <= horizon && deadlineTs >= now;
    });
    filtered.sort((left, right) => {
      const leftTs = new Date(left.ts).getTime();
      const rightTs = new Date(right.ts).getTime();
      return sortOrder === 'asc' ? leftTs - rightTs : rightTs - leftTs;
    });
    return filtered;
  }, [citationsOnly, deadlineWindow, sortOrder, timelineEvents]);

  const grouped = useMemo(() => groupByDay(visibleEvents), [visibleEvents]);
  const visibleIndex = useMemo(() => {
    return new Map(visibleEvents.map((event, index) => [event.id, index]));
  }, [visibleEvents]);
  const highRiskCount = useMemo(
    () => visibleEvents.filter((event) => event.risk_band === 'high').length,
    [visibleEvents]
  );
  const deadlineCount = useMemo(
    () => visibleEvents.filter((event) => Boolean(event.motion_deadline)).length,
    [visibleEvents]
  );
  const citationCount = useMemo(
    () => visibleEvents.reduce((total, event) => total + event.citations.length, 0),
    [visibleEvents]
  );
  const recommendedActionsCount = useMemo(
    () => visibleEvents.filter((event) => (event.recommended_actions?.length ?? 0) > 0).length,
    [visibleEvents]
  );

  useEffect((): (() => void) => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'n') {
        event.preventDefault();
        setActiveIndex((index) => Math.min(index + 1, visibleEvents.length - 1));
      }
      if (event.key === 'p') {
        event.preventDefault();
        setActiveIndex((index) => Math.max(index - 1, 0));
      }
    };
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
    };
  }, [visibleEvents.length]);

  useEffect((): void => {
    if (activeIndex >= visibleEvents.length) {
      setActiveIndex(Math.max(visibleEvents.length - 1, 0));
    }
  }, [visibleEvents, activeIndex]);

  useEffect(() => {
    const handler = (event: Event): void => {
      const detail = (event as CustomEvent<string>).detail;
      if (!detail) return;
      const index = visibleEvents.findIndex((item) => item.id === detail);
      if (index >= 0) {
        setActiveIndex(index);
        requestAnimationFrame(() => {
          const target = document.querySelector<HTMLElement>(`[data-timeline-id="${detail}"]`);
          target?.focus({ preventScroll: false });
        });
      }
    };
    window.addEventListener('focus-timeline-event', handler as EventListener);
    return () => {
      window.removeEventListener('focus-timeline-event', handler as EventListener);
    };
  }, [visibleEvents]);

  useEffect(() => {
    if (!storyboardMode) return;
    let active = true;
    setStoryboardLoading(true);
    setStoryboardError(null);
    fetchStoryboard({ entity: timelineEntityFilter, risk_band: timelineRiskBand, limit: 50 })
      .then((response) => {
        if (!active) return;
        setStoryboard(response.scenes);
      })
      .catch((err: Error) => {
        if (!active) return;
        setStoryboardError(err.message);
      })
      .finally(() => {
        if (!active) return;
        setStoryboardLoading(false);
      });
    return () => {
      active = false;
    };
  }, [storyboardMode, timelineEntityFilter, timelineRiskBand]);

  const handleExport = async (format: TimelineExportFormat): Promise<void> => {
    try {
      setExporting(format);
      const response = await exportTimeline({
        format,
        entity: timelineEntityFilter,
        risk_band: timelineRiskBand,
        motion_due_before: timelineDeadline ?? null,
        storyboard: storyboardMode,
      });
      const url = response.download_url.startsWith('http')
        ? response.download_url
        : `${window.location.origin}${response.download_url}`;
      window.open(url, '_blank');
    } catch (err: any) {
      setStoryboardError(err.message ?? 'Export failed');
    } finally {
      setExporting(null);
    }
  };

  const handleCitationLink = (docId: string): void => {
    const match = citations.find((citation) => citation.docId === docId);
    if (match) {
      setActiveCitation(match);
    } else {
      const fallback: Citation = {
        docId,
        span: 'Details not yet available for this document. Check the source repository.',
      };
      setActiveCitation(fallback);
    }
  };

  const handleStoryboardWebExport = async (): Promise<void> => {
    try {
      setStoryboardExporting(true);
      const response = await exportStoryboardWeb({
        entity: timelineEntityFilter,
        risk_band: timelineRiskBand,
        limit: 50,
      });
      const url = response.download_url.startsWith('http')
        ? response.download_url
        : `${window.location.origin}${response.download_url}`;
      window.open(url, '_blank');
    } catch (err: any) {
      setStoryboardError(err.message ?? 'Storyboard web export failed');
    } finally {
      setStoryboardExporting(false);
    }
  };

  return (
    <div className="timeline-view">
      <header>
        <h2>Timeline</h2>
        <p className="panel-subtitle">Graph-enriched events aligned with evidence citations.</p>
        <div className="timeline-actions">
          <button type="button" onClick={() => setStoryboardMode((value) => !value)}>
            {storyboardMode ? 'Hide Storyboard' : 'Story Mode'}
          </button>
          {storyboardMode && (
            <button type="button" onClick={() => void handleStoryboardWebExport()} disabled={storyboardExporting}>
              {storyboardExporting ? 'Exporting Storyboard…' : 'Export Storyboard Web'}
            </button>
          )}
          <button type="button" onClick={() => void handleExport('md')} disabled={!!exporting}>
            Export MD
          </button>
          <button type="button" onClick={() => void handleExport('html')} disabled={!!exporting}>
            Export HTML
          </button>
          <button type="button" onClick={() => void handleExport('pdf')} disabled={!!exporting}>
            Export PDF
          </button>
          <button type="button" onClick={() => void handleExport('xlsx')} disabled={!!exporting}>
            Export XLSX
          </button>
        </div>
        <label htmlFor="timeline-entity" className="sr-only">
          Filter by entity
        </label>
        <input
          id="timeline-entity"
          type="search"
          placeholder="Filter by entity or label"
          value={timelineEntityFilter ?? ''}
          onChange={(event) => setTimelineEntityFilter(event.target.value || null)}
        />
        <div className="timeline-filters" role="group" aria-label="Advanced timeline filters">
          <label htmlFor="timeline-topic" className="sr-only">
            Filter by topic
          </label>
          <input
            id="timeline-topic"
            type="search"
            placeholder="Topic filter (e.g., sanctions)"
            value={timelineTopicFilter ?? ''}
            onChange={(event) => setTimelineTopicFilter(event.target.value || null)}
          />
          <label htmlFor="timeline-source" className="sr-only">
            Filter by source
          </label>
          <input
            id="timeline-source"
            type="search"
            placeholder="Source filter (citation/doc id)"
            value={timelineSourceFilter ?? ''}
            onChange={(event) => setTimelineSourceFilter(event.target.value || null)}
          />
          <label htmlFor="timeline-risk" className="sr-only">
            Filter by risk band
          </label>
          <select
            id="timeline-risk"
            value={timelineRiskBand ?? ''}
            onChange={(event) =>
              setTimelineRiskBand(event.target.value ? (event.target.value as 'low' | 'medium' | 'high') : null)
            }
          >
            <option value="">All risk levels</option>
            <option value="high">High risk</option>
            <option value="medium">Medium risk</option>
            <option value="low">Low risk</option>
          </select>
          <label htmlFor="timeline-deadline" className="sr-only">
            Filter by motion deadline
          </label>
          <input
            id="timeline-deadline"
            type="date"
            value={timelineDeadline?.slice(0, 10) ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              setTimelineDeadline(value ? `${value}T23:59:59` : null);
            }}
          />
          {timelineDeadline && (
            <button
              type="button"
              className="timeline-filter-clear"
              onClick={() => setTimelineDeadline(null)}
            >
              Clear deadline
            </button>
          )}
        </div>
        <div className="timeline-quick-controls" role="group" aria-label="Timeline quick controls">
          <div className="timeline-chip-group">
            <span>Risk</span>
            <button
              type="button"
              className={!timelineRiskBand ? 'active' : ''}
              onClick={() => setTimelineRiskBand(null)}
            >
              All
            </button>
            <button
              type="button"
              className={timelineRiskBand === 'high' ? 'active' : ''}
              onClick={() => setTimelineRiskBand('high')}
            >
              High
            </button>
            <button
              type="button"
              className={timelineRiskBand === 'medium' ? 'active' : ''}
              onClick={() => setTimelineRiskBand('medium')}
            >
              Medium
            </button>
            <button
              type="button"
              className={timelineRiskBand === 'low' ? 'active' : ''}
              onClick={() => setTimelineRiskBand('low')}
            >
              Low
            </button>
          </div>
          <div className="timeline-chip-group">
            <span>Deadline Horizon</span>
            {(['all', '7d', '30d'] as const).map((windowValue) => (
              <button
                key={windowValue}
                type="button"
                className={deadlineWindow === windowValue ? 'active' : ''}
                onClick={() => setDeadlineWindow(windowValue)}
              >
                {windowValue === 'all' ? 'Any' : windowValue}
              </button>
            ))}
          </div>
          <div className="timeline-chip-group">
            <span>Sort</span>
            <button
              type="button"
              className={sortOrder === 'asc' ? 'active' : ''}
              onClick={() => setSortOrder('asc')}
            >
              Oldest
            </button>
            <button
              type="button"
              className={sortOrder === 'desc' ? 'active' : ''}
              onClick={() => setSortOrder('desc')}
            >
              Newest
            </button>
            <button
              type="button"
              className={citationsOnly ? 'active' : ''}
              onClick={() => setCitationsOnly((value) => !value)}
            >
              Citations Only
            </button>
          </div>
        </div>
      </header>
      <div className="timeline-summary" role="status" aria-live="polite">
        Rendering {visibleEvents.length} events {timelineMeta?.has_more ? 'with more available' : ''}
      </div>
      <div className="timeline-summary-grid">
        <article>
          <span>High Risk</span>
          <strong>{highRiskCount}</strong>
        </article>
        <article>
          <span>Upcoming Deadlines</span>
          <strong>{deadlineCount}</strong>
        </article>
        <article>
          <span>Citations in View</span>
          <strong>{citationCount}</strong>
        </article>
        <article>
          <span>Actionable Events</span>
          <strong>{recommendedActionsCount}</strong>
        </article>
      </div>
      <ol className="timeline-groups" aria-live="polite" id="timeline">
        {grouped.map(({ day, events }) => (
          <li key={day}>
            <h3>{day}</h3>
            <ul>
              {events.map((event) => (
                <TimelineCard
                  key={event.id}
                  event={event}
                  active={visibleIndex.get(event.id) === activeIndex}
                  onFocus={() => setActiveIndex(visibleIndex.get(event.id) ?? 0)}
                  onExpand={() => setExpandedEvent(event)}
                  onCitationLink={handleCitationLink}
                />
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {storyboardMode && (
        <section className="timeline-storyboard" aria-live="polite">
          <h3>Storyboard</h3>
          {storyboardLoading && <p>Generating storyboard…</p>}
          {storyboardError && <p className="error-text">{storyboardError}</p>}
          {!storyboardLoading && !storyboardError && storyboard.length === 0 && (
            <p>No storyboard scenes available.</p>
          )}
          <ul>
            {storyboard.map((scene) => (
              <li key={scene.id} className="storyboard-scene">
                <h4>{scene.title}</h4>
                <p>{scene.narrative}</p>
                {scene.visual_prompt && (
                  <p className="storyboard-visual">Visual idea: {scene.visual_prompt}</p>
                )}
                {scene.citations.length > 0 && (
                  <p className="storyboard-citations">Citations: {scene.citations.join(', ')}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="timeline-actions">
        <button type="button" onClick={() => void loadMoreTimeline()} disabled={!timelineMeta?.has_more || timelineLoading}>
          {timelineLoading ? 'Loading…' : timelineMeta?.has_more ? 'Load more events' : 'No more events'}
        </button>
      </div>
      {expandedEvent && (
        <EvidenceModal
          title={`Timeline event ${expandedEvent.title}`}
          onClose={() => setExpandedEvent(null)}
        >
          <article className="timeline-popout">
            <header>
              <time dateTime={expandedEvent.ts}>{new Date(expandedEvent.ts).toLocaleString()}</time>
              {typeof expandedEvent.confidence === 'number' && (
                <span className="confidence">Confidence {(expandedEvent.confidence * 100).toFixed(0)}%</span>
              )}
              {expandedEvent.risk_band && (
                <span className={`risk-chip risk-chip--${expandedEvent.risk_band}`}>
                  {expandedEvent.risk_band.toUpperCase()} risk
                </span>
              )}
            </header>
            <p>{expandedEvent.summary}</p>
            <ProbabilityOverview event={expandedEvent} />
            {expandedEvent.citations.length > 0 && (
              <section>
                <h4>Linked Citations</h4>
                <ul>
                  {expandedEvent.citations.map((docId) => (
                    <li key={`${expandedEvent.id}-${docId}`}>
                      <button type="button" onClick={() => handleCitationLink(docId)}>
                        {citations.find((citation) => citation.docId === docId)?.title ?? docId}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </article>
        </EvidenceModal>
      )}
    </div>
  );
}

function TimelineCard({
  event,
  active,
  onFocus,
  onExpand,
  onCitationLink,
}: {
  event: TimelineEvent;
  active: boolean;
  onFocus: () => void;
  onExpand: () => void;
  onCitationLink: (docId: string) => void;
}): JSX.Element {
  const deadlineLabel = useMemo(() => {
    if (!event.motion_deadline) return null;
    return new Date(event.motion_deadline).toLocaleDateString();
  }, [event.motion_deadline]);

  return (
    <li>
      <article
        tabIndex={0}
        onFocus={onFocus}
        className={`timeline-card${active ? ' active' : ''}`}
        data-timeline-id={event.id}
        aria-current={active ? 'true' : undefined}
      >
        <header>
          <time dateTime={event.ts}>{new Date(event.ts).toLocaleString()}</time>
          <h4>{event.title}</h4>
          {typeof event.confidence === 'number' && (
            <span className="confidence">Confidence {(event.confidence * 100).toFixed(0)}%</span>
          )}
          {event.risk_band && (
            <span className={`risk-chip risk-chip--${event.risk_band}`}>
              {event.risk_band.toUpperCase()} risk
            </span>
          )}
        </header>
        <p>{event.summary}</p>
        <ProbabilityOverview event={event} compact />
        {event.entity_highlights.length > 0 && (
          <section>
            <h5>Entities</h5>
            <ul className="entity-tags">
              {event.entity_highlights.map((entity: EntityHighlight) => (
                <li key={`${event.id}-${entity.id}`}>{entity.label}</li>
              ))}
            </ul>
          </section>
        )}
        {event.relation_tags.length > 0 && (
          <section>
            <h5>Relations</h5>
            <ul className="relation-tags">
              {event.relation_tags.map((relation: RelationTag, index: number) => (
                <li key={`${event.id}-rel-${index}`}>
                  {relation.label} <span className="relation-detail">{relation.type}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {deadlineLabel && (
          <section className="timeline-deadline">
            <h5>Motion deadline</h5>
            <p>{deadlineLabel}</p>
          </section>
        )}
        <footer>
          <div className="timeline-card__footer">
            <div className="timeline-card__citations" aria-label="Citations">
              {event.citations.map((docId) => (
                <button
                  key={`${event.id}-${docId}`}
                  type="button"
                  onClick={() => onCitationLink(docId)}
                >
                  {docId}
                </button>
              ))}
            </div>
            <button type="button" onClick={onExpand} className="timeline-card__expand">
              View Details
            </button>
          </div>
        </footer>
      </article>
    </li>
  );
}

function groupByDay(events: TimelineEvent[]): { day: string; events: TimelineEvent[] }[] {
  const groups = new Map<string, TimelineEvent[]>();
  events.forEach((event) => {
    const day = event.ts.slice(0, 10);
    const bucket = groups.get(day) ?? [];
    bucket.push(event);
    groups.set(day, bucket);
  });
  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, dayEvents]) => ({
      day: new Date(day).toLocaleDateString(),
      events: dayEvents.sort((left, right) => new Date(left.ts).getTime() - new Date(right.ts).getTime()),
    }));
}

function ProbabilityOverview({ event, compact }: { event: TimelineEvent; compact?: boolean }): JSX.Element | null {
  if (!event.outcome_probabilities?.length && !event.recommended_actions?.length && !event.risk_score)
    return null;

  const probabilities = event.outcome_probabilities ?? [];
  const actions = event.recommended_actions ?? [];

  return (
    <section className={`timeline-probability${compact ? ' timeline-probability--compact' : ''}`}>
      {probabilities.length > 0 && (
        <div className="timeline-probability__chart" aria-label="Outcome probability arcs">
          <ProbabilityArcs probabilities={probabilities} />
          <ul className="timeline-probability__legend">
            {probabilities.map((item) => (
              <li key={`${event.id}-${item.label}`}>
                <span className="legend-label">{item.label}</span>
                <span className="legend-value">{Math.round(item.probability * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {actions.length > 0 && (
        <div className="timeline-probability__actions">
          <h5>Recommended actions</h5>
          <ul>
            {actions.map((action, index) => (
              <li key={`${event.id}-action-${index}`}>{action}</li>
            ))}
          </ul>
        </div>
      )}
      {typeof event.risk_score === 'number' && (
        <p className="timeline-probability__score">Predicted risk score {(event.risk_score * 100).toFixed(0)}%</p>
      )}
    </section>
  );
}

function ProbabilityArcs({ probabilities }: { probabilities: OutcomeProbability[] }): JSX.Element {
  const radius = 32;
  const center = 40;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;
  const palette = ['#ff6b6b', '#4dabf7', '#ffd43b'];

  return (
    <svg viewBox="0 0 80 80" className="probability-arcs" role="presentation">
      <circle className="probability-arcs__background" cx={center} cy={center} r={radius} />
      {probabilities.map((item, index) => {
        const value = Math.max(0, Math.min(item.probability, 1));
        const length = value * circumference;
        const dasharray = `${length} ${circumference - length}`;
        const rotation = (cumulative / circumference) * 360;
        cumulative += length;
        return (
          <circle
            key={`${item.label}-${index}`}
            className="probability-arcs__segment"
            cx={center}
            cy={center}
            r={radius}
            strokeDasharray={dasharray}
            transform={`rotate(${rotation - 90} ${center} ${center})`}
            data-index={index}
            style={{ stroke: palette[index % palette.length] }}
          />
        );
      })}
    </svg>
  );
}
