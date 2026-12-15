/* 模块47：把当前会话已授权的图片，按发言成员自己的模型能力附到聊天请求。不猜全品牌都支持，不改配置，不读会话外路径。 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const MAX_IMAGES = 4;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL = 12 * 1024 * 1024;

function peekModel(cfg, payload) {
  const selected = payload && payload.aiId ? (cfg && cfg.aiModels && cfg.aiModels[payload.aiId]) || { provider: 'deepseek' } : { provider: 'deepseek' };
  const c = payload && payload.connection ? Object.assign({}, selected, payload.connection) : selected;
  const provider = c.provider || 'deepseek';
  const model = String(c.model || (provider === 'deepseek' ? (cfg && cfg.model) || 'deepseek-chat' : '') || '').trim();
  return { provider, model };
}

/**
 * DeepSeek 视觉能力以官方文档/目录为准，不用模型名里的 flash、vision 等关键字猜测。
 * 只读查阅（2026-11-22）：
 * - https://api-docs.deepseek.com/guides/vision/  写明 deepseek-flash 接受图片（Chat Completions 的 image_url / data URL）；遗留名 deepseek-v4-flash-vision-exp 仍被接受并路由到 Flash。
 * - https://api-docs.deepseek.com/quick_start/pricing/  deepseek-flash 的 Vision 为支持；deepseek-v4-pro 为 Not supported；脚注：deepseek-v4-flash 与 deepseek-v4-flash-vision-exp 由 Flash 接手。
 * - https://api-docs.deepseek.com/api/list-models/  示例：deepseek-flash 的 input_modalities 含 image；deepseek-v4-pro 仅 text。
 * 现行官方 Vision 指南与定价/模型目录未将 deepseek-chat、deepseek-reasoner、deepseek-coder 列为看图模型。
 */
const DEEPSEEK_VISION_OFFICIAL = {
  'deepseek-flash': { status: 'supported', sources: ['https://api-docs.deepseek.com/guides/vision/', 'https://api-docs.deepseek.com/quick_start/pricing/', 'https://api-docs.deepseek.com/api/list-models/'] },
  'deepseek-v4-flash': { status: 'supported', sources: ['https://api-docs.deepseek.com/guides/vision/', 'https://api-docs.deepseek.com/quick_start/pricing/'] },
  'deepseek-v4-flash-vision-exp': { status: 'supported', sources: ['https://api-docs.deepseek.com/guides/vision/', 'https://api-docs.deepseek.com/quick_start/pricing/'] },
  'deepseek-v4-pro': { status: 'unsupported', sources: ['https://api-docs.deepseek.com/quick_start/pricing/', 'https://api-docs.deepseek.com/api/list-models/'] },
  'deepseek-chat': { status: 'unsupported', sources: ['https://api-docs.deepseek.com/guides/vision/', 'https://api-docs.deepseek.com/quick_start/pricing/'] },
  'deepseek-reasoner': { status: 'unsupported', sources: ['https://api-docs.deepseek.com/guides/vision/', 'https://api-docs.deepseek.com/quick_start/pricing/'] },
  'deepseek-coder': { status: 'unsupported', sources: ['https://api-docs.deepseek.com/guides/vision/', 'https://api-docs.deepseek.com/quick_start/pricing/'] }
};

/**
 * xAI Grok 视觉能力以官方文档为准，不用 grok / xai 关键字把未记录型号一律判为支持。
 * 只记已查官方文档确认的型号。只读查阅（2026-11-29）：
 * - https://docs.x.ai/developers/grok-4-7 ：Modalities: Text and image input; text output
 * - https://docs.x.ai/developers/model-capabilities/images/understanding ：示例型号 grok-4.7，支持 data URL / 公开 URL
 * - https://docs.x.ai/developers/model-capabilities/legacy/chat-completions ：Chat Completions 的 image_url 格式与本程序 appendToLastUser 相同，示例型号 grok-4.7
 * - https://docs.x.ai/developers/models/grok-4.7 ：别名 grok-4.7-latest
 * 其他 grok / xai 型号未列入本表，capability 仍为 unknown，不猜测。
 */
const XAI_VISION_OFFICIAL = {
  'grok-4.7': { status: 'supported', sources: ['https://docs.x.ai/developers/grok-4-7', 'https://docs.x.ai/developers/model-capabilities/images/understanding', 'https://docs.x.ai/developers/model-capabilities/legacy/chat-completions'] },
  'grok-4.7-latest': { status: 'supported', sources: ['https://docs.x.ai/developers/models/grok-4.7', 'https://docs.x.ai/developers/grok-4-7'] }
};

