/**
 * Secrets resolver — fetches credentials from multiple sources.
 *
 * This module needs an ExtensionContext to access SecretStorage.
 * Call initSecrets(context) once at extension activation.
 */

import * as vscode from 'vscode';

const CONFIG_SECTION = 'free-llm-picker';

let _context: vscode.ExtensionContext | null = null;

const credentialCache = new Map<string, string | null>();

/** Initialize with ExtensionContext — call once at activation. */
export function initSecrets(context: vscode.ExtensionContext): void {
  _context = context;
  credentialCache.clear();
}

/** Clear internal cache. */
export function clearCredentialCache(): void {
  credentialCache.clear();
}

/**
 * Resolve a credential from a source string.
 *
 * Source format:
 *   'secret:<key>'         → VS Code SecretStorage.get(key)
 *   'setting:<configPath>' → VS Code workspace.getConfiguration().get()
 *   'env:<envVar>'         → process.env[envVar]
 *   'literal:<value>'      → literal value (empty for no-auth)
 */
export async function getCredentials(source: string): Promise<string | null> {
  const cached = credentialCache.get(source);
  if (cached !== undefined) return cached;

  let result: string | null = null;

  try {
    if (source.startsWith('secret:')) {
      const key = source.slice(7);
      if (_context) {
        result = (await _context.secrets.get(key)) ?? null;
      }
    } else if (source.startsWith('setting:')) {
      const configPath = source.slice(8);
      const parts = configPath.split('.');
      const configKey = parts[0] === CONFIG_SECTION
        ? parts.slice(1).join('.')
        : parts.join('.');
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      result = config.get<string>(configKey) ?? null;
    } else if (source.startsWith('env:')) {
      const envVar = source.slice(4);
      result = process.env[envVar] ?? null;
    } else if (source.startsWith('literal:')) {
      result = source.slice(8) || '';
    }
  } catch {
    result = null;
  }

  credentialCache.set(source, result);
  return result;
}

/**
 * Store a credential in VS Code SecretStorage.
 * Returns true if successful.
 */
export async function storeSecret(key: string, value: string): Promise<boolean> {
  if (!_context) return false;
  try {
    await _context.secrets.store(key, value);
    credentialCache.set(`secret:${key}`, value);
    return true;
  } catch {
    return false;
  }
}
