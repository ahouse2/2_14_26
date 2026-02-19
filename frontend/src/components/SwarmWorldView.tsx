import { useEffect, useRef, useState, useCallback } from 'react';

// ── Types matching backend /swarm/status response (v2 — teams) ──

interface AgentTool {
    name: string;
    description: string;
}

interface BackendAgent {
    name: string;
    role: string;
    description: string;
    delegates: string[];
    tools: AgentTool[];
    is_backup: boolean;
    status: 'idle' | 'active' | 'completed' | 'error';
    team_id?: string;
    team_name?: string;
}

interface TeamData {
    id: string;
    name: string;
    agent_count: number;
    supervisor: string | null;
    agents: BackendAgent[];
    tools: string[];
    workflow: Record<string, unknown>;
    status: string;
}

interface ThreadSummary {
    thread_id: string;
    case_id: string;
    question: string;
    status: string;
    created_at: string;
    updated_at: string;
    turn_count: number;
}

interface RecentTurn {
    thread_id: string;
    case_id: string;
    role: string;
    action: string;
    started_at: string;
    completed_at: string;
    metrics: Record<string, unknown>;
}

interface SwarmStatusResponse {
    teams: TeamData[];
    agents: BackendAgent[];
    threads: ThreadSummary[];
    recent_turns: RecentTurn[];
    summary: {
        total_teams: number;
        total_agents: number;
        active_agents: number;
        total_threads: number;
        active_threads: number;
    };
    protocol_telemetry?: {
        communication: Record<string, number>;
        orchestration: Record<string, number>;
        top_communication_protocol: string;
        top_orchestration_protocol: string;
    };
}

// ── Canvas agent node (internal state for rendering) ───────────
interface AgentNode {
    id: string;
    label: string;
    role: string;
    description: string;
    teamId: string;
    teamName: string;
    tools: AgentTool[];
    isBackup: boolean;
    isSupervisor: boolean;
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    pulsePhase: number;
    connections: string[];
    activity: number;
    status: 'idle' | 'active' | 'busy' | 'error';
}

// ── Task edge (derived from real turn flow) ────────────────────
interface TaskEdge {
    from: string;
    to: string;
    progress: number;
    label: string;
    isInterTeam: boolean;
}

// ── Team cluster (for grouped rendering) ───────────────────────
interface TeamCluster {
    id: string;
    name: string;
    centerX: number;
    centerY: number;
    radius: number;
    agentIds: string[];
    status: string;
}

// ── Apex monochrome palette with team accents ──────────────────
const APEX = {
    agentFill: 'rgba(255,255,255,0.08)',
    agentStrokeIdle: 'rgba(255,255,255,0.25)',
    agentStrokeActive: 'rgba(255,255,255,0.66)',
    agentStrokeBusy: 'rgba(255,255,255,0.88)',
    agentStrokeError: 'rgba(255,180,180,0.6)',
    glowInner: 'rgba(255,255,255,0.12)',
    glowOuter: 'rgba(255,255,255,0)',
    connectionLine: 'rgba(255,255,255,0.06)',
    edgeLine: 'rgba(255,255,255,0.12)',
    interTeamEdge: 'rgba(255,255,255,0.18)',
    particleFill: 'rgba(255,255,255,0.75)',
    particleGlowInner: 'rgba(255,255,255,0.25)',
    particleGlowOuter: 'rgba(255,255,255,0)',
    labelText: 'rgba(255,255,255,0.65)',
    teamLabel: 'rgba(255,255,255,0.35)',
    teamRing: 'rgba(255,255,255,0.06)',
    supervisorStroke: 'rgba(255,255,255,0.55)',
    backupFill: 'rgba(255,255,255,0.04)',
    grid: 'rgba(255,255,255,0.025)',
    statusRing: 'rgba(255,255,255,0.28)',
    toolBadge: 'rgba(255,255,255,0.18)',
};

function mapBackendStatus(status: string): 'idle' | 'active' | 'busy' | 'error' {
    switch (status) {
        case 'active': return 'active';
        case 'completed': return 'busy';
        case 'error': return 'error';
        default: return 'idle';
    }
}

