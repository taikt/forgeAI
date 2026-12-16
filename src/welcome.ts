import * as vscode from 'vscode';
import { CONFIG_SECTION } from './consts.js';
import { AuthManager } from './auth.js';

export const WELCOME_KEY = 'free-llm-picker.welcomeShown';
const WELCOME_KEY_OLD_PREFIX = 'free-llm-picker.welcomeShown.'; // legacy version-specific keys

export async function showWelcomeIfFirstInstall(
  context: vscode.ExtensionContext,
  authManager: AuthManager,
): Promise<void> {
  // Migration: check if any old version-specific key exists
  const oldKeys = context.globalState.keys().filter(k => k.startsWith(WELCOME_KEY_OLD_PREFIX));
  const alreadyShown = context.globalState.get<boolean>(WELCOME_KEY, false) || oldKeys.length > 0;

  if (!alreadyShown) {
    await context.globalState.update(WELCOME_KEY, true);
    showWelcomePage(context, authManager);
  }

  // Clean up old keys
  for (const key of oldKeys) {
    await context.globalState.update(key, undefined);
  }
}

/**
 * Type for the list of What's New items.
 */
interface WhatsNewItem {
  version: string;
  title: string;
  highlights: string[];
}

/**
 * Show the What's New page when the extension is upgraded to a new version.
 */
export function showWhatsNewPage(
  context: vscode.ExtensionContext,
  versions: WhatsNewItem[],
): void {
  const panel = vscode.window.createWebviewPanel(
    'freeModelPickerWhatsNew',
    `What's New — FreeModel Picker`,
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true },
  );

  panel.webview.html = getWhatsNewContent(versions);

  panel.webview.onDidReceiveMessage(
    (message: { command: string }) => {
      if (message.command === 'close') {
        panel.dispose();
      }
    },
    undefined,
    context.subscriptions,
  );
}

