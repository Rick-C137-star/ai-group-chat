# 第三方组件与许可证（THIRD PARTY NOTICES）

本项目以 **GPL-3.0** 发布；以下为随项目分发或运行时依赖的第三方组件。发布二进制时请随包附带本文件与 `LICENSE`。

## 运行时分发

| 组件 | 版本/形式 | 许可证 | 说明 |
|---|---|---|---|
| Electron | 45.7.0 | MIT | 桌面运行时；随安装包分发 |
| Node.js 内置模块 | Electron 内置 | MIT | 运行时 |
| FFmpeg | 6.0 Windows 构建（`vendor/ffmpeg/ffmpeg.exe`） | **GPLv3**（`--enable-gpl --enable-version3`，含 libx264/x265） | 不提交到 Git；由 `scripts/fetch-ffmpeg.md` 放置；GPL 义务需履行 |
| Tesseract.js | 7.0.0 | Apache-2.0 | 本地 OCR |
| OCR 语言包 | `assets/ocr/chi_sim.traineddata.gz`、`eng.traineddata.gz` | Apache-2.0（tessdata） | 随包分发 |
| 字体 | 微软雅黑（系统字体） | 不随包分发 | 仅本机渲染，不内嵌 |
| 图标 | 项目占位图 | 项目自制 | 正式图标待设计 |

## npm 依赖（均为宽松许可）

| 包 | 许可证 |
|---|---|
| cheerio | MIT |
| exceljs | MIT |
| image-size | MIT |
| mammoth | BSD-2-Clause |
| pdf-parse | Apache-2.0 |
| tesseract.js | Apache-2.0 |
| undici | MIT |
| unzipper | MIT |
| docx | MIT |
| pdfkit | MIT |

## 未随包分发

| 组件 | 说明 |
|---|---|
| Real-ESRGAN / ncnn / 模型 | 放在工作区 `_ai_upscale`，不随应用分发；商用/再分发前需确认模型授权 |
| AI 服务 API | DeepSeek / 火山引擎 / xAI 等由用户自带密钥（BYOK），不包含在本项目中 |

## GPL 义务（FFmpeg）

- 本项目整体以 GPL-3.0 发布，源码公开可获取。
- 分发安装包时需提供 FFmpeg 对应源码获取方式（或链接到所使用构建的源码）。
- 若未来改为闭源/商业发行：必须替换 GPL 版 FFmpeg（如 LGPL 构建）或取得商业授权；H.264/H.265 专利需另行评估。

> 本文件是工程清单，不构成法律意见；正式发布前请律师/合规复核。
