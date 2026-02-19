"""
CoCounsel Drift Guard — Automated Architectural Boundary Enforcement.

Validates the codebase against PROJECT_CHARTER.md principles.
Run: python backend/drift_guard.py
Exit 0 = all checks pass, Exit 1 = violations found.

Checks:
  1. Import boundary violations (no reverse imports)
  2. File size limits (600 py / 700 tsx)
  3. Hardcoded secrets patterns
  4. LlamaIndex usage in ingestion code
  5. Agent team registration
"""

from __future__ import annotations

import ast
import os
import re
import sys
from pathlib import Path
from typing import List, NamedTuple

# ── Constants ────────────────────────────────────────────────
ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend" / "src"

PY_LINE_LIMIT = 600
TSX_LINE_LIMIT = 700

# Module layers — higher index = deeper layer (imports flow downward only)
LAYER_ORDER = {
    "backend.app.api": 0,
    "backend.app.services": 1,
    "backend.app.agents": 2,
    "backend.ingestion": 3,
    "backend.app.config": 4,
    "backend.app.models": 4,
}

# Known secret-like patterns that should never be hardcoded
SECRET_PATTERNS = [
    re.compile(r"""['"]sk-[a-zA-Z0-9]{20,}['"]"""),                    # OpenAI keys
    re.compile(r"""['"]ghp_[a-zA-Z0-9]{36}['"]"""),                     # GitHub PATs
    re.compile(r"""['"]ghu_[a-zA-Z0-9]{36}['"]"""),                     # GitHub user tokens
    re.compile(r"""['"][A-Za-z0-9+/]{40,}={0,2}['"]"""),                # base64 blobs ≥40 chars
    re.compile(r"""password\s*=\s*['"][^'"]{8,}['"]""", re.IGNORECASE),  # password = "..."
    re.compile(r"""secret_key\s*=\s*['"][^'"]{8,}['"]""", re.IGNORECASE),
]

# Files/dirs to skip
SKIP_DIRS = {"__pycache__", "node_modules", ".git", "venv", ".venv", "dist", "build", ".next"}
SKIP_FILES = {"drift_guard.py", "conftest.py", ".env.example"}


class Violation(NamedTuple):
    check: str
    file: str
    detail: str


def _relative(path: Path) -> str:
    try:
        return str(path.relative_to(ROOT))
    except ValueError:
        return str(path)


# ── Check 1: Import Boundaries ──────────────────────────────

def _get_layer(module_path: str) -> int | None:
    """Return the layer index for a dotted module path, or None if not tracked."""
    for prefix, level in LAYER_ORDER.items():
        if module_path.startswith(prefix):
            return level
    return None


def check_import_boundaries() -> List[Violation]:
    """Ensure imports flow downward: API → Services → Agents → Ingestion → Config."""
    violations: List[Violation] = []

    for py_file in (BACKEND / "app").rglob("*.py"):
        if any(skip in py_file.parts for skip in SKIP_DIRS):
            continue
        if py_file.name in SKIP_FILES:
            continue

        # Determine this file's module path
        try:
            rel = py_file.relative_to(BACKEND.parent)
        except ValueError:
            continue
        file_module = ".".join(rel.with_suffix("").parts)
        file_layer = _get_layer(file_module)
        if file_layer is None:
            continue

        try:
            source = py_file.read_text(encoding="utf-8", errors="replace")
            tree = ast.parse(source, filename=str(py_file))
        except (SyntaxError, UnicodeDecodeError):
            continue

        for node in ast.walk(tree):
            imported_module = None
            if isinstance(node, ast.Import):
                for alias in node.names:
                    imported_module = alias.name
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported_module = node.module

            if imported_module is None:
                continue

            imported_layer = _get_layer(imported_module)
            if imported_layer is None:
                continue

            # Violation: importing from a HIGHER layer (lower index = higher layer)
            if imported_layer < file_layer:
                violations.append(Violation(
                    check="import_boundary",
                    file=_relative(py_file),
                    detail=f"Layer {file_layer} imports from layer {imported_layer}: `{imported_module}`",
                ))

    return violations


# ── Check 2: File Size Limits ────────────────────────────────

