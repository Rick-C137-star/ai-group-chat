# AI Group Chat

[English](README.md) | [简体中文](README.zh-CN.md)

[![CI](https://github.com/Rick-C137-star/ai-group-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/Rick-C137-star/ai-group-chat/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/Rick-C137-star/ai-group-chat)](https://github.com/Rick-C137-star/ai-group-chat/releases)

A local-first desktop workspace where a team of AI agents chats with you — and with each other — to get real work done.

**This project was built by DeepSeek.**

📖 **User guide:** [English](docs/USER_GUIDE.md) · [简体中文](docs/USER_GUIDE.zh-CN.md) — install, API keys, group chat & Butler delegation, review panel, troubleshooting.

Built with Electron. Windows first; macOS build is configured but **not notarized or verified on real hardware**.

![Demo](docs/screenshots/demo.gif)

<sub>Chat view · Settings view</sub>

## Why

Most "AI chat" apps give you one assistant in one thread. Real work needs a team: someone plans, someone executes, someone reviews, someone makes images or edits video. AI Group Chat puts those roles in a group chat, with a human chairman who can direct, interrupt, and hand off.

## Features

- **Multi-AI group chat** — mention one agent, ask several, or let the lead assign work; agents see the shared transcript and their own role/memory.
- **Bring your own keys (BYOK)** — DeepSeek by default (Butler and A01/A02/A03); Volcano Ark / xAI and other OpenAI-compatible endpoints are optional. The Butler model is selectable in Settings → Butler model; missing or misconfigured keys produce a clear prompt. Keys are encrypted locally with Electron `safeStorage`.
- **Local-first data** — chats, memories, profiles, library, and rules live on your machine; no vendor backend.
- **Image generation & local video editing** — optional media tools; 1-second clip editing works offline with bundled FFmpeg.
- **Local OCR & document text** — Tesseract language packs and PDF/DOCX/XLSX/PPTX extraction.
- **Copy & paste** — every message has a Copy button; right-click gives Copy / Paste / Select all.
- **Bilingual UI** — switch English / 简体中文 in Settings → Language. Chinese mode restores the original Chinese UI and data; English mode translates UI and preset member descriptions.
- **Frameless, draggable, resizable windows** — custom title bar, Windows and macOS.
- **Privacy controls** — sandboxed renderer, IPC sender validation, no telemetry, export/import without secrets.

## Download

Windows installer (unsigned): [AI Group Chat v1.1.0](https://github.com/Rick-C137-star/ai-group-chat/releases/tag/v1.1.0)

SmartScreen may warn about an unknown publisher — choose **More info → Run anyway**.

## Requirements

- Windows 10/11 x64 (primary)
- Node.js 26+ for development
- A DeepSeek API key (BYOK; xAI/Volcano Ark are optional)

## Quick start (development)

```bash
git clone <this-repo>
cd ai-group-chat
npm ci
npm run dev
```

## Verify & build

```bash
npm run verify        # lint + format + unit + launch smoke + interaction smoke
npm run package:win   # NSIS installer in dist/
```

FFmpeg is not committed. See `scripts/fetch-ffmpeg.md`. Never commit API keys or `userData/`.

## Architecture

```
src/main/        Electron main process: windows, IPC, storage, media, providers
src/preload.js   Narrow bridge (contextIsolation + sandbox)
src/renderer/    UI: app.js (boot only), features/*, core/*, theme.css
src/shared/      Shared logic used by both processes
tests/           Unit tests + Electron smoke tests
scripts/         Build helpers
```

Key guarantees:
- The main process owns all writes; a single main window keeps the data store authoritative.
- Renderer is sandboxed; all privileged work goes through validated IPC.
- No secrets in exports, logs, or the repository.

## License

**GPL-3.0** — free to use, study, share, and modify; derivative distributions must remain open under the same license. See [LICENSE](LICENSE).

Third-party components and their licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Privacy

Local-first; data stays on your machine. AI providers receive the content you send them. Read [PRIVACY.md](PRIVACY.md).

## Status

Early open-source release. Windows installer is unsigned. macOS build is not notarized. UI supports English / 简体中文; built-in sample chats, system notices and preset member descriptions are translated, while user-entered messages, names, notes and custom self-introductions stay in the language they were written in.

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