function getWhatsNewContent(versions: WhatsNewItem[]): string {
  const currentVer = versions[versions.length - 1]?.version ?? '';

  const itemsHtml = versions.map(v => {
    const bulletList = v.highlights.map(h => `<li>${h}</li>`).join('\n');
    return `
    <div class="version-block">
      <div class="version-header">${v.title}</div>
      <div class="version-badge">v${v.version}</div>
      <ul class="highlights">${bulletList}</ul>
    </div>`;
  }).join('\n');

  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';"/>
<title>What's New — FreeModel Picker</title>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
    font-size: var(--vscode-font-size, 13px);
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    padding: 32px 40px;
    max-width: 640px;
  }
  h1 {
    font-size: 20px;
    font-weight: 700;
    margin-bottom: 6px;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .subtitle {
    font-size: 13px;
    color: var(--vscode-descriptionForeground);
    margin-bottom: 28px;
  }
  .version-block {
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    border-radius: 8px;
    padding: 20px 24px;
    margin-bottom: 16px;
    background: var(--vscode-editorWidget-background, rgba(255,255,255,0.02));
  }
  .version-header {
    font-size: 15px;
    font-weight: 600;
    margin-bottom: 4px;
  }
  .version-badge {
    display: inline-block;
    font-size: 11px;
    font-weight: 600;
    color: var(--vscode-foreground);
    background: var(--vscode-badge-background, #264f78);
    padding: 2px 10px;
    border-radius: 10px;
    margin-bottom: 14px;
  }
  .highlights {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .highlights li {
    font-size: 13px;
    line-height: 1.6;
    color: var(--vscode-descriptionForeground);
    padding-left: 18px;
    position: relative;
  }
  .highlights li::before {
    content: '✦';
    position: absolute;
    left: 0;
    color: var(--vscode-textLink-foreground, #4da3ff);
  }
  hr {
    border: none;
    border-top: 1px solid var(--vscode-widget-border, #3c3c3c);
    margin: 24px 0 16px;
  }
  .footer {
    font-size: 12px;
    color: var(--vscode-descriptionForeground);
    text-align: center;
  }
</style>
</head>
<body>
  <h1>✨ What's New</h1>
  <p class="subtitle">FreeModel Picker — version ${currentVer}</p>
  ${itemsHtml}
  <hr/>
  <p class="footer">
    <a href="#" onclick="closePanel()" style="color:var(--vscode-textLink-foreground);text-decoration:none;">Got it</a>
  </p>
  <script>
    const vscode = acquireVsCodeApi();
    function closePanel() { vscode.postMessage({ command: 'close' }); }
  </script>
</body>
</html>`;
}

export function showWelcomePage(
  context: vscode.ExtensionContext,
  authManager: AuthManager,
): void {
  const panel = vscode.window.createWebviewPanel(
    'freeModelPickerWelcome',
    'Welcome — FreeModel Picker',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true },
  );

  const renderPanel = async () => {
    const hasKey = false;
  panel.webview.html = getWebviewContent(hasKey);
  };

  void renderPanel();

  panel.webview.onDidReceiveMessage(
    async (message: { command: string; url?: string }) => {
      switch (message.command) {
        case 'openSettings':
          await vscode.commands.executeCommand(
            'workbench.action.openSettings',
            '@ext:taikt.free-llm-picker',
          );
          break;
        case 'openUrl':
          if (message.url) {
            await vscode.env.openExternal(vscode.Uri.parse(message.url));
          }
          break;
      }
    },
    undefined,
    context.subscriptions,
  );

  // Re-render when API key changes (e.g. set via Command Palette)
  context.secrets.onDidChange(async (e) => {
    if (e.key === `${CONFIG_SECTION}.apiKey`) {
      await renderPanel();
    }
  });
}

function getWebviewContent(hasKey: boolean): string {
  // SVG circle icons for steps
  const iconEmpty = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-opacity="0.5" stroke-width="1.5"/></svg>`;
  const iconDone  = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="8" fill="#0078D4"/><path d="M4.5 8.5l2.5 2.5 4.5-5" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const iconActive= `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="6.5" stroke="#0078D4" stroke-width="1.8"/><circle cx="8" cy="8" r="3" fill="#0078D4"/></svg>`;

  // Inline logo SVG (FreeModel Picker - anvil & hammer design, scaled to 36px)
  const logoSvg = `<svg width="36" height="36" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><rect width="128" height="128" rx="22" fill="#1A0A00"/><ellipse cx="64" cy="95" rx="40" ry="12" fill="#FFD700" opacity="0.15"/><path d="M34 72 L34 88 L94 88 L94 72 L78 72 L78 62 L50 62 L50 72 Z" fill="#8B7355" stroke="#9B8B75" stroke-width="1.5"/><path d="M34 72 L50 62 L78 62 L94 72 Z" fill="#A09080" stroke="#9B8B75" stroke-width="1.5"/><path d="M34 72 L22 78 L22 82 L34 88 Z" fill="#8B7355" stroke="#9B8B75" stroke-width="1.5"/><rect x="80" y="24" width="8" height="40" rx="3" fill="#8B6914" stroke="#6B4F10" stroke-width="1" transform="rotate(15, 84, 44)"/><rect x="74" y="18" width="28" height="14" rx="3" fill="#C0C0C0" stroke="#606060" stroke-width="1.5" transform="rotate(15, 88, 25)"/><path d="M50 88 Q56 78 62 88 Q68 76 74 88 Q80 80 86 88" fill="none" stroke="#FF4500" stroke-width="3" stroke-linecap="round"/><path d="M48 36 L48 88" stroke="#FF8C00" stroke-width="5" stroke-linecap="round"/><path d="M48 36 L82 36" stroke="#FF8C00" stroke-width="5" stroke-linecap="round"/><path d="M48 58 L72 58" stroke="#FF8C00" stroke-width="5" stroke-linecap="round"/><circle cx="100" cy="104" r="5" fill="#FF6B35" opacity="0.4"/><circle cx="100" cy="104" r="3" fill="#FFD700" opacity="0.6"/></svg>`;

  // Initial active step: first incomplete step
  const allKeysSet = hasKey;
  const initialStep = allKeysSet ? 2 : 1;

  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';"/>
<title>Welcome &mdash; FreeModel Picker</title>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
    font-size: var(--vscode-font-size, 13px);
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    display: flex;
    min-height: 100vh;
    user-select: none;
  }

  /* ===== LEFT PANEL ===== */
  .left {
    flex: 0 0 340px;
    padding: 48px 32px 32px;
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--vscode-widget-border, #3c3c3c);
  }

  .logo-wrapper {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 8px;
  }

  .logo {
    font-size: 22px;
    font-weight: 700;
    line-height: 1.25;
  }

  .subtitle {
    font-size: 13px;
    color: var(--vscode-descriptionForeground);
    margin-bottom: 36px;
    line-height: 1.5;
  }

  /* --- Steps --- */
  .steps { display: flex; flex-direction: column; gap: 2px; flex: 1; }

  .step {
    border-radius: 6px;
    cursor: pointer;
    transition: background 0.1s;
    overflow: hidden;
  }
  .step:hover { background: var(--vscode-list-hoverBackground, rgba(255,255,255,0.05)); }

  .step-header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    font-size: 13px;
    font-weight: 400;
    color: var(--vscode-descriptionForeground);
    transition: color 0.1s;
  }

  .step.active .step-header {
    font-weight: 600;
    color: var(--vscode-foreground);
  }

  .step-icon {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    color: var(--vscode-foreground);
  }

  /* Expanded body -- only shown for active step */
  .step-body {
    display: none;
    flex-direction: column;
    gap: 10px;
    padding: 4px 12px 14px 38px;
  }
  .step.active .step-body { display: flex; }

  /* Active step gets a box border */
  .step.active {
    border: 1px solid var(--vscode-focusBorder, #0078D4);
    background: var(--vscode-list-activeSelectionBackground, rgba(0,120,212,0.06));
  }
  .step.active:hover { background: var(--vscode-list-activeSelectionBackground, rgba(0,120,212,0.06)); }

  .step-hint {
    font-size: 12px;
    color: var(--vscode-descriptionForeground);
    line-height: 1.6;
  }

  .key-status {
    font-size: 12px;
    padding: 3px 8px;
    border-radius: 4px;
    align-self: flex-start;
  }
  .key-status.ok {
    color: var(--vscode-testing-iconPassed, #4ec9b0);
    background: color-mix(in srgb, var(--vscode-testing-iconPassed, #4ec9b0) 18%, transparent);
  }
  .key-status.missing {
    color: var(--vscode-notificationsWarningIcon-foreground, #e9a700);
    background: color-mix(in srgb, var(--vscode-notificationsWarningIcon-foreground, #e9a700) 18%, transparent);
  }

  .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }

  button {
    padding: 5px 14px;
    border: none;
    border-radius: 3px;
    font-size: 12px;
    cursor: pointer;
    font-family: inherit;
    transition: opacity 0.15s;
  }
  button:hover { opacity: 0.85; }
  .btn-primary { background: var(--vscode-button-background, #0078D4); color: var(--vscode-button-foreground, #fff); }
  .btn-secondary { background: var(--vscode-button-secondaryBackground, #3a3d41); color: var(--vscode-button-secondaryForeground, #ccc); }

  .mark-done {
    margin-top: 20px;
    font-size: 12px;
    color: var(--vscode-textLink-foreground, #4da3ff);
    cursor: pointer;
    background: none;
    border: none;
    padding: 0;
    font-family: inherit;
    text-align: left;
  }
  .mark-done:hover { text-decoration: underline; }

  /* ===== RIGHT PANEL ===== */
  .right {
    flex: 1;
    padding: 48px 52px;
    overflow-y: auto;
  }

  .panel { display: none; flex-direction: column; gap: 0; max-width: 560px; }
  .panel.visible { display: flex; }

  .panel h2 {
    font-size: 15px;
    font-weight: 600;
    margin-bottom: 14px;
  }

  .panel p {
    font-size: 13px;
    color: var(--vscode-descriptionForeground);
    line-height: 1.75;
    margin-bottom: 18px;
  }

  .kbd-row {
    font-size: 12px;
    color: var(--vscode-descriptionForeground);
    margin-bottom: 18px;
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  kbd {
    display: inline-block;
    padding: 1px 7px;
    border: 1px solid var(--vscode-widget-border, #555);
    border-radius: 3px;
    background: var(--vscode-editor-background);
    font-family: inherit;
    font-size: 11px;
    color: var(--vscode-foreground);
  }

  .cmd-list { list-style: none; display: flex; flex-direction: column; gap: 10px; margin-bottom: 24px; }
  .cmd-list li { display: flex; gap: 14px; align-items: flex-start; }
  .cmd-list code {
    background: var(--vscode-textCodeBlock-background, #1e1e1e);
    color: var(--vscode-textPreformat-foreground, #d7ba7d);
    padding: 2px 8px;
    border-radius: 3px;
    font-size: 11px;
    font-family: var(--vscode-editor-font-family, monospace);
    white-space: nowrap;
    flex-shrink: 0;
    margin-top: 2px;
  }
  .cmd-desc { font-size: 12px; color: var(--vscode-descriptionForeground); line-height: 1.5; }

  hr {
    border: none;
    border-top: 1px solid var(--vscode-widget-border, #3c3c3c);
    margin: 22px 0;
  }

  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 8px; }
  th { text-align: left; padding: 6px 12px; color: var(--vscode-descriptionForeground); border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); font-weight: 600; }
  td { padding: 9px 12px; border-bottom: 1px solid var(--vscode-widget-border, #3c3c3c); }
  tr:last-child td { border-bottom: none; }

  .text-link { color: var(--vscode-textLink-foreground, #4da3ff); cursor: pointer; background: none; border: none; font-family: inherit; font-size: 13px; padding: 0; }
  .text-link:hover { text-decoration: underline; }

  ol { padding-left: 18px; }
  ol li { font-size: 13px; color: var(--vscode-descriptionForeground); line-height: 1.9; }
  ol li strong { color: var(--vscode-foreground); }
</style>
</head>
<body>

<!-- ===== LEFT PANEL ===== -->
<div class="left">
  <div class="logo-wrapper">
    ${logoSvg}
    <div class="logo">FreeModel Picker</div>
  </div>
  <p class="subtitle">Auto-LLM finds the best free AI model for Copilot Chat.</p>

  <div class="steps">

    <!-- Step 1: Auto-LLM -->
    <div class="step" id="step1" onclick="selectStep(1)">
      <div class="step-header">
        <span class="step-icon" id="icon1">${iconEmpty}</span>
        Enable Auto-LLM
      </div>
      <div class="step-body">
        <span class="step-hint">Auto-LLM automatically discovers free LLMs (Gemini, Groq, OpenRouter, Cloudflare), benchmarks them, and connects to the best one. No manual API keys needed — just toggle it on.</span>

        <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
          <div style="display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:5px;border:1px solid var(--vscode-widget-border,#3c3c3c);">
            <div style="font-size:12px;font-weight:600;">Auto-LLM <span style="font-weight:400;color:var(--vscode-descriptionForeground);">(automatically picks the best free model)</span></div>
            <span class="key-status missing">Enable in settings: free-llm-picker.autoLlm.enabled</span>
            <div class="btn-row">
              <button class="btn-primary" onclick="event.stopPropagation(); openSettings()">Open settings</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Step 2: Chat -->
    <div class="step" id="step2" onclick="selectStep(2)">
      <div class="step-header">
        <span class="step-icon" id="icon2">${iconEmpty}</span>
        Start chatting
      </div>
      <div class="step-body">
      <span class="step-hint">Open Copilot Chat and select <strong>auto-llm ✨</strong> from the model picker. It will automatically route to the best-ranked free LLM.</span>
      </div>
    </div>

    <!-- Step 3: Advanced -->
    <div class="step" id="step3" onclick="selectStep(3)">
      <div class="step-header">
        <span class="step-icon" id="icon3">${iconEmpty}</span>
        Advanced settings
      </div>
      <div class="step-body">
        <span class="step-hint">Configure image analysis, context management, and more.</span>
        <div class="btn-row">
          <button class="btn-primary" onclick="event.stopPropagation(); openSettings()">Open settings</button>
        </div>
      </div>
    </div>

  </div>

  <button class="mark-done" onclick="markDone()">&#x2713; Mark Done</button>
</div>

<!-- ===== RIGHT PANEL ===== -->
<div class="right">

  <!-- Panel 1: Auto-LLM Guide -->
  <div class="panel" id="panel1">
    <h2>🔥 FreeModel Picker — Smart LLM Routing</h2>
    <p>
      <strong>FreeModel Picker</strong> automatically finds, benchmarks, and connects to the best free LLM
      for your Copilot Chat sessions. No API keys needed — just enable Auto-LLM and start coding.
    </p>
    <h2>How it works</h2>
    <ol>
      <li><strong>Discover:</strong> FreeModel Picker scans free LLM providers (Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM)</li>
      <li><strong>Benchmark:</strong> Probes each model for response speed (TTFT, tokens/s) and quality</li>
      <li><strong>Rank:</strong> Automatically ranks models by composite score</li>
      <li><strong>Connect:</strong> Routes your Copilot Chat to the best-ranked model</li>
    </ol>
    <p>Auto-LLM re-scans periodically (default every 24h) to ensure you always get the fastest model available.</p>
    <hr/>
    <h2>Enable Auto-LLM</h2>
    <div class="kbd-row">
      Open Settings: <kbd>Ctrl</kbd><kbd>,</kbd> &nbsp;and search for <strong>free-llm-picker.autoLlm.enabled</strong>
    </div>
    <ul class="cmd-list">
      <li><code>FreeModel Picker: Scan & Rank Free LLMs</code> <span class="cmd-desc">Manually trigger benchmarking</span></li>
      <li><code>FreeModel Picker: Show Auto-LLM Ranking</code> <span class="cmd-desc">View current model rankings</span></li>
      <li><code>FreeModel Picker: Show Logs</code>             <span class="cmd-desc">Open the Output channel to view logs</span></li>
    </ul>
  </div>

  <!-- Panel 2: Usage -->
  <div class="panel" id="panel2">
    <h2>Start chatting with Auto-LLM</h2>
    <p>
      Once Auto-LLM is enabled and has completed its first scan, open Copilot Chat
      and select <strong>auto-llm ✨</strong> from the model picker.
    </p>
    <table>
      <thead>
        <tr><th>Model</th><th>Description</th></tr>
      </thead>
      <tbody>
        <tr><td>auto-llm ✨</td><td>Auto-selects the best free LLM (recommended)</td></tr>
        <tr><td>🥇 Top Model</td><td>Individual ranked models with scores</td></tr>
      </tbody>
    </table>
    <hr/>
    <h2>How to use in Copilot Chat</h2>
    <ol>
      <li>Open Copilot Chat panel (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>I</kbd>).</li>
      <li>Click the model picker at the bottom-right of the chat input.</li>
      <li>Select <strong>auto-llm ✨</strong> from the list.</li>
      <li>Start chatting &mdash; all requests are routed to the best free LLM.</li>
    </ol>
  </div>

  <!-- Panel 3: Advanced settings -->
  <div class="panel" id="panel3">
    <h2>Advanced settings</h2>
    <p>
      Customize the extension behavior via VS Code settings.
    </p>
    <ul class="cmd-list">
      <li><code>free-llm-picker.autoLlm.enabled</code>       <span class="cmd-desc">Enable/disable Auto-LLM</span></li>
      <li><code>free-llm-picker.autoLlm.scanIntervalHours</code> <span class="cmd-desc">How often to re-benchmark models</span></li>
      <li><code>free-llm-picker.imageAnalysisProvider</code> <span class="cmd-desc">Choose: <strong>copilot</strong> | gemini</span></li>
    </ul>
    <hr/>
    <h2>Image Analysis settings</h2>
    <p>
      When you attach an image in Copilot Chat, FreeModel Picker pre-analyzes it and injects a text description
      so the LLM can understand the visual content.
    </p>
    <table>
      <thead><tr><th>Provider</th><th>Requirement</th><th>Quality</th></tr></thead>
      <tbody>
        <tr><td><strong>copilot</strong> (default)</td><td>GitHub login (already signed in)</td><td>High — GPT-4o/4.1</td></tr>
        <tr><td>gemini</td><td>Free Gemini API key</td><td>High — Gemini Flash 2.0</td></tr>
      </tbody>
    </table>
    <button class="text-link" onclick="openSettings()">Open FreeModel Picker settings &rarr;</button>
  </div>

<script>
  const vscode = acquireVsCodeApi();
  const HAS_KEY       = ${hasKey};
  const ICON_EMPTY  = ${JSON.stringify(iconEmpty)};
  const ICON_DONE   = ${JSON.stringify(iconDone)};
  const ICON_ACTIVE = ${JSON.stringify(iconActive)};

  let activeStep = ${initialStep};

  function selectStep(n) {
    // Update active step class
    [1,2,3].forEach(i => {
      const el = document.getElementById('step' + i);
      el.classList.toggle('active', i === n);
    });

    // Update icons
    const allDone = HAS_KEY;
    document.getElementById('icon1').innerHTML = allDone ? ICON_DONE : (n === 1 ? ICON_ACTIVE : ICON_EMPTY);
    document.getElementById('icon2').innerHTML = n === 2 ? ICON_ACTIVE : ICON_EMPTY;
    document.getElementById('icon3').innerHTML = n === 3 ? ICON_ACTIVE : ICON_EMPTY;

    // Update right panel
    [1,2,3].forEach(i => {
      document.getElementById('panel' + i).classList.toggle('visible', i === n);
    });

    activeStep = n;
  }

  function openSettings()     { vscode.postMessage({ command: 'openSettings'     }); }
  function openUrl(url)       { vscode.postMessage({ command: 'openUrl', url     }); }
  function markDone()     { /* panel stays open, just a visual cue */ }

  // Init
  selectStep(${initialStep});
</script>
</body>
</html>`;
}

