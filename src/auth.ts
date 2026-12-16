import * as vscode from 'vscode';
import { CONFIG_SECTION, GEMINI_KEY_SECRET } from './consts.js';

/**
 * Manages API keys — stored in VS Code SecretStorage.
 */
export class AuthManager {
  private readonly secrets: vscode.SecretStorage;

  constructor(context: vscode.ExtensionContext) {
    this.secrets = context.secrets;
  }

  // ---- Gemini API key (for image pre-analysis) ----

  async getGeminiApiKey(): Promise<string | undefined> {
    const secret = await this.secrets.get(GEMINI_KEY_SECRET);
    if (secret) return secret;
    // Fallback to environment variable (for backward compat)
    return process.env.GOOGLE_API_KEY || undefined;
  }

  async hasGeminiApiKey(): Promise<boolean> {
    const key = await this.getGeminiApiKey();
    return !!key;
  }

  async promptForGeminiApiKey(): Promise<boolean> {
    const key = await vscode.window.showInputBox({
      title: 'Google Gemini API Key',
      prompt: 'Enter your Google Gemini API Key (for image analysis). Get free key at https://aistudio.google.com/',
      password: true,
      ignoreFocusOut: true,
      placeHolder: 'AIza...',
      validateInput: (v) => (v ? undefined : 'API Key must not be empty'),
    });
    if (!key) return false;
    await this.secrets.store(GEMINI_KEY_SECRET, key);
    return true;
  }

  async deleteGeminiApiKey(): Promise<void> {
    await this.secrets.delete(GEMINI_KEY_SECRET);
  }
}
