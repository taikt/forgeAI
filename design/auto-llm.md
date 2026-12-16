# Auto-LLM Feature Design — FreeModel Picker Extension

> **Version:** 1.0  
> **Date:** 2026-07-09  
> **Branch:** `exp/auto-llm`

---

## 1. Overview

**Auto-LLM** is the feature that automatically discovers, benchmarks, ranks, and connects the
FreeModel Picker extension to the best available free LLM.

When enabled in settings, the extension will:

1. **Scan** the list of known free LLM endpoints (registry)
2. **Probe** each LLM with a standard test prompt
3. **Benchmark** response time, token speed, and output quality
4. **Rank** by composite score (speed × quality)
5. **Auto-connect** the extension to the top-ranked LLM
6. **Log** detailed results to the output channel

---

## 2. Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    auto-llm/                                 │
│                                                              │
│  ┌──────────────┐   ┌───────────────┐   ┌────────────────┐  │
│  │   registry.ts │──▶│   probe.ts    │──▶│   manager.ts   │  │
│  │ (free LLM     │   │ (benchmark    │   │ (coordinate,   │  │
│  │  list)        │   │  + measure)   │   │  auto-select)  │  │
│  └──────────────┘   └───────────────┘   └───────┬────────┘  │
│                                                  │           │
│  ┌──────────────┐                                │           │
│  │   types.ts   │◀───────────────────────────────┘           │
│  │  (interfaces)│                                            │
│  └──────────────┘                                            │
└──────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────┐
│    extension.ts     │
│ (init + commands)   │
└─────────────────────┘
         │
         ▼
┌─────────────────────┐
│    provider.ts      │
│  (read selected     │
│   model + connect)  │
└─────────────────────┘
```

### 2.1 Modules

| Module | File | Responsibility |
|--------|------|----------------|
| **Types** | `types.ts` | Interfaces `LlmProbeResult`, `LlmEntry`, `AutoLlmConfig` |
| **Registry** | `registry.ts` | List of free LLM endpoints, response parser |
| **Probe** | `probe.ts` | Send test requests, measure latency/tokens, check quality |
| **Manager** | `manager.ts` | Coordinate scan, ranking, auto-select, scheduling |

---

## 3. Free LLM Registry

Free LLM endpoints that support the OpenAI-compatible API:

| Provider | Endpoint | Model | Auth | Notes |
|----------|----------|-------|------|-------|
| Google Gemini (free) | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | `gemini-2.0-flash` | API key (free) | Fast, good quality |
| Google Gemini | ↑ | `gemini-2.5-flash` | API key (free) | Higher quality, slower |
| OpenRouter | `https://openrouter.ai/api/v1/chat/completions` | Free: `google/gemini-2.0-flash-001`, `meta-llama/llama-3.2-3b-instruct` | Optional | Many free models, rate-limited |
| Groq | `https://api.groq.com/openai/v1/chat/completions` | `llama-3.3-70b-versatile`, `gemma2-9b-it` | API key (free tier) | Very fast (LPU inference) |
| Cloudflare Workers AI | `https://api.cloudflare.com/client/v4/ai/chat/completions` | `@cf/meta/llama-3.2-3b-instruct` | API key (free) | Stable speed |

> **Note:** The registry is extensible — add a new entry = add a new model.

---

## 4. Benchmark Protocol

Each LLM is tested with **3 test cases**:

| Test | Prompt | Measure |
|------|--------|---------|
| **Ping** | `"Hi"` (2 tokens) | Time-to-first-token (TTFT), total time |
| **Short** | A short coding question | TTFT, tokens/s, response validity |
| **Medium** | Explain a concept | TTFT, tokens/s, response completeness |

### Scoring formula

```
quality_score = min(response_length / expected_length, 1.0) × validity
speed_score   = 1.0 - (avg_latency / max_acceptable_latency)
composite     = (speed_score × 0.4) + (quality_score × 0.6)
```

Where:
- `validity` ∈ {0, 1}: response is non-empty and error-free
- `avg_latency`: average TTFT across the 3 tests
- `max_acceptable_latency`: 5000ms (configurable)

---

## 5. Scan & Re-Ranking Schedule

### Suggested intervals

| User type | Interval | Rationale |
|-----------|----------|-----------|
| **Power user** (daily) | **6 hours** | Free LLM availability changes fast; best performance matters |
| **Regular user** | **24 hours** | Balance between accuracy and resource usage |
| **Occasional user** | **48 hours** | No need to scan frequently |

### Triggers

