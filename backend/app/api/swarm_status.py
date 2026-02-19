"""Swarm status API — real-time view of agent teams, definitions, and active threads.

Returns the current swarm state by dynamically building the agent roster
from ``backend.app.agents.teams.*`` modules.  Exposes full team structure,
tools, workflows, and per-agent statuses derived from the filesystem-backed
``AgentMemoryStore``.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter

from ..config import get_settings

router = APIRouter()
logger = logging.getLogger(__name__)


# ── Team registry — built dynamically from agents/teams/ ─────────────────

def _safe_build_team(builder_fn, tools: List[Any]) -> Optional[Dict[str, Any]]:
    """Safely invoke a team builder, returning None on import/init errors."""
    try:
        return builder_fn(tools)
    except Exception as exc:
        logger.warning("Failed to build team %s: %s", builder_fn.__name__, exc)
        return None


def _build_team_registry() -> Dict[str, Dict[str, Any]]:
    """Import all team builders and produce a registry dict.

    Each entry maps a team_id to::

        {
            "name": "DocumentIngestionCrew",
            "id": "document_ingestion",
            "builder": <callable>,
            "result": <dict from builder> | None,
        }

    The builders require a tools list; we pass an empty list since we only
    need the agent/tool *metadata*, not live tool instances.
    """
    registry: Dict[str, Dict[str, Any]] = {}

    team_specs = [
        ("document_ingestion", "backend.app.agents.teams.document_ingestion", "build_document_ingestion_team"),
        ("forensic_analysis", "backend.app.agents.teams.forensic_analysis", "build_forensic_analysis_team"),
        ("legal_research", "backend.app.agents.teams.legal_research", "build_legal_research_team"),
        ("litigation_support", "backend.app.agents.teams.litigation_support", "build_litigation_support_team"),
        ("software_development", "backend.app.agents.teams.software_development", "build_software_development_team"),
        ("ai_qa_oversight", "backend.app.agents.teams.ai_qa_oversight", "build_ai_qa_oversight_committee"),
    ]

    for team_id, module_path, fn_name in team_specs:
        try:
            import importlib
            mod = importlib.import_module(module_path)
            builder = getattr(mod, fn_name)
            result = _safe_build_team(builder, [])
            registry[team_id] = {
                "id": team_id,
                "name": result["name"] if result else team_id,
                "result": result,
            }
        except Exception as exc:
            logger.warning("Could not import team %s: %s", team_id, exc)
            registry[team_id] = {
                "id": team_id,
                "name": team_id,
                "result": None,
            }

    return registry


# Build once at module load (lightweight — no LLM calls)
try:
    TEAM_REGISTRY = _build_team_registry()
except Exception as exc:
    logger.error("Team registry build failed entirely: %s", exc)
    TEAM_REGISTRY = {}


# ── Helpers to extract structured data from team results ─────────────────

def _agent_to_dict(agent_def: Any) -> Dict[str, Any]:
    """Convert an AgentDefinition object to a JSON-safe dict."""
    tools = []
    if hasattr(agent_def, "tools") and agent_def.tools:
        for tool in agent_def.tools:
            tool_name = getattr(tool, "name", type(tool).__name__)
            tool_desc = getattr(tool, "description", "")
            tools.append({"name": tool_name, "description": tool_desc})

    delegates = []
    if hasattr(agent_def, "delegates") and agent_def.delegates:
        delegates = list(agent_def.delegates)

    is_backup = "backup" in getattr(agent_def, "name", "").lower()

    return {
        "name": getattr(agent_def, "name", "Unknown"),
        "role": getattr(agent_def, "role", "Unknown"),
        "description": getattr(agent_def, "description", ""),
        "tools": tools,
        "delegates": delegates,
        "is_backup": is_backup,
    }


def _extract_team_data(team_id: str, team_entry: Dict[str, Any]) -> Dict[str, Any]:
    """Extract structured team data from a registry entry."""
    result = team_entry.get("result")
    if result is None:
        return {
            "id": team_id,
            "name": team_entry.get("name", team_id),
            "agent_count": 0,
            "supervisor": None,
            "agents": [],
            "tools": [],
            "workflow": {},
            "status": "unavailable",
        }

    agents_dict = result.get("agents", {})
    agents_list = []
    supervisor_name = None
    tool_names_set: set[str] = set()

    for agent_name, agent_def in agents_dict.items():
        agent_data = _agent_to_dict(agent_def)
        agents_list.append(agent_data)
        # Collect unique tool names
        for t in agent_data["tools"]:
            tool_names_set.add(t["name"])
        # Identify supervisor
        role_lower = getattr(agent_def, "role", "").lower()
        if "supervisor" in role_lower or "coordinator" in role_lower or "lead" in agent_name.lower():
            if supervisor_name is None:
                supervisor_name = agent_name

    workflow = result.get("workflow", {})

    # If supervisor not found by role, use workflow start
    if supervisor_name is None and workflow.get("start"):
        supervisor_name = workflow["start"]

    return {
        "id": team_id,
        "name": result.get("name", team_id),
        "agent_count": len(agents_list),
        "supervisor": supervisor_name,
        "agents": agents_list,
        "tools": sorted(tool_names_set),
        "workflow": workflow,
        "status": "ready",
    }


# ── Thread reading (unchanged from original) ────────────────────────────

def _read_recent_threads(store_root: Path, limit: int = 20) -> List[Dict[str, Any]]:
    """Read the most recent *limit* thread payloads from the agent memory store."""
    threads_dir = store_root
    if not threads_dir.exists():
        return []

    json_files = sorted(threads_dir.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    results: List[Dict[str, Any]] = []
    for path in json_files[:limit]:
        try:
            data = json.loads(path.read_text())
            if isinstance(data, dict):
                results.append(data)
        except (json.JSONDecodeError, OSError):
            continue
    return results


def _derive_agent_status(threads: List[Dict[str, Any]], all_agent_names: set[str]) -> Dict[str, str]:
    """Derive per-agent status from the most recent thread activity.

    Returns a mapping of agent name → status (idle | active | completed | error).
    """
    status: Dict[str, str] = {name: "idle" for name in all_agent_names}

    for thread in threads:
        thread_status = thread.get("status", "")
        if thread_status not in ("pending", "in_progress"):
            continue
        for turn in thread.get("turns", []):
            role = turn.get("role", "")
            # Match by role or agent name
            for agent_name in all_agent_names:
                if role.lower() == agent_name.lower() or role == agent_name:
                    if thread_status == "in_progress":
                        status[agent_name] = "active"
                    elif turn.get("output", {}).get("error"):
                        status[agent_name] = "error"

    return status


def _derive_protocol_telemetry(turns: List[Dict[str, Any]]) -> Dict[str, Any]:
    communication = {"handoff": 0, "broadcast": 0, "consensus": 0}
    orchestration = {"hierarchical": 0, "mesh": 0, "pipeline": 0}

    for turn in turns:
        action = str(turn.get("action") or "").lower()
        role = str(turn.get("role") or "").lower()

        if any(token in action for token in ("handoff", "delegate", "route")):
            communication["handoff"] += 1
        if any(token in action for token in ("broadcast", "announce", "fanout")):
            communication["broadcast"] += 1
        if any(token in action for token in ("consensus", "vote", "synthesize")):
            communication["consensus"] += 1

        if any(token in role for token in ("supervisor", "lead", "coordinator")):
            orchestration["hierarchical"] += 1
        if any(token in action for token in ("parallel", "mesh")):
            orchestration["mesh"] += 1
        if any(token in action for token in ("stage", "pipeline", "next step")):
            orchestration["pipeline"] += 1

    return {
        "communication": communication,
        "orchestration": orchestration,
        "top_communication_protocol": max(communication.items(), key=lambda item: item[1])[0],
        "top_orchestration_protocol": max(orchestration.items(), key=lambda item: item[1])[0],
    }


# ── API Endpoints ────────────────────────────────────────────────────────

@router.get("/swarm/status")
def get_swarm_status() -> Dict[str, Any]:
    """Return current swarm state — teams, agents, statuses, and recent threads."""
    settings = get_settings()
    store_root = Path(settings.storage_root) / "agent_threads"

    threads = _read_recent_threads(store_root)

    # Build full team data
    teams_data = []
    all_agent_names: set[str] = set()

    for team_id, team_entry in TEAM_REGISTRY.items():
        team_data = _extract_team_data(team_id, team_entry)
        teams_data.append(team_data)
        for agent in team_data["agents"]:
            all_agent_names.add(agent["name"])

    # Derive per-agent statuses
    agent_statuses = _derive_agent_status(threads, all_agent_names)

    # Inject status into team agent lists
    for team in teams_data:
        for agent in team["agents"]:
            agent["status"] = agent_statuses.get(agent["name"], "idle")

    # Flatten agents list for backwards compatibility
    flat_agents = []
    for team in teams_data:
        for agent in team["agents"]:
            flat_agents.append({
                **agent,
                "team_id": team["id"],
                "team_name": team["name"],
            })

    # Extract recent turns across all active threads for the activity feed
    recent_turns: List[Dict[str, Any]] = []
    for thread in threads[:5]:
        for turn in thread.get("turns", [])[-3:]:
            recent_turns.append({
                "thread_id": thread.get("thread_id", ""),
                "case_id": thread.get("case_id", ""),
                "role": turn.get("role", ""),
                "action": turn.get("action", ""),
                "started_at": turn.get("started_at", ""),
                "completed_at": turn.get("completed_at", ""),
                "metrics": turn.get("metrics", {}),
            })
    protocol_telemetry = _derive_protocol_telemetry(recent_turns)

    # Summarise thread states
    thread_summaries = []
    for thread in threads[:10]:
        thread_summaries.append({
            "thread_id": thread.get("thread_id", ""),
            "case_id": thread.get("case_id", ""),
            "question": thread.get("question", "")[:120],
            "status": thread.get("status", "unknown"),
            "created_at": thread.get("created_at", ""),
            "updated_at": thread.get("updated_at", ""),
            "turn_count": len(thread.get("turns", [])),
        })

    return {
        "teams": teams_data,
        "agents": flat_agents,
        "threads": thread_summaries,
        "recent_turns": recent_turns,
        "protocol_telemetry": protocol_telemetry,
        "summary": {
            "total_teams": len(teams_data),
            "total_agents": len(flat_agents),
            "active_agents": sum(1 for a in flat_agents if a["status"] == "active"),
            "total_threads": len(threads),
            "active_threads": sum(1 for t in threads if t.get("status") == "in_progress"),
        },
    }


@router.get("/swarm/teams")
def get_swarm_teams() -> Dict[str, Any]:
    """Return team-level overview without per-agent detail."""
    teams_overview = []
    for team_id, team_entry in TEAM_REGISTRY.items():
        team_data = _extract_team_data(team_id, team_entry)
        teams_overview.append({
            "id": team_data["id"],
            "name": team_data["name"],
            "agent_count": team_data["agent_count"],
            "supervisor": team_data["supervisor"],
            "tools": team_data["tools"],
            "status": team_data["status"],
        })
    return {"teams": teams_overview, "total_teams": len(teams_overview)}


@router.get("/swarm/teams/{team_id}")
def get_swarm_team_detail(team_id: str) -> Dict[str, Any]:
    """Return full detail for a single team including agents, tools, and workflow."""
    team_entry = TEAM_REGISTRY.get(team_id)
    if team_entry is None:
        return {"error": f"Team '{team_id}' not found", "available_teams": list(TEAM_REGISTRY.keys())}
    return _extract_team_data(team_id, team_entry)


@router.get("/swarm/teams/{team_id}/agents")
def get_swarm_team_agents(team_id: str) -> Dict[str, Any]:
    """Return just the agent list for a specific team."""
    team_entry = TEAM_REGISTRY.get(team_id)
    if team_entry is None:
        return {"error": f"Team '{team_id}' not found", "available_teams": list(TEAM_REGISTRY.keys())}
    team_data = _extract_team_data(team_id, team_entry)
    return {
        "team_id": team_id,
        "team_name": team_data["name"],
        "agents": team_data["agents"],
        "agent_count": team_data["agent_count"],
    }
