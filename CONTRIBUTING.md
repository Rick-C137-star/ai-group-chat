# 贡献指南（CONTRIBUTING）

## 开始

```bash
git clone <repo>
npm ci
npm run dev
```

## 提交前必须

```bash
npm run verify   # lint + format + 12 单测 + 启动冒烟 + 交互冒烟
```

- 功能改动请附带对应测试；媒体/窗口/数据层改动至少跑 `npm run smoke:interact`。
- 不要提交 `userData/`、密钥、`config.json`、`vendor/`、`dist/`、素材；这些已被 `.gitignore` 排除。
- 代码风格：ESLint + Prettier（只对 `src/shared`、`tests`、`scripts` 与新增文件强制格式；旧 renderer 逐步迁移）。
- 结构约定见 `docs/渲染层加载契约.md`；不要把新逻辑塞回 `app.js`（只留 boot）。

## 许可证

- 项目以 **GPL-3.0** 发布；提交即同意以该许可证分发。
- 引入新依赖前确认许可证兼容（GPL-3.0）；新增二进制/模型需更新 `THIRD_PARTY_NOTICES.md`。

## 安全

- 不要在 Issue/PR 中贴密钥或用户数据。
- 安全相关改动（IPC、sandbox、密钥、更新）请先开 Issue 说明，不直接合并。
