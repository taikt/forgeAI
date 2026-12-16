# FreeModel Picker

![FreeModel Picker](../assets/social-preview.png)

[English](../../README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português (BR)](README.pt-BR.md) · Türkçe · [Bahasa Indonesia](README.id.md) · [Español](README.es.md) · [Tiếng Việt](README.vi.md)

> Copilot Chat içinde ücretsiz LLM'ler kullanın — Auto-LLM sizin için en iyi ücretsiz modeli otomatik olarak keşfeder, ölçer, sıralar ve bağlanır.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](../../LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.116-007acc.svg)](https://code.visualstudio.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6.svg)](https://www.typescriptlang.org/)

## Özellikler

- 🔌 **Copilot Chat ile yerel entegrasyon** — `free-llm-picker` dil modeli sağlayıcısını kaydeder, model seçicide görünür
- 🔍 **Auto-LLM keşfi** — Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM'de ücretsiz modelleri bulur
- ⚡ **Benchmark** — yanıt hızını (TTFT, tokens/s) ve kaliteyi ölçer
- 🏆 **Sıralama** — bileşik puana göre sıralar, ayarlanabilir aralıkla yeniden tarar
- 🔗 **Otomatik bağlantı** — sohbeti en iyi modele yönlendirir
- 🧠 **Bağlam yönetimi** — Claude / yapılandırılmış stratejiler, özetleme, görev takibi
- 🛠️ **Araçlar & ajan modu** — tüm araçlar veya azaltılmış "basic" listesi
- 🖼️ **Görsel analizi** — Copilot Vision veya kendi Gemini anahtarınız
- 🔐 **Güvenli anahtar saklama** — VS Code SecretStorage'da saklanır
- 📊 **İsteğe bağlı telemetri** — anonim istatistikler, varsayılan kapalı

## Neden FreeModel Picker

| | FreeModel Picker |
|---|---|
| Maliyet | Varsayılan olarak ücretsiz LLM katmanlarını kullanır |
| Kurulum | Modelleri sizin için keşfeder ve ölçer |
| Entegrasyon | Copilot Chat ile çalışır (ajan modu, araç çağrıları, MCP) |
| Gizlilik | Telemetri opt-in; anahtarlar yerelde kalır |
| Genişletilebilirlik | Açık kayıt ile sağlayıcı ekleyin |

## Auto-LLM nasıl çalışır

| Adım | Açıklama |
|------|----------|
| 🔍 **Keşfet** | Ücretsiz sağlayıcıları tarar (Gemini, Groq, OpenRouter, Cloudflare, NVIDIA NIM) |
| ⚡ **Ölç** | Hızı (TTFT, tokens/s) ve kaliteyi test eder |
| 🏆 **Sırala** | Bileşik puana göre sıralar |
| 🔗 **Bağlan** | Sohbeti en iyi modele yönlendirir |

Auto-LLM düzenli olarak yeniden tarar (varsayılan 24 saat).

## Hızlı Başlangıç

### VSIX ile kurulum

```bash
git clone git@github.com:taikt/free-llm-picker.git
cd free-llm-picker
npm install
npm run package          # ./out oluşturur ve free-llm-picker-*.vsix üretir
code --install-extension free-llm-picker-*.vsix
```

### Geliştirme

```bash
npm install
npm run compile
npm run watch
```

Klasörü VS Code'da açın ve Extension Development Host için **F5** tuşuna basın.

### Kullanım

1. Ayarları açın (`Ctrl+,`) ve `free-llm-picker.autoLlm.enabled` seçeneğini etkinleştirin.
2. Komut paletinden **FreeModel Picker: Scan & Rank Free LLMs** komutunu çalıştırın.
3. Copilot Chat model seçicide **auto-llm ✨** seçin.

## Komutlar

