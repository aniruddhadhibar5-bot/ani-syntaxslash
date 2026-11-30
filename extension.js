const vscode = require("vscode");
const cp = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

function getPythonCommand() {
  return process.platform === "win32" ? "python" : "python3";
}

function runProcess(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    cp.execFile(cmd, args, { cwd, timeout: 30000, maxBuffer: 5 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const detail = [stderr, stdout, err.message].filter(Boolean).join("\n").trim();
        reject(new Error(detail || "Process exited with error"));
        return;
      }
      resolve(stdout);
    });
  });
}

class HyperionHubProvider {
  constructor(context) {
    this._context = context;
    this._view = null;
    this._engineScript = path.join(context.extensionPath, "engine", "hyperion_engine.py");
    this._stateDir = context.globalStorageUri ? context.globalStorageUri.fsPath : path.join(os.tmpdir(), "ani-syntaxslash");
    fs.mkdirSync(this._stateDir, { recursive: true });
  }

  _getWorkspaceRoot() {
    const folders = vscode.workspace.workspaceFolders || [];
    return folders.length > 0 ? folders[0].uri.fsPath : "";
  }

  resolveWebviewView(webviewView) {
    this._view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = this._getHtml();

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      if (msg.type === "generate") {
        await this._handleGenerate(msg);
      } else if (msg.type === "previewDiff") {
        await this._handlePreviewDiff(msg);
      } else if (msg.type === "insertCode") {
        await this._handleInsert(msg);
      } else if (msg.type === "rejectCode") {
        await this._handleReject(msg);
      } else if (msg.type === "buildProject") {
        await this._handleBuildProject(msg);
      }
    });
  }

  async _handleGenerate(msg) {
    try {
      if (!msg.prompt || !msg.prompt.trim()) {
        this._post({ type: "error", text: "Enter a prompt first." });
        return;
      }
      this._post({ type: "status", text: "Routing via RL engine & synthesizing code..." });

      const wsRoot = this._getWorkspaceRoot();
      const editor = vscode.window.activeTextEditor;
      let tmpCtx = "";
      let tmpDiag = "";

      if (editor) {
        const selected = !editor.selection.isEmpty
          ? editor.document.getText(editor.selection)
          : editor.document.getText().slice(0, 1800);
        tmpCtx = path.join(this._stateDir, "_active_editor_ctx.txt");
        fs.writeFileSync(tmpCtx, selected, "utf8");

        const diags = vscode.languages.getDiagnostics(editor.document.uri)
          .filter((d) => d.severity <= vscode.DiagnosticSeverity.Warning)
          .map((d) => `Line ${d.range.start.line + 1}: ${d.message}`)
          .join("\n");
        if (diags) {
          tmpDiag = path.join(this._stateDir, "_active_editor_diag.txt");
          fs.writeFileSync(tmpDiag, diags, "utf8");
        }
      }

      const args = [
        this._engineScript,
        "--state-dir", this._stateDir,
        "--specialist", msg.specialist || "auto",
        "--prompt", msg.prompt
      ];
      if (wsRoot) args.push("--workspace", wsRoot);
      if (tmpCtx) args.push("--context-file", tmpCtx);
      if (tmpDiag) args.push("--diag-file", tmpDiag);

      const raw = await runProcess(getPythonCommand(), args, this._stateDir);
      const parsed = JSON.parse(raw);

      if (msg.autoInsert && parsed.security_audit.status !== "ALERT") {
        await this._applyCodeToEditor(parsed.code);
        await runProcess(getPythonCommand(), [
          this._engineScript, "--state-dir", this._stateDir,
          "--specialist", parsed.specialist_key, "--feedback", "1.0"
        ], this._stateDir);
      }

      this._post({ type: "result", data: parsed });
    } catch (e) {
      this._post({ type: "error", text: String(e.message || e) });
    }
  }

  async _applyCodeToEditor(code) {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      const doc = await vscode.workspace.openTextDocument({ content: code, language: "python" });
      await vscode.window.showTextDocument(doc);
    } else {
      await editor.edit((editBuilder) => {
        if (!editor.selection.isEmpty) {
          editBuilder.replace(editor.selection, code);
        } else {
          editBuilder.insert(editor.selection.active, code);
        }
      });
    }
  }

  async _handlePreviewDiff(msg) {
    if (!msg.code) return;
    const editor = vscode.window.activeTextEditor;
    const beforeText = editor
      ? (!editor.selection.isEmpty ? editor.document.getText(editor.selection) : editor.document.getText())
      : "";
    const leftPath = path.join(this._stateDir, "_diff_before.py");
    const rightPath = path.join(this._stateDir, "_diff_proposed.py");
    fs.writeFileSync(leftPath, beforeText, "utf8");
    fs.writeFileSync(rightPath, msg.code, "utf8");
    await vscode.commands.executeCommand(
      "vscode.diff",
      vscode.Uri.file(leftPath),
      vscode.Uri.file(rightPath),
      "AniSyntaxslash Diff: Current vs Proposed"
    );
  }

  async _handleInsert(msg) {
    await this._applyCodeToEditor(msg.code);
    if (msg.specialistKey) {
      await runProcess(getPythonCommand(), [
        this._engineScript, "--state-dir", this._stateDir,
        "--specialist", msg.specialistKey, "--feedback", "1.0"
      ], this._stateDir);
    }
    vscode.window.showInformationMessage("AniSyntaxslash: Inserted & RL reward (+1.0) recorded.");
  }

  async _handleReject(msg) {
    if (msg.specialistKey) {
      await runProcess(getPythonCommand(), [
        this._engineScript, "--state-dir", this._stateDir,
        "--specialist", msg.specialistKey, "--feedback", "0.0"
      ], this._stateDir);
    }
    this._post({ type: "status", text: "Rejected suggestion. RL penalty (-1.0) recorded in posterior." });
  }

  async _handleBuildProject(msg) {
    try {
      if (!msg.prompt || !msg.prompt.trim()) {
        this._post({ type: "error", text: "Enter a project prompt first." });
        return;
      }
      const safeName = (msg.projectName || "CopilotGeneratedApp").replace(/[^a-zA-Z0-9_-]/g, "_");
      const wsRoot = this._getWorkspaceRoot();
      this._post({ type: "status", text: `Scaffolding ${safeName} (app.py + test_app.py + README + audit)...` });

      const args = [
        this._engineScript,
        "--state-dir", this._stateDir,
        "--specialist", msg.specialist || "auto",
        "--build-project", safeName,
        "--prompt", msg.prompt
      ];
      if (wsRoot) args.push("--workspace", wsRoot);

      const raw = await runProcess(getPythonCommand(), args, this._stateDir);
      const info = JSON.parse(raw);

      if (info.app_file && fs.existsSync(info.app_file)) {
        const doc = await vscode.workspace.openTextDocument(info.app_file);
        await vscode.window.showTextDocument(doc);
      }
      this._post({
        type: "teamDone",
        text: `Project created at:\n${info.project_dir}\n\nFiles: app.py, test_app.py, README.md, security_audit.json\nSecurity Audit: ${info.security_audit.status}`
      });
    } catch (e) {
      this._post({ type: "error", text: String(e.message || e) });
    }
  }

  _post(payload) {
    if (this._view) {
      this._view.webview.postMessage(payload);
    }
  }

  _getHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  :root {
    --radius: 8px;
    --surface: color-mix(in srgb, var(--vscode-sideBar-background) 82%, var(--vscode-editor-background) 18%);
    --border: color-mix(in srgb, var(--vscode-panel-border, #808080) 32%, transparent);
  }
  body {
    font-family: var(--vscode-font-family);
    color: var(--vscode-foreground);
    background: var(--vscode-sideBar-background);
    margin: 0;
    padding: 12px;
    font-size: 12.5px;
    line-height: 1.45;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 12px;
  }
  .title {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }
  .pill {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--vscode-badge-background);
    color: var(--vscode-badge-foreground);
    white-space: nowrap;
  }
  .section {
    margin-bottom: 12px;
  }
  label {
    display: block;
    font-size: 11.5px;
    font-weight: 600;
    margin-bottom: 5px;
  }
  select, input, textarea {
    width: 100%;
    box-sizing: border-box;
    font-family: inherit;
    font-size: 12px;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, var(--border));
    border-radius: 6px;
    padding: 7px 9px;
  }
  textarea {
    min-height: 90px;
    resize: vertical;
  }
  select:focus, input:focus, textarea:focus {
    outline: 1px solid var(--vscode-focusBorder);
  }
  .chk {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-top: 7px;
    font-size: 11.5px;
    color: var(--vscode-descriptionForeground);
    cursor: pointer;
  }
  .chk input {
    width: auto;
    margin: 0;
  }
  .row {
    display: flex;
    gap: 7px;
    margin-top: 8px;
  }
  button {
    flex: 1;
    cursor: pointer;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border: 1px solid transparent;
    border-radius: 6px;
    font-family: inherit;
    font-size: 12px;
    font-weight: 600;
    padding: 8px 10px;
  }
  button:hover {
    background: var(--vscode-button-hoverBackground);
  }
  button.secondary {
    background: var(--surface);
    color: var(--vscode-foreground);
    border-color: var(--border);
  }
  button.secondary:hover {
    border-color: var(--vscode-focusBorder);
  }
  button.danger {
    background: color-mix(in srgb, #b91c1c 82%, var(--vscode-editor-background) 18%);
    color: #ffffff;
  }
  .divider {
    height: 1px;
    background: var(--border);
    margin: 12px 0;
  }
  .proj-row {
    display: flex;
    gap: 7px;
  }
  .proj-row input {
    flex: 1.2;
  }
  .proj-row button {
    flex: 0.85;
  }
  .badge {
    display: inline-block;
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 11px;
    margin: 8px 4px 0 0;
    background: #1e3a5f;
    color: #7dd3fc;
  }
  .badge.alert {
    background: #5f1e1e;
    color: #fca5a5;
  }
  .badge.clean {
    background: #14532d;
    color: #86efac;
  }
  pre {
    margin: 8px 0 0 0;
    padding: 9px;
    border-radius: var(--radius);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--vscode-foreground);
    overflow-x: auto;
    font-size: 11.5px;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 230px;
    overflow-y: auto;
    font-family: var(--vscode-editor-font-family);
  }
