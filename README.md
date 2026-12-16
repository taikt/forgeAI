# FreeModel Picker

![FreeModel Picker](docs/assets/social-preview.png)

English · [简体中文](docs/i18n/README.zh-CN.md) · [日本語](docs/i18n/README.ja.md) · [한국어](docs/i18n/README.ko.md) · [Français](docs/i18n/README.fr.md) · [Português (BR)](docs/i18n/README.pt-BR.md) · [Türkçe](docs/i18n/README.tr.md) · [Bahasa Indonesia](docs/i18n/README.id.md) · [Español](docs/i18n/README.es.md) · [Tiếng Việt](docs/i18n/README.vi.md)

> Use free LLMs in Copilot Chat — Auto-LLM automatically discovers, benchmarks, ranks, and connects to the best free model for you.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## Features

- 🔌 **Native Copilot Chat integration** — registers a `free-llm-picker` language model chat provider so it appears in the Copilot Chat model picker
- 🔍 **Auto-LLM discovery** — finds free models across Gemini, Groq, OpenRouter, Cloudflare, and NVIDIA NIM
- ⚡ **Benchmarking** — probes each model for response time (TTFT), tokens/s and answer quality
- 🏆 **Ranking** — ranks models by composite score and re-scans on a configurable interval
- 🔗 **Auto-connect** — routes Copilot Chat to the top-ranked model automatically
- 🧠 **Context management** — selectable Claude / structured strategies, summarization, and a task tracker
- 🛠️ **Tools & agent mode** — all tools, or a reduced "basic" allowlist to cut model confusion
- 🖼️ **Image analysis** — choose the Copilot Vision model or your own Gemini key
- 🔐 **Secure key storage** — API keys live in VS Code SecretStorage / settings, never in the repo
- 📊 **Optional telemetry** — anonymous usage stats, disabled by default

## Why FreeModel Picker

| | FreeModel Picker |
|---|---|
| Cost | Uses free LLM tiers by default |
| Setup | Auto-discovers and benchmarks models for you |
| Integration | Works with existing Copilot Chat — agent mode, tool calling, file edits, MCP |
| Privacy | Telemetry is opt-in; keys stay local |
| Extensibility | Add providers/models via the open registry |

## How Auto-LLM Works

| Step | Description |
|------|-------------|
| 🔍 **Discover** | Scans free LLM providers (Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM) |
| ⚡ **Benchmark** | Probes each model for speed (TTFT, tokens/s) and quality |
| 🏆 **Rank** | Ranks models by composite score |
| 🔗 **Connect** | Routes your chat to the best-ranked model |

Auto-LLM re-scans periodically (configurable, default 24h) so you always get the fastest available model.

## Quick Start

### Install from a VSIX build

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # builds ./out and produces free-llm-picker-*.vsix
code --install-extension free-llm-picker-*.vsix
```

### Development

```bash
npm install
npm run compile          # TypeScript build → out/
npm run watch            # compile on change
```

Then open the folder in VS Code and press **F5** to launch the Extension Development Host.

### Use it

1. Open Settings (`Ctrl+,` / `Cmd+,`) and search for `free-llm-picker.autoLlm.enabled` — toggle it on.
2. Run **FreeModel Picker: Scan & Rank Free LLMs** from the Command Palette to benchmark models.
3. Open Copilot Chat and pick **auto-llm ✨** in the model picker.

## Commands

| Command | Description |
|---------|-------------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | Discover free models from configured providers |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | Benchmark and rank available models |
| `FreeModel Picker: Show Auto-LLM Ranking` | View current model rankings and scores |
| `FreeModel Picker: Stop Auto-LLM Scan` | Cancel an in-progress scan |
| `FreeModel Picker: Open Model Registry File` | Open/edit the model registry |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | Toggle the context strategy |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | Manage the task tracker |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Configure Gemini for image analysis |
| `FreeModel Picker: Show Welcome Page` | Open the welcome page |
| `FreeModel Picker: Show Logs` | Open the Output channel |

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| `free-llm-picker.autoLlm.enabled` | `false` | Enable Auto-LLM (discover + benchmark + auto-connect) |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | How often to re-benchmark models |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | How often to search for new free models |
| `free-llm-picker.autoLlm.maxResults` | — | Maximum number of models shown in the ranking |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | Max latency (ms) for a model to be considered usable |
| `free-llm-picker.autoLlm.groqApiKey` / `openrouterApiKey` / `cloudflareApiKey` / `nvidiaNimApiKey` / `geminiApiKey` | `""` | Provider API keys |
| `free-llm-picker.contextStrategy` | — | Context strategy (Claude / structured) |
| `free-llm-picker.toolMode` | `all` | Tool filtering: `all` or `basic` |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | Image analysis provider (`copilot` or `gemini`) |
| `free-llm-picker.telemetryEnabled` | `false` | Anonymous usage telemetry (opt-in) |

## Project Structure

```
free-llm-picker/
├── src/
│   ├── extension.ts          # Extension entry point
│   ├── provider.ts           # Language Model Chat Provider + tool filtering
│   ├── client.ts             # OpenAI-compatible HTTP client
│   ├── gemini-client.ts      # Gemini image analysis client
│   ├── auto-llm/             # Discovery, probing, registry, secrets
│   ├── context/              # Context strategies, summarization, task tracker
│   ├── mcp/                  # MCP image analysis tools
│   ├── convert/              # Message conversion & context compression
│   ├── telemetry.ts          # Optional telemetry
│   └── welcome.ts            # Welcome / What's-new webviews
├── images/                   # Extension icons
├── design/                   # Auto-LLM design notes
├── doc/                      # Development workflow docs
├── docs/                     # Localized READMEs + social preview
├── package.json              # Extension manifest (commands, settings, provider)
├── LICENSE                   # MIT License
└── CONTRIBUTING.md           # Contribution guide
```

## Privacy

- Telemetry is **off by default** and only sends anonymous usage data (model, tokens, duration) when enabled.
- API keys are stored in VS Code SecretStorage / settings and are never committed.
- Never commit a real `.env` file — use `.env_example` as a template.

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, coding conventions, and how to run checks before opening a pull request.

## Related projects

More open-source projects by the same author:

| Project | What it is |
|---|---|
| [Javis Notebook](https://github.com/taikt/javis-notebook) | Open-source NotebookLM alternative — upload documents, RAG chat with citations (FastAPI + React) |
| [wiki-llm](https://github.com/taikt/wiki-llm) | LLM-powered personal wiki with hybrid RAG — web app, Electron desktop app and VS Code extension |
| [llm-wiki-skill](https://github.com/taikt/llm-wiki-skill) | Agent skill that turns your notes and documents into a personal markdown LLM wiki |
| [cpp-executor](https://github.com/taikt/cpp-executor) | High-performance C++20 event loop framework — messages, timers, promises and coroutines |

---

## License

Released under the [MIT License](LICENSE). Free for personal and commercial use.
