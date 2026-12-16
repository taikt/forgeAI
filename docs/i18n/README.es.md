# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português (BR)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md) · Español · [Tiếng Việt](README.vi.md)

> Usa LLM gratuitos en Copilot Chat — Auto-LLM descubre, evalúa, clasifica y conecta automáticamente el mejor modelo gratuito para ti.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## Características

- 🔌 **Integración nativa con Copilot Chat** — registra un proveedor de modelo `free-llm-picker` en el selector de modelos
- 🔍 **Descubrimiento Auto-LLM** — encuentra modelos gratuitos en Gemini, Groq, OpenRouter, Cloudflare y NVIDIA NIM
- ⚡ **Benchmark** — mide la velocidad (TTFT, tokens/s) y la calidad de las respuestas
- 🏆 **Clasificación** — ordena por puntuación compuesta y vuelve a escanear con un intervalo configurable
- 🔗 **Conexión automática** — enruta el chat al mejor modelo
- 🧠 **Gestión de contexto** — estrategias Claude / estructurada, resumen y seguimiento de tareas
- 🛠️ **Herramientas & modo agente** — todas las herramientas o una lista «basic» reducida
- 🖼️ **Análisis de imágenes** — Copilot Vision o tu clave de Gemini
- 🔐 **Almacenamiento seguro de claves** — guardadas en SecretStorage de VS Code
- 📊 **Telemetría opcional** — estadísticas anónimas, desactivada por defecto

## Por qué FreeModel Picker

| | FreeModel Picker |
|---|---|
| Coste | Usa niveles gratuitos de LLM por defecto |
| Configuración | Descubre y evalúa modelos por ti |
| Integración | Funciona con Copilot Chat (modo agente, herramientas, MCP) |
| Privacidad | Telemetría opt-in; las claves permanecen locales |
| Extensibilidad | Añade proveedores mediante un registro abierto |

## Cómo funciona Auto-LLM

| Paso | Descripción |
|------|-------------|
| 🔍 **Descubrir** | Escanea proveedores gratuitos (Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM) |
| ⚡ **Evaluar** | Prueba velocidad (TTFT, tokens/s) y calidad |
| 🏆 **Clasificar** | Ordena por puntuación compuesta |
| 🔗 **Conectar** | Enruta el chat al mejor modelo |

Auto-LLM vuelve a escanear periódicamente (por defecto 24 h).

## Inicio rápido

### Instalar desde un VSIX

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # genera ./out y free-llm-picker-*.vsix
code --install-extension free-llm-picker-*.vsix
```

### Desarrollo

```bash
npm install
npm run compile
npm run watch
```

Abre la carpeta en VS Code y pulsa **F5** para lanzar el Extension Development Host.

### Uso

1. Abre los ajustes (`Ctrl+,`) y activa `free-llm-picker.autoLlm.enabled`.
2. Ejecuta **FreeModel Picker: Scan & Rank Free LLMs** desde la paleta de comandos.
3. En Copilot Chat, elige **auto-llm ✨** en el selector de modelos.

## Comandos

| Comando | Descripción |
|---------|-------------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | Descubrir modelos gratuitos |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | Evaluar y clasificar modelos |
| `FreeModel Picker: Show Auto-LLM Ranking` | Ver la clasificación actual |
| `FreeModel Picker: Stop Auto-LLM Scan` | Cancelar el escaneo |
| `FreeModel Picker: Open Model Registry File` | Abrir el registro |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | Cambiar estrategia |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | Gestionar tareas |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Configurar Gemini |
| `FreeModel Picker: Show Welcome Page` | Página de bienvenida |
| `FreeModel Picker: Show Logs` | Abrir registros |

## Ajustes

| Ajuste | Por defecto | Descripción |
|--------|-------------|-------------|
| `free-llm-picker.autoLlm.enabled` | `false` | Activar Auto-LLM |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | Intervalo de re-evaluación (horas) |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | Intervalo de búsqueda de nuevos modelos |
| `free-llm-picker.autoLlm.maxResults` | — | Máximo de modelos mostrados |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | Latencia máxima (ms) utilizable |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | Claves API de proveedores |
| `free-llm-picker.contextStrategy` | — | Estrategia de contexto (Claude / structured) |
| `free-llm-picker.toolMode` | `all` | Filtro de herramientas (`all` / `basic`) |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | Proveedor de análisis de imagen (`copilot` / `gemini`) |
| `free-llm-picker.telemetryEnabled` | `false` | Telemetría anónima (opt-in) |

## Estructura del proyecto

```
free-llm-picker/
├── src/
│   ├── extension.ts          # Punto de entrada
│   ├── provider.ts           # Proveedor de modelo + filtro de herramientas
│   ├── client.ts             # Cliente HTTP compatible con OpenAI
│   ├── gemini-client.ts      # Cliente de análisis de imágenes Gemini
│   ├── auto-llm/             # Descubrimiento, sondeo, registro, secretos
│   ├── context/              # Estrategias de contexto, resumen, tareas
│   ├── mcp/                  # Herramientas MCP de imagen
│   ├── convert/              # Conversión de mensajes & compresión
│   ├── telemetry.ts          # Telemetría opcional
│   └── welcome.ts            # Páginas de bienvenida / novedades
├── images/                   # Iconos
├── design/                   # Notas de diseño
├── doc/                      # Flujo de desarrollo
├── docs/                     # READMEs localizados + vista previa
├── package.json              # Manifiesto de la extensión
├── LICENSE                   # Licencia MIT
└── CONTRIBUTING.md           # Guía de contribución
```

## Privacidad

- La telemetría está **desactivada por defecto** y solo envía datos anónimos si se activa.
- Las claves API se guardan en SecretStorage / ajustes y nunca se suben al repo.
- Nunca hagas commit de un `.env` real — usa `.env_example` como plantilla.

## Contribuir

¡Las contribuciones son bienvenidas! Lee [CONTRIBUTING.md](../../CONTRIBUTING.md) para el flujo de trabajo, las convenciones y las comprobaciones antes de abrir un pull request.

## Licencia

Publicado bajo la [Licencia MIT](../../LICENSE). Gratis para uso personal y comercial.
