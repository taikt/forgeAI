import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { VENDOR, CONFIG_SECTION } from './consts.js';
import { FreeModelPickerChatProvider } from './provider.js';
import { ContextManager } from './context/manager.js';
import { showWelcomeIfFirstInstall, showWelcomePage, showWhatsNewPage, WELCOME_KEY } from './welcome.js';
import { AutoLlmManager, getAutoLlmManager } from './auto-llm/manager.js';
import { initSecrets } from './auto-llm/secrets.js';
import { initRegistryFile } from './auto-llm/registry-file.js';

const WHATSNEW_KEY = 'free-llm-picker.lastSeenVersion';

/**
 * Versions that have notable changes (what's new).
 */
const VERSION_HIGHLIGHTS: Record<string, { title: string; highlights: string[] }> = {
  '0.1.32': {
    title: '🔥 FreeModel Picker — Free LLM for Copilot Chat',
    highlights: [
      'New name: FreeModel Picker — pick the best free LLM',
      'New logo: anvil & hammer design',
      'Auto-LLM finds the best free LLM automatically',
    ],
  },
  '0.1.31': {
    title: '🤖 Auto-LLM — Automatically pick the best free LLM',
    highlights: [
      'Automatically scan and benchmark free LLMs (Gemini, Groq, OpenRouter, Cloudflare) — no manual config needed',
      'Ranked by response speed (TTFT, tokens/s) and answer quality',
      'Automatically connects the extension to the top-ranked LLM',
      'Periodic scanning (default 24h) to always use the fastest model available',
      'Always on — automatically scans and connects to the best LLM',
      'View the ranking via the command "FreeModel Picker: Show Auto-LLM Ranking"',
    ],
  },
  '0.1.25': {
    title: '⚡ Faster Responses & Smarter Context',
    highlights: [
      'Tiered timeout: early warning at 30s, abort only if truly stalled (120s no token / 45s idle / 180s total) — no more long waits for dead requests',
      'Hard context reset with summary — keeps recent exchanges while dropping stale history, model stays focused',
    ],
  },
  '0.1.24': {
    title: '🧠 Smart Context Compression',
    highlights: [
      'Automatically compresses long conversation history to keep responses fast — prevents slowdown in multi-round agent sessions',
      'Reduces context size by 50-70% while preserving the reasoning chain and recent exchanges',
      'No more freezing or reloads: timeouts now show a clean error instead of hanging the Chat panel',
    ],
  },
};

/**
 * Check the version and show What's New if the extension was just upgraded.
 */
function checkWhatsNew(context: vscode.ExtensionContext): void {
  const currentVersion = context.extension.packageJSON.version as string;
  const lastVersion = context.globalState.get<string>(WHATSNEW_KEY);

  if (lastVersion === currentVersion) return; // unchanged

  // Save the current version
  void context.globalState.update(WHATSNEW_KEY, currentVersion);

  // If there is no lastVersion: this is the first run of an extension with the check mechanism.
  // Check welcomeShown — if welcome was not shown yet → first install, skip.
  // Otherwise → upgrade from an older version → show all highlights.
  const effectiveLastVersion = lastVersion ?? (
    context.globalState.get<boolean>(WELCOME_KEY, false)
      ? '0.0.0' // upgrade from an older version: treat all highlights as new
      : undefined // first install: skip
  );

  if (effectiveLastVersion === undefined) return;

  // Find highlights from the old version to the new version
  const seenVersions = Object.keys(VERSION_HIGHLIGHTS).sort();
  const newHighlights: Array<{ version: string; title: string; highlights: string[] }> = [];
  for (const ver of seenVersions) {
    if (ver > effectiveLastVersion && VERSION_HIGHLIGHTS[ver]) {
      newHighlights.push({ version: ver, title: VERSION_HIGHLIGHTS[ver].title, highlights: VERSION_HIGHLIGHTS[ver].highlights });
    }
  }

  if (newHighlights.length === 0) return;

  // Show a notification with a "View Details" button
  const latest = newHighlights[newHighlights.length - 1];
  const msg = `🔥 FreeModel Picker updated to v${currentVersion}\n${latest.title}`;

  void vscode.window.showInformationMessage(msg, 'View Details').then((action) => {
    if (action === 'View Details') {
      showWhatsNewPage(context, newHighlights);
    }
  });
}