function capability(model, _provider) {
  const m = String(model || '').trim().toLowerCase();
  if (!m) return 'unknown';
  if (DEEPSEEK_VISION_OFFICIAL[m]) return DEEPSEEK_VISION_OFFICIAL[m].status;
  if (m.startsWith('deepseek-')) return 'unknown';
  if (XAI_VISION_OFFICIAL[m]) return XAI_VISION_OFFICIAL[m].status;
  if (/doubao-seed-evolving/.test(m)) return 'supported';
  if (/\bvision\b/.test(m) || /[-_/]vision([-_/]|$)/.test(m) || /vision-/.test(m) || /-vision/.test(m)) return 'supported';
  /* 官方文档：GPT-4o / 4.1 / 5 / 6 旗舰对话模型支持图像输入；排除图像生成与音频等专用型号 */
  if (/^gpt-(4o|4\.1|5|6)($|[.-])/.test(m) && !/image|realtime|audio|tts|transcribe|whisper|moderation/.test(m)) return 'supported';
  if (/^(deepseek-chat|deepseek-reasoner|deepseek-coder)$/.test(m)) return 'unsupported';
  return 'unknown';
}

function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  const hex = buf.subarray(0, 12).toString('hex');
  if (hex.startsWith('89504e47')) return { mime: 'image/png' };
  if (hex.startsWith('ffd8ff')) return { mime: 'image/jpeg' };
  if (hex.startsWith('47494638')) return { mime: 'image/gif' };
  if (hex.startsWith('424d')) return { mime: 'image/bmp' };
  if (hex.startsWith('52494646') && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp' };
  return null;
}

function isSafeId(id) {
  return /^f_[a-z0-9]{8,64}$/i.test(String(id || ''));
}

function resolveLibraryPath(root, fileName) {
  const base = String(fileName || '');
  if (!base || base !== path.basename(base) || base.includes('..')) return null;
  if (/[\\/]/.test(base) || path.isAbsolute(base)) return null;
  const rootAbs = path.resolve(root);
  const file = path.resolve(rootAbs, base);
  const prefix = rootAbs.endsWith(path.sep) ? rootAbs : rootAbs + path.sep;
  if (file !== rootAbs && !file.startsWith(prefix)) return null;
  return file;
}

function collectAllowed(data, conversationId, Archive) {
  const g = ((data && data.groups) || []).find((x) => x.id === conversationId);
  if (!g) return { ok: false, reason: 'no-conversation', allowed: new Set() };
  const msgs = Archive && Archive.activeMessages ? Archive.activeMessages(data, g) : (g.messages || []);
  const allowed = new Set();
  for (const m of msgs) {
    if (g.kind !== 'dm' && m.privateOnly) continue;
    for (const f of m.attachments || []) {
      if (f && f.id) allowed.add(f.id);
    }
  }
  return { ok: true, group: g, allowed };
}

