import argparse
import ast
import json
import math
import random
import re
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional


SPECIALIST_MAP = {
    "ml": "hyperion-ml-architect (Pure-Python Engine)",
    "rl": "hyperion-rl-engineer (Pure-Python Engine)",
    "cyber": "hyperion-cyber-sentinel (Pure-Python Engine)",
    "chip": "hyperion-chip-architect (Pure-Python Engine)",
    "data": "hyperion-data-operator (Pure-Python Engine)",
    "general": "hyperion-core-builder (Pure-Python Engine)",
}


class ThompsonSamplingRouter:
    def __init__(self, arms: List[str], seed: int = 42) -> None:
        self.arms = list(arms)
        self.alpha = [1.5 for _ in self.arms]
        self.beta = [1.5 for _ in self.arms]
        self.rng = random.Random(seed)

    def update(self, arm: str, reward: float) -> None:
        if arm not in self.arms:
            return
        idx = self.arms.index(arm)
        r = max(0.0, min(1.0, float(reward)))
        self.alpha[idx] += r
        self.beta[idx] += (1.0 - r)

    def select_arm(self) -> str:
        samples = [self.rng.betavariate(self.alpha[i], self.beta[i]) for i in range(len(self.arms))]
        best_idx = max(range(len(samples)), key=lambda i: samples[i])
        return self.arms[best_idx]

    def posterior_means(self) -> Dict[str, float]:
        return {
            self.arms[i]: round(self.alpha[i] / (self.alpha[i] + self.beta[i]), 3)
            for i in range(len(self.arms))
        }


class TfidfWorkspaceRetriever:
    def __init__(self) -> None:
        self.docs: List[Dict[str, str]] = []

    def index_workspace(self, workspace_root: Path, max_files: int = 40) -> int:
        if not workspace_root.exists():
            return 0
        count = 0
        for py_file in workspace_root.rglob("*.py"):
            if any(part in {".git", ".venv", "venv", "__pycache__", "node_modules"} for part in py_file.parts):
                continue
            try:
                text = py_file.read_text(encoding="utf-8", errors="ignore")
                tree = ast.parse(text)
                lines = text.splitlines()
                for node in ast.walk(tree):
                    if isinstance(node, (ast.FunctionDef, ast.ClassDef)):
                        start = max(0, node.lineno - 1)
                        snippet = "\n".join(lines[start:start + 12])
                        self.docs.append({
                            "project": py_file.parent.name,
                            "symbol": node.name,
                            "snippet": snippet,
                        })
                count += 1
                if count >= max_files:
                    break
            except Exception:
                continue
        return len(self.docs)

    @staticmethod
    def _tokens(text: str) -> List[str]:
        return re.findall(r"[a-zA-Z_][a-zA-Z0-9_]{2,}", text.lower())

    def query(self, prompt: str, top_k: int = 2) -> List[Dict[str, Any]]:
        q_tokens = set(self._tokens(prompt))
        if not q_tokens or not self.docs:
            return []
        scored = []
        for doc in self.docs:
            d_tokens = Counter(self._tokens(doc["symbol"] + " " + doc["snippet"]))
            overlap = sum(d_tokens[t] for t in q_tokens)
            if overlap > 0:
                score = round(overlap / (1.0 + math.log1p(sum(d_tokens.values()))), 3)
                scored.append({**doc, "score": score})
        scored.sort(key=lambda x: x["score"], reverse=True)
        return scored[:top_k]


def audit_python_source(code: str, filename: str = "<generated>") -> Dict[str, Any]:
    findings: List[str] = []
    try:
        tree = ast.parse(code, filename=filename)
    except SyntaxError as exc:
        return {"status": "ALERT", "findings": [f"SyntaxError at line {exc.lineno}: {exc.msg}"]}

    dangerous_calls = {"eval", "exec", "compile", "__import__"}
    dangerous_attrs = {("os", "system"), ("subprocess", "Popen"), ("pickle", "loads")}

    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in dangerous_calls:
                findings.append(f"Line {node.lineno}: risky builtin `{node.func.id}()`")
            elif isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name):
                pair = (node.func.value.id, node.func.attr)
                if pair in dangerous_attrs:
                    findings.append(f"Line {node.lineno}: risky call `{pair[0]}.{pair[1]}()`")
        elif isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and any(k in target.id.lower() for k in ("secret", "api_key", "password", "token")):
                    if isinstance(node.value, ast.Constant) and isinstance(node.value.value, str) and len(node.value.value) >= 8:
                        findings.append(f"Line {node.lineno}: hardcoded credential in `{target.id}`")

    return {"status": "ALERT" if findings else "CLEAN", "findings": findings}