def check_file_sizes() -> List[Violation]:
    violations: List[Violation] = []

    # Python files
    for py_file in BACKEND.rglob("*.py"):
        if any(skip in py_file.parts for skip in SKIP_DIRS):
            continue
        try:
            line_count = len(py_file.read_text(encoding="utf-8", errors="replace").splitlines())
        except OSError:
            continue
        if line_count > PY_LINE_LIMIT:
            violations.append(Violation(
                check="file_size",
                file=_relative(py_file),
                detail=f"{line_count} lines exceeds {PY_LINE_LIMIT}-line limit",
            ))

    # TypeScript/TSX files
    if FRONTEND.exists():
        for tsx_file in FRONTEND.rglob("*.tsx"):
            if any(skip in tsx_file.parts for skip in SKIP_DIRS):
                continue
            try:
                line_count = len(tsx_file.read_text(encoding="utf-8", errors="replace").splitlines())
            except OSError:
                continue
            if line_count > TSX_LINE_LIMIT:
                violations.append(Violation(
                    check="file_size",
                    file=_relative(tsx_file),
                    detail=f"{line_count} lines exceeds {TSX_LINE_LIMIT}-line limit",
                ))

    return violations


# ── Check 3: Hardcoded Secrets ───────────────────────────────

def check_hardcoded_secrets() -> List[Violation]:
    violations: List[Violation] = []

    scan_dirs = [BACKEND / "app", BACKEND / "ingestion"]
    for scan_dir in scan_dirs:
        if not scan_dir.exists():
            continue
        for py_file in scan_dir.rglob("*.py"):
            if any(skip in py_file.parts for skip in SKIP_DIRS):
                continue
            if py_file.name in SKIP_FILES:
                continue

            try:
                lines = py_file.read_text(encoding="utf-8", errors="replace").splitlines()
            except OSError:
                continue

            for i, line in enumerate(lines, 1):
                # Skip comments and test assertions
                stripped = line.strip()
                if stripped.startswith("#") or stripped.startswith("//"):
                    continue
                if "assert" in stripped.lower():
                    continue

                for pattern in SECRET_PATTERNS:
                    if pattern.search(line):
                        # Filter out obvious non-secrets (short defaults, empty strings, placeholders)
                        if any(safe in line.lower() for safe in ["example", "placeholder", "changeme", "xxx", "test", '""', "''"]):
                            continue
                        violations.append(Violation(
                            check="hardcoded_secret",
                            file=_relative(py_file),
                            detail=f"Line {i}: potential hardcoded secret",
                        ))
                        break  # One violation per line is enough

    return violations


# ── Check 4: LlamaIndex in Ingestion ─────────────────────────

def check_llamaindex_usage() -> List[Violation]:
    """Ingestion modules should use LlamaIndex, not raw alternatives."""
    violations: List[Violation] = []
    ingestion_dir = BACKEND / "ingestion"
    if not ingestion_dir.exists():
        return violations

    # Check that core ingestion files import from llama_index
    core_files = ["pipeline.py", "loader_registry.py"]
    for fname in core_files:
        fpath = ingestion_dir / fname
        if not fpath.exists():
            continue
        content = fpath.read_text(encoding="utf-8", errors="replace")
        if "llama_index" not in content and "llama-index" not in content:
            violations.append(Violation(
                check="llamaindex_usage",
                file=_relative(fpath),
                detail="Core ingestion file does not import from llama_index",
            ))

    return violations


# ── Check 5: Agent Team Registration ─────────────────────────

def check_agent_registration() -> List[Violation]:
    """All agent modules in teams/ should export a builder function."""
    violations: List[Violation] = []
    teams_dir = BACKEND / "app" / "agents" / "teams"
    if not teams_dir.exists():
        return violations

    for py_file in teams_dir.glob("*.py"):
        if py_file.name.startswith("_"):
            continue
        content = py_file.read_text(encoding="utf-8", errors="replace")
        if "def build_" not in content:
            violations.append(Violation(
                check="agent_registration",
                file=_relative(py_file),
                detail="Team module does not export a `build_*` function",
            ))

    return violations


# ── Runner ────────────────────────────────────────────────────

def main() -> int:
    print("🛡️  CoCounsel Drift Guard")
    print(f"   Root: {ROOT}")
    print()

    all_violations: List[Violation] = []

    checks = [
        ("Import Boundaries", check_import_boundaries),
        ("File Size Limits", check_file_sizes),
        ("Hardcoded Secrets", check_hardcoded_secrets),
        ("LlamaIndex Usage", check_llamaindex_usage),
        ("Agent Team Registration", check_agent_registration),
    ]

    for name, check_fn in checks:
        violations = check_fn()
        if violations:
            print(f"  ❌ {name}: {len(violations)} violation(s)")
            for v in violations:
                print(f"     → {v.file}: {v.detail}")
        else:
            print(f"  ✅ {name}: passed")
        all_violations.extend(violations)

    print()
    if all_violations:
        print(f"🚫 {len(all_violations)} total violation(s) found. See PROJECT_CHARTER.md for rules.")
        return 1
    else:
        print("✅ All drift checks passed.")
        return 0


if __name__ == "__main__":
    sys.exit(main())
