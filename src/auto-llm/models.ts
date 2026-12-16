/**
 * Model Specs Database — technical specs of LLM models.
 *
 * Used to rank model quality based on:
 * - Parameter count (more → stronger)
 * - Context window (larger → handles more context)
 * - Coding ability (based on benchmarks + real-world results)
 *
 * Data sources:
 * - OpenRouter API (/api/v1/models → context_length)
 * - Hardcoded specs for popular models
 * - Fallback: heuristic from probe response
 */

import { LlmEntry } from './types.js';

/** Technical specs of a model. */
export interface ModelSpecs {
  /** Parameter count (billions). 0 = unknown. */
  paramsB: number;
  /** Context window size (tokens). */
  contextWindow: number;
  /** Coding ability score 0-1 based on benchmarks (HumanEval, etc.). */
  codingScore: number;
  /** Reasoning score 0-1. */
  reasoningScore: number;
  /** Overall capability score 0-1 (combined from the metrics above). */
  capabilityScore: number;
}

/**
 * Database of popular models with detailed specs.
 * Source: OpenRouter, official docs, benchmark sites.
 */
const MODEL_SPECS: Record<string, Partial<ModelSpecs>> = {
  // ── Gemini series ──
  'gemini-2.5-flash':        { paramsB: 0, contextWindow: 1_048_576, codingScore: 0.85, reasoningScore: 0.80 },
  'gemini-2.5-flash-lite':   { paramsB: 0, contextWindow: 1_048_576, codingScore: 0.75, reasoningScore: 0.70 },
  'gemini-3.5-flash':        { paramsB: 0, contextWindow: 1_048_576, codingScore: 0.88, reasoningScore: 0.85 },
  'gemini-3.1-flash-lite':   { paramsB: 0, contextWindow: 1_048_576, codingScore: 0.78, reasoningScore: 0.73 },

  // ── Groq series ──
  'llama-3.3-70b-versatile': { paramsB: 70,  contextWindow: 131_072, codingScore: 0.82, reasoningScore: 0.85 },
  'llama-3.1-8b-instant':    { paramsB: 8,   contextWindow: 131_072, codingScore: 0.65, reasoningScore: 0.60 },

  // ── OpenRouter / NVIDIA Nemotron ──
  'nvidia/nemotron-3-ultra-550b-a55b:free': { paramsB: 550, contextWindow: 1_048_576, codingScore: 0.92, reasoningScore: 0.90 },
  'nvidia/nemotron-3-super-120b-a12b:free': { paramsB: 120, contextWindow: 1_048_576, codingScore: 0.88, reasoningScore: 0.85 },
  'nvidia/nemotron-3-nano-30b-a3b:free':    { paramsB: 30,  contextWindow: 256_000,  codingScore: 0.72, reasoningScore: 0.68 },
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free': { paramsB: 30, contextWindow: 256_000, codingScore: 0.70, reasoningScore: 0.75 },

  // ── Qwen series ──
  'qwen/qwen3-coder:free':                  { paramsB: 32,  contextWindow: 131_072, codingScore: 0.85, reasoningScore: 0.78 },
  'qwen/qwen3-next-80b-a3b-instruct:free':  { paramsB: 80,  contextWindow: 262_144, codingScore: 0.88, reasoningScore: 0.85 },

  // ── Other OpenRouter free models ──
  'openai/gpt-oss-120b:free':               { paramsB: 120, contextWindow: 131_072, codingScore: 0.80, reasoningScore: 0.78 },
  'openai/gpt-oss-20b:free':                { paramsB: 20,  contextWindow: 131_072, codingScore: 0.68, reasoningScore: 0.65 },
  'google/gemma-4-26b-a4b-it:free':         { paramsB: 26,  contextWindow: 262_144, codingScore: 0.72, reasoningScore: 0.70 },
  'google/gemma-4-31b-it:free':             { paramsB: 31,  contextWindow: 262_144, codingScore: 0.74, reasoningScore: 0.72 },
  'meta-llama/llama-3.3-70b-instruct:free': { paramsB: 70,  contextWindow: 131_072, codingScore: 0.82, reasoningScore: 0.85 },
  'meta-llama/llama-3.2-3b-instruct:free':  { paramsB: 3,   contextWindow: 131_072, codingScore: 0.50, reasoningScore: 0.45 },
  'nousresearch/hermes-3-llama-3.1-405b:free': { paramsB: 405, contextWindow: 131_072, codingScore: 0.88, reasoningScore: 0.90 },

  // ── NVIDIA NIM preview ──
  'meta/llama-3.3-70b-instruct':            { paramsB: 70,  contextWindow: 128_000, codingScore: 0.82, reasoningScore: 0.85 },
  'mistralai/mistral-nemo-12b-instruct':    { paramsB: 12,  contextWindow: 128_000, codingScore: 0.68, reasoningScore: 0.65 },
  'google/gemma-2-27b-it':                 { paramsB: 27,  contextWindow: 8_192,   codingScore: 0.70, reasoningScore: 0.68 },
  'microsoft/phi-3-medium-128k-instruct':   { paramsB: 14,  contextWindow: 128_000, codingScore: 0.72, reasoningScore: 0.65 },
  'z-ai/glm-5.2':                           { paramsB: 0,   contextWindow: 128_000, codingScore: 0.80, reasoningScore: 0.78 },
  'minimaxai/minimax-m3':                   { paramsB: 0,   contextWindow: 1_048_576, codingScore: 0.82, reasoningScore: 0.78 },
};

