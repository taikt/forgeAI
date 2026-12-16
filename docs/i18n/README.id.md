# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português (BR)](README.pt-BR.md) · [Türkçe](README.tr.md) · Bahasa Indonesia · [Español](README.es.md) · [Tiếng Việt](README.vi.md)

> Gunakan LLM gratis di Copilot Chat — Auto-LLM otomatis menemukan, menguji, memberi peringkat, dan menghubungkan model gratis terbaik untuk Anda.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## Fitur

- 🔌 **Integrasi asli Copilot Chat** — mendaftarkan penyedia model `free-llm-picker` di pemilih model
- 🔍 **Penemuan Auto-LLM** — menemukan model gratis di Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM
- ⚡ **Benchmark** — mengukur kecepatan (TTFT, tokens/s) dan kualitas jawaban
- 🏆 **Peringkat** — mengurutkan skor gabungan dan memindai ulang berkala
- 🔗 **Sambung otomatis** — mengarahkan chat ke model terbaik
- 🧠 **Manajemen konteks** — strategi Claude / terstruktur, ringkasan, pelacak tugas
- 🛠️ **Alat & mode agen** — semua alat atau daftar "basic" yang dipersempit
- 🖼️ **Analisis gambar** — Copilot Vision atau kunci Gemini Anda
- 🔐 **Penyimpanan kunci aman** — disimpan di SecretStorage VS Code
- 📊 **Telemetri opsional** — statistik anonim, nonaktif secara default

## Mengapa FreeModel Picker

| | FreeModel Picker |
|---|---|
| Biaya | Memakai tier gratis LLM secara default |
| Penyiapan | Menemukan & mengukur model untuk Anda |
| Integrasi | Bekerja dengan Copilot Chat (mode agen, pemanggilan alat, MCP) |
| Privasi | Telemetri opt-in; kunci tersimpan lokal |
| Ekstensibilitas | Tambah penyedia lewat registry terbuka |

## Cara kerja Auto-LLM

| Langkah | Deskripsi |
|---------|-----------|
| 🔍 **Temukan** | Memindai penyedia gratis (Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM) |
| ⚡ **Ukur** | Menguji kecepatan (TTFT, tokens/s) dan kualitas |
| 🏆 **Peringkat** | Mengurutkan skor gabungan |
| 🔗 **Sambung** | Mengarahkan chat ke model terbaik |

Auto-LLM memindai ulang berkala (default 24 jam).

## Mulai Cepat

### Pasang dari VSIX

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # membuat ./out dan free-llm-picker-*.vsix
code --install-extension free-llm-picker-*.vsix
```

### Pengembangan

```bash
npm install
npm run compile
npm run watch
```

Buka folder di VS Code lalu tekan **F5** untuk menjalankan Extension Development Host.

### Penggunaan

1. Buka Pengaturan (`Ctrl+,`) dan aktifkan `free-llm-picker.autoLlm.enabled`.
2. Jalankan **FreeModel Picker: Scan & Rank Free LLMs** dari Command Palette.
3. Di Copilot Chat, pilih **auto-llm ✨** di pemilih model.

## Perintah

| Perintah | Deskripsi |
|----------|-----------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | Temukan model gratis |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | Uji dan beri peringkat model |
| `FreeModel Picker: Show Auto-LLM Ranking` | Lihat peringkat saat ini |
| `FreeModel Picker: Stop Auto-LLM Scan` | Batalkan pemindaian |
| `FreeModel Picker: Open Model Registry File` | Buka registry |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | Ganti strategi konteks |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | Kelola tugas |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Atur Gemini |
| `FreeModel Picker: Show Welcome Page` | Halaman selamat datang |
| `FreeModel Picker: Show Logs` | Buka log |

## Pengaturan

| Pengaturan | Default | Deskripsi |
|-----------|---------|-----------|
| `free-llm-picker.autoLlm.enabled` | `false` | Aktifkan Auto-LLM |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | Interval benchmark ulang (jam) |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | Interval pencarian model baru |
| `free-llm-picker.autoLlm.maxResults` | — | Maks jumlah model di peringkat |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | Latensi maks (ms) agar model dipakai |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | Kunci API penyedia |
| `free-llm-picker.contextStrategy` | — | Strategi konteks (Claude / structured) |
| `free-llm-picker.toolMode` | `all` | Filter alat (`all` / `basic`) |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | Penyedia analisis gambar (`copilot` / `gemini`) |
| `free-llm-picker.telemetryEnabled` | `false` | Telemetri anonim (opt-in) |

## Struktur Proyek

```
free-llm-picker/
├── src/
│   ├── extension.ts          # Titik masuk
│   ├── provider.ts           # Penyedia model + filter alat
│   ├── client.ts             # Klien HTTP kompatibel OpenAI
│   ├── gemini-client.ts      # Klien analisis gambar Gemini
│   ├── auto-llm/             # Penemuan, probe, registry, rahasia
│   ├── context/              # Strategi konteks, ringkasan, tugas
│   ├── mcp/                  # Alat MCP analisis gambar
│   ├── convert/              # Konversi pesan & kompresi konteks
│   ├── telemetry.ts          # Telemetri opsional
│   └── welcome.ts            # Halaman selamat datang / terbaru
├── images/                   # Ikon
├── design/                   # Catatan desain
├── doc/                      # Alur kerja pengembangan
├── docs/                     # README terlokalisasi + pratinjau
├── package.json              # Manifest ekstensi
├── LICENSE                   # Lisensi MIT
└── CONTRIBUTING.md           # Panduan kontribusi
```

## Privasi

- Telemetri **nonaktif secara default** dan hanya mengirim data anonim saat diaktifkan.
- Kunci API disimpan di SecretStorage / pengaturan dan tidak pernah di-commit.
- Jangan pernah commit `.env` asli — gunakan `.env_example` sebagai templat.

## Berkontribusi

Kontribusi sangat diterima! Baca [CONTRIBUTING.md](../../CONTRIBUTING.md) untuk alur kerja, konvensi, dan cara menjalankan pemeriksaan sebelum membuka pull request.

## Lisensi

Dirilis di bawah [Lisensi MIT](../../LICENSE). Gratis untuk penggunaan pribadi maupun komersial.
