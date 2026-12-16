# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · Français · [Português (BR)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md) · [Español](README.es.md) · [Tiếng Việt](README.vi.md)

> Utilisez des LLM gratuits dans Copilot Chat — Auto-LLM découvre, évalue, classe et connecte automatiquement le meilleur modèle gratuit pour vous.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## Fonctionnalités

- 🔌 **Intégration native à Copilot Chat** — enregistre un fournisseur de modèle `free-llm-picker` visible dans le sélecteur de modèles
- 🔍 **Découverte Auto-LLM** — trouve des modèles gratuits chez Gemini, Groq, OpenRouter, Cloudflare et NVIDIA NIM
- ⚡ **Benchmark** — mesure la vitesse (TTFT, tokens/s) et la qualité des réponses
- 🏆 **Classement** — classe par score composite et relance les scans à intervalle configurable
- 🔗 **Connexion automatique** — route vos chats vers le modèle le mieux classé
- 🧠 **Gestion du contexte** — stratégies Claude / structurée, résumé et suivi des tâches
- 🛠️ **Outils & mode agent** — tous les outils, ou une liste « basic » réduite
- 🖼️ **Analyse d'images** — modèle Copilot Vision ou votre clé Gemini
- 🔐 **Clés sécurisées** — stockées dans SecretStorage de VS Code
- 📊 **Télémétrie optionnelle** — statistiques anonymes, désactivée par défaut

## Pourquoi FreeModel Picker

| | FreeModel Picker |
|---|---|
| Coût | Utilise par défaut les offres gratuites des LLM |
| Configuration | Découvre et évalue les modèles pour vous |
| Intégration | Compatible avec Copilot Chat (mode agent, appels d'outils, MCP) |
| Confidentialité | Télémétrie sur opt-in ; clés stockées localement |
| Extensibilité | Ajoutez des fournisseurs via un registre ouvert |

## Comment fonctionne Auto-LLM

| Étape | Description |
|------|-------------|
| 🔍 **Découvrir** | Scanne les fournisseurs gratuits (Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM) |
| ⚡ **Benchmark** | Sonde la vitesse (TTFT, tokens/s) et la qualité |
| 🏆 **Classer** | Classe par score composite |
| 🔗 **Connecter** | Route le chat vers le meilleur modèle |

Auto-LLM relance le scan périodiquement (par défaut 24h).

## Démarrage rapide

### Installer depuis un VSIX

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # construit ./out et free-llm-picker-*.vsix
code --install-extension free-llm-picker-*.vsix
```

### Développement

```bash
npm install
npm run compile
npm run watch
```

Ouvrez le dossier dans VS Code et appuyez sur **F5** pour lancer l'Extension Development Host.

### Utilisation

1. Ouvrez les paramètres (`Ctrl+,`) et activez `free-llm-picker.autoLlm.enabled`.
2. Exécutez **FreeModel Picker: Scan & Rank Free LLMs** depuis la palette de commandes.
3. Dans Copilot Chat, choisissez **auto-llm ✨** dans le sélecteur de modèles.

## Commandes

| Commande | Description |
|---------|-------------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | Découvrir les modèles gratuits |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | Évaluer et classer les modèles |
| `FreeModel Picker: Show Auto-LLM Ranking` | Voir le classement actuel |
| `FreeModel Picker: Stop Auto-LLM Scan` | Annuler un scan |
| `FreeModel Picker: Open Model Registry File` | Ouvrir le registre |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | Changer de stratégie |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | Gérer les tâches |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Configurer Gemini |
| `FreeModel Picker: Show Welcome Page` | Page d'accueil |
| `FreeModel Picker: Show Logs` | Ouvrir les journaux |

## Paramètres

| Paramètre | Défaut | Description |
|-----------|--------|-------------|
| `free-llm-picker.autoLlm.enabled` | `false` | Activer Auto-LLM |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | Intervalle de re-benchmark (heures) |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | Intervalle de recherche de nouveaux modèles |
| `free-llm-picker.autoLlm.maxResults` | — | Nombre max de modèles affichés |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | Latence max (ms) pour un modèle utilisable |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | Clés API des fournisseurs |
| `free-llm-picker.contextStrategy` | — | Stratégie de contexte (Claude / structured) |
| `free-llm-picker.toolMode` | `all` | Filtre d'outils (`all` / `basic`) |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | Fournisseur d'analyse d'images (`copilot` / `gemini`) |
| `free-llm-picker.telemetryEnabled` | `false` | Télémétrie anonyme (opt-in) |

## Structure du projet

```
free-llm-picker/
├── src/
│   ├── extension.ts          # Point d'entrée
│   ├── provider.ts           # Fournisseur de modèle + filtre d'outils
│   ├── client.ts             # Client HTTP compatible OpenAI
│   ├── gemini-client.ts      # Client d'analyse d'images Gemini
│   ├── auto-llm/             # Découverte, sondage, registre, secrets
│   ├── context/              # Stratégies de contexte, résumé, tâches
│   ├── mcp/                  # Outils MCP d'analyse d'images
│   ├── convert/              # Conversion de messages & compression
│   ├── telemetry.ts          # Télémétrie optionnelle
│   └── welcome.ts            # Pages d'accueil / nouveautés
├── images/                   # Icônes
├── design/                   # Notes de conception
├── doc/                      # Workflow de développement
├── docs/                     # READMEs localisés + aperçu
├── package.json              # Manifeste de l'extension
├── LICENSE                   # Licence MIT
└── CONTRIBUTING.md           # Guide de contribution
```

## Confidentialité

- La télémétrie est **désactivée par défaut** et n'envoie des données anonymes que si activée.
- Les clés API sont stockées dans SecretStorage / les paramètres et ne sont jamais commitées.
- Ne committez jamais un vrai fichier `.env` — utilisez `.env_example` comme modèle.

## Contribuer

Les contributions sont les bienvenues ! Consultez [CONTRIBUTING.md](../../CONTRIBUTING.md) pour le workflow, les conventions et les vérifications avant une pull request.

## Licence

Publié sous la [licence MIT](../../LICENSE). Gratuit pour un usage personnel et commercial.