let activeProvider: FreeModelPickerChatProvider | undefined;
export let outputChannel: vscode.LogOutputChannel;

/**
 * Load a .env file from extensionUri or the workspace folder into process.env.
 * Only sets keys not already present in process.env (no override).
 */
function loadDotEnv(context: vscode.ExtensionContext): void {
  const candidates = [
    path.join(context.extensionUri.fsPath, '.env'),
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        // Strip surrounding quotes
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && !process.env[key]) {
          process.env[key] = val;
        }
      }
      outputChannel.info(`[FreeModel Picker] Loaded .env from: ${envPath}`);
      break;
    } catch (e) {
      outputChannel.warn(`[FreeModel Picker] Failed to load .env from ${envPath}: ${String(e)}`);
    }
  }
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  outputChannel = vscode.window.createOutputChannel('FreeModel Picker', { log: true });
  context.subscriptions.push(outputChannel);

  // Load .env to automatically pick up GOOGLE_API_KEY and other keys
  loadDotEnv(context);

  // Initialize ContextManager for task tracking & context compression strategy
  const contextManager = new ContextManager(context, outputChannel);
  if (contextManager.tracker.activeTasks.length > 0) {
    outputChannel.info(`[FreeModel Picker] Restored ${contextManager.tracker.activeTasks.length} pending task(s) from previous session`);
  }

  const provider = new FreeModelPickerChatProvider(context, outputChannel, contextManager);
  activeProvider = provider;

  // Check image analysis key based on configured provider
  const imageProvider = vscode.workspace.getConfiguration(CONFIG_SECTION).get<string>('imageAnalysisProvider', 'gemini');
  if (imageProvider === 'gemini') {
    const hasGeminiKey = await provider.authManager.hasGeminiApiKey();
    if (!hasGeminiKey) {
      outputChannel.warn('[FreeModel Picker] Gemini API Key not configured. Image analysis will not work. Run "FreeModel Picker: Set Gemini API Key (Image Analysis)" to enable it.');
    }
  } else if (imageProvider === 'copilot') {
    outputChannel.info('[FreeModel Picker] Image analysis via GitHub Copilot (uses your existing GitHub login).');
  }

  // ── Auto-LLM: initialize secrets resolver + registry file + manager ──
  initSecrets(context);
  initRegistryFile(context);
  const autoLlmManager = getAutoLlmManager(context, outputChannel);
  if (autoLlmManager) {
    // Initialize (load config, check schedule, start scan if needed)
    void autoLlmManager.initialize();
    outputChannel.info(`[FreeModel Picker] Auto-LLM manager initialized (enabled=${autoLlmManager.config.enabled})`);
  }

  // Subscribe to auto-llm selection changes to refresh model picker
  autoLlmManager?.onDidChangeSelected(() => {
    provider.refreshModelPicker();
  });

  // Register commands
  context.subscriptions.push(
    vscode.commands.registerCommand('free-llm-picker.setGeminiApiKey', async () => {
      const saved = await provider.authManager.promptForGeminiApiKey();
      if (saved) {
        void vscode.window.showInformationMessage('Gemini API Key saved. Image analysis with Gemini is now enabled.');
      }
    }),
    vscode.commands.registerCommand('free-llm-picker.clearGeminiApiKey', async () => {
      await provider.authManager.deleteGeminiApiKey();
      void vscode.window.showInformationMessage('Gemini API Key cleared.');
    }),
    vscode.commands.registerCommand('free-llm-picker.showWelcome', () =>
      showWelcomePage(context, provider.authManager),
    ),
    vscode.commands.registerCommand('free-llm-picker.showLogs', () => {
      try {
        outputChannel.info('[FreeModel Picker] Show Logs command executed');
        outputChannel.show(true);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Failed to open FreeModel Picker logs: ${msg}`);
      }
    }),
    vscode.commands.registerCommand('free-llm-picker.listImageModels', () => {
      const copilotModels = [
        'gpt-5-mini     (default, requires Copilot Enterprise)',
        'gpt-5.4-mini   (enhanced, requires Copilot Enterprise)',
      ].map(m => `  • ${m}`).join('\n');

      const geminiModels = [
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.5-flash-thinking-exp',
      ].map(m => `  • ${m} - Gemini image analysis model`).join('\n');

      const message = `📋 **Available Image Analysis Models**

**Copilot Vision Models** (when imageAnalysisProvider = copilot):
${copilotModels}

⚠️ **Note:** GPT-5 models require **Copilot Enterprise** subscription.
Personal accounts → use Gemini provider instead (requires free Gemini API key).

**Gemini Models** (when imageAnalysisProvider = gemini):
${geminiModels}

💡 **Tip:** You can enter any custom model name in the settings. 
Unsure about a model name? Just try it - if it's not valid, you'll get an error message.

📝 **How to use:**
1. Open Settings (Ctrl+,)
2. Search for "FreeModel Picker Image Model"
3. Select from dropdown OR type custom model name
4. Run this command anytime to see the full list`;

      vscode.window.showInformationMessage(message, 'Copy to Clipboard', 'View in Output').then((selected) => {
        if (selected === 'Copy to Clipboard') {
          vscode.env.clipboard.writeText(message);
          vscode.window.showInformationMessage('✅ Model list copied to clipboard!');
        } else if (selected === 'View in Output') {
          outputChannel.append(message);
          outputChannel.show();
        }
      });
    }),

    // ── Context Management commands ──
    vscode.commands.registerCommand('free-llm-picker.showTasks', () => {
      const taskList = contextManager.tracker.render();
      if (!taskList) {
        void vscode.window.showInformationMessage('📋 No tasks tracked yet.');
        return;
      }
      outputChannel.info(`\n=== Current Tasks ===\n${taskList}`);
      outputChannel.show(true);
      void vscode.window.showInformationMessage('📋 Task list shown in FreeModel Picker output channel.');
    }),
    vscode.commands.registerCommand('free-llm-picker.clearTasks', () => {
      contextManager.clearTasks();
      void vscode.window.showInformationMessage('🗑️ All tasks cleared.');
    }),
    vscode.commands.registerCommand('free-llm-picker.completeCurrentTask', () => {
      contextManager.completeCurrentTask('Marked done by user command');
      contextManager.saveTasksSync();
      void vscode.window.showInformationMessage('✅ Current task marked as completed.');
    }),
    vscode.commands.registerCommand('free-llm-picker.switchContextStrategy', async () => {
      const current = vscode.workspace.getConfiguration(CONFIG_SECTION).get<string>('contextStrategy', 'structured');
      const options = [
        { label: 'Structured Task List', description: current === 'structured' ? '(current)' : '', value: 'structured' },
        { label: 'Claude-style Free-form', description: current === 'claude' ? '(current)' : '', value: 'claude' },
      ];
      const picked = await vscode.window.showQuickPick(options, {
        title: 'Switch Context Strategy',
        placeHolder: `Current: ${current}`,
      });
      if (picked) {
        await vscode.workspace.getConfiguration(CONFIG_SECTION).update('contextStrategy', picked.value, vscode.ConfigurationTarget.Global);
        contextManager.reconfigure();
        void vscode.window.showInformationMessage(`🔄 Switched to "${picked.value}" context strategy.`);
      }
    }),

    // ── Auto-LLM commands ──
    // Step 1: Search — discover new free LLM models from web
    vscode.commands.registerCommand('free-llm-picker.autoLlm.search', async () => {
      const manager = getAutoLlmManager();
      if (!manager) {
        void vscode.window.showErrorMessage('Auto-LLM manager not initialized.');
        return;
      }
      outputChannel.info('[Auto-LLM] Search triggered by user command');
      outputChannel.show(true);
      const result = await manager.searchModels();
      if (result.newCount > 0) {
        void vscode.window.showInformationMessage(`🔍 Found ${result.newCount} new free LLM model(s). Run "FreeModel Picker: Scan & Rank Free LLMs" to benchmark.`);
      } else {
        void vscode.window.showInformationMessage(`📋 No new models found. Registry has ${result.total} models.`);
      }
    }),
    // Step 2: Scan — probe enabled models and rank
    vscode.commands.registerCommand('free-llm-picker.autoLlm.scan', async () => {
      const manager = getAutoLlmManager();
      if (!manager) {
        void vscode.window.showErrorMessage('Auto-LLM manager not initialized.');
        return;
      }
      outputChannel.info('[Auto-LLM] Manual scan triggered by user command');
      outputChannel.show(true);
      await manager.startScan();
      void vscode.window.showInformationMessage('✅ Auto-LLM scan completed. Check FreeModel Picker output channel for results.');
    }),
    vscode.commands.registerCommand('free-llm-picker.autoLlm.showRanking', () => {
      const manager = getAutoLlmManager();
      if (!manager?.lastResult) {
        void vscode.window.showInformationMessage('📋 No Auto-LLM scan results yet. Run "FreeModel Picker: Scan & Rank Free LLMs" first.');
        return;
      }
      outputChannel.info(`\n=== Auto-LLM Last Scan (${manager.lastResult.scannedAt}) ===`);
      const top = manager.lastResult.ranking.slice(0, manager.config.maxResults);
      if (top.length === 0) {
        outputChannel.info('(no results)');
      }
      for (let i = 0; i < top.length; i++) {
        const r = top[i];
        const status = r.success ? '✓' : '✗';
        const score = r.success ? `score=${r.compositeScore.toFixed(4)}` : r.error?.slice(0, 50) ?? 'error';
        outputChannel.info(`  ${i + 1}. ${status} ${r.entry.name.padEnd(30)} ${score}`);
      }
      const selected = manager.lastResult.selected;
      if (selected) {
        outputChannel.info(`\n  🏆 Selected: ${selected.entry.name}`);
      }
      outputChannel.show(true);
    }),
    vscode.commands.registerCommand('free-llm-picker.autoLlm.openRegistry', async () => {
      try {
        const { getRegistryFileFullPath } = await import('./auto-llm/registry-file.js');
        const filePath = getRegistryFileFullPath();
        const fs = await import('fs');
        if (!fs.existsSync(filePath)) {
          const { loadRegistry } = await import('./auto-llm/registry-file.js');
          await loadRegistry();
        }
        const doc = await vscode.workspace.openTextDocument(filePath);
        await vscode.window.showTextDocument(doc);
      } catch (err) {
        void vscode.window.showErrorMessage(`Failed to open registry file: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
    vscode.commands.registerCommand('free-llm-picker.autoLlm.cancelScan', () => {
      const manager = getAutoLlmManager();
      if (manager?.cancelScan()) {
        void vscode.window.showInformationMessage('⛔ Auto-LLM scan cancelled.');
        outputChannel.info('[Auto-LLM] ⛔ Scan cancelled by user command');
      } else {
        void vscode.window.showInformationMessage('📋 No scan in progress.');
      }
    }),
  );

  // Register the Language Model Chat Provider
  context.subscriptions.push(
    vscode.lm.registerLanguageModelChatProvider(VENDOR, provider),
  );

  // Activate Copilot Chat to force a model picker refresh
  try {
    await vscode.extensions.getExtension('github.copilot-chat')?.activate();
  } catch {
    // Not required — Copilot Chat usually starts before onStartupFinished
  }
  provider.refreshModelPicker();

  // Show the Welcome page on first install
  await showWelcomeIfFirstInstall(context, provider.authManager);

  // Show What's New when upgrading versions
  checkWhatsNew(context);

  outputChannel.info('[FreeModel Picker] Extension activated');
}

export async function deactivate(): Promise<void> {
  try {
    await activeProvider?.prepareForDeactivate();
    // Save task state before deactivate
    activeProvider?.contextManager.saveTasksSync();
    // Dispose auto-llm manager
    const mgr = getAutoLlmManager();
    mgr?.dispose();
  } finally {
    activeProvider = undefined;
    outputChannel?.info('[FreeModel Picker] Extension deactivated');
  }
}