/**
 * Parse a model name to extract the parameter count (e.g. '550b-a55b' → 550B total, 55B active).
 * Supports these patterns:
 *   - '550b-a55b'  → total=550, active=55
 *   - '70b'        → total=70,  active=70
 *   - '8x7b'       → total=56,  active=7 (MoE 8 experts)
 */
function parseModelParams(modelName: string): { totalB: number; activeB: number } {
  const lower = modelName.toLowerCase();

  // Pattern: '550b-a55b' or '550b_a55b' (total-active MoE)
  const moeMatch = lower.match(/(\d+(?:\.\d+)?)b[-_]?a(\d+(?:\.\d+)?)b/);
  if (moeMatch) {
    return { totalB: parseFloat(moeMatch[1]), activeB: parseFloat(moeMatch[2]) };
  }

  // Pattern: '8x7b' (MoE with expert count)
  const expertMatch = lower.match(/(\d+)x(\d+(?:\.\d+)?)b/);
  if (expertMatch) {
    const experts = parseInt(expertMatch[1]);
    const perExpert = parseFloat(expertMatch[2]);
    return { totalB: experts * perExpert, activeB: perExpert };
  }

  // Pattern: simple '70b' or '70b-instruct'
  const simpleMatch = lower.match(/(\d+(?:\.\d+)?)b/);
  if (simpleMatch) {
    const val = parseFloat(simpleMatch[1]);
    return { totalB: val, activeB: val };
  }

  return { totalB: 0, activeB: 0 };
}

/**
 * Look up model specs.
 * Priority: hardcoded database → model name pattern → OpenRouter context_length → fallback.
 */
export function getModelSpecs(modelName: string, contextLength?: number): ModelSpecs {
  // 1. Try exact match
  let known = MODEL_SPECS[modelName];

  // 2. Try without :free suffix
  if (!known && modelName.endsWith(':free')) {
    known = MODEL_SPECS[modelName.replace(/:free$/, '')];
  }

  // 3. Try with :free suffix
  if (!known) {
    known = MODEL_SPECS[`${modelName}:free`];
  }

  if (known) {
    const capabilityScore = computeCapabilityScore(
      known.paramsB ?? 0,
      known.contextWindow ?? contextLength ?? 4096,
      known.codingScore ?? 0.5,
      known.reasoningScore ?? 0.5,
    );
    return {
      paramsB: known.paramsB ?? 0,
      contextWindow: known.contextWindow ?? contextLength ?? 4096,
      codingScore: known.codingScore ?? 0.5,
      reasoningScore: known.reasoningScore ?? 0.5,
      capabilityScore,
    };
  }

  // 4. Parse the model name to get params
  const { totalB, activeB } = parseModelParams(modelName);

  // 5. Use context_length from the OpenRouter API (if any), combined with params from the model name
  const ctx = contextLength ?? 4096;
  const codingScore = totalB >= 100 ? 0.75 : totalB >= 30 ? 0.65 : 0.50;
  const reasoningScore = totalB >= 100 ? 0.75 : totalB >= 30 ? 0.65 : 0.50;
  const capabilityScore = computeCapabilityScore(totalB, ctx, codingScore, reasoningScore);
  return {
    paramsB: totalB,
    contextWindow: ctx,
    codingScore,
    reasoningScore,
    capabilityScore,
  };
}

/**
 * Compute the overall capability score from the metrics.
 *
 * Formula:
 *   - paramsScore: log-scale, 100B ~ 1.0, 1B ~ 0.3
 *   - contextScore: log-scale, 1M ~ 1.0, 4K ~ 0.2
 *   - codingScore: from the database or heuristic
 *   - reasoningScore: from the database or heuristic
 *
 *   capability = params × 0.25 + context × 0.15 + coding × 0.35 + reasoning × 0.25
 */
function computeCapabilityScore(
  paramsB: number,
  contextWindow: number,
  codingScore: number,
  reasoningScore: number,
): number {
  // Parameter score: log scale (paramsB + 1)
  const paramsScore = paramsB > 0 ? Math.min(1, Math.log10(paramsB + 1) / 3) : 0;

  // Context window score: log scale
  const contextScore = Math.min(1, Math.log10(contextWindow / 1000) / 3);

  // Weighted combination
  const score = paramsScore * 0.25 + contextScore * 0.15 + codingScore * 0.35 + reasoningScore * 0.25;

  return Math.min(1, Math.max(0, score));
}

/**
 * Enrich a quality score with model specs.
 * Combined: heuristic from probe response (30%) + capability score (70%).
 *
 * Capability score is based on:
 * - Parameter count (larger → stronger general reasoning)
 * - Context window (larger → handles more context)
 * - Coding benchmark score (coded toward coding)
 * - Reasoning benchmark score
 *
 * The heuristic (length + keywords) plays only a secondary role —
 * avoiding a weak model that writes a lot being rated higher than a strong model.
 */
export function enrichQualityScore(
  modelName: string,
  heuristicQuality: number,
  contextLength?: number,
): number {
  const specs = getModelSpecs(modelName, contextLength);
  // Heuristic from response: 30%, capability from specs: 70%
  const combined = heuristicQuality * 0.3 + specs.capabilityScore * 0.7;
  return Math.min(1, Math.max(0, combined));
}
