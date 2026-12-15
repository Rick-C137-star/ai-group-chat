# AI 群聊（AI Group Chat）

[English](README.md) | [简体中文](README.zh-CN.md)

[![CI](https://github.com/Rick-C137-star/ai-group-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/Rick-C137-star/ai-group-chat/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/Rick-C137-star/ai-group-chat)](https://github.com/Rick-C137-star/ai-group-chat/releases)

本地优先的 AI 团队桌面工作台：一群 AI 成员和你一起、也彼此协作，把活干完。

**此项目由 DeepSeek 完成。**

📖 **使用手册：** [简体中文](docs/USER_GUIDE.zh-CN.md) · [English](docs/USER_GUIDE.md) —— 安装、密钥配置、群聊与管家分工、评审团、排错。

基于 Electron。Windows 先行；macOS 构建已配置，但**未公证、未在真机验证**。

![演示](docs/screenshots/demo.gif)

<sub>聊天视图 · 设置视图</sub>

## 为什么做

大多数「AI 聊天」只给你一个助手、一个对话框。真实的事需要团队：有人规划、有人执行、有人评审、有人做图或剪视频。AI 群聊把这些角色放进一个群聊，由你（董事长）指挥、打断、交接。

## 功能

- **多 AI 群聊**：点名一个、问多个，或让负责人分工；成员共享对话记录，各有职责与记忆。
- **自带密钥（BYOK）**：默认 DeepSeek（管家与 A01/A02/A03）；火山方舟 / xAI 及其他 OpenAI 兼容接口为可选。管家模型可在 设置 → 管家模型 选择；未配置或配置错误会明确提示。密钥用 Electron `safeStorage` 本地加密。
- **本地优先数据**：聊天、记忆、档案、资料库、规则都在本机，没有自有后端。
- **生图与本地剪辑**：可选媒体工具；1 秒剪辑可用随包 FFmpeg 离线完成。
- **本地 OCR 与文档正文**：Tesseract 语言包 + PDF/DOCX/XLSX/PPTX 提取。
- **多窗口只读查看**：可在只读镜像窗口里看会话；主窗口是唯一写入者，避免丢消息。
- **无边框、可拖动、可缩放**：自绘标题栏，Windows 与 macOS。
- **隐私控制**：渲染层 sandbox、IPC 来源校验、无遥测、导出/导入不含密钥。
- **中英文界面**：设置 → 语言可在 English / 简体中文间切换（纯中文=原始中文；纯英文=英文 UI + 预设成员描述英文）。

## 下载

Windows 安装包（未签名）：[AI Group Chat v1.1.0](https://github.com/Rick-C137-star/ai-group-chat/releases/tag/v1.1.0)

SmartScreen 可能提示「未知发布者」——选**更多信息 → 仍要运行**。

## 环境要求

- Windows 10/11 x64（主力）
- 开发需要 Node.js 26+
- 自备 DeepSeek API Key（BYOK；xAI / 火山方舟可选）

## 快速开始（开发）

```bash
git clone <this-repo>
cd ai-group-chat
npm ci
npm run dev
```

## 验证与构建

```bash
npm run verify        # lint + format + 单测 + 启动冒烟 + 交互冒烟
npm run package:win   # 生成 dist/ 下 NSIS 安装包
```

FFmpeg 不进 Git，见 `scripts/fetch-ffmpeg.md`。不要提交 API 密钥或 `userData/`。

## 架构

```
src/main/        Electron 主进程：窗口、IPC、存储、媒体、模型提供方
src/preload.js   收窄的桥接层（contextIsolation + sandbox）
src/renderer/    界面：app.js（仅 boot）、features/*、core/*、theme.css
src/shared/      双进程共用逻辑
tests/           单元测试 + Electron 冒烟测试
scripts/         构建辅助脚本
```

关键保证：
- 主进程拥有写入权；子窗口只读，由 IPC 白名单拦截写请求。
- 渲染进程 sandbox；所有特权操作走校验过的 IPC。
- 导出、日志、仓库中不含密钥。

## 许可证

**GPL-3.0** —— 可自由使用、研究、分享、修改；衍生分发须保持同一许可证开源。见 [LICENSE](LICENSE)。

第三方组件及许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 隐私

本地优先；数据留在你的机器。AI 服务商会收到你发给它的内容。见 [PRIVACY.md](PRIVACY.md)。

## 状态

早期开源版本。Windows 安装包未签名；macOS 构建未公证。界面支持中/英切换；**内置示例会话、系统提示、预设成员描述**在英文模式下会翻译；用户自己输入的消息、会话名、成员名、备注、自定义内容保持原文。

欢迎贡献——见 [CONTRIBUTING.md](CONTRIBUTING.md)。
