# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português (BR)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md) · [Español](README.es.md) · Tiếng Việt

> Dùng LLM miễn phí trong Copilot Chat — Auto-LLM tự động tìm, benchmark, xếp hạng và kết nối tới model miễn phí tốt nhất cho bạn.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## Tính năng

- 🔌 **Tích hợp gốc với Copilot Chat** — đăng ký provider model `free-llm-picker` để hiện trong model picker
- 🔍 **Auto-LLM tìm model** — tìm model miễn phí trên Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM
- ⚡ **Benchmark** — đo tốc độ (TTFT, tokens/s) và chất lượng câu trả lời
- 🏆 **Xếp hạng** — xếp theo điểm tổng hợp và tự scan lại theo chu kỳ
- 🔗 **Tự kết nối** — tự chuyển chat sang model xếp hạng cao nhất
- 🧠 **Quản lý ngữ cảnh** — chiến lược Claude / có cấu trúc, tóm tắt, theo dõi task
- 🛠️ **Công cụ & agent mode** — toàn bộ tool hoặc danh sách "basic" rút gọn
- 🖼️ **Phân tích ảnh** — Copilot Vision hoặc Gemini key riêng
- 🔐 **Lưu key an toàn** — lưu trong VS Code SecretStorage
- 📊 **Telemetry tùy chọn** — thống kê ẩn danh, mặc định tắt

## Vì sao chọn FreeModel Picker

| | FreeModel Picker |
|---|---|
| Chi phí | Dùng bậc miễn phí của LLM mặc định |
| Cài đặt | Tự tìm và đo model cho bạn |
| Tích hợp | Dùng với Copilot Chat (agent mode, gọi tool, MCP) |
| Quyền riêng tư | Telemetry opt-in; key lưu local |
| Mở rộng | Thêm provider qua registry mở |

## Cách Auto-LLM hoạt động

| Bước | Mô tả |
|------|-------|
| 🔍 **Tìm** | Quét các provider miễn phí (Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM) |
| ⚡ **Đo** | Probe tốc độ (TTFT, tokens/s) và chất lượng |
| 🏆 **Xếp hạng** | Xếp theo điểm tổng hợp |
| 🔗 **Kết nối** | Chuyển chat sang model tốt nhất |

Auto-LLM tự scan định kỳ (mặc định 24 giờ).

## Bắt đầu nhanh

### Cài từ VSIX

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # tạo ./out và free-llm-picker-*.vsix
code --install-extension free-llm-picker-*.vsix
```

### Phát triển

```bash
npm install
npm run compile
npm run watch
```

Mở thư mục trong VS Code và nhấn **F5** để chạy Extension Development Host.

### Sử dụng

1. Mở Settings (`Ctrl+,`), tìm `free-llm-picker.autoLlm.enabled` và bật lên.
2. Chạy **FreeModel Picker: Scan & Rank Free LLMs** từ Command Palette.
3. Trong Copilot Chat, chọn **auto-llm ✨** ở model picker.

## Lệnh

| Lệnh | Mô tả |
|------|-------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | Tìm model miễn phí |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | Benchmark và xếp hạng |
| `FreeModel Picker: Show Auto-LLM Ranking` | Xem bảng xếp hạng hiện tại |
| `FreeModel Picker: Stop Auto-LLM Scan` | Hủy quá trình scan |
| `FreeModel Picker: Open Model Registry File` | Mở registry model |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | Đổi chiến lược ngữ cảnh |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | Quản lý task |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Cấu hình Gemini |
| `FreeModel Picker: Show Welcome Page` | Trang chào mừng |
| `FreeModel Picker: Show Logs` | Mở log |

## Cài đặt

| Cài đặt | Mặc định | Mô tả |
|---------|----------|-------|
| `free-llm-picker.autoLlm.enabled` | `false` | Bật Auto-LLM |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | Chu kỳ benchmark lại (giờ) |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | Chu kỳ tìm model mới (giờ) |
| `free-llm-picker.autoLlm.maxResults` | — | Số model tối đa hiển thị |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | Độ trễ tối đa (ms) để model khả dụng |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | Key API các provider |
| `free-llm-picker.contextStrategy` | — | Chiến lược ngữ cảnh (Claude / structured) |
| `free-llm-picker.toolMode` | `all` | Lọc tool (`all` / `basic`) |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | Provider phân tích ảnh (`copilot` / `gemini`) |
| `free-llm-picker.telemetryEnabled` | `false` | Telemetry ẩn danh (opt-in) |

## Cấu trúc dự án

```
free-llm-picker/
├── src/
│   ├── extension.ts          # Điểm vào extension
│   ├── provider.ts           # Language Model Provider + lọc tool
│   ├── client.ts             # Client HTTP tương thích OpenAI
│   ├── gemini-client.ts      # Client phân tích ảnh Gemini
│   ├── auto-llm/             # Tìm, probe, registry, secrets
│   ├── context/              # Chiến lược ngữ cảnh, tóm tắt, task tracker
│   ├── mcp/                  # Công cụ MCP phân tích ảnh
│   ├── convert/              # Chuyển đổi message & nén ngữ cảnh
│   ├── telemetry.ts          # Telemetry tùy chọn
│   └── welcome.ts            # Trang chào mừng / có gì mới
├── images/                   # Icon
├── design/                   # Ghi chú thiết kế
├── doc/                      # Quy trình phát triển
├── docs/                     # README đa ngôn ngữ + ảnh preview
├── package.json              # Manifest extension
├── LICENSE                   # Giấy phép MIT
└── CONTRIBUTING.md           # Hướng dẫn đóng góp
```

## Quyền riêng tư

- Telemetry **mặc định tắt** và chỉ gửi dữ liệu ẩn danh khi bạn bật.
- API key lưu trong SecretStorage / cài đặt và không bao giờ commit.
- Đừng bao giờ commit `.env` thật — dùng `.env_example` làm mẫu.

## Đóng góp

Rất hoan nghênh đóng góp! Vui lòng đọc [CONTRIBUTING.md](../../CONTRIBUTING.md) để biết quy trình, quy ước và cách chạy kiểm tra trước khi mở pull request.

## Giấy phép

Phát hành theo [Giấy phép MIT](../../LICENSE). Miễn phí cho cả mục đích cá nhân và thương mại.