function buildTeamClusters(
    teams: TeamData[],
    width: number,
    height: number,
): TeamCluster[] {
    const centerX = width / 2;
    const centerY = height / 2;
    const teamCount = teams.length;
    // Arrange teams in a ring around the center
    const ringRadius = Math.min(width, height) * 0.30;

    return teams.map((team, i) => {
        const angle = (i / teamCount) * Math.PI * 2 - Math.PI / 2;
        const clusterRadius = 30 + Math.min(team.agent_count * 4, 70);
        return {
            id: team.id,
            name: team.name,
            centerX: centerX + Math.cos(angle) * ringRadius,
            centerY: centerY + Math.sin(angle) * ringRadius,
            radius: clusterRadius,
            agentIds: team.agents.map(a => a.name),
            status: team.status,
        };
    });
}

function buildAgentsFromTeams(
    data: SwarmStatusResponse,
    width: number,
    height: number,
): { agents: AgentNode[]; clusters: TeamCluster[] } {
    const clusters = buildTeamClusters(data.teams, width, height);
    const clusterMap = new Map(clusters.map(c => [c.id, c]));
    const agents: AgentNode[] = [];

    for (const team of data.teams) {
        const cluster = clusterMap.get(team.id);
        if (!cluster) continue;
        const teamAgents = team.agents;
        const agentCount = teamAgents.length;

        teamAgents.forEach((agent, i) => {
            const angle = (i / agentCount) * Math.PI * 2;
            const r = cluster.radius * 0.6 + (i % 3) * 8;
            const status = mapBackendStatus(agent.status);
            const activity = status === 'busy' ? 0.85
                : status === 'active' ? 0.55
                    : status === 'error' ? 0.3
                        : 0.1;

            const isSupervisor = team.supervisor === agent.name;

            agents.push({
                id: agent.name,
                label: agent.name.replace(/([A-Z])/g, ' $1').trim().split(' ').slice(-2).join(' '),
                role: agent.role,
                description: agent.description,
                teamId: team.id,
                teamName: team.name,
                tools: agent.tools || [],
                isBackup: agent.is_backup || false,
                isSupervisor,
                x: cluster.centerX + Math.cos(angle) * r,
                y: cluster.centerY + Math.sin(angle) * r,
                vx: (Math.random() - 0.5) * 0.08,
                vy: (Math.random() - 0.5) * 0.08,
                radius: isSupervisor ? 16 : agent.is_backup ? 10 : 13,
                pulsePhase: Math.random() * Math.PI * 2,
                connections: agent.delegates?.map(d => d) || [],
                activity,
                status,
            });
        });
    }

    return { agents, clusters };
}