- **On activation**: Scan immediately if the last scan is older than the interval
- **Idle detection**: Scan while the machine is idle (doesn't affect the user)
- **Manual**: Command `FreeModel Picker: Scan & Rank Free LLMs`
- **On failure**: If the selected LLM fails → fall back + rescan

### Implementation

```typescript
// Default scan interval
const DEFAULT_SCAN_INTERVAL_HOURS = 24;

async function shouldScan(lastScanTime: number): boolean {
  const elapsed = Date.now() - lastScanTime;
  const intervalMs = config.scanIntervalHours * 60 * 60 * 1000;
  return elapsed >= intervalMs;
}
```

---

## 6. Settings (package.json)

```json
{
  "free-llm-picker.autoLlm.enabled": {
    "type": "boolean",
    "default": false,
    "description": "Auto-LLM: automatically find, benchmark, and connect to the best free LLM"
  },
  "free-llm-picker.autoLlm.scanIntervalHours": {
    "type": "number",
    "default": 24,
    "minimum": 1,
    "maximum": 168,
    "description": "Auto-LLM: hours between scan and re-rank cycles"
  },
  "free-llm-picker.autoLlm.maxResults": {
    "type": "number",
    "default": 10,
    "description": "Auto-LLM: maximum number of LLMs shown in the ranking"
  },
  "free-llm-picker.autoLlm.maxLatencyMs": {
    "type": "number",
    "default": 5000,
    "description": "Auto-LLM: maximum latency (ms) for an LLM to be considered usable"
  },
  "free-llm-picker.autoLlm.testPrompt": {
    "type": "string",
    "default": "Write a JavaScript function to check if a number is prime.",
    "description": "Auto-LLM: test prompt used to benchmark LLMs"
  }
}
```

---

## 7. Data Flow

```
Extension activated
       │
       ▼
autoLlm.enabled? ───NO──→ Skip
       │
      YES
       ▼
Load last scan timestamp
       │
       ▼
shouldScan() ───NO──→ Done (use cached result)
       │
      YES
       ▼
manager.startScan()
       │
       ├── 1. registry.getCandidates() ──→ List of LLMs
       ├── 2. probe.benchmark(llm) ──────→ ProbeResult per LLM
       ├── 3. manager.rank(results) ─────→ Sorted ranking
       ├── 4. manager.autoSelect(ranked) ─→ Best LLM
       ├── 5. manager.connect(selected) ──→ Update config/secret
       └── 6. log ranking to output channel
       │
       ▼
Schedule next scan (setTimeout / alarm)
       │
       ▼
Done (user sees "Auto-LLM: connected to <model>")
```

---

## 8. Output Log Format

```
[Auto-LLM] ===== Auto-LLM Scan =====
[Auto-LLM] Scanning 6 free LLM endpoints...
[Auto-LLM]   ✓ gemini-2.0-flash   → TTFT=420ms  tokens/s=58  score=0.92
[Auto-LLM]   ✓ gemini-2.5-flash   → TTFT=890ms  tokens/s=42  score=0.78
[Auto-LLM]   ✓ groq-llama3-70b    → TTFT=310ms  tokens/s=92  score=0.88
[Auto-LLM]   ✓ openrouter-gemini  → TTFT=510ms  tokens/s=48  score=0.85
[Auto-LLM]   ✗ cloudflare-llama3  → error=401 (API key required)
[Auto-LLM]   ✗ groq-gemma2        → timeout>5s
[Auto-LLM]
[Auto-LLM] ╔═══════════════════════════════════════╗
[Auto-LLM] ║  🏆 Ranking                          ║
[Auto-LLM] ╠═══════════════════════════════════════╣
[Auto-LLM] ║  1. gemini-2.0-flash       score=0.92 ║
[Auto-LLM] ║  2. groq-llama3-70b        score=0.88 ║
[Auto-LLM] ║  3. openrouter-gemini      score=0.85 ║
[Auto-LLM] ║  4. gemini-2.5-flash       score=0.78 ║
[Auto-LLM] ╚═══════════════════════════════════════╝
[Auto-LLM]
[Auto-LLM] ✓ Auto-connected to: gemini-2.0-flash (composite score: 0.92)
[Auto-LLM] ✓ Next scan scheduled in 24h
[Auto-LLM] ===== End Auto-LLM Scan =====
```

---

## 9. Future Enhancements

- **Adaptive interval**: Dynamically increase/decrease the scan interval based on how much the ranking changes
- **User feedback**: Let users vote on quality → improve scoring
- **Cost tracking**: Track rate limits and cost per provider
- **Fallback chain**: Automatically fall back to rank #2 if rank #1 fails
- **Geographic optimization**: Pick the endpoint closest to the user based on latency