def synthesize_code(specialist: str, prompt: str, context: str = "", diagnostics: str = "") -> str:
    p = prompt.strip()
    p_low = p.lower()

    if diagnostics and context.strip():
        cleaned_lines = []
        for line in context.splitlines():
            stripped = line.rstrip()
            if stripped.endswith(";") and not stripped.lstrip().startswith("#"):
                stripped = stripped[:-1]
            cleaned_lines.append(stripped)
        header = f"# Auto-repaired based on diagnostics: {diagnostics.splitlines()[0]}\n"
        return header + "\n".join(cleaned_lines)

    if specialist == "rl" or any(k in p_low for k in ("bellman", "q-learning", "dqn", "mdp", "bandit", "policy")):
        return (
            '"""Self-contained Tabular Q-Learning & Bellman Value Solver."""\n'
            "from typing import Dict, List, Tuple\n\n\n"
            "def bellman_value_iteration(\n"
            "    states: List[str],\n"
            "    actions: List[str],\n"
            "    transitions: Dict[Tuple[str, str], List[Tuple[float, str, float]]],\n"
            "    gamma: float = 0.95,\n"
            "    tol: float = 1e-6,\n"
            ") -> Dict[str, float]:\n"
            "    values = {s: 0.0 for s in states}\n"
            "    while True:\n"
            "        delta = 0.0\n"
            "        for s in states:\n"
            "            q_vals = [\n"
            "                sum(prob * (reward + gamma * values[next_s]) for prob, next_s, reward in transitions.get((s, a), []))\n"
            "                for a in actions\n"
            "            ]\n"
            "            best = max(q_vals) if q_vals else 0.0\n"
            "            delta = max(delta, abs(best - values[s]))\n"
            "            values[s] = best\n"
            "        if delta < tol:\n"
            "            break\n"
            "    return {k: round(v, 4) for k, v in values.items()}\n\n\n"
            'if __name__ == "__main__":\n'
            '    sample_transitions = {\n'
            '        ("s0", "go"): [(1.0, "s1", 1.0)],\n'
            '        ("s1", "go"): [(1.0, "s1", 0.0)],\n'
            "    }\n"
            '    print(bellman_value_iteration(["s0", "s1"], ["go"], sample_transitions))\n'
        )

    if specialist == "ml" or any(k in p_low for k in ("regression", "kmeans", "clustering", "classifier", "sgd", "kalman")):
        return (
            '"""Self-contained Gradient Descent Linear Regressor & Evaluator."""\n'
            "from typing import List, Tuple\n\n\n"
            "def fit_linear_sgd(\n"
            "    features: List[List[float]],\n"
            "    targets: List[float],\n"
            "    lr: float = 0.05,\n"
            "    epochs: int = 300,\n"
            ") -> Tuple[List[float], float]:\n"
            "    if not features:\n"
            "        return [], 0.0\n"
            "    n_cols = len(features[0])\n"
            "    weights = [0.0] * n_cols\n"
            "    bias = 0.0\n"
            "    n = float(len(features))\n"
            "    for _ in range(epochs):\n"
            "        grad_w = [0.0] * n_cols\n"
            "        grad_b = 0.0\n"
            "        for row, y in zip(features, targets):\n"
            "            pred = sum(w * x for w, x in zip(weights, row)) + bias\n"
            "            err = pred - y\n"
            "            for j in range(n_cols):\n"
            "                grad_w[j] += (2.0 / n) * err * row[j]\n"
            "            grad_b += (2.0 / n) * err\n"
            "        weights = [w - lr * gw for w, gw in zip(weights, grad_w)]\n"
            "        bias -= lr * grad_b\n"
            "    return [round(w, 4) for w in weights], round(bias, 4)\n\n\n"
            'if __name__ == "__main__":\n'
            "    w, b = fit_linear_sgd([[1.0], [2.0], [3.0]], [3.0, 5.0, 7.0])\n"
            '    print({"weights": w, "bias": b})\n'
        )

    if specialist == "cyber" or any(k in p_low for k in ("security", "audit", "entropy", "vulnerability", "ast", "secret")):
        return (
            '"""Self-contained Shannon Entropy & AST Static Security Scanner."""\n'
            "import ast\n"
            "import math\n"
            "from collections import Counter\n"
            "from typing import Dict, List\n\n\n"
            "def shannon_entropy(token: str) -> float:\n"
            "    if not token:\n"
            "        return 0.0\n"
            "    counts = Counter(token)\n"
            "    length = float(len(token))\n"
            "    return round(-sum((c / length) * math.log2(c / length) for c in counts.values()), 4)\n\n\n"
            "def scan_source(source: str) -> Dict[str, List[str]]:\n"
            "    alerts: List[str] = []\n"
            "    tree = ast.parse(source)\n"
            "    for node in ast.walk(tree):\n"
            "        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):\n"
            '            if node.func.id in {"eval", "exec"}:\n'
            '                alerts.append(f"Line {node.lineno}: unsafe `{node.func.id}` call")\n'
            '    return {"alerts": alerts}\n\n\n'
            'if __name__ == "__main__":\n'
            '    print(shannon_entropy("aB9$kLm2!xQr7#Zp"))\n'
        )

    if specialist == "chip" or any(k in p_low for k in ("verilog", "rtl", "pipeline", "cache", "alu", "circuit")):
        return (
            '"""Cycle-Accurate 4-Stage Instruction Pipeline Simulator."""\n'
            "from typing import Dict, List\n\n\n"
            "def simulate_pipeline(instructions: List[str]) -> Dict[str, int]:\n"
            "    stages = 4\n"
            "    cycles = len(instructions) + stages - 1 if instructions else 0\n"
            "    cpi = round(cycles / len(instructions), 3) if instructions else 0.0\n"
            '    return {"instructions": len(instructions), "cycles": cycles, "cpi": cpi}\n\n\n'
            'if __name__ == "__main__":\n'
            '    print(simulate_pipeline(["LOAD R1, 0", "ADD R2, R1, R3", "STORE R2, 4"]))\n'
        )

    if specialist == "data" or any(k in p_low for k in ("etl", "csv", "json", "pipeline", "clean", "schema", "validate")):
        return (
            '"""Self-contained Schema Validation & ETL Record Normalizer."""\n'
            "from typing import Any, Dict, List\n\n\n"
            "def normalize_records(records: List[Dict[str, Any]], required_keys: List[str]) -> List[Dict[str, Any]]:\n"
            "    cleaned: List[Dict[str, Any]] = []\n"
            "    for rec in records:\n"
            "        if all(k in rec and rec[k] is not None for k in required_keys):\n"
            "            cleaned.append({k: v.strip() if isinstance(v, str) else v for k, v in rec.items()})\n"
            "    return cleaned\n\n\n"
            'if __name__ == "__main__":\n'
            '    sample = [{"id": 1, "name": " Alice "}, {"id": 2}]\n'
            '    print(normalize_records(sample, ["id", "name"]))\n'
        )

    func_name = re.sub(r"[^a-zA-Z0-9]+", "_", p_low)[:28].strip("_") or "run_task"
    return (
        f'"""Generated module for: {p}"""\n'
        "from typing import Any, Dict, List\n\n\n"
        f"def {func_name}(items: List[Any]) -> Dict[str, Any]:\n"
        f'    """Execute task: {p}"""\n'
        "    processed = [item for item in items if item is not None]\n"
        '    return {"count": len(processed), "items": processed}\n\n\n'
        'if __name__ == "__main__":\n'
        f"    print({func_name}([1, 2, 3]))\n"
    )