function buildTasksFromTurns(turns: RecentTurn[], agents: AgentNode[]): TaskEdge[] {
    const nameSet = new Set(agents.map(a => a.id));
    const edges: TaskEdge[] = [];
    const seen = new Set<string>();

    for (const turn of turns) {
        // Try to match turn role to an agent
        const fromAgent = agents.find(a =>
            a.role.toLowerCase() === turn.role.toLowerCase() ||
            a.id.toLowerCase() === turn.role.toLowerCase()
        );
        if (!fromAgent) continue;

        // Find a delegate target
        for (const delegate of fromAgent.connections) {
            if (!nameSet.has(delegate)) continue;
            const key = `${fromAgent.id}-${delegate}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const toAgent = agents.find(a => a.id === delegate);
            const isInterTeam = toAgent ? toAgent.teamId !== fromAgent.teamId : false;
            edges.push({
                from: fromAgent.id,
                to: delegate,
                progress: Math.random(),
                label: turn.action || 'processing',
                isInterTeam,
            });
        }
    }

    // If idle, show supervisor → first-agent connections as standby edges within each team
    if (edges.length === 0 && agents.length > 0) {
        const teamMap = new Map<string, AgentNode[]>();
        for (const agent of agents) {
            const list = teamMap.get(agent.teamId) || [];
            list.push(agent);
            teamMap.set(agent.teamId, list);
        }
        const teamEntries = Array.from(teamMap.values());
        for (const teamAgents of teamEntries) {
            const supervisor = teamAgents.find((a: AgentNode) => a.isSupervisor);
            if (!supervisor) continue;
            const primaries = teamAgents.filter((a: AgentNode) => !a.isBackup && !a.isSupervisor).slice(0, 3);
            for (const primary of primaries) {
                edges.push({
                    from: supervisor.id,
                    to: primary.id,
                    progress: 0,
                    label: 'standby',
                    isInterTeam: false,
                });
            }
        }
    }

    return edges;
}

const POLL_INTERVAL_MS = 4000;

export function SwarmWorldView() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const agentsRef = useRef<AgentNode[]>([]);
    const tasksRef = useRef<TaskEdge[]>([]);
    const clustersRef = useRef<TeamCluster[]>([]);
    const animFrameRef = useRef<number>(0);
    const [hoveredAgent, setHoveredAgent] = useState<AgentNode | null>(null);
    const [stats, setStats] = useState({
        teams: 0,
        total: 0,
        active: 0,
        idle: 0,
        tasks: 0,
        threads: 0,
    });
    const [backendStatus, setBackendStatus] = useState<'connected' | 'disconnected'>('disconnected');
    const [protocolTelemetry, setProtocolTelemetry] = useState<{
        communication: Record<string, number>;
        orchestration: Record<string, number>;
        topCommunication: string;
        topOrchestration: string;
    }>({
        communication: { handoff: 0, broadcast: 0, consensus: 0 },
        orchestration: { hierarchical: 0, mesh: 0, pipeline: 0 },
        topCommunication: 'handoff',
        topOrchestration: 'hierarchical',
    });

    // ── Poll real backend ──────────────────────────────────────
    const fetchSwarmStatus = useCallback(async () => {
        try {
            const res = await fetch('/api/swarm/status');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data: SwarmStatusResponse = await res.json();

            const canvas = canvasRef.current;
            const width = canvas?.width || 800;
            const height = canvas?.height || 500;

            const { agents: newAgents, clusters } = buildAgentsFromTeams(data, width, height);

            // Preserve positions if agents already exist
            if (agentsRef.current.length > 0) {
                const oldMap = new Map(agentsRef.current.map(a => [a.id, a]));
                for (const agent of newAgents) {
                    const old = oldMap.get(agent.id);
                    if (old) {
                        agent.x = old.x;
                        agent.y = old.y;
                        agent.vx = old.vx;
                        agent.vy = old.vy;
                        agent.pulsePhase = old.pulsePhase;
                    }
                }
            }

            agentsRef.current = newAgents;
            clustersRef.current = clusters;
            tasksRef.current = buildTasksFromTurns(data.recent_turns, newAgents);

            setStats({
                teams: data.summary.total_teams,
                total: data.summary.total_agents,
                active: data.summary.active_agents,
                idle: newAgents.filter(a => a.status === 'idle').length,
                tasks: tasksRef.current.length,
                threads: data.summary.total_threads,
            });
            setProtocolTelemetry({
                communication: data.protocol_telemetry?.communication ?? { handoff: 0, broadcast: 0, consensus: 0 },
                orchestration: data.protocol_telemetry?.orchestration ?? { hierarchical: 0, mesh: 0, pipeline: 0 },
                topCommunication: data.protocol_telemetry?.top_communication_protocol ?? 'handoff',
                topOrchestration: data.protocol_telemetry?.top_orchestration_protocol ?? 'hierarchical',
            });
            setBackendStatus('connected');
        } catch {
            // Backend unavailable — show minimal fallback
            if (agentsRef.current.length === 0) {
                const canvas = canvasRef.current;
                const width = canvas?.width || 800;
                const height = canvas?.height || 500;
                const fallbackTeams: TeamData[] = [
                    {
                        id: 'document_ingestion', name: 'Document Ingestion', agent_count: 3,
                        supervisor: 'Supervisor', status: 'ready', tools: [], workflow: {},
                        agents: [
                            { name: 'Supervisor', role: 'supervisor', description: 'Ingestion Supervisor', delegates: ['Preprocessor'], tools: [], is_backup: false, status: 'idle' },
                            { name: 'Preprocessor', role: 'preprocessor', description: 'Document Preprocessor', delegates: [], tools: [], is_backup: false, status: 'idle' },
                            { name: 'Indexer', role: 'indexer', description: 'Content Indexer', delegates: [], tools: [], is_backup: false, status: 'idle' },
                        ],
                    },
                    {
                        id: 'legal_research', name: 'Legal Research', agent_count: 3,
                        supervisor: 'LeadResearcher', status: 'ready', tools: [], workflow: {},
                        agents: [
                            { name: 'LeadResearcher', role: 'lead', description: 'Research Lead', delegates: ['CaseLawAnalyst'], tools: [], is_backup: false, status: 'idle' },
                            { name: 'CaseLawAnalyst', role: 'analyst', description: 'Case Law Analyst', delegates: [], tools: [], is_backup: false, status: 'idle' },
                            { name: 'StatuteResearcher', role: 'statute', description: 'Statute Researcher', delegates: [], tools: [], is_backup: false, status: 'idle' },
                        ],
                    },
                    {
                        id: 'forensic_analysis', name: 'Forensic Analysis', agent_count: 3,
                        supervisor: 'ForensicLead', status: 'ready', tools: [], workflow: {},
                        agents: [
                            { name: 'ForensicLead', role: 'lead', description: 'Forensic Lead', delegates: ['AnomalyDetector'], tools: [], is_backup: false, status: 'idle' },
                            { name: 'AnomalyDetector', role: 'detector', description: 'Anomaly Detector', delegates: [], tools: [], is_backup: false, status: 'idle' },
                            { name: 'ChainTracker', role: 'chain', description: 'Chain of Custody', delegates: [], tools: [], is_backup: false, status: 'idle' },
                        ],
                    },
                ];
                const fallbackResponse: SwarmStatusResponse = {
                    teams: fallbackTeams,
                    agents: fallbackTeams.flatMap(t => t.agents.map(a => ({ ...a, team_id: t.id, team_name: t.name }))),
                    threads: [],
                    recent_turns: [],
                    summary: { total_teams: 3, total_agents: 9, active_agents: 0, total_threads: 0, active_threads: 0 },
                    protocol_telemetry: {
                        communication: { handoff: 0, broadcast: 0, consensus: 0 },
                        orchestration: { hierarchical: 0, mesh: 0, pipeline: 0 },
                        top_communication_protocol: 'handoff',
                        top_orchestration_protocol: 'hierarchical',
                    },
                };
                const { agents, clusters } = buildAgentsFromTeams(fallbackResponse, width, height);
                agentsRef.current = agents;
                clustersRef.current = clusters;
                tasksRef.current = buildTasksFromTurns([], agents);
            }
            setProtocolTelemetry({
                communication: { handoff: 0, broadcast: 0, consensus: 0 },
                orchestration: { hierarchical: 0, mesh: 0, pipeline: 0 },
                topCommunication: 'handoff',
                topOrchestration: 'hierarchical',
            });
            setBackendStatus('disconnected');
        }
    }, []);

    useEffect(() => {
        fetchSwarmStatus();
        const interval = setInterval(fetchSwarmStatus, POLL_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [fetchSwarmStatus]);

    // ── Canvas rendering loop ──────────────────────────────────
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const resizeCanvas = () => {
            const parent = canvas.parentElement;
            if (!parent) return;
            canvas.width = parent.clientWidth;
            canvas.height = parent.clientHeight;
        };
        resizeCanvas();
        window.addEventListener('resize', resizeCanvas);

        let time = 0;
        const draw = () => {
            time += 0.016;
            const { width, height } = canvas;
            ctx.clearRect(0, 0, width, height);

            // Background grid — Apex subtle
            ctx.strokeStyle = APEX.grid;
            ctx.lineWidth = 1;
            const gridSize = 40;
            for (let x = 0; x < width; x += gridSize) {
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x, height);
                ctx.stroke();
            }
            for (let y = 0; y < height; y += gridSize) {
                ctx.beginPath();
                ctx.moveTo(0, y);
                ctx.lineTo(width, y);
                ctx.stroke();
            }

            const agents = agentsRef.current;
            const tasks = tasksRef.current;
            const clusters = clustersRef.current;
            if (agents.length === 0) {
                animFrameRef.current = requestAnimationFrame(draw);
                return;
            }
            const agentMap = new Map(agents.map(a => [a.id, a]));

            // ── Draw team cluster rings ────────────────────────
            for (const cluster of clusters) {
                // Team boundary ring
                ctx.beginPath();
                ctx.strokeStyle = APEX.teamRing;
                ctx.lineWidth = 1;
                ctx.setLineDash([4, 6]);
                ctx.arc(cluster.centerX, cluster.centerY, cluster.radius, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);

                // Team label above cluster
                ctx.fillStyle = APEX.teamLabel;
                ctx.font = '9px "Inter", sans-serif';
                ctx.textAlign = 'center';
                const displayName = cluster.name
                    .replace(/Crew$/, '')
                    .replace(/Team$/, '')
                    .replace(/([A-Z])/g, ' $1')
                    .trim();
                ctx.fillText(displayName, cluster.centerX, cluster.centerY - cluster.radius - 8);

                // Agent count badge
                ctx.fillStyle = APEX.toolBadge;
                ctx.font = '8px "Inter", sans-serif';
                ctx.fillText(`${cluster.agentIds.length}`, cluster.centerX, cluster.centerY - cluster.radius + 4);
            }

            // Update agent positions (gentle drift within cluster bounds)
            for (const agent of agents) {
                const cluster = clusters.find(c => c.id === agent.teamId);
                const anchorX = cluster?.centerX ?? width / 2;
                const anchorY = cluster?.centerY ?? height / 2;
                const maxRadius = cluster?.radius ?? 200;

                const dx = anchorX - agent.x;
                const dy = anchorY - agent.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist > maxRadius * 0.8) {
                    agent.vx += dx * 0.0003;
                    agent.vy += dy * 0.0003;
                }
                agent.vx += (Math.random() - 0.5) * 0.005;
                agent.vy += (Math.random() - 0.5) * 0.005;
                agent.vx *= 0.992;
                agent.vy *= 0.992;
                agent.x += agent.vx;
                agent.y += agent.vy;
                agent.x = Math.max(agent.radius + 5, Math.min(width - agent.radius - 5, agent.x));
                agent.y = Math.max(agent.radius + 5, Math.min(height - agent.radius - 5, agent.y));
                agent.pulsePhase += 0.025;
            }

            // Update task progress (animated flow)
            for (const task of tasks) {
                if (task.label !== 'standby') {
                    task.progress += 0.003;
                    if (task.progress > 1) task.progress = 0;
                }
            }

            // ── Draw intra-team connections ────────────────────
            for (const agent of agents) {
                for (const connId of agent.connections) {
                    const target = agentMap.get(connId);
                    if (!target) continue;
                    ctx.beginPath();
                    ctx.strokeStyle = target.teamId === agent.teamId
                        ? APEX.connectionLine
                        : APEX.interTeamEdge;
                    ctx.lineWidth = target.teamId === agent.teamId ? 1 : 1.5;
                    ctx.moveTo(agent.x, agent.y);
                    ctx.lineTo(target.x, target.y);
                    ctx.stroke();
                }
            }

            // ── Draw task edges with animated flow ─────────────
            for (const task of tasks) {
                const from = agentMap.get(task.from);
                const to = agentMap.get(task.to);
                if (!from || !to) continue;
                const mx = from.x + (to.x - from.x) * task.progress;
                const my = from.y + (to.y - from.y) * task.progress;

                // Edge line
                ctx.beginPath();
                ctx.strokeStyle = task.isInterTeam ? APEX.interTeamEdge : APEX.edgeLine;
                ctx.lineWidth = task.isInterTeam ? 2 : 1.5;
                ctx.moveTo(from.x, from.y);
                ctx.lineTo(to.x, to.y);
                ctx.stroke();

                // Moving particle (only on active tasks)
                if (task.label !== 'standby') {
                    ctx.beginPath();
                    ctx.fillStyle = APEX.particleFill;
                    ctx.arc(mx, my, task.isInterTeam ? 3.5 : 2.5, 0, Math.PI * 2);
                    ctx.fill();

                    // Particle glow
                    ctx.beginPath();
                    const pglow = ctx.createRadialGradient(mx, my, 0, mx, my, 8);
                    pglow.addColorStop(0, APEX.particleGlowInner);
                    pglow.addColorStop(1, APEX.particleGlowOuter);
                    ctx.fillStyle = pglow;
                    ctx.arc(mx, my, 8, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            // ── Draw agents ────────────────────────────────────
            for (const agent of agents) {
                const pulse = Math.sin(agent.pulsePhase) * 0.15 + 0.85;
                const glowRadius = agent.radius * (1.4 + agent.activity * 0.4);

                // Outer glow
                const glow = ctx.createRadialGradient(
                    agent.x, agent.y, agent.radius * 0.5,
                    agent.x, agent.y, glowRadius,
                );
                glow.addColorStop(0, APEX.glowInner);
                glow.addColorStop(1, APEX.glowOuter);
                ctx.beginPath();
                ctx.fillStyle = glow;
                ctx.arc(agent.x, agent.y, glowRadius, 0, Math.PI * 2);
                ctx.fill();

                // Agent circle — status + role drives appearance
                ctx.beginPath();
                ctx.fillStyle = agent.isBackup ? APEX.backupFill : APEX.agentFill;
                ctx.strokeStyle = agent.isSupervisor ? APEX.supervisorStroke
                    : agent.status === 'busy' ? APEX.agentStrokeBusy
                        : agent.status === 'active' ? APEX.agentStrokeActive
                            : agent.status === 'error' ? APEX.agentStrokeError
                                : APEX.agentStrokeIdle;
                ctx.lineWidth = agent.isSupervisor ? 2.5
                    : agent.status === 'busy' ? 2.5 * pulse : 1.5;
                ctx.arc(agent.x, agent.y, agent.radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();

                // Supervisor diamond marker
                if (agent.isSupervisor) {
                    ctx.save();
                    ctx.translate(agent.x, agent.y - agent.radius - 5);
                    ctx.rotate(Math.PI / 4);
                    ctx.fillStyle = APEX.supervisorStroke;
                    ctx.fillRect(-2.5, -2.5, 5, 5);
                    ctx.restore();
                }

                // Tool count badge (bottom-right)
                if (agent.tools.length > 0) {
                    const bx = agent.x + agent.radius * 0.6;
                    const by = agent.y + agent.radius * 0.6;
                    ctx.beginPath();
                    ctx.fillStyle = APEX.toolBadge;
                    ctx.arc(bx, by, 5, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = APEX.labelText;
                    ctx.font = '7px "Inter", sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(`${agent.tools.length}`, bx, by);
                    ctx.textBaseline = 'alphabetic';
                }

                // Status ring (busy agents only)
                if (agent.status === 'busy') {
                    ctx.beginPath();
                    ctx.strokeStyle = APEX.statusRing;
                    ctx.lineWidth = 1;
                    ctx.arc(
                        agent.x, agent.y, agent.radius + 5,
                        time * 2 % (Math.PI * 2),
                        (time * 2 % (Math.PI * 2)) + Math.PI * 1.2,
                    );
                    ctx.stroke();
                }

                // Label — Apex typography
                ctx.fillStyle = agent.isBackup
                    ? 'rgba(255,255,255,0.35)'
                    : APEX.labelText;
                ctx.font = agent.isSupervisor
                    ? '10px "Inter", sans-serif'
                    : '9px "Inter", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(agent.label, agent.x, agent.y + agent.radius + 14);
            }

            animFrameRef.current = requestAnimationFrame(draw);
        };

        animFrameRef.current = requestAnimationFrame(draw);

        // Mouse tracking for hover tooltips
        const handleMouseMove = (e: MouseEvent) => {
            const rect = canvas.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            let found: AgentNode | null = null;
            for (const agent of agentsRef.current) {
                const dx = mx - agent.x;
                const dy = my - agent.y;
                if (dx * dx + dy * dy < agent.radius * agent.radius) {
                    found = agent;
                    break;
                }
            }
            setHoveredAgent(found);
            canvas.style.cursor = found ? 'pointer' : 'default';
        };
        canvas.addEventListener('mousemove', handleMouseMove);

        return () => {
            cancelAnimationFrame(animFrameRef.current);
            window.removeEventListener('resize', resizeCanvas);
            canvas.removeEventListener('mousemove', handleMouseMove);
        };
    }, []);

    return (
        <div className="swarm-world-view">
            <header className="swarm-header">
                <h2>Swarm World View</h2>
                <div className="swarm-stats">
                    <span className="stat">
                        <span className="value">{stats.teams}</span>
                        <span className="label">Teams</span>
                    </span>
                    <span className="stat">
                        <span className="value">{stats.total}</span>
                        <span className="label">Agents</span>
                    </span>
                    <span className="stat">
                        <span className="value">{stats.active}</span>
                        <span className="label">Active</span>
                    </span>
                    <span className="stat">
                        <span className="value">{stats.idle}</span>
                        <span className="label">Idle</span>
                    </span>
                    <span className="stat">
                        <span className="value">{stats.tasks}</span>
                        <span className="label">Edges</span>
                    </span>
                    <span className="stat">
                        <span className="value">{stats.threads}</span>
                        <span className="label">Threads</span>
                    </span>
                    <span className="stat"
                        style={{ opacity: backendStatus === 'connected' ? 1 : 0.4 }}>
                        <span className="value">{backendStatus === 'connected' ? '●' : '○'}</span>
                        <span className="label">{backendStatus}</span>
                    </span>
                </div>
            </header>
            <section className="status-card">
                <p>Orchestration Protocol Telemetry</p>
                <ul>
                    <li>Top communication: <strong>{protocolTelemetry.topCommunication}</strong></li>
                    <li>Top orchestration: <strong>{protocolTelemetry.topOrchestration}</strong></li>
                    <li>
                        Communication load: handoff {protocolTelemetry.communication.handoff ?? 0} · broadcast {protocolTelemetry.communication.broadcast ?? 0} · consensus {protocolTelemetry.communication.consensus ?? 0}
                    </li>
                    <li>
                        Orchestration load: hierarchical {protocolTelemetry.orchestration.hierarchical ?? 0} · mesh {protocolTelemetry.orchestration.mesh ?? 0} · pipeline {protocolTelemetry.orchestration.pipeline ?? 0}
                    </li>
                </ul>
            </section>
            <div className="swarm-canvas-wrapper">
                <canvas ref={canvasRef} />
                {hoveredAgent && (
                    <div
                        className="swarm-tooltip"
                        style={{ left: hoveredAgent.x + 30, top: hoveredAgent.y - 20 }}
                    >
                        <strong>{hoveredAgent.id}</strong>
                        <span>Team: {hoveredAgent.teamName}</span>
                        <span>Role: {hoveredAgent.role}</span>
                        <span>Status: {hoveredAgent.status}</span>
                        <span>Activity: {Math.round(hoveredAgent.activity * 100)}%</span>
                        {hoveredAgent.isSupervisor && <span className="swarm-tooltip-badge">★ Supervisor</span>}
                        {hoveredAgent.isBackup && <span className="swarm-tooltip-badge">↺ Backup</span>}
                        {hoveredAgent.tools.length > 0 && (
                            <span className="swarm-tooltip-tools">
                                Tools: {hoveredAgent.tools.map(t => t.name).join(', ')}
                            </span>
                        )}
                        <span className="swarm-tooltip-desc">{hoveredAgent.description}</span>
                    </div>
                )}
            </div>
        </div>
    );
}
