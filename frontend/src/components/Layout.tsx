import { Link, useLocation } from 'react-router-dom';
import { OfflineIndicator } from '@/components/OfflineIndicator';
import { ThemeToggle } from '@/components/ThemeToggle';
import { ActiveCaseRail } from '@/components/ActiveCaseRail';
import { CommandPalette } from '@/components/CommandPalette';
import { PolygonTrailField } from '@/components/PolygonTrailField';

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const location = useLocation();

  const isActive = (path: string) => location.pathname === path;

  const navGroups = [
    {
      id: 'dashboard',
      icon: 'fa-solid fa-gauge-high',
      label: 'Home',
      longLabel: 'Dashboard',
      to: '/dashboard',
      children: [
        { to: '/swarm', label: 'Swarm View', longLabel: 'Swarm World View' },
      ],
    },
    {
      id: 'cases',
      icon: 'fa-solid fa-briefcase',
      label: 'Cases',
      longLabel: 'Case Management',
      to: '/upload',
      children: [
        { to: '/upload', label: 'Upload Evidence', longLabel: 'Upload Evidence' },
        { to: '/workflow', label: 'Case Workflow', longLabel: 'Case Workflow' },
        { to: '/parity-ops', label: 'Parity Ops', longLabel: 'Parity Ops' },
      ],
    },
    {
      id: 'analysis',
      icon: 'fa-solid fa-magnifying-glass-chart',
      label: 'Analysis',
      longLabel: 'Analysis Tools',
      to: '/graph',
      children: [
        { to: '/graph', label: 'Graph Explorer', longLabel: 'Graph Explorer' },
        { to: '/timeline', label: 'Timeline', longLabel: 'Timeline Builder' },
        { to: '/forensics/exampleCase/opposition_documents/exampleDoc', label: 'Forensics', longLabel: 'Forensics Report' },
        { to: '/live-chat', label: 'Co-Counsel Chat', longLabel: 'Live Co-Counsel Chat' },
      ],
    },
    {
      id: 'strategy',
      icon: 'fa-solid fa-chess',
      label: 'Strategy',
      longLabel: 'Strategy & Planning',
      to: '/centcom',
      children: [
        { to: '/centcom', label: 'CENTCOM', longLabel: 'CENTCOM War Room' },
        { to: '/research-strategy', label: 'Research', longLabel: 'Research & Strategy' },
        { to: '/trial-prep', label: 'Trial Prep', longLabel: 'Trial Prep' },
        { to: '/mock-trial', label: 'Mock Trial', longLabel: 'Mock Trial Arena' },
        { to: '/trial-university', label: 'Trial University', longLabel: 'Trial University' },
      ],
    },
    {
      id: 'courtroom',
      icon: 'fa-solid fa-gavel',
      label: 'Court',
      longLabel: 'Courtroom Tools',
      to: '/in-court-presentation',
      children: [
        { to: '/in-court-presentation', label: 'Presentations', longLabel: 'Presentation Studio' },
        { to: '/drafting', label: 'Drafting', longLabel: 'Document Drafting' },
        { to: '/service-of-process', label: 'Service', longLabel: 'Service of Process' },
      ],
    },
    {
      id: 'dev',
      icon: 'fa-solid fa-users-gear',
      label: 'Dev',
      longLabel: 'Development',
      to: '/dev-team',
      children: [
        { to: '/dev-team', label: 'Dev Team', longLabel: 'Dev Team' },
        { to: '/design-system', label: 'Design System', longLabel: 'Design System' },
      ],
    },
  ];

  // Flatten for command palette
  const commandActions = navGroups.flatMap((group) => {
    const groupActions = [
      { id: group.to, label: group.longLabel, description: `Open ${group.label}`, route: group.to },
    ];
    group.children.forEach((child) => {
      if (child.to !== group.to) {
        groupActions.push({
          id: child.to,
          label: child.longLabel,
          description: `Open ${child.label}`,
          route: child.to,
        });
      }
    });
    return groupActions;
  });

  // Check if any child is active
  const isGroupActive = (group: typeof navGroups[number]) => {
    if (group.to === '/dashboard') {
      return isActive('/dashboard') || isActive('/');
    }
    if (isActive(group.to)) return true;
    return group.children.some((child) =>
      child.to.startsWith('/forensics/')
        ? location.pathname.startsWith('/forensics')
        : isActive(child.to)
    );
  };

  return (
    <div className="cinematic-app apex-theme">
      <div className="cinematic-backdrop" />
      <PolygonTrailField />
      <header className="cinematic-header">
        <div className="header-brand">
          <div className="brand-emblem">
            <span className="brand-emblem-core" />
          </div>
          <div>
            <p className="eyebrow">System Core v4.0</p>
            <h1>Consolidated Legal Command Hub</h1>
          </div>
        </div>
        <div className="header-actions">
          <div className="apex-connection-pill">
            <div>
              <p>CONNECTION</p>
              <strong>ENCRYPTED_RSA_512</strong>
            </div>
            <div className="apex-connection-live">
              <span className="dot" />
              <b>LIVE_FEED</b>
            </div>
          </div>
          <button
            type="button"
            className="btn-cinematic header-command-trigger"
            onClick={() => window.dispatchEvent(new Event('co-counsel:open-command-palette'))}
          >
            Command
            <kbd>Ctrl/⌘ K</kbd>
          </button>
          <ThemeToggle />
          <Link to="/settings" className="btn-cinematic header-command-trigger" aria-label="Settings">
            <i className="fa-solid fa-gear" /> Settings
          </Link>
        </div>
      </header>

      <div className="cinematic-body">
        <nav className="cinematic-nav">
          <ul>
            {navGroups.map((group) => (
              <li key={group.id} className={`nav-group ${isGroupActive(group) ? 'is-active' : ''}`}>
                <Link
                  to={group.to}
                  aria-label={group.longLabel}
                  title={group.longLabel}
                  className={isGroupActive(group) ? 'active' : ''}
                >
                  <i className={group.icon} />
                  <span className="nav-label">{group.label}</span>
                  <span className="tab-glow" />
                </Link>
                {group.children.length > 0 && (
                  <ul className="nav-flyout">
                    {group.children.map((child) => (
                      <li key={child.to}>
                        <Link
                          to={child.to}
                          className={
                            child.to.startsWith('/forensics/')
                              ? (location.pathname.startsWith('/forensics') ? 'active' : '')
                              : (isActive(child.to) ? 'active' : '')
                          }
                        >
                          {child.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <div className="nav-settings-divider" />
          <Link
            to="/settings"
            className={`nav-settings-link ${isActive('/settings') ? 'active' : ''}`}
            aria-label="Settings"
            title="Settings"
          >
            <i className="fa-solid fa-gear" />
            <span className="nav-label">Settings</span>
          </Link>
        </nav>

        <main className="cinematic-main">
          <ActiveCaseRail />
          {children}
        </main>
      </div>

      <footer className="cinematic-footer">
        <div className="cinematic-footer__left">
          <span>
            <i className="fa-solid fa-square" />
            Operational Status: Optimized
          </span>
          <span>
            <i className="fa-solid fa-shield-halved" />
            Secure Link // AES_512_X
          </span>
        </div>
        <div className="cinematic-footer__right">
          <span>Network Latency: 4MS</span>
          <span>Apex Technology Infrastructure &copy; 2024</span>
        </div>
      </footer>
      <OfflineIndicator />
      <CommandPalette actions={commandActions} />
    </div>
  );
}