| Komut | Açıklama |
|-------|----------|
| `FreeModel Picker: Search Free LLMs (Step 1)` | Ücretsiz modelleri keşfet |
| `FreeModel Picker: Scan & Rank Free LLMs (Step 2)` | Modelleri ölç ve sırala |
| `FreeModel Picker: Show Auto-LLM Ranking` | Güncel sıralamayı görüntüle |
| `FreeModel Picker: Stop Auto-LLM Scan` | Taramayı iptal et |
| `FreeModel Picker: Open Model Registry File` | Kayıt dosyasını aç |
| `FreeModel Picker: Switch Context Strategy (Claude / Structured)` | Bağlam stratejisini değiştir |
| `FreeModel Picker: Show Current Tasks` / `Mark Current Task as Done` / `Clear All Tasks` | Görevleri yönet |
| `FreeModel Picker: Set Gemini API Key (Image Analysis)` / `Clear Gemini API Key` | Gemini'yi yapılandır |
| `FreeModel Picker: Show Welcome Page` | Hoş geldin sayfası |
| `FreeModel Picker: Show Logs` | Günlükleri aç |

## Ayarlar

| Ayar | Varsayılan | Açıklama |
|------|-----------|----------|
| `free-llm-picker.autoLlm.enabled` | `false` | Auto-LLM'i etkinleştir |
| `free-llm-picker.autoLlm.scanIntervalHours` | `24` | Yeniden ölçüm aralığı (saat) |
| `free-llm-picker.autoLlm.searchIntervalHours` | `24` | Yeni model arama aralığı |
| `free-llm-picker.autoLlm.maxResults` | — | Sıralamada gösterilecek en fazla model |
| `free-llm-picker.autoLlm.maxLatencyMs` | — | Kullanılabilir model için maksimum gecikme (ms) |
| `free-llm-picker.autoLlm.*ApiKey` | `""` | Sağlayıcı API anahtarları |
| `free-llm-picker.contextStrategy` | — | Bağlam stratejisi (Claude / structured) |
| `free-llm-picker.toolMode` | `all` | Araç filtresi (`all` / `basic`) |
| `free-llm-picker.imageAnalysisProvider` | `copilot` | Görsel analiz sağlayıcısı (`copilot` / `gemini`) |
| `free-llm-picker.telemetryEnabled` | `false` | Anonim telemetri (opt-in) |

## Proje Yapısı

```
free-llm-picker/
├── src/
│   ├── extension.ts          # Giriş noktası
│   ├── provider.ts           # Dil modeli sağlayıcısı + araç filtresi
│   ├── client.ts             # OpenAI uyumlu HTTP istemcisi
│   ├── gemini-client.ts      # Gemini görsel analiz istemcisi
│   ├── auto-llm/             # Keşif, sonda, kayıt, sırlar
│   ├── context/              # Bağlam stratejileri, özet, görev takibi
│   ├── mcp/                  # MCP görsel analiz araçları
│   ├── convert/              # Mesaj dönüştürme & sıkıştırma
│   ├── telemetry.ts          # İsteğe bağlı telemetri
│   └── welcome.ts            # Hoş geldin / yenilikler sayfaları
├── images/                   # Simgeler
├── design/                   # Tasarım notları
├── doc/                      # Geliştirme akışı
├── docs/                     # Yerelleştirilmiş README'ler + önizleme
├── package.json              # Eklenti manifestosu
├── LICENSE                   # MIT Lisansı
└── CONTRIBUTING.md           # Katkı rehberi
```

## Gizlilik

- Telemetri **varsayılan olarak kapalıdır** ve yalnızca etkinleştirildiğinde anonim veri gönderir.
- API anahtarları SecretStorage / ayarlarda saklanır ve asla commit edilmez.
- Gerçek bir `.env` dosyasını asla commit etmeyin — `.env_example` dosyasını şablon olarak kullanın.

## Katkıda Bulunma

Katkılarınızı bekliyoruz! İş akışı, kurallar ve PR öncesi kontroller için [CONTRIBUTING.md](../../CONTRIBUTING.md) dosyasını okuyun.

## Lisans

[MIT Lisansı](../../LICENSE) altında yayınlanmıştır. Kişisel ve ticari kullanım için ücretsizdir.
