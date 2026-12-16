/**
 * Auto-LLM Manager — orchestrates the entire auto-llm workflow.
 *
 * Responsibility:
 * - Initialize a scan on extension activation (if enabled)
 * - Benchmark all LLM entries in the registry
 * - Rank by composite score
 * - Auto-select the best LLM
 * - Schedule periodic re-scan
 * - Log results to the output channel
 */

import * as vscode from 'vscode';
import {
  LlmEntry,
  LlmProbeResult,
  AutoLlmConfig,
  ScanResult,
  DEFAULT_AUTO_LLM_CONFIG,
} from './types.js';
import { getEnabledCandidates, getRegistryStats } from './registry.js';
import * as RegistryFile from './registry-file.js';
import { probeMultiple, probeLlmEndpoint } from './probe.js';
import { clearCredentialCache } from './secrets.js';

const CONFIG_SECTION = 'free-llm-picker';

/** Key storing the last scan timestamp in globalState. */
const LAST_SCAN_KEY = 'free-llm-picker.autoLlm.lastScan';

/** Key storing the last scan result (ranking) in globalState. */
const LAST_RESULT_KEY = 'free-llm-picker.autoLlm.lastResult';

/** Key storing the selected LLM ID in globalState. */
const SELECTED_LLM_KEY = 'free-llm-picker.autoLlm.selectedLlm';

/** Log prefix. */
const LOG_PREFIX = '[Auto-LLM]';

/**
 * Format the ranking table for logging.
 */
function formatRankingTable(results: LlmProbeResult[], maxResults: number): string {
  const top = results.slice(0, maxResults);
  if (top.length === 0) return `${LOG_PREFIX}  (no successful results)`;

  const lines: string[] = [];
  lines.push(`${LOG_PREFIX} ╔══════════════════════════════════════════════════════════════╗`);
  lines.push(`${LOG_PREFIX} ║  🏆  Ranking                                               ║`);
  lines.push(`${LOG_PREFIX} ╠══════════════════════════════════════════════════════════════╣`);

  for (let i = 0; i < top.length; i++) {
    const r = top[i];
    const rank = `${i + 1}.`;
    const name = r.entry.name.padEnd(35);
    const score = r.compositeScore.toFixed(4);
    const speed = r.tokensPerSec > 0 ? `${r.tokensPerSec.toFixed(0)} tok/s` : 'N/A';
    const latency = r.ttftMs >= 0 ? `${r.ttftMs.toFixed(0)}ms` : `${r.totalMs.toFixed(0)}ms`;

    if (r.success) {
      lines.push(`${LOG_PREFIX} ║  ${rank.padEnd(4)} ${name} score=${score}  ${speed.padEnd(10)} ${latency} ║`);
    } else {
      lines.push(`${LOG_PREFIX} ║  ${rank.padEnd(4)} ${name} ❌ ${(r.error ?? 'unknown error').slice(0, 40)} ║`);
    }
  }

  lines.push(`${LOG_PREFIX} ╚══════════════════════════════════════════════════════════════╝`);
  return lines.join('\n');
}

/**
 * Format the log for a probe result.
 */
function formatProbeResult(result: LlmProbeResult): string {
  if (result.success) {
    const ttft = result.ttftMs >= 0 ? `TTFT=${result.ttftMs.toFixed(0)}ms` : `total=${result.totalMs.toFixed(0)}ms`;
    return `${LOG_PREFIX}   ✓ ${result.entry.name.padEnd(30)} → ${ttft}  tok/s=${result.tokensPerSec.toFixed(0)}  quality=${result.qualityScore.toFixed(2)}  score=${result.compositeScore.toFixed(4)}`;
  }
  return `${LOG_PREFIX}   ✗ ${result.entry.name.padEnd(30)} → error=${(result.error ?? 'unknown').slice(0, 60)}`;
}

/**
 * Auto-LLM Manager — singleton managing the scan lifecycle.
 */