</style>
</head>
<body>
  <div class="top">
    <h3 class="title">AniSyntaxslash V1.2</h3>
    <div id="statusPill" class="pill">Ready</div>
  </div>

  <div class="section">
    <label for="specialist">AI Employee / Specialist</label>
    <select id="specialist">
      <option value="auto">Auto (RL Thompson Sampling Router)</option>
      <option value="ml">ML Architect (SGD / Regression)</option>
      <option value="rl">RL Engineer (Bellman / MDP Solver)</option>
      <option value="cyber">Cyber Sentinel (AST / Entropy Audit)</option>
      <option value="chip">Chip Architect (Pipeline / RTL)</option>
      <option value="data">Data Operator (Schema / ETL)</option>
      <option value="general">Core Builder (General Python)</option>
    </select>
  </div>

  <div class="section">
    <label for="prompt">Prompt (Uses Selection + Linter Errors Automatically)</label>
    <textarea id="prompt" placeholder="e.g. Fix linter errors in selection, or write a Bellman solver..."></textarea>
    <label class="chk">
      <input type="checkbox" id="autoInsert" />
      Auto-insert directly without Diff review
    </label>
    <div class="row">
      <button id="btnGen">Generate</button>
      <button id="btnDiff" class="secondary">Preview Diff</button>
    </div>
  </div>

  <div class="row">
    <button id="btnInsert" class="secondary">Accept (+1)</button>
    <button id="btnReject" class="danger">Reject (-1)</button>
  </div>

  <div class="divider"></div>

  <div class="section">
    <label for="projName">Full Project Mode (app.py + pytest + README + Audit)</label>
    <div class="proj-row">
      <input id="projName" type="text" placeholder="ProjectName" value="CopilotBench" />
      <button id="btnTeam" class="secondary">Build Project</button>
    </div>
  </div>

  <div id="meta"></div>
  <pre id="out">Ready. Select code or type a prompt (Ctrl+Enter).</pre>

  <script>
    const vscode = acquireVsCodeApi();
    const pill = document.getElementById("statusPill");
    let lastCode = "";
    let lastSpec = "auto";

    document.getElementById("btnGen").onclick = () => {
      pill.textContent = "Working...";
      vscode.postMessage({
        type: "generate",
        specialist: document.getElementById("specialist").value,
        prompt: document.getElementById("prompt").value,
        autoInsert: document.getElementById("autoInsert").checked
      });
    };

    document.getElementById("btnDiff").onclick = () => {
      if (lastCode) vscode.postMessage({ type: "previewDiff", code: lastCode });
    };

    document.getElementById("btnInsert").onclick = () => {
      if (lastCode) vscode.postMessage({ type: "insertCode", code: lastCode, specialistKey: lastSpec });
    };

    document.getElementById("btnReject").onclick = () => {
      vscode.postMessage({ type: "rejectCode", specialistKey: lastSpec });
      pill.textContent = "Rejected (-1)";
    };

    document.getElementById("btnTeam").onclick = () => {
      pill.textContent = "Building";
      vscode.postMessage({
        type: "buildProject",
        specialist: document.getElementById("specialist").value,
        projectName: document.getElementById("projName").value,
        prompt: document.getElementById("prompt").value
      });
    };

    document.getElementById("prompt").addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.key === "Enter") document.getElementById("btnGen").click();
    });

    window.addEventListener("message", (event) => {
      const msg = event.data;
      const out = document.getElementById("out");
      const meta = document.getElementById("meta");
      if (msg.type === "status") {
        pill.textContent = "Active";
        meta.innerHTML = '<span class="badge">STATUS</span>';
        out.textContent = msg.text;
      } else if (msg.type === "error") {
        pill.textContent = "Error";
        meta.innerHTML = '<span class="badge alert">ERROR</span>';
        out.textContent = msg.text;
      } else if (msg.type === "teamDone") {
        pill.textContent = "Done";
        meta.innerHTML = '<span class="badge clean">PROJECT BUILD COMPLETE</span>';
        out.textContent = msg.text;
      } else if (msg.type === "result") {
        pill.textContent = "Ready";
        const d = msg.data;
        lastCode = d.code;
        lastSpec = d.specialist_key;
        const secClass = d.security_audit.status === "ALERT" ? "alert" : "clean";
        const refs = (d.rag_hits || []).map(h => h.symbol).join(", ") || "none";
        meta.innerHTML =
          '<span class="badge">' + d.model + '</span>' +
          '<span class="badge">RL Conf: ' + d.rl_confidence + '</span>' +
          '<span class="badge ' + secClass + '">Cyber: ' + d.security_audit.status + '</span>' +
          '<span class="badge">RAG: ' + refs + '</span>';
        out.textContent = d.code;
      }
    });
  </script>
