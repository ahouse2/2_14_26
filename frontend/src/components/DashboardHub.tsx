import { motion } from 'framer-motion';

const artifacts = [
  { label: 'Exhibits', icon: 'fa-solid fa-folder-open' },
  { label: 'Precedents', icon: 'fa-solid fa-gavel' },
  { label: 'Billing', icon: 'fa-solid fa-wallet' },
  { label: 'Drafts', icon: 'fa-solid fa-file-signature' },
];

export default function DashboardHub() {
  return (
    <motion.section
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: 'easeOut' }}
      className="apex-dashboard"
    >
      <section className="apex-identity-row">
        <div>
          <p className="apex-section-eyebrow">Verified Identity</p>
          <h2>SYSTEM ONLINE</h2>
        </div>
        <div className="apex-login-pill">
          <div>
            <p>STATUS</p>
            <strong>SESSION ACTIVE</strong>
          </div>
          <span className="apex-avatar-box">
            <i className="fa-solid fa-shield-halved" />
          </span>
        </div>
      </section>

      <section className="apex-workspace-bar">
        <div className="apex-workspace-label">
          <p>ACTIVE WORKSPACE</p>
          <strong>LEGAL_CENTRAL_STRAT_01</strong>
        </div>
        <div className="apex-workspace-tabs">
          <button type="button">OVERVIEW</button>
          <button type="button" className="is-active">
            ANALYTICS
          </button>
          <button type="button">DISCOVERY</button>
          <button type="button">DOCUMENTS</button>
        </div>
      </section>

      <section className="apex-main-grid">
        <div className="apex-stack">
          <article className="apex-card">
            <header className="apex-card-header">
              <h3>MATTER RELEVANCE INDEX</h3>
              <span>CALCULATED: 12MS AGO</span>
            </header>
            <div className="apex-score-body">
              <div className="apex-score-value">
                <strong>92</strong>
                <p>CRITICAL THRESHOLD SURPASSED</p>
              </div>
              <div className="apex-score-metrics">
                <div className="apex-slider-track">
                  <span className="apex-slider-fill" />
                  <span className="apex-slider-handle" />
                </div>
                <div className="apex-score-stats">
                  <div>
                    <p>PROCESSING</p>
                    <strong>74.2GB/S</strong>
                  </div>
                  <div>
                    <p>RELIABILITY</p>
                    <strong>99.99%</strong>
                  </div>
                  <div>
                    <p>LATENCY</p>
                    <strong>1.4MS</strong>
                  </div>
                </div>
              </div>
            </div>
          </article>

          <article className="apex-card">
            <header className="apex-card-header">
              <h3>STRATEGIC TIMELINE</h3>
            </header>
            <div className="apex-timeline-grid">
              <div className="apex-timeline-list">
                <div className="item is-current">
                  <p className="meta">CURRENT // 14:32:00</p>
                  <strong>Evidence Synthesis Complete</strong>
                  <span>14 correlating vectors identified in recent deposition dump.</span>
                </div>
                <div className="item">
                  <p className="meta">ARCHIVED // 11:15:00</p>
                  <strong>Initial Vector Analysis</strong>
                  <span>Primary opposing-counsel argument structure mapped.</span>
                </div>
              </div>
              <div className="apex-bars">
                <div className="bar h-4" />
                <div className="bar h-6" />
                <div className="bar h-5" />
                <div className="bar h-8 is-hot" />
                <div className="bar h-7" />
                <div className="bar h-3" />
                <div className="bar h-6" />
                <div className="bar h-5" />
              </div>
            </div>
          </article>
        </div>

        <div className="apex-stack">
          <article className="apex-card">
            <header className="apex-card-header">
              <h3>CORE ARTIFACTS</h3>
            </header>
            <div className="apex-artifact-grid">
              {artifacts.map((artifact) => (
                <button key={artifact.label} type="button" className="apex-artifact">
                  <i className={artifact.icon} />
                  <span>{artifact.label}</span>
                </button>
              ))}
            </div>
          </article>

          <article className="apex-card apex-task-card">
            <header className="apex-card-header">
              <h3>TASK BURNDOWN</h3>
            </header>
            <div className="apex-chart">
              <svg viewBox="0 0 420 120" aria-hidden="true">
                <path d="M0 100 L 40 80 L 100 90 L 150 40 L 220 60 L 300 10 L 400 20" />
              </svg>
            </div>
            <div className="apex-task-footer">
              <div>
                <p>COMPLETED</p>
                <strong>84%</strong>
              </div>
              <button type="button">OPTIMIZE</button>
            </div>
          </article>
        </div>
      </section>
    </motion.section>
  );
}

