# AniSyntaxslash

**AniSyntaxslash** is a self-contained, ultra-fast AI coding assistant and reinforcement-learning specialist router for Visual Studio Code. Built with a bundled pure-Python engine, it delivers instant (< 0.25s) code generation, workspace-aware symbol retrieval, automated AST security auditing, and 4-file project scaffolding—with zero GPU, external API, or server dependencies.

- **VS Code Marketplace:** [AniruddhaDhibar.ani-syntaxslash](https://marketplace.visualstudio.com/items?itemName=AniruddhaDhibar.ani-syntaxslash)
- **Version:** `1.2.0`
- **Publisher:** Aniruddha Dhibar (`AniruddhaDhibar`)

---

## Key Features

- **Instant Code Synthesis (< 0.25s):** Self-contained pure-Python generation engine running locally across Windows, macOS, and Linux without external servers or API keys.
- **Thompson Sampling RL Specialist Router:** Uses Beta-Bernoulli posterior updates driven by live `Accept (+1)` and `Reject (-1)` feedback to adaptively route prompts across 6 domain specialists:
  - `ML Architect` (Machine Learning & Neural Pipelines)
  - `RL Engineer` (Reinforcement Learning, Bellman Solvers & Policies)
  - `Cyber Sentinel` (Security Auditing, Hardening & Cryptography)
  - `Chip Architect` (Hardware Logic, RTL & Low-Level Systems)
  - `Data Operator` (ETL, Analytics & Data Structures)
  - `Core Builder` (General Python & Software Engineering)
- **Workspace TF-IDF Code Retriever:** Parses local Python ASTs to extract relevant functions and classes as contextual symbols for prompt grounding.
- **AST Static Security Auditor:** Automatically scans generated code for unsafe execution calls (`eval`, `exec`, `os.system`, `subprocess.Popen`, `pickle.loads`) and hardcoded secrets before editor insertion.
- **Diff Review & 4-File Project Mode:** Preview edits side-by-side in VS Code Diff or scaffold a complete project (`app.py`, `test_app.py`, `README.md`, and `security_audit.json`) in a single click.

---

## Installation & Quick Start

1. Open **Visual Studio Code** and press `Ctrl+Shift+X` (`Cmd+Shift+X` on macOS) to open Extensions.
2. Search for **`AniSyntaxslash`** (or **`AniruddhaDhibar.ani-syntaxslash`**) and click **Install**.
3. Click the **AniSyntaxslash** icon in the left Activity Bar to open the prompt sidebar.
4. Type a coding prompt (for example, *"Write a Bellman value iteration solver"*) and click **Generate** or **Build Project**.

---

## License

Released under the [MIT License](LICENSE) © 2026 Aniruddha Dhibar.