export class AutoLlmManager {
  private _log: vscode.LogOutputChannel;
  private _context: vscode.ExtensionContext;
  private _config: AutoLlmConfig;
  private _searchTimer: ReturnType<typeof setTimeout> | null = null;
  private _scanTimer: ReturnType<typeof setTimeout> | null = null;
  private _isScanning = false;
  private _lastResult: ScanResult | null = null;
  private _onDidChangeSelected = new vscode.EventEmitter<string | null>();
  /** AbortController to cancel the running scan. */
  private _abortController: AbortController | null = null;

  /** Fired when the selected LLM changes. */
  readonly onDidChangeSelected: vscode.Event<string | null> = this._onDidChangeSelected.event;

  constructor(context: vscode.ExtensionContext, log: vscode.LogOutputChannel) {
    this._context = context;
    this._log = log;
    this._config = this._loadConfig();
  }

  // ─── Public API ─────────────────────────────────────────────────

  /** Get the current configuration. */
  get config(): AutoLlmConfig {
    return { ...this._config };
  }

  /** Get the last scan result (cached). */
  get lastResult(): ScanResult | null {
    return this._lastResult;
  }

  /** Get the currently selected LLM ID. */
  get selectedLlmId(): string | null {
    return this._context.globalState.get<string | null>(SELECTED_LLM_KEY, null);
  }

  /** Whether a scan is currently in progress. */
  get isScanning(): boolean {
    return this._isScanning;
  }

