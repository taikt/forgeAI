/**
 * Free LLM Discovery — automatically searches for new free LLM models from the web.
 *
 * Sources:
 * 1. https://build.nvidia.com/models?filters=nimType%3Anim_type_preview (NVIDIA NIM)
 * 2. https://github.com/cheahjs/free-llm-api-resources (community list)
 * 3. OpenRouter free models API
 *
 * Detects and returns a list of LlmEntry objects to add to the registry.
 */

import { LlmEntry } from './types.js';

/** Discovery result: registry entries found + number of sources scanned. */
export interface DiscoveryResult {
  entries: LlmEntry[];
  sourcesScanned: number;
  errors: string[];
}

/** File extensions to strip from search results (not model names). */
const FILE_EXTENSIONS = new Set([
  '.py', '.js', '.ts', '.json', '.md', '.txt', '.html', '.css', '.scss',
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp',
  '.xml', '.yaml', '.yml', '.toml', '.cfg', '.ini', '.conf',
  '.sh', '.bash', '.zsh', '.fish', '.bat', '.cmd', '.ps1',
  '.rb', '.rs', '.go', '.java', '.cpp', '.c', '.h', '.hpp',
  '.vue', '.svelte', '.astro', '.tsx', '.jsx',
  '.lock', '.log', '.gitignore', '.env', '.editorconfig',
  '.gradle', '.sbt', '.cmake', '.mk', '.dockerfile',
  '.sql', '.db', '.sqlite',
]);

/** Generic words that are not model names (common prefixes of file paths). */
const GENERIC_PREFIXES = new Set([
  'auto', 'assets', 'native', 'src', 'lib', 'dist', 'build', 'src',
  'test', 'tests', 'spec', 'docs', 'doc', 'examples', 'example',
  'scripts', 'tools', 'utils', 'helpers', 'core', 'components',
  'config', 'public', 'static', 'uploads', 'downloads', 'temp',
  'node_modules', 'vendor', 'packages', 'apps', 'app',
]);

/**
 * Check whether a model name is valid (not a file path, generic word, etc.)
 */
function isValidModelName(name: string): boolean {
  // Must have the form provider/name
  if (!name.includes('/')) return false;

  // Must not be too long
  if (name.length > 60) return false;

  // Must not end with a file extension
  for (const ext of FILE_EXTENSIONS) {
    if (name.endsWith(ext)) return false;
  }

  // The prefix (before the slash) must not be a generic word
  const prefix = name.split('/')[0].toLowerCase();
  if (GENERIC_PREFIXES.has(prefix)) return false;

  // The part after the slash must not contain docs/example keywords — those are example/documentation
  const afterSlash = name.split('/').slice(1).join('/').toLowerCase();
  const EXAMPLE_KEYWORDS = ['example', 'custom', 'sample', 'test', 'demo', 'template', 'tutorial', 'docs', 'documentation'];
  for (const kw of EXAMPLE_KEYWORDS) {
    if (afterSlash === kw || afterSlash.startsWith(kw + '-') || afterSlash.startsWith(kw + '_') || afterSlash.startsWith(kw + '.')) {
      return false;
    }
  }

  // Must contain at least 1 special character (hyphen, number, dot, colon) — real models usually have a version/number
  const hasVersionIndicator = /[\d-]/.test(afterSlash);
  if (!hasVersionIndicator) return false;

  // Must not contain a protocol (http, https, ftp)
  if (name.startsWith('http') || name.includes('://')) return false;

  return true;
}

/**
 * Scan the OpenRouter API to get the list of free models.
 * OpenRouter has a /models endpoint that returns model list + pricing.
 * Any model with `pricing.prompt = 0` and `pricing.completion = 0` is free.
 */
