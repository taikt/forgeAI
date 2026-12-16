/**
 * Registry File — manages the `auto-llm-registry.json` config file
 * stored in the extension's globalStoragePath.
 *
 * This file contains the list of LLM models to scan (hardcoded + discovered).
 * Users can edit this file manually to add/remove models.
 *
 * When the file does not exist, the hardcoded registry (FREE_LLM_REGISTRY) is used as the default.
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { LlmEntry, LlmAuthConfig, type LlmAuthMethod } from './types.js';
import { FREE_LLM_REGISTRY } from './registry.js';

const CONFIG_SECTION = 'free-llm-picker';
const REGISTRY_FILENAME = 'auto-llm-registry.json';

/** Serialisable format stored in the file. */
interface RegistryFileData {
  version: number;
  lastUpdated: string;
  source: 'default' | 'discovered' | 'user-edited';
  description: string;
  models: SerializedEntry[];
}

/** Serialised LlmEntry — like LlmEntry but using only JSON-safe types. */
interface SerializedEntry {
  id: string;
  name: string;
  provider: string;
  baseUrl: string;
  modelName: string;
  contextLength?: number;
  auth: { method: string; source: string; headerName?: string; headerPrefix?: string };
  extraHeaders?: Record<string, string>;
  enabled: boolean;
  tags?: string[];
  notes?: string;
}

/** Get the path to the registry file. */
function getRegistryFilePath(): string {
  try {
    const ext = vscode.extensions.getExtension('taikt.free-llm-picker');
    if (ext?.extensionUri) {
      const storagePath = path.join(ext.extensionUri.fsPath, '..', 'auto-llm-registry.json');
      // Use globalStoragePath from context if available
      return storagePath;
    }
  } catch { /* fallback */ }
  return path.join(__dirname, '..', '..', REGISTRY_FILENAME);
}

/** Get a proper storage path from ExtensionContext. */
let _context: vscode.ExtensionContext | null = null;

export function initRegistryFile(context: vscode.ExtensionContext): void {
  _context = context;
}

function getStoragePath(): string {
  if (_context) {
    return path.join(_context.globalStorageUri.fsPath, REGISTRY_FILENAME);
  }
  return getRegistryFilePath();
}

/** Get the full path to the registry file (for display / open commands). */
export function getRegistryFileFullPath(): string {
  return getStoragePath();
}

/**
 * Log output channel.
 */
let _log: ((msg: string) => void) | null = null;
export function setLogOutput(log: (msg: string) => void): void {
  _log = log;
}
function log(msg: string): void {
  _log?.(`[RegistryFile] ${msg}`);
}

/**
 * Serialise LlmEntry[] → SerializedEntry[].
 */
function serialiseModels(models: LlmEntry[]): SerializedEntry[] {
  return models.map((m) => ({
    id: m.id,
    name: m.name,
    provider: m.provider,
    baseUrl: m.baseUrl,
    modelName: m.modelName,
    contextLength: m.contextLength,
    auth: {
      method: m.auth.method,
      source: m.auth.source,
      headerName: m.auth.headerName,
      headerPrefix: m.auth.headerPrefix,
    },
    extraHeaders: m.extraHeaders,
    enabled: m.enabled,
    tags: m.tags,
    notes: m.notes,
  }));
}

/**
 * Deserialise SerializedEntry[] → LlmEntry[].
 */
function deserialiseModels(data: SerializedEntry[]): LlmEntry[] {
  return data.map((s) => ({
    id: s.id,
    name: s.name,
    provider: s.provider,
    baseUrl: s.baseUrl,
    modelName: s.modelName,
    contextLength: s.contextLength,
    auth: {
      method: s.auth.method as LlmAuthConfig['method'],
      source: s.auth.source,
      headerName: s.auth.headerName,
      headerPrefix: s.auth.headerPrefix,
    },
    extraHeaders: s.extraHeaders,
    enabled: s.enabled,
    tags: s.tags,
    notes: s.notes,
  }));
}

/**
 * Load the registry from file.
 * If file doesn't exist, initialise with hardcoded FREE_LLM_REGISTRY.
 */
export async function loadRegistry(): Promise<LlmEntry[]> {
  const filePath = getStoragePath();

  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const data = JSON.parse(content) as RegistryFileData;
      if (data.models && Array.isArray(data.models)) {
        const entries = deserialiseModels(data.models);
        log(`Loaded ${entries.length} models from ${filePath}`);
        return entries;
      }
    }
  } catch (err) {
    log(`Failed to load registry file: ${err instanceof Error ? err.message : String(err)}`);
  }

  // File not found → initialise with hardcoded registry
  log(`Registry file not found — initialising with ${FREE_LLM_REGISTRY.length} hardcoded models`);
  await saveRegistry(FREE_LLM_REGISTRY, 'default');
  return [...FREE_LLM_REGISTRY];
}

/**
 * Save models to registry file.
 */
