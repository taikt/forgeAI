/**
 * Free LLM Registry — list of free LLM endpoints that can be probed.
 *
 * Each entry describes one free model, callable through an OpenAI-compatible API.
 * The registry can be extended by adding new entries.
 *
 * Model sources:
 * - OpenRouter free models: https://openrouter.ai/models?order=newest&q=free
 * - Groq free tier: https://console.groq.com/docs/models
 */

import { LlmEntry } from './types.js';

/**
 * List of free LLM endpoints supporting OpenAI-compatible chat completions.
 *
 * Priorities:
 * - Completely free models (no API key needed)
 * - Models with a free tier (a free API key registration required)
 * - High speed, good quality
 */
export const FREE_LLM_REGISTRY: LlmEntry[] = [
  // ── Google Gemini (free tier via OpenAI-compatible endpoint) ──────
  // Endpoint: https://ai.google.dev/gemini-api/docs/openai
  // Auth: Authorization: Bearer header with free API key from https://aistudio.google.com/
  // Free models (July 2026): Flash & Lite series; 2.0 Flash has been shut down.
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    provider: 'Google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    modelName: 'gemini-2.5-flash',
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.geminiApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    enabled: true,
    tags: ['vision', 'quality', 'reasoning', 'free'],
    notes: 'Google Gemini 2.5 Flash — free tier, 10-15 RPM, 1M context. Recommended primary model',
  },
  {
    id: 'gemini-2.5-flash-lite',
    name: 'Gemini 2.5 Flash Lite',
    provider: 'Google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    modelName: 'gemini-2.5-flash-lite',
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.geminiApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    enabled: true,
    tags: ['vision', 'fast', 'free'],
    notes: 'Google Gemini 2.5 Flash Lite — free tier, 500 RPD, 1M context. Fast & cheap',
  },
  {
    id: 'gemini-3.5-flash',
    name: 'Gemini 3.5 Flash',
    provider: 'Google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    modelName: 'gemini-3.5-flash',
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.geminiApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    enabled: true,
    tags: ['vision', 'quality', 'free'],
    notes: 'Google Gemini 3.5 Flash — free tier, 5-15 RPM, 1M context. Newest, good quality',
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash Lite',
    provider: 'Google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    modelName: 'gemini-3.1-flash-lite',
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.geminiApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    enabled: true,
    tags: ['vision', 'fast', 'free'],
    notes: 'Google Gemini 3.1 Flash Lite — free tier, 500 RPD, 1M context. Well worth using',
  },

  // ── Groq (free tier — fastest inference via LPU) ──────────────────
  // Get free key: https://console.groq.com/keys
  // Models: https://console.groq.com/docs/models
  {
    id: 'groq-llama-3.3-70b',
    name: 'Llama 3.3 70B (Groq)',
    provider: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
    modelName: 'llama-3.3-70b-versatile',
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.groqApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    enabled: true,
    tags: ['fast', 'quality', 'coding', 'free'],
    notes: 'Groq LPU — up to 800 tok/s, 30 req/min free, best speed/quality ratio',
  },
  {
    id: 'groq-llama-3.1-8b',
    name: 'Llama 3.1 8B (Groq)',
    provider: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
    modelName: 'llama-3.1-8b-instant',
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.groqApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    enabled: true,
    tags: ['fast', 'lightweight', 'free'],
    notes: 'Groq — Llama 3.1 8B Instant, fastest option, lightweight',
  },


  // ── OpenRouter (free models) ──────────────────────────────────────
  // Get free key: https://openrouter.ai/keys
  // Free models: https://openrouter.ai/models?order=newest&q=free
  {
    id: 'openrouter-nemotron-3-ultra',
    name: 'Nemotron 3 Ultra 550B (OpenRouter)',
    provider: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    modelName: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    contextLength: 1_048_576,
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.openrouterApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    extraHeaders: {
      'HTTP-Referer': 'https://github.com/taikt/free-llm-picker',
      'X-Title': 'FreeModel Picker Auto-LLM',
    },
    enabled: true,
    tags: ['free', 'powerful', 'reasoning', '1M-context'],
    notes: 'NVIDIA Nemotron 3 Ultra 550B — free on OpenRouter, 1M context, very powerful',
  },
  {
    id: 'openrouter-nemotron-3-super',
    name: 'Nemotron 3 Super 120B (OpenRouter)',
    provider: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    modelName: 'nvidia/nemotron-3-super-120b-a12b:free',
    contextLength: 1_048_576,
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.openrouterApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    extraHeaders: {
      'HTTP-Referer': 'https://github.com/taikt/free-llm-picker',
      'X-Title': 'FreeModel Picker Auto-LLM',
    },
    enabled: true,
    tags: ['free', 'powerful', 'reasoning', '1M-context'],
    notes: 'NVIDIA Nemotron 3 Super 120B — free on OpenRouter, 1M context',
  },
  {
    id: 'openrouter-qwen3-coder',
    name: 'Qwen 3 Coder (OpenRouter) ✨FREE',
    provider: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    modelName: 'qwen/qwen3-coder:free',
    contextLength: 131_072,
    auth: {
      method: 'api-key',
      source: 'setting:free-llm-picker.autoLlm.openrouterApiKey',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
    },
    extraHeaders: {
      'HTTP-Referer': 'https://github.com/taikt/free-llm-picker',
      'X-Title': 'FreeModel Picker Auto-LLM',
    },
    enabled: true,
    tags: ['free', 'coding', 'quality'],
    notes: 'Qwen 3 Coder 32B — free on OpenRouter, requires an OpenRouter API key (free). Sign up at https://openrouter.ai/keys',
  },
];

/**
 * Get all enabled LLM entries from the registry.
 * Filters out disabled entries.
 */
export function getEnabledCandidates(): LlmEntry[] {
  return FREE_LLM_REGISTRY.filter((entry) => entry.enabled);
}

/**
 * Get an entry by its ID.
 */
export function getEntryById(id: string): LlmEntry | undefined {
  return FREE_LLM_REGISTRY.find((entry) => entry.id === id);
}

/**
 * Get entries filtered by tags.
 */
export function getEntriesByTag(tag: string): LlmEntry[] {
  return FREE_LLM_REGISTRY.filter((entry) => entry.tags?.includes(tag));
}

/**
 * Count total entries and enabled entries.
 */
export function getRegistryStats(): { total: number; enabled: number } {
  return {
    total: FREE_LLM_REGISTRY.length,
    enabled: FREE_LLM_REGISTRY.filter((e) => e.enabled).length,
  };
}
