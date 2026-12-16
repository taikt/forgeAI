# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · 简体中文 · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português (BR)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md) · [Español](README.es.md) · [Tiếng Việt](README.vi.md)

> 在 Copilot Chat 中使用免费 LLM —— Auto-LLM 自动发现、测评、排序并连接到最适合你的免费模型。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## 功能特性

- 🔌 **原生集成 Copilot Chat** —— 注册 `free-llm-picker` 语言模型提供者，出现在 Copilot Chat 模型选择器中
- 🔍 **Auto-LLM 发现** —— 在 Gemini、Groq、OpenRouter、Cloudflare、NVIDIA NIM 上查找免费模型
- ⚡ **基准测评** —— 测速（TTFT、tokens/s）与回答质量
- 🏆 **排序** —— 按综合评分排序并按间隔自动重扫
- 🔗 **自动连接** —— 自动路由到排名最高的模型
- 🧠 **上下文管理** —— Claude / 结构化策略、摘要、任务跟踪
- 🛠️ **工具与 Agent 模式** —— 全部工具或精简的 basic 白名单
- 🖼️ **图像分析** —— 使用 Copilot Vision 或自带 Gemini key
- 🔐 **安全存储密钥** —— 密钥保存在 VS Code SecretStorage 中
- 📊 **可选遥测** —— 匿名统计，默认关闭

## 为什么选择 FreeModel Picker

| | FreeModel Picker |
|---|---|
| 成本 | 默认使用免费 LLM 额度 |
| 上手 | 自动发现并测评模型 |
| 集成 | 兼容现有 Copilot Chat：agent 模式、工具调用、文件编辑、MCP |
| 隐私 | 遥测需手动开启；密钥本地保存 |
| 扩展性 | 通过开放注册表添加提供商/模型 |

## Auto-LLM 工作方式

| 步骤 | 说明 |
|------|------|
| 🔍 **发现** | 扫描免费 LLM 提供商（Gemini、Groq、OpenRouter、Cloudflare、NVIDIA NIM） |
| ⚡ **测评** | 探测每个模型的响应速度（TTFT、tokens/s）和质量 |
| 🏆 **排序** | 按综合评分排序 |
| 🔗 **连接** | 将你的对话路由到最佳模型 |

Auto-LLM 会定期重扫（默认 24 小时）。

## 快速开始

### 从 VSIX 安装

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # 生成 ./out 和 free-llm-picker-*.vsix
code --install-extension free-llm-picker-*.vsix
```

### 开发

```bash
npm install
npm run compile
npm run watch
```

在 VS Code 中打开目录并按 **F5** 启动扩展开发宿主。

### 使用

1. 打开设置（`Ctrl+,`）搜索 `free-llm-picker.autoLlm.enabled` 并开启。
2. 在命令面板运行 **FreeModel Picker: Scan & Rank Free LLMs**。
3. 打开 Copilot Chat，在模型选择器中选择 **auto-llm ✨**。

## 命令

| 命令 | 说明 |
|------|------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | 发现免费模型 |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | 测评并排序模型 |
| `FreeModel Picker: Show Auto-LLM Ranking` | 查看当前排名与分数 |
| `FreeModel Picker: Stop Auto-LLM Scan` | 取消扫描 |
| `FreeModel Picker: Open Model Registry File` | 打开/编辑模型注册表 |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | 切换上下文策略 |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | 管理任务 |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | 配置 Gemini |
| `FreeModel Picker: Show Welcome Page` | 显示欢迎页 |
| `FreeModel Picker: Show Logs` | 打开输出日志 |

## 设置

| 设置 | 默认 | 说明 |
|------|------|------|
| `free-llm-picker.autoLlm.enabled` | `false` | 启用 Auto-LLM |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | 重新测评间隔（小时） |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | 搜索新模型间隔（小时） |
| `free-llm-picker.autoLlm.maxResults` | — | 排名显示的最大模型数 |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | 可用模型的最大延迟（ms） |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | 各提供商 API key |
| `free-llm-picker.contextStrategy` | — | 上下文策略（Claude / structured） |
| `free-llm-picker.toolMode` | `all` | 工具过滤：`all` 或 `basic` |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | 图像分析提供商（`copilot` 或 `gemini`） |
| `free-llm-picker.telemetryEnabled` | `false` | 匿名遥测（opt-in） |

## 项目结构

```
free-llm-picker/
├── src/
│   ├── extension.ts          # 扩展入口
│   ├── provider.ts           # 语言模型提供者 + 工具过滤
│   ├── client.ts             # OpenAI 兼容 HTTP 客户端
│   ├── gemini-client.ts      # Gemini 图像分析客户端
│   ├── auto-llm/             # 发现、探测、注册表、密钥
│   ├── context/              # 上下文策略、摘要、任务跟踪
│   ├── mcp/                  # MCP 图像分析工具
│   ├── convert/              # 消息转换与上下文压缩
│   ├── telemetry.ts          # 可选遥测
│   └── welcome.ts            # 欢迎 / 更新说明
├── images/                   # 图标
├── design/                   # 设计笔记
├── doc/                      # 开发流程文档
├── docs/                     # 多语言 README + 预览图
├── package.json              # 扩展清单
├── LICENSE                   # MIT 许可证
└── CONTRIBUTING.md           # 贡献指南
```

## 隐私

- 遥测默认关闭，仅在启用时发送匿名使用数据。
- API key 保存在 VS Code SecretStorage / 设置中，绝不提交。
- 切勿提交真实 `.env`，请使用 `.env_example` 作为模板。

## 参与贡献

欢迎贡献！请阅读 [CONTRIBUTING.md](../../CONTRIBUTING.md) 了解工作流程、编码规范，以及提交 PR 前如何运行检查。

## 许可证

基于 [MIT 许可证](../../LICENSE) 发布。可免费用于个人与商业用途。