async function loadImages(opts) {
  const errors = [];
  const images = [];
  if (!opts || !opts.conversationId) return { images, errors: [{ reason: 'no-conversation', message: '没有当前会话，不能读图' }] };
  const auth = collectAllowed(opts.data, opts.conversationId, opts.Archive);
  if (!auth.ok) return { images, errors: [{ reason: auth.reason, message: '当前会话不存在或无权读图' }] };
  const ids = [...new Set(opts.ids || [])].slice(0, 8);
  let total = 0;
  for (const id of ids) {
    if (images.length >= MAX_IMAGES) {
      const skipped = opts.library && opts.library.items && opts.library.items[id];
      errors.push({ id, name: skipped && skipped.name, reason: 'too-many', message: (skipped && skipped.name ? skipped.name + '：' : '') + '本轮最多附带' + MAX_IMAGES + '张相关图，这张未附上' });
      continue;
    }
    if (!isSafeId(id)) { errors.push({ id, reason: 'bad-id', message: '图片编号格式无效，未读取' }); continue; }
    if (!auth.allowed.has(id)) { errors.push({ id, reason: 'unauthorized', message: '不是当前会话已授权的附件或生成图，未读取' }); continue; }
    const e = opts.library && opts.library.items && opts.library.items[id];
    if (!e) { errors.push({ id, reason: 'missing', message: '资料库里没有这张图' }); continue; }
    if (e.kind === 'video') {
      if (typeof opts.frameSampler !== 'function') {
        errors.push({ id, name: e.name, reason: 'video', message: (e.name || '视频') + '：不会把完整视频传给成员模型；没有可用的抽样帧工具时，不能声称看完视频' });
        continue;
      }
      let sampled = null;
      try { sampled = await opts.frameSampler({ itemId: id, id, count: Math.max(1, MAX_IMAGES - images.length) }); }
      catch (_) { errors.push({ id, name: e.name, reason: 'video-frames', message: (e.name || '视频') + '：抽样帧抽取失败。没有把完整视频发给模型，不能声称看完。' }); continue; }
      if (!sampled || !sampled.ok || !Array.isArray(sampled.frames) || !sampled.frames.length) {
        errors.push({ id, name: e.name, reason: 'video-frames', message: (e.name || '视频') + '：' + ((sampled && sampled.error) || '没有抽到抽样帧') + '。没有把完整视频发给模型，不能声称看完。' });
        continue;
      }
      let attached = 0; const ats = [];
      for (const fr of sampled.frames) {
        if (images.length >= MAX_IMAGES) { errors.push({ id, reason: 'too-many', message: '本轮最多附带' + MAX_IMAGES + '张相关图（含视频抽样帧）' }); break; }
        const buf = fr.buffer || (fr.dataUrl && fr.dataUrl.indexOf('base64,') >= 0 ? Buffer.from(fr.dataUrl.split('base64,')[1], 'base64') : null);
        if (!buf || !buf.length) continue;
        if (buf.length > MAX_BYTES) { errors.push({ id, reason: 'too-large', message: (e.name || '视频') + '的一张抽样帧超过4MB限制，已跳过' }); continue; }
        const mime = fr.mime || 'image/png';
        const url = fr.dataUrl && String(fr.dataUrl).startsWith('data:') ? fr.dataUrl : ('data:' + mime + ';base64,' + Buffer.from(buf).toString('base64'));
        if (total + url.length > MAX_TOTAL) { errors.push({ id, reason: 'too-large', message: '本轮图片合计超过大小限制，未再附加抽样帧' }); break; }
        total += url.length;
        const at = fr.at;
        images.push({ id: id + '#t=' + at, name: (e.name || '视频') + ' 第' + at + '秒抽样帧', mime, url, kind: 'video-frame', videoId: id, at });
        attached += 1; ats.push(at);
      }
      if (attached) errors.push({ id, name: e.name, reason: 'video-sample-note', message: (e.name || '视频') + '：已附上' + attached + '张抽样帧（约第 ' + ats.join('、') + ' 秒）。这是抽样，不是完整视频，不能声称已经看完。' });
      else errors.push({ id, name: e.name, reason: 'video-frames', message: (e.name || '视频') + '：抽样帧未能附上。没有把完整视频发给模型，不能声称看完。' });
      continue;
    }
    if (e.kind !== 'image') { errors.push({ id, name: e.name, reason: 'not-image', message: (e.name || '文件') + '不是图片，未传给模型' }); continue; }
    const file = resolveLibraryPath(opts.library.root, e.file);
    if (!file) { errors.push({ id, reason: 'path', message: '图片路径不在资料库范围内，未读取' }); continue; }
    let buf;
    try { buf = await fsp.readFile(file); } catch (_) { errors.push({ id, reason: 'missing', message: '图片文件缺失，未读取' }); continue; }
    if (buf.length > MAX_BYTES) { errors.push({ id, name: e.name, reason: 'too-large', message: (e.name || '图片') + '超过4MB限制，未读取' }); continue; }
    const sniffed = sniffImage(buf);
    if (!sniffed) { errors.push({ id, name: e.name, reason: 'type', message: (e.name || '文件') + '的内容不是可识别的图片，未读取' }); continue; }
    let data = buf, mime = sniffed.mime;
    if (typeof opts.resizer === 'function') {
      try {
        const r = opts.resizer(file, buf);
        if (r && r.buffer && r.mime && r.buffer.length && r.buffer.length <= MAX_BYTES) { data = r.buffer; mime = r.mime; }
      } catch (_) {}
    }
    const url = 'data:' + mime + ';base64,' + Buffer.from(data).toString('base64');
    if (total + url.length > MAX_TOTAL) { errors.push({ id, name: e.name, reason: 'too-large', message: (e.name || '图片') + '：本轮图片合计超过大小限制，这张未附上' }); continue; }
    total += url.length;
    images.push({ id, name: e.name, mime, url, kind: 'image' });
  }
  return { images, errors };
}