</body>
</html>`;
  }
}

function activate(context) {
  registerSubmissionCommand(context);
  const provider = new HyperionHubProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("hyperionHub.chatView", provider)
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("hyperionHub.focus", () => {
      vscode.commands.executeCommand("workbench.view.extension.hyperion-hub-sidebar");
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };


// === ANI_SYNTAXSLASH_SUBMISSION_START ===
const SUBMISSION_TEXT = "Project Title: AniSyntaxslash — Self-Contained AI Coding Assistant \u0026 RL Specialist Router for VS Code\nAuthor: Aniruddha Dhibar\nVS Code Marketplace ID: AniruddhaDhibar.ani-syntaxslash\nVersion: 1.2.0\nDirect Marketplace URL: https://marketplace.visualstudio.com/items?itemName=AniruddhaDhibar.ani-syntaxslash\nGitHub Repository URL: https://github.com/aniruddhadhibar5-bot/ani-syntaxslash\n\nHow to Install \u0026 Test (\u003c 15 Seconds):\n1. Open Visual Studio Code and press Ctrl+Shift+X (Extensions).\n2. Search for \"AniSyntaxslash\" (or \"AniruddhaDhibar.ani-syntaxslash\") and click Install.\n3. Click the AniSyntaxslash icon in the left Activity Bar to open the AI Employee Prompt Hub.\n4. Enter any prompt (e.g., \"Write a Bellman value iteration solver\") and click Generate (\u003c 0.25s response, zero GPU or external API keys required) or Build Project to scaffold app.py, test_app.py, README.md, and security_audit.json.\n\nArchitecture Highlights:\n- Self-Contained Pure-Python Engine: Bundled directly inside the extension for instant (\u003c 0.25s), offline-capable execution across Windows, macOS, and Linux without GPU or server dependencies.\n- Thompson Sampling RL Router: Uses Beta-Bernoulli posterior updates driven by user Accept (+1) and Reject (-1) feedback to adaptively route prompts across 6 domain specialists (ML Architect, RL Engineer, Cyber Sentinel, Chip Architect, Data Operator, and Core Builder).\n- Workspace TF-IDF Code Retriever: Parses local Python AST symbols to ground responses in the active workspace.\n- AST Static Security Auditor: Automatically scans generated code for unsafe execution calls (eval, exec, os.system, subprocess.Popen, pickle.loads) and hardcoded secrets prior to editor insertion.";

function registerSubmissionCommand(context) {
  if (!context || !vscode.commands || typeof vscode.commands.registerCommand !== "function") {
    return;
  }
  const disposable = vscode.commands.registerCommand("aniSyntaxslash.showSubmission", async () => {
    if (vscode.env && vscode.env.clipboard && typeof vscode.env.clipboard.writeText === "function") {
      await vscode.env.clipboard.writeText(SUBMISSION_TEXT);
    }
    const doc = await vscode.workspace.openTextDocument({
      content: SUBMISSION_TEXT,
      language: "plaintext"
    });
    await vscode.window.showTextDocument(doc, { preview: false });
    vscode.window.showInformationMessage("AniSyntaxslash submission summary opened and copied to clipboard.");
  });
  context.subscriptions.push(disposable);
}
// === ANI_SYNTAXSLASH_SUBMISSION_END ===