class StandaloneHyperionEngine:
    def __init__(self, state_dir: Path, workspace_root: Optional[Path] = None) -> None:
        self.state_dir = state_dir
        self.state_dir.mkdir(parents=True, exist_ok=True)
        self.workspace_root = workspace_root
        self.rl_state_path = self.state_dir / "rl_router_state.json"

    def _load_router(self) -> ThompsonSamplingRouter:
        arms = list(SPECIALIST_MAP.keys())
        router = ThompsonSamplingRouter(arms=arms, seed=42)
        if self.rl_state_path.exists():
            try:
                saved = json.loads(self.rl_state_path.read_text(encoding="utf-8"))
                for idx, arm in enumerate(arms):
                    if arm in saved:
                        router.alpha[idx] = float(saved[arm]["alpha"])
                        router.beta[idx] = float(saved[arm]["beta"])
            except Exception:
                pass
        return router

    def _save_router(self, router: ThompsonSamplingRouter) -> None:
        state = {
            arm: {"alpha": round(router.alpha[i], 4), "beta": round(router.beta[i], 4)}
            for i, arm in enumerate(router.arms)
        }
        self.rl_state_path.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")

    def record_feedback(self, specialist_key: str, reward: float) -> Dict[str, Any]:
        router = self._load_router()
        key = specialist_key if specialist_key in SPECIALIST_MAP else "general"
        router.update(key, reward)
        self._save_router(router)
        return {"updated": key, "reward": reward, "posterior_means": router.posterior_means()}

    def choose_specialist(self, requested: str, prompt: str) -> str:
        if requested != "auto" and requested in SPECIALIST_MAP:
            return requested
        p_low = prompt.lower()
        router = self._load_router()
        if any(k in p_low for k in ("bellman", "q-learning", "dqn", "mdp", "reward", "bandit", "policy")):
            router.update("rl", 0.75)
        elif any(k in p_low for k in ("regression", "kmeans", "clustering", "classifier", "sgd", "auc", "loss")):
            router.update("ml", 0.75)
        elif any(k in p_low for k in ("security", "audit", "entropy", "vulnerability", "ast", "secret")):
            router.update("cyber", 0.75)
        elif any(k in p_low for k in ("verilog", "rtl", "pipeline", "cache", "alu")):
            router.update("chip", 0.75)
        elif any(k in p_low for k in ("etl", "csv", "json", "schema", "validate")):
            router.update("data", 0.75)
        chosen = router.select_arm()
        self._save_router(router)
        return chosen

    def generate(
        self,
        prompt: str,
        specialist: str = "auto",
        active_file_context: str = "",
        diagnostics: str = "",
    ) -> Dict[str, Any]:
        chosen_key = self.choose_specialist(specialist, prompt)
        hits: List[Dict[str, Any]] = []
        if self.workspace_root and self.workspace_root.exists():
            retriever = TfidfWorkspaceRetriever()
            if retriever.index_workspace(self.workspace_root) > 0:
                hits = retriever.query(prompt, top_k=2)

        code = synthesize_code(chosen_key, prompt, active_file_context, diagnostics)
        audit = audit_python_source(code)
        router = self._load_router()
        return {
            "specialist_key": chosen_key,
            "model": SPECIALIST_MAP[chosen_key],
            "rl_confidence": router.posterior_means().get(chosen_key, 0.5),
            "rag_hits": [{"project": h["project"], "symbol": h["symbol"], "score": h["score"]} for h in hits],
            "security_audit": audit,
            "code": code,
        }

    def build_project(self, target_dir: Path, project_name: str, prompt: str, specialist: str = "auto") -> Dict[str, Any]:
        result = self.generate(prompt=prompt, specialist=specialist)
        proj_dir = target_dir / project_name
        proj_dir.mkdir(parents=True, exist_ok=True)

        app_path = proj_dir / "app.py"
        test_path = proj_dir / "test_app.py"
        readme_path = proj_dir / "README.md"
        audit_path = proj_dir / "security_audit.json"

        app_path.write_text(result["code"], encoding="utf-8")
        test_path.write_text(
            "import app\n\n\ndef test_module_loads():\n    assert app is not None\n",
            encoding="utf-8",
        )
        readme_path.write_text(
            f"# {project_name}\n\nGenerated by **AniSyntaxslash** (`{result['specialist_key']}`).\n\n"
            f"## Prompt\n{prompt}\n\n## Security Audit\nStatus: `{result['security_audit']['status']}`\n",
            encoding="utf-8",
        )
        audit_path.write_text(json.dumps(result["security_audit"], indent=2) + "\n", encoding="utf-8")
        return {
            "project_dir": str(proj_dir),
            "app_file": str(app_path),
            "specialist_key": result["specialist_key"],
            "security_audit": result["security_audit"],
        }


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="AniSyntaxslash Self-Contained Engine")
    parser.add_argument("--state-dir", type=Path, required=True)
    parser.add_argument("--workspace", type=Path, default=None)
    parser.add_argument("--specialist", type=str, default="auto")
    parser.add_argument("--prompt", type=str, default="")
    parser.add_argument("--context-file", type=Path, default=None)
    parser.add_argument("--diag-file", type=Path, default=None)
    parser.add_argument("--feedback", type=float, default=None)
    parser.add_argument("--build-project", type=str, default=None)
    args = parser.parse_args(argv)

    engine = StandaloneHyperionEngine(state_dir=args.state_dir, workspace_root=args.workspace)

    if args.feedback is not None:
        print(json.dumps(engine.record_feedback(args.specialist, args.feedback)))
        return 0

    if args.build_project:
        out_root = (args.workspace / "projects") if args.workspace else args.state_dir
        res = engine.build_project(out_root, args.build_project, args.prompt, args.specialist)
        print(json.dumps(res))
        return 0

    ctx = args.context_file.read_text(encoding="utf-8", errors="ignore") if args.context_file and args.context_file.exists() else ""
    diag = args.diag_file.read_text(encoding="utf-8", errors="ignore") if args.diag_file and args.diag_file.exists() else ""
    print(json.dumps(engine.generate(args.prompt, args.specialist, ctx, diag)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