  /**
   * Initialize the manager — called once at extension activation.
   * Loads cached result and schedules first scan if enabled.
   */
  async initialize(): Promise<void> {
    this._config = this._loadConfig();
    this._log.info(`${LOG_PREFIX} Initialized (enabled=${this._config.enabled}, search=${this._config.searchIntervalHours}h, scan=${this._config.scanIntervalHours}h)`);

    // Restore last result from cache
    this._lastResult = this._context.globalState.get<ScanResult | null>(LAST_RESULT_KEY, null);
    if (this._lastResult) {
      this._log.info(`${LOG_PREFIX} Restored last scan from ${this._lastResult.scannedAt}`);
    }

    // Setup config change listener
    this._context.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${CONFIG_SECTION}.autoLlm`)) {
          this._config = this._loadConfig();
          this._log.info(`${LOG_PREFIX} Config changed: search=${this._config.searchIntervalHours}h, scan=${this._config.scanIntervalHours}h`);
          this._cancelScheduledTimers();
          this._scheduleNextSearch();
          this._scheduleNextScan();
        }
      }),
    );

    // Schedule periodic search and scan on startup
    const shouldSearch = await this._shouldRunOnStart('search');
    if (shouldSearch) {
      this._log.info(`${LOG_PREFIX} Last search exceeds interval — searching on activation`);
      void this.searchModels();
    }
    // Scan does NOT run automatically on startup — only runs on timer or user trigger.
    // Reason: scanning probes many models which takes time.
    // User can click "Scan & Rank Free LLMs" to benchmark.
    this._scheduleNextSearch();
    this._scheduleNextScan();
  }

  /**
   * Step 1: Search — discover new free LLM models from web sources
   * and save them to the registry file (merge with existing).
   * Does NOT probe/benchmark — just discovers.
   */
  async searchModels(): Promise<{ total: number; newCount: number }> {
    this._log.info(`${LOG_PREFIX} 🔍 ===== Search Free LLMs =====`);

    // Load existing registry
    const existing = await RegistryFile.loadAndMergeWithDefaults();
    this._log.info(`${LOG_PREFIX} Existing registry: ${existing.length} models`);
    this._log.info(`${LOG_PREFIX} 📁 Registry file: ${RegistryFile.getRegistryFileFullPath()}`);

    // Discover new models from web
    try {
      const { discoverNewModels } = await import('./discovery.js');
      const discovery = await discoverNewModels((msg: string) => this._log.info(msg));

      // Merge: keep existing, add new (by modelName)
      const merged = RegistryFile.mergeDiscovered(existing, discovery.entries);

      if (merged.length > existing.length) {
        const newCount = merged.length - existing.length;
        await RegistryFile.saveRegistry(merged, 'discovered');
        this._log.info(`${LOG_PREFIX} ✅ Added ${newCount} new model(s) from ${discovery.sourcesScanned} sources`);
        this._log.info(`${LOG_PREFIX} Total registry: ${merged.length} models (${merged.filter(m => m.enabled).length} enabled)`);
        this._log.info(`${LOG_PREFIX} 💡 Tip: edit the registry file to enable/disable models,`);
        this._log.info(`${LOG_PREFIX}     then run "FreeModel Picker: Scan & Rank Free LLMs" to benchmark.`);
        return { total: merged.length, newCount };
      }

      this._log.info(`${LOG_PREFIX} No new models found (${discovery.sourcesScanned} sources scanned)`);
      return { total: existing.length, newCount: 0 };
    } catch (err) {
      this._log.error(`${LOG_PREFIX} Search failed: ${err instanceof Error ? err.message : String(err)}`);
      return { total: existing.length, newCount: 0 };
    }
  }

  /**
   * Step 2: Scan — probe all enabled models from registry, rank them, auto-select.
   * Reads from registry file (saved by searchModels or hardcoded default).
   * Returns the scan result.
   */
  async startScan(): Promise<ScanResult> {
    if (this._isScanning) {
      this._log.warn(`${LOG_PREFIX} Scan already in progress — skipping`);
      return this._lastResult ?? {
        scannedAt: new Date().toISOString(),
        durationMs: 0,
        totalEntries: 0,
        successfulEntries: 0,
        ranking: [],
        selected: null,
      };
    }

    // Create abort controller for this scan — allows user to cancel
    this._abortController = new AbortController();
    this._isScanning = true;
    const t0 = performance.now();
    const signal = this._abortController.signal;

    // Total scan timeout: automatically cancel the scan if it runs past 5 minutes
    // (50 models × 30s max timeout / 5 concurrency ≈ 5 minutes worst case)
    const SCAN_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
    const scanTimeoutId = setTimeout(() => {
      this._log.warn(`${LOG_PREFIX} ⏱ Scan exceeded ${SCAN_TIMEOUT_MS / 1000}s — auto-aborting`);
      this._abortController?.abort();
    }, SCAN_TIMEOUT_MS);

    this._log.info(`${LOG_PREFIX} ===== Auto-LLM Scan =====`);
    this._log.info(`${LOG_PREFIX} 💡 Run "FreeModel Picker: Stop Auto-LLM Scan" to cancel`);

    try {
      // Check if cancelled before starting
      if (signal.aborted) {
        this._log.info(`${LOG_PREFIX} Scan cancelled before start`);
        clearTimeout(scanTimeoutId);
        return this._lastResult!;
      }

      // 1. Load models from registry file (or hardcoded default if file missing)
      const allModels = await RegistryFile.loadAndMergeWithDefaults();
      const candidates = allModels.filter((m) => m.enabled);
      this._log.info(`${LOG_PREFIX} Registry: ${allModels.length} total, ${candidates.length} enabled`);

      if (candidates.length === 0) {
        clearTimeout(scanTimeoutId);
        this._log.warn(`${LOG_PREFIX} No candidates found`);
        const emptyResult: ScanResult = {
          scannedAt: new Date().toISOString(),
          durationMs: performance.now() - t0,
          totalEntries: 0,
          successfulEntries: 0,
          ranking: [],
          selected: null,
        };
        this._saveResult(emptyResult);
        return emptyResult;
      }

      // 2. Probe all candidates with concurrency limit
      this._log.info(`${LOG_PREFIX} Probing ${candidates.length} models (concurrency=5, timeout=${this._config.maxLatencyMs}ms)...`);
      const results = await probeMultiple(
        candidates,
        this._config.testPrompt,
        this._config.maxLatencyMs,
        5, // concurrency
        signal, // abort signal — cancel scan on user command
        // Real-time progress log
        (current, total, entryName) => {
          this._log.info(`${LOG_PREFIX} ▶ [${current}/${total}] ${entryName}...`);
        },
      );

      // 3. Log individual results
      for (const result of results) {
        this._log.info(formatProbeResult(result));
      }

      // 4. Ranking: sort by composite score descending
      const successful = results.filter((r) => r.success);
      const failed = results.filter((r) => !r.success);
      successful.sort((a, b) => b.compositeScore - a.compositeScore);
      const ranked = [...successful, ...failed];

      this._log.info('');

      // 5. Print ranking table
      if (successful.length > 0) {
        this._log.info(formatRankingTable(ranked, this._config.maxResults));
        this._log.info('');
      } else {
        this._log.warn(`${LOG_PREFIX} No successful probes — all LLMs failed`);
      }

      // 6. Auto-select best LLM
      const selected = successful.length > 0 ? successful[0] : null;
      if (selected) {
        this._log.info(`${LOG_PREFIX} ✓ Auto-connected to: ${selected.entry.name} (composite score: ${selected.compositeScore.toFixed(4)})`);
        await this._setSelectedLlm(selected);
      } else {
        this._log.warn(`${LOG_PREFIX} ✗ No LLM available — auto-connect skipped`);
        this._context.globalState.update(SELECTED_LLM_KEY, null);
      }

      // 7. Build result
      const durationMs = performance.now() - t0;
      const scanResult: ScanResult = {
        scannedAt: new Date().toISOString(),
        durationMs,
        totalEntries: ranked.length,
        successfulEntries: successful.length,
        ranking: ranked,
        selected,
      };

      // 8. Save & schedule
      this._saveResult(scanResult);
      this._scheduleNextScan();

      this._log.info(`${LOG_PREFIX} Scan completed in ${durationMs.toFixed(0)}ms — ${successful.length}/${ranked.length} successful`);
      this._log.info(`${LOG_PREFIX} Next scan scheduled in ${this._config.scanIntervalHours}h`);
      this._log.info(`${LOG_PREFIX} ===== End Auto-LLM Scan =====`);

      return scanResult;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        this._log.info(`${LOG_PREFIX} Scan cancelled by user`);
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        this._log.error(`${LOG_PREFIX} Scan error: ${msg}`);
      }

      const partialResult: ScanResult = {
        scannedAt: new Date().toISOString(),
        durationMs: performance.now() - t0,
        totalEntries: 0,
        successfulEntries: 0,
        ranking: [],
        selected: null,
      };
      this._saveResult(partialResult);
      return partialResult;
    } finally {
      clearTimeout(scanTimeoutId);
      this._isScanning = false;
      this._abortController = null;
    }
  }

  /**
   * Cancel the current scan in progress.
   * Returns true if a scan was actually cancelled.
   */
  cancelScan(): boolean {
    if (this._abortController && this._isScanning) {
      this._log.info(`${LOG_PREFIX} ⛔ Cancelling scan...`);
      this._abortController.abort();
      return true;
    }
    this._log.warn(`${LOG_PREFIX} No scan in progress to cancel`);
    return false;
  }

  /**
   * Probe a single specific LLM entry (for manual testing).
   */
  async probeSingle(entryId: string): Promise<LlmProbeResult | null> {
    const { getEntryById } = await import('./registry.js');
    const entry = getEntryById(entryId);
    if (!entry) return null;

    this._log.info(`${LOG_PREFIX} Probing single LLM: ${entry.name}`);
    const result = await probeLlmEndpoint(entry, this._config.testPrompt, this._config.maxLatencyMs);
    this._log.info(formatProbeResult(result));
    return result;
  }

  /**
   * Dispose the manager — cancel pending timers and clean up.
   */
  dispose(): void {
    this._cancelScheduledTimers();
    this._onDidChangeSelected.dispose();
  }

  // ─── Private ───────────────────────────────────────────────────

  /** Load configuration from VS Code settings. */
  private _loadConfig(): AutoLlmConfig {
    const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
    return {
      enabled: true, // always enabled
      searchIntervalHours: cfg.get<number>('autoLlm.searchIntervalHours', DEFAULT_AUTO_LLM_CONFIG.searchIntervalHours),
      scanIntervalHours: cfg.get<number>('autoLlm.scanIntervalHours', DEFAULT_AUTO_LLM_CONFIG.scanIntervalHours),
      maxResults: cfg.get<number>('autoLlm.maxResults', DEFAULT_AUTO_LLM_CONFIG.maxResults),
      maxLatencyMs: cfg.get<number>('autoLlm.maxLatencyMs', DEFAULT_AUTO_LLM_CONFIG.maxLatencyMs),
      testPrompt: DEFAULT_AUTO_LLM_CONFIG.testPrompt, // fixed prompt
    };
  }

  /**
   * Check if a task should run on startup.
   * @param type 'search' or 'scan'
   */
  private async _shouldRunOnStart(type: 'search' | 'scan'): Promise<boolean> {
    const key = type === 'search' ? 'free-llm-picker.autoLlm.lastSearch' : LAST_SCAN_KEY;
    const lastTime = this._context.globalState.get<number>(key, 0);
    if (lastTime === 0) return true;
    const intervalHours = type === 'search' ? this._config.searchIntervalHours : this._config.scanIntervalHours;
    return Date.now() - lastTime >= intervalHours * 60 * 60 * 1000;
  }

  /** Schedule the next periodic search (discover new free models). */
  private _scheduleNextSearch(): void {
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
    const intervalMs = this._config.searchIntervalHours * 60 * 60 * 1000;
    this._searchTimer = setTimeout(() => {
      this._log.info(`${LOG_PREFIX} Scheduled search triggered`);
      void this.searchModels();
      this._scheduleNextSearch();
    }, intervalMs);
    if (this._searchTimer && typeof this._searchTimer === 'object' && 'unref' in this._searchTimer) {
      (this._searchTimer as NodeJS.Timeout).unref();
    }
  }

  /** Schedule the next periodic scan (probe & ranking). */
  private _scheduleNextScan(): void {
    if (this._scanTimer) {
      clearTimeout(this._scanTimer);
      this._scanTimer = null;
    }
    const intervalMs = this._config.scanIntervalHours * 60 * 60 * 1000;
    this._scanTimer = setTimeout(() => {
      this._log.info(`${LOG_PREFIX} Scheduled scan triggered`);
      void this.startScan();
      this._scheduleNextScan();
    }, intervalMs);
    if (this._scanTimer && typeof this._scanTimer === 'object' && 'unref' in this._scanTimer) {
      (this._scanTimer as NodeJS.Timeout).unref();
    }
  }

  /** Cancel all pending scheduled timers. */
  private _cancelScheduledTimers(): void {
    if (this._searchTimer !== null) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
    if (this._scanTimer !== null) {
      clearTimeout(this._scanTimer);
      this._scanTimer = null;
    }
  }

  /** Save scan result to globalState and local cache. */
  private _saveResult(result: ScanResult): void {
    this._lastResult = result;
    void this._context.globalState.update(LAST_SCAN_KEY, Date.now());
    void this._context.globalState.update(LAST_RESULT_KEY, result);
    // Store all successful providers for the model picker
    this._storeAllProviders(result.ranking);
  }

  /** Set the selected LLM and fire change event. */
  private async _setSelectedLlm(result: LlmProbeResult): Promise<void> {
    const prevId = this.selectedLlmId;
    const newId = result.entry.id;

    await this._context.globalState.update(SELECTED_LLM_KEY, newId);

    // Store the selected provider info in globalState for provider to read
    await this._context.globalState.update('free-llm-picker.autoLlm.selectedProvider', {
      id: result.entry.id,
      name: result.entry.name,
      provider: result.entry.provider,
      baseUrl: result.entry.baseUrl,
      modelName: result.entry.modelName,
      score: result.compositeScore,
      authSource: result.entry.auth.source,
    });

    if (prevId !== newId) {
      this._onDidChangeSelected.fire(newId);
    }
  }

  /**
   * Build full provider list from scan result for the model picker.
   * Returns an array of provider info objects (successful only, sorted by score).
   */
  private _buildAllProviders(ranking: LlmProbeResult[]): Array<{
    id: string;
    name: string;
    provider: string;
    baseUrl: string;
    modelName: string;
    authSource: string;
    score: number;
  }> {
    // Dedup by modelName: keep the entry with the highest score
    const bestByModel = new Map<string, LlmProbeResult>();
    for (const r of ranking) {
      if (!r.success || r.compositeScore <= 0) continue;
      const existing = bestByModel.get(r.entry.modelName);
      if (!existing || r.compositeScore > existing.compositeScore) {
        bestByModel.set(r.entry.modelName, r);
      }
    }

    // Sort by score descending
    return Array.from(bestByModel.values())
      .sort((a, b) => b.compositeScore - a.compositeScore)
      .map((r) => ({
        id: r.entry.id,
        name: r.entry.name,
        provider: r.entry.provider,
        baseUrl: r.entry.baseUrl,
        modelName: r.entry.modelName,
        authSource: r.entry.auth.source,
        score: r.compositeScore,
      }));
  }

  /** Store all ranked providers in globalState for the model picker. */
  private _storeAllProviders(ranking: LlmProbeResult[]): void {
    const allProviders = this._buildAllProviders(ranking);
    void this._context.globalState.update('free-llm-picker.autoLlm.allProviders', allProviders);
  }

  /**
   * Called when the selected LLM errors out during use.
   * Auto-fallback: switch to model #2 (or #3, #4...) in the ranking.
   * Returns the newly selected provider name, or null if fallback exhausted.
   */
  async onSelectedLlmError(): Promise<string | null> {
    const currentId = this.selectedLlmId;
    const allProviders = this._context.globalState.get<Array<{
      id: string; name: string; provider: string;
      baseUrl: string; modelName: string; authSource: string; score: number;
    }>>('free-llm-picker.autoLlm.allProviders', []);

    if (allProviders.length <= 1) {
      this._log.warn(`${LOG_PREFIX} No fallback available (only 1 ranked model)`);
      this._context.globalState.update(SELECTED_LLM_KEY, null);
      this._context.globalState.update('free-llm-picker.autoLlm.selectedProvider', undefined);
      this._onDidChangeSelected.fire(null);
      return null;
    }

    // Find current rank, try next
    const currentIdx = allProviders.findIndex((p) => p.id === currentId);
    let nextIdx = currentIdx < 0 ? 0 : currentIdx + 1;

    // Try each subsequent provider until one works or we exhaust the list
    while (nextIdx < allProviders.length) {
      const next = allProviders[nextIdx];
      this._log.info(`${LOG_PREFIX} ⛔ ${currentId} failed — auto-fallback to #${nextIdx + 1}: ${next.name}`);

      await this._context.globalState.update(SELECTED_LLM_KEY, next.id);
      await this._context.globalState.update('free-llm-picker.autoLlm.selectedProvider', {
        id: next.id,
        name: next.name,
        provider: next.provider,
        baseUrl: next.baseUrl,
        modelName: next.modelName,
        score: next.score,
        authSource: next.authSource,
      });
      this._onDidChangeSelected.fire(next.id);
      return next.name;
    }

    // No fallback available
    this._log.warn(`${LOG_PREFIX} All fallbacks exhausted`);
    this._context.globalState.update(SELECTED_LLM_KEY, null);
    this._context.globalState.update('free-llm-picker.autoLlm.selectedProvider', undefined);
    this._onDidChangeSelected.fire(null);
    return null;
  }
}

// ─── Singleton ───────────────────────────────────────────────────

let _instance: AutoLlmManager | null = null;

/**
 * Get or create the singleton AutoLlmManager.
 */
export function getAutoLlmManager(
  context?: vscode.ExtensionContext,
  log?: vscode.LogOutputChannel,
): AutoLlmManager | null {
  if (_instance) return _instance;
  if (context && log) {
    _instance = new AutoLlmManager(context, log);
    return _instance;
  }
  return null;
}

/**
 * Reset the singleton (for testing).
 */
export function resetAutoLlmManager(): void {
  if (_instance) {
    _instance.dispose();
    _instance = null;
  }
}
