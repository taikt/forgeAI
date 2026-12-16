# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · 한국어 · [Français](README.fr.md) · [Português (BR)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md) · [Español](README.es.md) · [Tiếng Việt](README.vi.md)

> Copilot Chat에서 무료 LLM 사용 — Auto-LLM이 가장 좋은 무료 모델을 자동으로 발견·벤치마크·순위 매기고 연결합니다.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## 기능

- 🔌 **Copilot Chat 네이티브 통합** — `free-llm-picker` 언어 모델 제공자를 등록해 모델 선택기에 표시
- 🔍 **Auto-LLM 디스커버리** — Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM의 무료 모델 탐색
- ⚡ **벤치마크** — 응답 속도(TTFT, tokens/s)와 품질 측정
- 🏆 **순위** — 종합 점수로 순위 지정, 주기적 재스캔
- 🔗 **자동 연결** — 최상위 모델로 자동 라우팅
- 🧠 **컨텍스트 관리** — Claude / 구조화 전략, 요약, 작업 추적
- 🛠️ **도구 & 에이전트 모드** — 전체 도구 또는 기본 허용 목록으로 필터링
- 🖼️ **이미지 분석** — Copilot Vision 또는 Gemini 키
- 🔐 **안전한 키 저장** — VS Code SecretStorage에 보관
- 📊 **선택적 텔레메트리** — 익명 통계, 기본 꺼짐

## 왜 FreeModel Picker 인가요

| | FreeModel Picker |
|---|---|
| 비용 | 기본적으로 무료 LLM 티어 사용 |
| 설정 | 모델을 자동으로 발견·측정 |
| 통합 | 기존 Copilot Chat과 호환(에이전트, 도구 호출, MCP) |
| 프라이버시 | 텔레메트리는 opt-in, 키는 로컬 저장 |
| 확장성 | 열린 레지스트리로 제공자 추가 |

## Auto-LLM 동작 방식

| 단계 | 설명 |
|------|------|
| 🔍 **발견** | 무료 LLM 제공자 스캔 |
| ⚡ **측정** | 속도(TTFT, tokens/s)와 품질 평가 |
| 🏆 **순위** | 종합 점수로 정렬 |
| 🔗 **연결** | 채팅을 최상위 모델로 라우팅 |

Auto-LLM은 주기적으로 재스캔합니다(기본 24시간).

## 빠른 시작

### VSIX로 설치

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # ./out 생성 후 free-llm-picker-*.vsix 빌드
code --install-extension free-llm-picker-*.vsix
```

### 개발

```bash
npm install
npm run compile
npm run watch
```

폴더를 VS Code에서 열고 **F5**로 Extension Development Host를 실행합니다.

### 사용

1. 설정(`Ctrl+,`)에서 `free-llm-picker.autoLlm.enabled`를 검색해 켭니다.
2. 명령 팔레트에서 **FreeModel Picker: Scan & Rank Free LLMs** 실행.
3. Copilot Chat 모델 선택기에서 **auto-llm ✨** 선택.

## 명령

| 명령 | 설명 |
|------|------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | 무료 모델 발견 |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | 벤치마크 및 순위 |
| `FreeModel Picker: Show Auto-LLM Ranking` | 현재 순위 표시 |
| `FreeModel Picker: Stop Auto-LLM Scan` | 스캔 취소 |
| `FreeModel Picker: Open Model Registry File` | 레지스트리 열기 |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | 컨텍스트 전략 전환 |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | 작업 관리 |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Gemini 설정 |
| `FreeModel Picker: Show Welcome Page` | 환영 페이지 |
| `FreeModel Picker: Show Logs` | 출력 로그 열기 |

## 설정

| 설정 | 기본값 | 설명 |
|------|------|------|
| `free-llm-picker.autoLlm.enabled` | `false` | Auto-LLM 사용 |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | 재벤치마크 간격(시간) |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | 새 모델 검색 간격(시간) |
| `free-llm-picker.autoLlm.maxResults` | — | 순위 표시 최대 개수 |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | 사용 가능 최대 지연(ms) |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | 제공자 API 키 |
| `free-llm-picker.contextStrategy` | — | 컨텍스트 전략(Claude / structured) |
| `free-llm-picker.toolMode` | `all` | 도구 필터(`all` / `basic`) |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | 이미지 분석 제공자(`copilot` / `gemini`) |
| `free-llm-picker.telemetryEnabled` | `false` | 익명 텔레메트리(opt-in) |

## 프로젝트 구조

```
free-llm-picker/
├── src/
│   ├── extension.ts          # 진입점
│   ├── provider.ts           # 언어 모델 제공자 + 도구 필터
│   ├── client.ts             # OpenAI 호환 HTTP 클라이언트
│   ├── gemini-client.ts      # Gemini 이미지 분석 클라이언트
│   ├── auto-llm/             # 발견·프로브·레지스트리·시크릿
│   ├── context/              # 컨텍스트 전략·요약·작업 추적
│   ├── mcp/                  # MCP 이미지 분석 도구
│   ├── convert/              # 메시지 변환·컨텍스트 압축
│   ├── telemetry.ts          # 선택적 텔레메트리
│   └── welcome.ts            # 환영 / 업데이트 페이지
├── images/                   # 아이콘
├── design/                   # 설계 문서
├── doc/                      # 개발 워크플로
├── docs/                     # 다국어 README + 미리보기
├── package.json              # 확장 매니페스트
├── LICENSE                   # MIT 라이선스
└── CONTRIBUTING.md           # 기여 가이드
```

## 개인정보

- 텔레메트리는 기본 꺼짐이며, 활성화 시에만 익명 사용 데이터를 전송합니다.
- API 키는 VS Code SecretStorage / 설정에 저장되며 커밋되지 않습니다.
- 실제 `.env`는 커밋하지 말고 `.env_example`을 템플릿으로 사용하세요.

## 기여하기

기여를 환영합니다! 워크플로, 규칙, PR 전 검사 방법은 [CONTRIBUTING.md](../../CONTRIBUTING.md)를 참고하세요.

## 라이선스

[MIT 라이선스](../../LICENSE)로 배포됩니다. 개인 및 상업적 사용 모두 무료입니다.
