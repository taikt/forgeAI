/**
 * Shared constants for FreeModel Picker extension.
 */
import * as vscode from 'vscode';

export const CONFIG_SECTION = 'free-llm-picker';

/** SecretStorage key storing the Google Gemini API key (used for image analysis). */
export const GEMINI_KEY_SECRET = 'free-llm-picker.geminiApiKey';

/** Vendor string registered with the VS Code Language Model API. */
export const VENDOR = 'free-llm-picker';

/** Model ID for auto-LLM selected model (dynamic). */
export const AUTO_LLM_SELECTED_ID = 'auto-llm-selected';

/** Prefix for auto-LLM individual model IDs in the picker (e.g. auto-llm.groq-llama-3.3-70b). */
export const AUTO_LLM_PREFIX = 'auto-llm.';
