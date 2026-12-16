# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · Português (BR) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md) · [Español](README.es.md) · [Tiếng Việt](README.vi.md)

> Use LLMs gratuitos no Copilot Chat — o Auto-LLM descobre, avalia, classifica e conecta automaticamente o melhor modelo gratuito para você.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## Funcionalidades

- 🔌 **Integração nativa com o Copilot Chat** — registra um provedor de modelo `free-llm-picker` no seletor de modelos
- 🔍 **Descoberta Auto-LLM** — encontra modelos gratuitos no Gemini, Groq, OpenRouter, Cloudflare e NVIDIA NIM
- ⚡ **Benchmark** — mede a velocidade (TTFT, tokens/s) e a qualidade das respostas
- 🏆 **Classificação** — ordena por pontuação composta e revarre em intervalos configuráveis
- 🔗 **Conexão automática** — encaminha o chat para o modelo melhor classificado
- 🧠 **Gerenciamento de contexto** — estratégias Claude / estruturada, resumo e rastreamento de tarefas
- 🛠️ **Ferramentas & modo agente** — todas as ferramentas ou uma lista "basic" reduzida
- 🖼️ **Análise de imagens** — Copilot Vision ou sua chave Gemini
- 🔐 **Armazenamento seguro de chaves** — guardadas no SecretStorage do VS Code
- 📊 **Telemetria opcional** — estatísticas anônimas, desativada por padrão

## Por que FreeModel Picker

| | FreeModel Picker |
|---|---|
| Custo | Usa camadas gratuitas de LLM por padrão |
| Configuração | Descobre e mede modelos para você |
| Integração | Funciona com o Copilot Chat (modo agente, ferramentas, MCP) |
| Privacidade | Telemetria é opt-in; chaves ficam locais |
| Extensibilidade | Adicione provedores via registro aberto |

## Como o Auto-LLM funciona

| Etapa | Descrição |
|------|-----------|
| 🔍 **Descobrir** | Varre provedores gratuitos (Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM) |
| ⚡ **Medir** | Testa velocidade (TTFT, tokens/s) e qualidade |
| 🏆 **Classificar** | Ordena por pontuação composta |
| 🔗 **Conectar** | Encaminha o chat para o melhor modelo |

O Auto-LLM revarre periodicamente (padrão 24h).

## Início rápido

### Instalar via VSIX

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # gera ./out e free-llm-picker-*.vsix
code --install-extension free-llm-picker-*.vsix
```

### Desenvolvimento

```bash
npm install
npm run compile
npm run watch
```

Abra a pasta no VS Code e pressione **F5** para iniciar o Extension Development Host.

### Usar

1. Abra as configurações (`Ctrl+,`) e ative `free-llm-picker.autoLlm.enabled`.
2. Execute **FreeModel Picker: Scan & Rank Free LLMs** na paleta de comandos.
3. No Copilot Chat, escolha **auto-llm ✨** no seletor de modelos.

## Comandos

| Comando | Descrição |
|---------|-----------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | Descobrir modelos gratuitos |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | Avaliar e classificar modelos |
| `FreeModel Picker: Show Auto-LLM Ranking` | Ver o ranking atual |
| `FreeModel Picker: Stop Auto-LLM Scan` | Cancelar a varredura |
| `FreeModel Picker: Open Model Registry File` | Abrir o registro |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | Alternar estratégia |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | Gerenciar tarefas |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Configurar Gemini |
| `FreeModel Picker: Show Welcome Page` | Página de boas-vindas |
| `FreeModel Picker: Show Logs` | Abrir logs |

## Configurações

| Configuração | Padrão | Descrição |
|--------------|--------|-----------|
| `free-llm-picker.autoLlm.enabled` | `false` | Ativar Auto-LLM |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | Intervalo de re-benchmark (horas) |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | Intervalo de busca de novos modelos |
| `free-llm-picker.autoLlm.maxResults` | — | Número máximo exibido no ranking |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | Latência máxima (ms) para modelo utilizável |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | Chaves de API dos provedores |
| `free-llm-picker.contextStrategy` | — | Estratégia de contexto (Claude / structured) |
| `free-llm-picker.toolMode` | `all` | Filtro de ferramentas (`all` / `basic`) |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | Provedor de análise de imagens (`copilot` / `gemini`) |
| `free-llm-picker.telemetryEnabled` | `false` | Telemetria anônima (opt-in) |

## Estrutura do projeto

```
free-llm-picker/
├── src/
│   ├── extension.ts          # Ponto de entrada
│   ├── provider.ts           # Provedor de modelo + filtro de ferramentas
│   ├── client.ts             # Cliente HTTP compatível com OpenAI
│   ├── gemini-client.ts      # Cliente de análise de imagens Gemini
│   ├── auto-llm/             # Descoberta, sondagem, registro, segredos
│   ├── context/              # Estratégias, resumo, tarefas
│   ├── mcp/                  # Ferramentas MCP de imagem
│   ├── convert/              # Conversão de mensagens & compressão
│   ├── telemetry.ts          # Telemetria opcional
│   └── welcome.ts            # Páginas de boas-vindas/novidades
├── images/                   # Ícones
├── design/                   # Notas de design
├── doc/                      # Workflow de desenvolvimento
├── docs/                     # READMEs localizados + preview
├── package.json              # Manifesto da extensão
├── LICENSE                   # Licença MIT
└── CONTRIBUTING.md           # Guia de contribuição
```

## Privacidade

- A telemetria é **desativada por padrão** e só envia dados anônimos quando ativada.
- Chaves de API ficam no SecretStorage / configurações e nunca são commitadas.
- Nunca faça commit de um `.env` real — use `.env_example` como modelo.

## Como contribuir

Contribuições são bem-vindas! Leia o [CONTRIBUTING.md](../../CONTRIBUTING.md) para o fluxo de trabalho, convenções e verificações antes de abrir um pull request.

## Licença

Publicado sob a [Licença MIT](../../LICENSE). Gratuito para uso pessoal e comercial.
