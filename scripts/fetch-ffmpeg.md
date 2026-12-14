# ffmpeg 放置说明

本项目不把 ffmpeg 二进制提交到 Git（77MB，GPLv3）。

打包前：
1. 下载 ffmpeg 6.0 Windows 构建（推荐 gyan.dev essentials build，含 libx264/libass/libfreetype）。
2. 放到 `vendor/ffmpeg/ffmpeg.exe`。
3. 保留其许可证/来源说明（GPLv3）；发布时按 GPL-3.0 提供源码获取方式。
4. 运行 `node scripts/check-vendor.js` 确认存在，再 `npm run package:win`。

不放置 ffmpeg 时，应用仍可启动，但剪辑功能不可用；打包脚本会明确报错。