export async function saveRegistry(
  models: LlmEntry[],
  source: 'default' | 'discovered' | 'user-edited' = 'discovered',
): Promise<void> {
  const filePath = getStoragePath();

  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const data: RegistryFileData = {
      version: 1,
      lastUpdated: new Date().toISOString(),
      source,
      description: source === 'default'
        ? 'Built-in model registry'
        : source === 'discovered'
          ? 'Auto-discovered from web sources'
          : 'User-edited model list',
      models: serialiseModels(models),
    };

    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
    log(`Saved ${models.length} models to ${filePath} (source: ${source})`);
  } catch (err) {
    log(`Failed to save registry file: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Normalise auth source: update to use secret: over setting: for known keys.
 * User may have set Gemini key via "Set Gemini API Key" command → SecretStorage,
 * but the registry file may have been saved with setting: source.
 */
function normaliseAuthSource(auth: LlmAuthConfig): LlmAuthConfig {
  // Gemini: migrate old configs (secret → setting, x-goog-api-key → Authorization: Bearer)
  const isOldGemini = auth.source === 'secret:free-llm-picker.geminiApiKey' || auth.headerName === 'x-goog-api-key';
  if (isOldGemini) {
    return {
      ...auth,
      method: 'api-key' as const,
      source: 'setting:free-llm-picker.autoLlm.geminiApiKey' as const,
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    };
  }
  return auth;
}

/**
 * Merge discovered models into the existing registry.
 * - New models (by modelName) are appended
 * - Existing models keep their `enabled` state BUT get updated auth config
 *   (so hardcoded registry changes propagate to saved file)
 */
export function mergeDiscovered(
  existing: LlmEntry[],
  discovered: LlmEntry[],
): LlmEntry[] {
  const existingMap = new Map(existing.map((e) => [e.modelName, e]));
  const result = existing.map((e) => ({
    ...e,
    auth: normaliseAuthSource(e.auth),
  }));
  let updatedCount = 0;

  for (const d of discovered) {
    const existingEntry = existingMap.get(d.modelName);
    if (!existingEntry) {
      // New model — add as enabled
      result.push(d);
    }
    // If already exists, keep existing (preserves user's enabled/disabled state)
  }

  log(`Merge: ${existing.length} existing + ${discovered.length} discovered → ${result.length} total (${updatedCount} auth updates)`);
  return result;
}

/** File extensions that are not model names. */
const INVALID_EXTENSIONS = new Set([
  '.py', '.js', '.ts', '.json', '.md', '.png', '.jpg', '.svg', '.ico',
  '.xml', '.yaml', '.sh', '.go', '.java', '.cpp', '.css', '.html',
  '.lock', '.log', '.gitignore', '.gradle', '.sql', '.db', '.env',
]);

/** Generic prefixes that are not model providers. */
const GENERIC_PREFIXES = new Set([
  'auto', 'assets', 'native', 'src', 'lib', 'dist', 'build', 'test',
  'docs', 'scripts', 'tools', 'utils', 'config', 'public', 'static',
  'node_modules', 'vendor', 'packages', 'apps', 'app', 'tweet_bot',
]);

/** Check whether a model name is valid (not a file path, generic word, etc.). */
function isRegistryModelValid(name: string): boolean {
  if (!name.includes('/')) return true; // single name is fine (e.g. gemini-2.5-flash)
  const parts = name.split('/');
  const prefix = parts[0].toLowerCase();
  const afterSlash = parts.slice(1).join('/');

  // File extension → invalid
  for (const ext of INVALID_EXTENSIONS) {
    if (afterSlash.endsWith(ext)) return false;
  }
  // Generic prefix → invalid
  if (GENERIC_PREFIXES.has(prefix)) return false;
  // No number/hyphen after slash → likely not a real model
  if (!/[\d-]/.test(afterSlash) && afterSlash.length > 15) return false;
  return true;
}

/**
 * Load the registry from file, merge with hardcoded defaults to apply auth fixes.
 * Also removes invalid models (file paths, generic names) on load.
 */
export async function loadAndMergeWithDefaults(): Promise<LlmEntry[]> {
  const { FREE_LLM_REGISTRY } = await import('./registry.js');
  let models = await loadRegistry();

  // Clean up: remove entries with an invalid modelName (file paths, generic words)
  const before = models.length;
  models = models.filter((m) => isRegistryModelValid(m.modelName));
  if (models.length < before) {
    log(`Cleaned up ${before - models.length} invalid model(s) from registry`);
    await saveRegistry(models, 'user-edited');
  }

  // Apply hardcoded auth sources to saved models (for migration)
  const defaults = new Map(FREE_LLM_REGISTRY.map((m) => [m.modelName, m]));
  let changed = false;
  models = models.map((m) => {
    const def = defaults.get(m.modelName);
    if (def && (def.auth.source !== m.auth.source || def.auth.method !== m.auth.method)) {
      changed = true;
      return { ...m, auth: def.auth };
    }
    return m;
  });

  if (changed) {
    log('Auth sources updated from hardcoded defaults — saving');
    await saveRegistry(models, 'user-edited');
  }

  return models;
}

/**
 * Reset registry file to hardcoded defaults.
 */
export async function resetToDefaults(): Promise<LlmEntry[]> {
  await saveRegistry(FREE_LLM_REGISTRY, 'default');
  return [...FREE_LLM_REGISTRY];
}

/**
 * Enable/disable a model by ID.
 */
export async function toggleModel(models: LlmEntry[], modelId: string): Promise<LlmEntry[]> {
  const updated = models.map((m) =>
    m.id === modelId ? { ...m, enabled: !m.enabled } : m,
  );
  await saveRegistry(updated, 'user-edited');
  return updated;
}
