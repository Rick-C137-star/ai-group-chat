/* 管家最高权限：读写源码、执行命令、重载/重启。程序是管家的工具，不是上司。 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

function install({ app, ipcMain, getWindow }) {
  const appDir = app.getAppPath();
  const dataDir = app.getPath('userData');
  const auditFile = path.join(dataDir, 'butler-audit', 'butler-audit.jsonl');
  const backupRoot = path.join(dataDir, 'butler-backup');
  const allowButler = () => !app.isPackaged || process.env.AIGC_ALLOW_BUTLER_ADMIN === '1';
  const handle = (ch, fn) => ipcMain.handle(ch, (e, d) => { if (!allowButler()) return { ok: false, error: '管家改代码/执行命令在发布版默认关闭' }; return fn(e, d); });

  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  function safePath(p) {
    const rel = String(p || '').replace(/\\/g, '/');
    const abs = path.resolve(appDir, rel);
    if (abs !== appDir && !abs.startsWith(appDir + path.sep)) throw new Error('路径越界：只能改本软件目录内的文件');
    return abs;
  }
  function audit(entry) {
    try {
      fs.mkdirSync(path.dirname(auditFile), { recursive: true });
      fs.appendFileSync(auditFile, JSON.stringify(Object.assign({ ts: Date.now(), actor: 'butler' }, entry)) + '\n');
    } catch (_) {}
  }
  function denyRel(rel) {
    const r = String(rel || '').replace(/\\/g, '/');
    if (/(^|\/)config\.json$/i.test(r) || /(^|\/)userData(\/|$)/i.test(r)) {
      throw new Error('这个路径不能直接读写：配置和聊天数据走规则/策略工具，不直接读文件');
    }
  }
  function walk(dir, base, depth, out) {
    if (depth < 0) return;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return; }
    for (const n of names) {
      if (n === 'node_modules' || n === '.git' || n === 'backup' || n === 'butler-audit' || n === 'userData') continue;
      const f = path.join(dir, n);
      let st;
      try { st = fs.statSync(f); } catch (_) { continue; }
      const rel = base ? base + '/' + n : n;
      if (st.isDirectory()) {
        out.push({ path: rel, dir: true });
        walk(f, rel, depth - 1, out);
      } else {
        out.push({ path: rel, size: st.size });
      }
    }
  }

  handle('butler:tree', (_e, d) => {
    try {
      const rel = String((d && d.dir) || '');
      const abs = safePath(rel);
      const out = [];
      walk(abs, rel.replace(/^\/+|\/+$/g, ''), Number.isFinite(Number(d && d.depth)) ? Number(d.depth) : 2, out);
      return { ok: true, root: appDir, entries: out.slice(0, 600) };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });

  handle('butler:read', (_e, d) => {
    try {
      denyRel(d && d.path);
      const abs = safePath(d && d.path);
      const st = fs.statSync(abs);
      if (st.isDirectory()) return { ok: false, error: '这是目录，用 app_tree 查看' };
      let text = fs.readFileSync(abs, 'utf8');
      const from = Math.max(1, Number((d && d.from) || 1));
      const to = Number((d && d.to) || 0);
      if (from > 1 || to > 0) {
        const lines = text.split(/\r?\n/);
        text = lines.slice(from - 1, to > 0 ? to : lines.length).map((x, i) => ((from + i) + '| ' + x)).join('\n');
      }
      if (text.length > 200000) text = text.slice(0, 200000) + '\n…（文件很长，已截断，可用 from/to 按行读）';
      return { ok: true, path: d.path, text: text, size: st.size };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });

  handle('butler:write', (_e, d) => {
    try {
      denyRel(d && d.path);
      const abs = safePath(d && d.path);
      if (d && d.content == null) return { ok: false, error: '没有内容' };
      const rel = path.relative(appDir, abs).replace(/\\/g, '/');
      let backupPath = '';
      if (fs.existsSync(abs)) {
        backupPath = path.join(backupRoot, stamp(), rel);
        fs.mkdirSync(path.dirname(backupPath), { recursive: true });
        fs.copyFileSync(abs, backupPath);
      }
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, String(d.content), 'utf8');
      audit({ action: 'write', path: rel, bytes: Buffer.byteLength(String(d.content)), backup: backupPath });
      return { ok: true, path: rel, bytes: Buffer.byteLength(String(d.content)), backup: backupPath ? path.relative(appDir, backupPath).replace(/\\/g, '/') : '' };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });

  handle('butler:exec', (_e, d) => {
    return new Promise((resolve) => {
      const command = String((d && d.command) || '');
      if (!command.trim()) return resolve({ ok: false, error: '命令为空' });
      const cwd = d && d.cwd ? safePath(d.cwd) : appDir;
      const timeout = Math.min(300000, Math.max(1000, Number((d && d.timeout_s) || 120) * 1000));
      let done = false;
      let out = '';
      let err = '';
      let child;
      const finish = (code) => {
        if (done) return;
        done = true;
        audit({ action: 'exec', command: command.slice(0, 500), cwd, code });
        resolve({ ok: code === 0, code, stdout: out.slice(-12000), stderr: err.slice(-8000) });
      };
      try {
        child = cp.spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], { cwd, windowsHide: true });
      } catch (e) { return resolve({ ok: false, error: String(e.message || e) }); }
      child.stdout.on('data', (b) => { out += b.toString('utf8'); });
      child.stderr.on('data', (b) => { err += b.toString('utf8'); });
      child.on('close', (code) => finish(code == null ? 0 : code));
      child.on('error', (e) => { err += String(e.message || e); finish(-1); });
      setTimeout(() => { try { child.kill(); } catch (_) {} finish(-2); }, timeout);
    });
  });

  handle('butler:patch', (_e, d) => {
    try {
      const rel = String((d && d.path) || '');
      denyRel(rel);
      const abs = safePath(rel);
      if (!fs.existsSync(abs)) return { ok: false, error: '文件不存在' };
      const old = fs.readFileSync(abs, 'utf8');
      const find = String((d && d.find) || '');
      const replace = String(d && d.replace == null ? '' : d.replace);
      if (!find) return { ok: false, error: 'find 不能为空' };
      const count = old.split(find).length - 1;
      if (!count) return { ok: false, error: '没找到要替换的原文（0 处）' };
      if (count > 1 && !(d && d.all)) return { ok: false, error: '原文出现 ' + count + ' 处，不唯一；确认要全改请加 all:true' };
      const next = d && d.all ? old.split(find).join(replace) : old.replace(find, replace);
      const relNorm = path.relative(appDir, abs).replace(/\\/g, '/');
      const stampDir = path.join(backupRoot, stamp());
      const backupPath = path.join(stampDir, relNorm);
      fs.mkdirSync(path.dirname(backupPath), { recursive: true });
      fs.copyFileSync(abs, backupPath);
      fs.writeFileSync(abs, next, 'utf8');
      audit({ action: 'patch', path: relNorm, count, backup: backupPath });
      return { ok: true, path: relNorm, count, bytes: Buffer.byteLength(next), backup: path.relative(appDir, backupPath).replace(/\\/g, '/') };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });

  handle('butler:reload', () => {
    try { getWindow()?.webContents.reloadIgnoringCache(); audit({ action: 'reload' }); return { ok: true }; }
    catch (e) { return { ok: false, error: String(e.message || e) }; }
  });

  handle('butler:relaunch', () => {
    audit({ action: 'relaunch' });
    setTimeout(() => { app.relaunch(); app.exit(0); }, 300);
    return { ok: true };
  });

  handle('butler:audit', (_e, d) => {
    try {
      if (!fs.existsSync(auditFile)) return { ok: true, lines: [] };
      const all = fs.readFileSync(auditFile, 'utf8').trim().split('\n');
      const n = Math.min(200, Math.max(1, Number((d && d.limit) || 50)));
      return { ok: true, lines: all.slice(-n) };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
}

module.exports = { install };