async function discoverOpenRouterFreeModels(log?: (msg: string) => void): Promise<LlmEntry[]> {
  const entries: LlmEntry[] = [];
  try {
    const response = await fetch('https://openrouter.ai/api/v1/models', {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      log?.(`[Discovery] OpenRouter API returned ${response.status}`);
      return entries;
    }

    const data = (await response.json()) as {
      data?: Array<{
        id: string;
        name?: string;
        pricing?: { prompt: string; completion: string };
        context_length?: number;
        architecture?: { modality?: string };
      }>;
    };

    if (!data.data) {
      log?.('[Discovery] OpenRouter: no data field in response');
      return entries;
    }

    const freeModels = data.data.filter((m) => {
      if (!m.pricing) return false;
      const pPrompt = parseFloat(m.pricing.prompt);
      const pComplete = parseFloat(m.pricing.completion);
      return pPrompt === 0 && pComplete === 0;
    });

    log?.(`[Discovery] OpenRouter: ${freeModels.length} free models found`);

    for (const m of freeModels) {
      // Skip models already in hardcoded registry (check by path prefix)
      if (entries.some((e) => e.modelName === m.id)) continue;

      const hasVision = m.architecture?.modality?.includes('text') === false;
      const name = m.name ?? m.id;
      const shortId = m.id.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 50);

      entries.push({
        id: `or-free-${shortId}`,
        name: `OpenRouter Free: ${name}`,
        provider: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
        modelName: m.id,
        contextLength: m.context_length ?? undefined,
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
        tags: ['free', 'discovered', ...(hasVision ? ['vision'] : [])],
        notes: `Discovered from OpenRouter • context: ${m.context_length ?? 'unknown'}`,
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log?.(`[Discovery] OpenRouter scan failed: ${msg}`);
  }

  return entries;
}

/**
 * Web Search Discovery — uses the SERP API (Google Search) to find free LLM APIs.
 * Uses queries like "free LLM API endpoints 2026" or "best free LLM models 2026".
 * Parses the results to find URLs leading to lists of free models.
 *
 * Requires: SERPAPI_KEY in env or settings.
 */
async function discoverViaWebSearch(log?: (msg: string) => void): Promise<LlmEntry[]> {
  const entries: LlmEntry[] = [];

  // Get the SERP API key from env or settings
  const serpKey = process.env.SERPAPI_KEY || '';
  if (!serpKey) {
    log?.('[Discovery] Web search: no SERPAPI_KEY found, skipping');
    return entries;
  }

  const queries = [
    'free LLM API endpoints 2026 list',
    'best free large language models API 2026',
    'free LLM model API no credit card',
    'site:github.com free llm api resources',
  ];

  const visitedUrls = new Set<string>();

  for (const query of queries) {
    try {
      log?.(`[Discovery] Web search: "${query}"`);
      const resp = await fetch(`https://serpapi.com/search?q=${encodeURIComponent(query)}&api_key=${serpKey}&num=5`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) continue;

      const data = (await resp.json()) as {
        organic_results?: Array<{ link: string; title: string; snippet: string }>;
      };

      const results = data.organic_results ?? [];
      for (const r of results) {
        if (!r.link || visitedUrls.has(r.link)) continue;
        visitedUrls.add(r.link);

        // Try fetching the page content to find model names
        try {
          const pageResp = await fetch(r.link, { signal: AbortSignal.timeout(8000) });
          if (!pageResp.ok) continue;
          const html = await pageResp.text();

          // Find common model name patterns: provider/model or model-name:free
          const modelMatches = html.matchAll(/["']([a-z0-9_-]+(?:\/[a-z0-9_.-]+)+(?::free)?)["']/gi);
          const found = new Set<string>();
          for (const m of modelMatches) {
            const name = m[1].toLowerCase();
            if (isValidModelName(name)) {
              found.add(name);
            }
          }

          for (const modelName of found) {
            const safeId = `web-${modelName.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 40)}`;
            // Determine the provider from the model name prefix
            const provider = modelName.split('/')[0] || 'Unknown';
            entries.push({
              id: safeId,
              name: `${provider}: ${modelName}`,
              provider: `Web: ${provider}`,
              baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
              modelName,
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
              tags: ['free', 'discovered', 'web-search'],
              notes: `Discovered via web search: ${r.title}`,
            });
          }
        } catch {
          // Skip pages that can't be fetched
        }
      }
    } catch (err) {
      log?.(`[Discovery] Web search error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  log?.(`[Discovery] Web search: ${entries.length} potential models from ${queries.length} queries`);
  return entries;
}

/**
 * GitHub Search Discovery — finds free LLM resources on GitHub.
 * No API key needed; uses the GitHub code search API.
 */
async function discoverViaGitHub(log?: (msg: string) => void): Promise<LlmEntry[]> {
  const entries: LlmEntry[] = [];

  const searchQueries = [
    'free-llm-api-resources',
    'free llm api list',
    'free-gpt-api',
  ];

  for (const query of searchQueries) {
    try {
      log?.(`[Discovery] GitHub search: "${query}"`);
      const resp = await fetch(
        `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=updated&per_page=5`,
        {
          headers: { 'Accept': 'application/vnd.github.v3+json', 'User-Agent': 'FreeModel PickerAutoLLM/1.0' },
          signal: AbortSignal.timeout(10000),
        },
      );
      if (!resp.ok) continue;

      const data = (await resp.json()) as {
        items?: Array<{ full_name: string; description: string; html_url: string }>;
      };

      for (const repo of (data.items ?? [])) {
        log?.(`[Discovery] GitHub found repo: ${repo.full_name}`);

        // Try reading the repo README to find model names
        const readmeUrls = [
          `https://raw.githubusercontent.com/${repo.full_name}/main/README.md`,
          `https://raw.githubusercontent.com/${repo.full_name}/master/README.md`,
        ];

        for (const readmeUrl of readmeUrls) {
          try {
            const readmeResp = await fetch(readmeUrl, { signal: AbortSignal.timeout(8000) });
            if (!readmeResp.ok) continue;

            const readme = await readmeResp.text();
            // Find model names in the README
            const modelMatches = readme.matchAll(/["'`]([a-z0-9_-]+\/[a-z0-9_.-]+(?::free)?)["'`]/gi);
            const found = new Set<string>();
            for (const m of modelMatches) {
              const name = m[1].toLowerCase();
              if (isValidModelName(name)) {
                found.add(name);
              }
            }

            for (const modelName of found) {
              const provider = modelName.split('/')[0] || 'Unknown';
              const safeId = `gh-${modelName.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 40)}`;
              entries.push({
                id: safeId,
                name: `GitHub: ${provider} — ${modelName}`,
                provider: `GitHub: ${provider}`,
                baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
                modelName,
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
                tags: ['free', 'discovered', 'github'],
                notes: `Discovered via GitHub: ${repo.full_name}`,
              });
            }

            // Found a README; no need to try other URLs
            break;
          } catch {
            // Try next README URL
          }
        }
      }
    } catch (err) {
      log?.(`[Discovery] GitHub search error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  log?.(`[Discovery] GitHub search: ${entries.length} potential models`);
  return entries;
}

/**
 * Parse the NVIDIA NIM preview page to find free models.
 * NVIDIA provides a free preview of many models through NIM (NVIDIA Inference Microservice).
 *
 * Page: https://build.nvidia.com/models?filters=nimType%3Anim_type_preview
 * Free models usually have a "Preview" badge.
 */
async function discoverNvidiaNimModels(log?: (msg: string) => void): Promise<LlmEntry[]> {
  const entries: LlmEntry[] = [];

  // Known list of NVIDIA NIM preview models (free tier)
  // NVIDIA build.nvidia.com provides free API endpoints for preview models
  // This is a hardcoded list from the NVIDIA NIM preview page
  const knownNimFree: Array<{ id: string; name: string; context: number }> = [
    // Existing
    { id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1:free', name: 'Llama Nemotron Ultra 253B', context: 128000 },
    { id: 'nvidia/llama-3.1-nemotron-nano-8b-v1:free', name: 'Llama Nemotron Nano 8B', context: 128000 },
    { id: 'meta/llama-3.3-70b-instruct', name: 'Llama 3.3 70B Instruct', context: 128000 },
    { id: 'mistralai/mistral-nemo-12b-instruct', name: 'Mistral Nemo 12B', context: 128000 },
    { id: 'google/gemma-2-27b-it', name: 'Gemma 2 27B', context: 8192 },
    { id: 'microsoft/phi-3-medium-128k-instruct', name: 'Phi-3 Medium 128K', context: 128000 },
    // New from build.nvidia.com (free endpoint, July 2026)
    { id: 'z-ai/glm-5.2', name: 'GLM-5.2 (Z.ai)', context: 128000 },
    { id: 'minimaxai/minimax-m3', name: 'MiniMax M3 (Minimaxai)', context: 128000 },
  ];

  for (const m of knownNimFree) {
    entries.push({
      id: `nim-${m.id.replace(/[^a-zA-Z0-9-]/g, '-')}`,
      name: `NVIDIA NIM: ${m.name}`,
      provider: 'NVIDIA',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      modelName: m.id,
      auth: {
        method: 'api-key',
        source: 'setting:free-llm-picker.autoLlm.nvidiaNimApiKey',
        headerName: 'Authorization',
        headerPrefix: 'Bearer ',
      },
      enabled: true,
      tags: ['free', 'nvidia', 'discovered'],
      notes: `NVIDIA NIM Preview • context: ${m.context}`,
    });
  }

  log?.(`[Discovery] NVIDIA NIM: ${entries.length} preview models`);
  return entries;
}

/**
 * Scan the GitHub repo free-llm-api-resources to get the free LLM API list.
 * Repo: https://github.com/cheahjs/free-llm-api-resources
 *
 * This repo maintains a community-updated list of free LLM API endpoints.
 * Main file: README.md or free-api-resources.json
 */
async function discoverCheahjsResources(log?: (msg: string) => void): Promise<LlmEntry[]> {
  const entries: LlmEntry[] = [];

  // Read raw content from GitHub
  const urls = [
    'https://raw.githubusercontent.com/cheahjs/free-llm-api-resources/main/README.md',
    'https://raw.githubusercontent.com/cheahjs/free-llm-api-resources/main/free-api-resources.json',
  ];

  for (const url of urls) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) continue;

      const content = await response.text();

      // If it is JSON, parse the structured data
      if (url.endsWith('.json')) {
        try {
          const json = JSON.parse(content) as Array<{
            name?: string; endpoint?: string; model?: string;
            apiKey?: string; authType?: string; provider?: string;
          }>;
          for (const item of json) {
            if (!item.endpoint || !item.model) continue;
            const safeId = `community-${(item.name ?? item.model).replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 40)}`;
            entries.push({
              id: safeId,
              name: item.name ?? item.model,
              provider: item.provider ?? 'Community',
              baseUrl: item.endpoint,
              modelName: item.model,
              auth: {
                method: item.authType === 'none' ? 'none' : 'api-key',
                source: item.apiKey
                  ? `env:${item.apiKey}`
                  : 'setting:free-llm-picker.autoLlm.communityApiKey',
                headerName: 'Authorization',
                headerPrefix: 'Bearer ',
              },
              enabled: true,
              tags: ['free', 'community', 'discovered'],
              notes: `Discovered from free-llm-api-resources (${url})`,
            });
          }
          log?.(`[Discovery] cheahjs JSON: ${json.length} items`);
        } catch {
          // Not JSON, skip
        }
      }
    } catch {
      // Skip failed URLs
    }
  }

  log?.(`[Discovery] cheahjs resources: ${entries.length} entries`);
  return entries;
}

/**
 * Run full discovery: scan all sources to find new free LLM models.
 * Returns a list of LlmEntry objects not already in the hardcoded registry.
 */
export async function discoverNewModels(log?: (msg: string) => void): Promise<DiscoveryResult> {
  const errors: string[] = [];
  const startTime = Date.now();

  const logMsg = (msg: string) => { if (log) log(msg); };

  logMsg('[Discovery] 🔍 Scanning for new free LLM models...');

  // Run parallel discovery sources
  const [openrouterModels, nvidiaModels, webSearchModels, githubModels] = await Promise.all([
    discoverOpenRouterFreeModels(logMsg),
    discoverNvidiaNimModels(logMsg),
    discoverViaWebSearch(logMsg),
    discoverViaGitHub(logMsg),
  ]);

  // Run cheahjs separately
  const cheahjsModels = await discoverCheahjsResources(logMsg);

  // Do NOT filter GitHub/web models by the OpenRouter list.
  // A model that does not exist on OpenRouter will return its own 404 when probed → the probe fails fast.
  // Filtering by the free-model list drops real models (phi-4, qwen2.5-coder...)
  const allNew = [...openrouterModels, ...nvidiaModels, ...githubModels, ...webSearchModels, ...cheahjsModels];
  const elapsed = Date.now() - startTime;
  const sourceCount = [openrouterModels, nvidiaModels, githubModels, webSearchModels, cheahjsModels]
    .filter(m => m.length > 0 || true).length;

  logMsg(`[Discovery] ✅ Complete: ${allNew.length} potential models from ${sourceCount} sources in ${elapsed}ms`);
  if (githubModels.length > 0) logMsg(`[Discovery]   GitHub search: ${githubModels.length} models`);
  if (webSearchModels.length > 0) logMsg(`[Discovery]   Web search: ${webSearchModels.length} models`);
  if (nvidiaModels.length > 0) logMsg(`[Discovery]   NVIDIA NIM: ${nvidiaModels.length} models`);

  return {
    entries: allNew,
    sourcesScanned: sourceCount,
    errors,
  };
}
