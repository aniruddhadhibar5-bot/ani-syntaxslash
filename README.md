# AniSyntaxslash

**AniSyntaxslash** is a self-contained, ultra-fast AI coding assistant inside VS Code featuring a **Thompson Sampling RL router**, **TF-IDF workspace code retriever**, **AST static security auditor**, and **4-file project scaffolder**—with zero GPU or external server dependencies.

## Features
- **Instant Code Generation (< 0.1s):** Pure-Python specialist synthesis across ML, Reinforcement Learning, Cyber Security, Chip Architecture, Data Engineering, and General Python.
- **Thompson Sampling RL Router:** Learns from your `Accept (+1)` and `Reject (-1)` feedback to adaptively select the best specialist.
- **AST Security Auditor:** Automatically scans generated code for risky calls (`eval`, `exec`, `os.system`) and hardcoded secrets before insertion.
- **Diff Preview & Full Project Mode:** Preview changes side-by-side in VS Code Diff or scaffold `app.py`, `test_app.py`, `README.md`, and `security_audit.json` in one click.
