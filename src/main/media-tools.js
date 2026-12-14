/* R9b：生图工具。仅美工可用；程序执行方舟 Seedream，入库并把结果交给 AI。
   无审批、无预算、不自动重发、不换模型；usage.record 仅记账不拦截。 */
const fs = require('fs');
const path = require('path');
const { shell, dialog } = require('electron');

const MEDIA_AI_IDS = ['artist'];
const ARK_BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_IMAGE_MODEL = 'doubao-seedream-5-5-261028';
const IMAGE_SIZE = '1024x1024';
const TIMEOUT_MS = 120000;

function arkKey(cfg) {
  const rowKey = Object.values((cfg && cfg.aiModels) || {}).find((m) => m && m.provider === 'ark' && m.apiKey);
  return String((cfg && cfg.arkApiKey) || (rowKey && rowKey.apiKey) || process.env.DOUBAO_API_KEY || '').trim();
}
function rowFor(cfg, aiId) { return ((cfg && cfg.aiModels) || {})[aiId] || {}; }
function imageBase(cfg, aiId) {
  const row = rowFor(cfg, aiId);
  let base = String(row.imageBaseURL || (cfg && cfg.imageBaseURL) || ARK_BASE).trim().replace(/\/+$/, '');
  const u = new URL(base);
  if (u.protocol !== 'https:') throw new Error('生图接口地址需为 https');
  return base.replace(/\/images\/generations$/, '') + '/images/generations';
}
function imageModel(cfg, aiId) {
  const row = rowFor(cfg, aiId);
  return String(row.imageModel || (cfg && cfg.imageModel) || DEFAULT_IMAGE_MODEL).trim();
}

async function generateImage(cfg, aiId, prompt) {
  const key = arkKey(cfg);
  if (!key) return { ok: false, error: '没有配置火山方舟（豆包）密钥，没有发请求。' };
  const model = imageModel(cfg, aiId);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(imageBase(cfg, aiId), {
      method: 'POST',
      redirect: 'error',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, prompt: String(prompt).slice(0, 400), size: IMAGE_SIZE, response_format: 'b64_json', watermark: false })
    });
    let body = null;
    try { body = await res.json(); } catch (_) {}
    if (!res.ok) {
      const msg = (body && (body.error && (body.error.message || body.error.code) || body.message)) || ('HTTP ' + res.status);
      return { ok: false, error: '生图接口失败：' + String(msg).slice(0, 300) };
    }
    const b64 = body && body.data && body.data[0] && body.data[0].b64_json;
    if (!b64) return { ok: false, error: '生图接口没返回图片。' };
    return { ok: true, b64, model, usage: body.usage || null };
  } catch (e) {
    return { ok: false, error: e && e.name === 'AbortError' ? '生图超时（120 秒）。' : ('生图失败：' + String((e && e.message) || e).slice(0, 200)) };
  } finally { clearTimeout(timer); }
}

function safeItem(e) {
  const o = Object.assign({}, e);
  delete o.thumbnail; // 用 library:// 原图，不走 300px 缩略图
  return o;
}

function install({ ipcMain, readConfig, library, usage }) {
  ipcMain.handle('media:image', async (_e, d) => {
    try {
      const aiId = String((d && d.aiId) || '');
      if (!MEDIA_AI_IDS.includes(aiId)) return { ok: false, error: '没有媒体权限' };
      const prompt = String((d && d.prompt) || '').trim();
      if (!prompt) return { ok: false, error: '没有画面描述' };
      const cfg = readConfig();
      const r = await generateImage(cfg, aiId, prompt);
      if (!r.ok) {
        try { if (usage && usage.record) usage.record({ purpose: 'image', aiId, messages: [{ content: prompt }] }, { ok: false, content: '' }, {}); } catch (_) {}
        return { ok: false, error: r.error };
      }
      const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const buf = Buffer.from(r.b64, 'base64');
      const entry = await library.importGenerated('美工生图_' + day + '_' + Date.now().toString(36) + '.png', buf, '美工用火山方舟 Seedream 生成的图片', prompt);
      const item = library.public(entry);
      item.generated = true;
      try { if (usage && usage.record) usage.record({ purpose: 'image', aiId, messages: [{ content: prompt }] }, { ok: true, content: '' }, r.usage || {}); } catch (_) {}
      return { ok: true, item: safeItem(item), model: r.model, width: 1024, height: 1024 };
    } catch (e) {
      return { ok: false, error: '生图异常：' + String((e && e.message) || e).slice(0, 200) };
    }
  });

  ipcMain.handle('media:open', async (_e, id) => {
    try {
      const key = String(id || '');
      const e = library.items[key];
      if (!e || !/^f_[a-z0-9]+$/i.test(key)) return { ok: false, error: '找不到这张图' };
      const file = path.join(library.root, e.file || key + e.ext);
      if (!file.startsWith(library.root)) return { ok: false, error: '路径不对' };
      const err = await shell.openPath(file);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
  });

  ipcMain.handle('media:save', async (_e, id) => {
    try {
      const key = String(id || '');
      const e = library.items[key];
      if (!e || !/^f_[a-z0-9]+$/i.test(key)) return { ok: false, error: '找不到这张图' };
      const file = path.join(library.root, e.file || key + e.ext);
      if (!file.startsWith(library.root)) return { ok: false, error: '路径不对' };
      const r = await dialog.showSaveDialog({ defaultPath: e.name || key + e.ext });
      if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
      fs.copyFileSync(file, r.filePath);
      return { ok: true, file: r.filePath };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
  });
}

module.exports = { install, MEDIA_AI_IDS, DEFAULT_IMAGE_MODEL };
