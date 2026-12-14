/**
 * 受控文件生成：只写入 userData/generated，校验类型/大小/路径/敏感名。
 * 文本格式按 UTF-8 直写；.docx/.xlsx/.pdf/.html 走结构化生成并独立回读校验。
 * 未真实写成文件不得报告已交付。不读全盘，不接外部服务。
 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const Kit = require('../shared/deliver-kit');

function isInside(root, target) {
  const rootAbs = path.resolve(root);
  const t = path.resolve(target);
  const prefix = rootAbs.endsWith(path.sep) ? rootAbs : rootAbs + path.sep;
  return t === rootAbs || t.startsWith(prefix);
}

function indexPath(root) {
  return path.join(path.resolve(root), 'index.json');
}

function readIndex(root) {
  const p = indexPath(root);
  try {
    const raw = fs.readFileSync(p, 'utf8');
    const data = JSON.parse(raw);
    if (data && typeof data === 'object' && data.files && typeof data.files === 'object') return data;
  } catch (_) {}
  return { files: {} };
}

function writeIndex(root, data) {
  const p = indexPath(root);
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, p);
}

function yyyymmdd(ts) {
  const d = ts ? new Date(ts) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return '' + y + m + day;
}

function planPath(root, filename) {
  const name = Kit.validateName(filename);
  if (!name.ok) return name;
  const rootAbs = path.resolve(root);
  const id = 'd_' + crypto.randomBytes(16).toString('hex');
  const day = yyyymmdd();
  const dir = path.resolve(rootAbs, day);
  const file = path.resolve(dir, id + '_' + name.filename);
  if (!isInside(rootAbs, dir) || !isInside(dir, file)) {
    return { ok: false, error: '路径越权，未写入文件' };
  }
  return { ok: true, id, filename: name.filename, ext: name.ext, dir, file, rel: path.relative(rootAbs, file) };
}

async function cleanupTmpAndFile(tmp, file) {
  try { await fsp.unlink(tmp); } catch (_) {}
  if (file) {
    try { await fsp.unlink(file); } catch (_) {}
  }
}

async function writeFile(input) {
  const root = input && input.root;
  if (!root) return { ok: false, written: false, error: '缺少生成目录，未写入文件' };
  const planned = planPath(root, input.filename);
  if (!planned.ok) return { ok: false, written: false, error: planned.error };
  const body = Kit.validateContent(input.content);
  if (!body.ok) return { ok: false, written: false, error: body.error };

  let payload;
  let kind = Kit.kindOf(planned.ext);
  const mime = Kit.mimeOf(planned.ext);
  if (Kit.isOfficeExt(planned.ext)) {
    let built;
    try {
      const build = require('./deliver-build');
      built = await build.build(planned.ext, body.text);
    } catch (err) {
      return { ok: false, written: false, error: '生成失败：' + String((err && err.message) || err || '未知错误') + '。未写入文件' };
    }
    if (!built || !built.ok || !built.buffer || !built.buffer.length) {
      return { ok: false, written: false, error: ((built && built.error) || '生成或回读校验失败') + '。未写入文件' };
    }
    payload = built.buffer;
  } else {
    payload = Buffer.from(body.text, 'utf8');
    kind = 'text';
  }

  await fsp.mkdir(planned.dir, { recursive: true });
  const tmp = planned.file + '.tmp';
  try {
    await fsp.writeFile(tmp, payload);
    await fsp.rename(tmp, planned.file);
  } catch (e) {
    await cleanupTmpAndFile(tmp, planned.file);
    return { ok: false, written: false, error: '写入失败，未交付' };
  }
  let st;
  try {
    st = await fsp.stat(planned.file);
  } catch (_) {
    await cleanupTmpAndFile(tmp, planned.file);
    return { ok: false, written: false, error: '写入后无法确认文件，未交付' };
  }
  const expected = payload.length;
  if (!st.isFile() || st.size === 0 || st.size !== expected) {
    await cleanupTmpAndFile(tmp, planned.file);
    return { ok: false, written: false, error: '写入内容不一致或为空，已撤销，未交付' };
  }
  const rec = {
    id: planned.id,
    name: planned.filename,
    ext: planned.ext,
    size: st.size,
    rel: planned.rel,
    kind: kind,
    mime: mime,
    generated: true,
    aiId: String((input && input.aiId) || '').slice(0, 80),
    conversationId: String((input && input.conversationId) || '').slice(0, 80),
    ts: Date.now()
  };
  const idx = readIndex(root);
  idx.files[rec.id] = rec;
  writeIndex(root, idx);
  return { ok: true, written: true, file: rec };
}

function find(root, id) {
  const key = String(id || '');
  if (!/^d_[a-f0-9]{32}$/i.test(key)) return null;
  const rec = readIndex(root).files[key];
  if (!rec || !rec.rel) return null;
  const abs = path.resolve(root, rec.rel);
  if (!isInside(root, abs)) return null;
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  return { rec, abs };
}

async function readText(root, id) {
  const hit = find(root, id);
  if (!hit) return { ok: false, error: '找不到这份受控附件' };
  if (hit.rec && Kit.isOfficeExt(hit.rec.ext) && hit.rec.ext !== '.html') {
    return { ok: false, error: '该附件为二进制办公格式，请使用打开或另存为' };
  }
  const text = await fsp.readFile(hit.abs, 'utf8');
  return { ok: true, text, file: hit.rec };
}

async function openFile(root, id, opener) {
  const hit = find(root, id);
  if (!hit) return { ok: false, error: '找不到这份受控附件' };
  if (typeof opener !== 'function') return { ok: false, error: '当前环境不能打开文件' };
  const err = await opener(hit.abs);
  if (err) return { ok: false, error: String(err) };
  return { ok: true, name: hit.rec.name };
}

async function saveAs(root, id, destPath) {
  const hit = find(root, id);
  if (!hit) return { ok: false, error: '找不到这份受控附件' };
  const dest = String(destPath || '');
  if (!dest || dest.includes('\0')) return { ok: false, error: '保存路径无效' };
  await fsp.copyFile(hit.abs, dest);
  return { ok: true, name: hit.rec.name };
}

module.exports = {
  isInside,
  planPath,
  writeFile,
  find,
  readText,
  openFile,
  saveAs,
  readIndex,
  MAX_BYTES: Kit.MAX_BYTES
};
