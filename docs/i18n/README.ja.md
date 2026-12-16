# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · [简体中文](README.zh-CN.md) · 日本語 · [한국어](README.ko.md) · [Français](README.fr.md) · [Português (BR)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md) · [Español](README.es.md) · [Tiếng Việt](README.vi.md)

> Copilot Chat で無料 LLM を使う — Auto-LLM が自動的に最良の無料モデルを発見・ベンチマーク・ランク付けし、接続します。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## 機能

- 🔌 **Copilot Chat とネイティブ統合** — `free-llm-picker` 言語モデルプロバイダーを登録し、モデルピッカーに表示
- 🔍 **Auto-LLM ディスカバリー** — Gemini、Groq、OpenRouter、Cloudflare、NVIDIA NIM の無料モデルを発見
- ⚡ **ベンチマーク** — 速度（TTFT、tokens/s）と回答品質を測定
- 🏆 **ランキング** — 総合スコアで並べ替え、設定間隔で再スキャン
- 🔗 **自動接続** — 上位モデルへ自動ルーティング
- 🧠 **コンテキスト管理** — Claude / 構造化戦略、要約、タスク管理
- 🛠️ **ツール & エージェントモード** — 全ツール、または基本 allowlist に絞り込み
- 🖼️ **画像解析** — Copilot Vision または Gemini キー
- 🔐 **安全なキー保管** — VS Code SecretStorage に保存
- 📊 **任意のテレメトリー** — 匿名統計、既定はオフ

## なぜ FreeModel Picker なのか

| | FreeModel Picker |
|---|---|
| コスト | 既定で無料 LLM 枠を利用 |
| セットアップ | モデルを自動で発見・測定 |
| 統合 | 既存の Copilot Chat（エージェント、ツール呼び出し、MCP）と連携 |
| プライバシー | テレメトリーは opt-in、キーはローカル保存 |
| 拡張性 | オープンなレジストリでプロバイダー追加 |

## Auto-LLM の仕組み

| ステップ | 説明 |
|------|------|
| 🔍 **発見** | 無料 LLM プロバイダーをスキャン |
| ⚡ **測定** | 応答速度（TTFT、tokens/s）と品質を評価 |
| 🏆 **ランク付け** | 総合スコアで並べ替え |
| 🔗 **接続** | チャットを上位モデルへルーティング |

Auto-LLM は定期的に再スキャンします（既定 24 時間）。

## クイックスタート

### VSIX からインストール

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # ./out を生成し free-llm-picker-*.vsix を作成
code --install-extension free-llm-picker-*.vsix
```

### 開発

```bash
npm install
npm run compile
npm run watch
```

フォルダを VS Code で開き **F5** で Extension Development Host を起動します。

### 使い方

1. 設定（`Ctrl+,`）で `free-llm-picker.autoLlm.enabled` を検索してオンにします。
2. コマンドパレットで **FreeModel Picker: Scan & Rank Free LLMs** を実行します。
3. Copilot Chat のモデルピッカーで **auto-llm ✨** を選択します。

## コマンド

| コマンド | 説明 |
|---------|------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | 無料モデルを発見 |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | ベンチマークしてランク付け |
| `FreeModel Picker: Show Auto-LLM Ranking` | 現在のランキングを表示 |
| `FreeModel Picker: Stop Auto-LLM Scan` | スキャンを中止 |
| `FreeModel Picker: Open Model Registry File` | レジストリを開く |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | コンテキスト戦略を切替 |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | タスク管理 |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Gemini の設定 |
| `FreeModel Picker: Show Welcome Page` | ウェルカムページを表示 |
| `FreeModel Picker: Show Logs` | 出力ログを開く |

## 設定

| 設定 | 既定 | 説明 |
|------|------|------|
| `free-llm-picker.autoLlm.enabled` | `false` | Auto-LLM を有効化 |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | 再ベンチマーク間隔（時間） |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | 新モデル検索間隔（時間） |
| `free-llm-picker.autoLlm.maxResults` | — | ランキング表示の最大件数 |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | 利用可能とみなす最大レイテンシ（ms） |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | 各プロバイダーの API キー |
| `free-llm-picker.contextStrategy` | — | コンテキスト戦略（Claude / structured） |
| `free-llm-picker.toolMode` | `all` | ツールフィルタ（`all` / `basic`） |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | 画像解析プロバイダー（`copilot` / `gemini`） |
| `free-llm-picker.telemetryEnabled` | `false` | 匿名テレメトリー（opt-in） |

## プロジェクト構成

```
free-llm-picker/
├── src/
│   ├── extension.ts          # エントリーポイント
│   ├── provider.ts           # 言語モデルプロバイダー + ツールフィルタ
│   ├── client.ts             # OpenAI 互換 HTTP クライアント
│   ├── gemini-client.ts      # Gemini 画像解析クライアント
│   ├── auto-llm/             # 発見・プローブ・レジストリ・シークレット
│   ├── context/              # コンテキスト戦略・要約・タスク管理
│   ├── mcp/                  # MCP 画像解析ツール
│   ├── convert/              # メッセージ変換・コンテキスト圧縮
│   ├── telemetry.ts          # 任意のテレメトリー
│   └── welcome.ts            # ウェルカム / What's new
├── images/                   # アイコン
├── design/                   # 設計メモ
├── doc/                      # 開発ワークフロー
├── docs/                     # 多言語 README + プレビュー画像
├── package.json              # 拡張マニフェスト
├── LICENSE                   # MIT ライセンス
└── CONTRIBUTING.md           # コントリビューションガイド
```

## プライバシー

- テレメトリーは既定でオフ。有効時のみ匿名使用データを送信します。
- API キーは VS Code SecretStorage / 設定に保存され、コミットされません。
- 実際の `.env` はコミットせず、`.env_example` をテンプレートとして使ってください。

## コントリビューション

コントリビューションを歓迎します！ワークフロー、規約、PR 前のチェックは [CONTRIBUTING.md](../../CONTRIBUTING.md) をご覧ください。

## ライセンス

[MIT ライセンス](../../LICENSE) の下で公開。個人・商用ともに無料です。