function notes(cap, model, images, errors, attempted) {
  const name = model || '当前模型';
  const imgs = images || [];
  const errs = errors || [];
  const had = attempted === true || imgs.length > 0 || errs.length > 0;
  if (!had) return '';
  if (cap === 'unsupported') {
    return '【看图】你当前模型（' + name + '）按已知能力不支持接收图片。程序没有把图发给你，也没有改你的模型或服务商。请勿声称已看到画面。如有OCR或发送时的视觉分析文字，只是间接资料，画面本身未经你核验。';
  }
  if (cap === 'unknown') {
    return '【看图】你当前模型（' + name + '）尚未确认支持看图。程序没有把图发给你（以免接口静默丢图），也没有改你的模型设置。请勿声称已看到画面。画面未经你核验。';
  }
  const parts = ['【看图】'];
  if (imgs.length) parts.push('程序已把本轮相关的' + imgs.length + '张图（' + imgs.map(function(im){return im.name||'未命名';}).join('、') + '；含视频抽样帧，如有）按多模态格式发给你当前模型（' + name + '），请依据可见画面回答。未附上的图片不要假装看过。抽样帧不等于看完视频，不能声称已经看完整段。');
  else if (errs.length) parts.push('本轮相关图片未能附上。请勿声称已看到画面。');
  if (errs.length) parts.push(errs.map((e) => e.message || e.reason).join('；'));
  return parts.join('');
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter((p) => p && p.type === 'text').map((p) => p.text || '').join('\n');
  return String(content || '');
}

function appendToLastUser(messages, note, images, cap) {
  // 只改最后一条 user 消息；保留 tool_calls / tool_call_id / name 等字段，
  // 否则记忆/加载工具续写时 DeepSeek 会因 tool 消息缺 tool_call_id 报 422。
  const msgs = (messages || []).map((m) => Object.assign({}, m));
  let idx = -1;
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') { idx = i; break; }
  if (!note && !(cap === 'supported' && images && images.length)) return msgs;
  const text = (idx >= 0 && textOf(msgs[idx].content) ? textOf(msgs[idx].content) + (note ? '\n' + note : '') : (note || ''));
  const content = (cap === 'supported' && images.length)
    ? [{ type: 'text', text }].concat(images.map((im) => ({ type: 'image_url', image_url: { url: im.url } })))
    : text;
  if (idx >= 0) msgs[idx] = Object.assign({}, msgs[idx], { role: 'user', content });
  else msgs.push({ role: 'user', content });
  return msgs;
}

async function prepare(payload, ctx) {
  const p = payload || {};
  const vision = p.vision;
  if (!vision) return { payload: p, attached: false, skipped: 'no-request' };
  const cfg = ctx && ctx.readConfig ? ctx.readConfig() : {};
  const peeked = (ctx && ctx.peekModel ? ctx.peekModel : peekModel)(cfg, p);
  const cap = capability(peeked.model, peeked.provider);
  const loaded = await loadImages({
    library: ctx && ctx.library,
    data: ctx && ctx.readChats ? ctx.readChats() : { groups: [] },
    conversationId: vision.conversationId,
    ids: vision.ids || [],
    Archive: ctx && ctx.Archive,
    resizer: ctx && ctx.resizer,
    frameSampler: ctx && ctx.frameSampler
  });
  const attach = cap === 'supported' ? loaded.images : [];
  const attempted = ((vision.ids || []).length > 0) || (loaded.images && loaded.images.length > 0) || (loaded.errors && loaded.errors.length > 0);
  // 纯文字回合不进入多模态改写：原样返回，避免重写消息结构。
  if (!attempted) return { payload: p, attached: false, skipped: 'no-attachments' };
  const note = attempted ? notes(cap, peeked.model, attach, loaded.errors, true) : '';
  return {
    payload: Object.assign({}, p, { messages: appendToLastUser(p.messages || [], note, attach, cap) }),
    attached: attach.length > 0,
    capability: cap,
    model: peeked.model,
    provider: peeked.provider,
    images: attach.map((x) => ({ id: x.id, name: x.name, mime: x.mime })),
    errors: loaded.errors,
    note
  };
}

function nativeImageResizer(nativeImage) {
  return function resizer(file) {
    if (!nativeImage || !nativeImage.createFromPath) return null;
    const image = nativeImage.createFromPath(file);
    if (!image || image.isEmpty()) return null;
    const size = image.getSize();
    const width = Math.min(size.width || 0, 1400) || 1400;
    const png = image.resize({ width }).toPNG();
    return png && png.length ? { buffer: png, mime: 'image/png' } : null;
  };
}

module.exports = {
  MAX_IMAGES, MAX_BYTES, peekModel, capability, DEEPSEEK_VISION_OFFICIAL, XAI_VISION_OFFICIAL, sniffImage, isSafeId, resolveLibraryPath,
  collectAllowed, loadImages, notes, appendToLastUser, prepare, nativeImageResizer
};
