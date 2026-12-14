const fs = require('fs');
const path = require('path');

const FILES = {
  config: 'config.json',
  chats: 'chats.json',
  tasks: 'tasks.json',
  audit: 'call-audit.jsonl',
};

function packBundle(dataDir) {
  const bundle = {
    app: 'ai-group-chat-desktop',
    version: 2,
    exportedAt: new Date().toISOString(),
    files: {},
  };
  for (const [key, name] of Object.entries(FILES)) {
    const p = path.join(dataDir, name);
    if (!fs.existsSync(p)) continue;
    let text = fs.readFileSync(p, 'utf8');
    if (key === 'config') {
      try {
        const c = JSON.parse(text);
        for (const k of ['apiKey','arkApiKey','xaiApiKey','openaiApiKey','searchApiKey','visionKey','_encSecrets']) delete c[k];
        text = JSON.stringify(c, null, 2);
      } catch (_) {}
    }
    bundle.files[key] = text;
  }
  return bundle;
}

function hasKeyInBundle(bundle) {
  return Boolean(bundle && bundle.files && bundle.files.config && /"apiKey"\s*:\s*"(?!\s*")/.test(bundle.files.config));
}

function validateBundle(bundle) {
  if (!bundle || !bundle.files || typeof bundle.files.chats !== 'string') {
    return { ok: false, error: '这不是 AI 群聊的备份文件（缺少会话数据）。' };
  }
  let chats;
  try {
    chats = JSON.parse(bundle.files.chats);
  } catch (e) {
    return { ok: false, error: '会话数据已损坏，无法导入。' };
  }
  if (!chats || typeof chats !== 'object' || !Array.isArray(chats.groups)) {
    return { ok: false, error: '会话数据格式不对，无法导入。' };
  }
  for (const key of ['config', 'tasks']) {
    if (typeof bundle.files[key] !== 'string') continue;
    try {
      JSON.parse(bundle.files[key]);
    } catch (e) {
      return { ok: false, error: (key === 'config' ? '配置' : '定时任务') + '数据已损坏，无法导入。' };
    }
  }
  return { ok: true };
}

function applyBundle(dataDir, bundle) {
  const v = validateBundle(bundle);
  if (!v.ok) return v;
  fs.mkdirSync(dataDir, { recursive: true });
  const backupDir = path.join(dataDir, 'before-import-' + Date.now());
  fs.mkdirSync(backupDir, { recursive: true });
  for (const [, name] of Object.entries(FILES)) {
    const p = path.join(dataDir, name);
    if (fs.existsSync(p)) {
      try { fs.copyFileSync(p, path.join(backupDir, name)); } catch (_) {}
    }
  }
  const written = [];
  for (const [key, name] of Object.entries(FILES)) {
    if (typeof bundle.files[key] === 'string') {
      const dest = path.join(dataDir, name);
      const tmp = dest + '.tmp';
      let text = bundle.files[key];
      if (key === 'config') { try { const c = JSON.parse(text); for (const k of ['apiKey','arkApiKey','xaiApiKey','openaiApiKey','searchApiKey','visionKey','_encSecrets']) delete c[k]; text = JSON.stringify(c, null, 2); } catch (_) {} }
      fs.writeFileSync(tmp, text, 'utf8');
      fs.renameSync(tmp, dest);
      written.push(name);
    }
  }
  return { ok: true, written, backupDir };
}

function install({ app, ipcMain, dialog }) {
  const dataDir = () => app.getPath('userData');

  ipcMain.handle('transfer:export', async () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog({
      title: '导出全部数据（不含密钥，换机后需重新填写）',
      defaultPath: 'AI群聊备份-' + stamp + '.json',
      filters: [{ name: 'JSON 备份', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const bundle = packBundle(dataDir());
    fs.writeFileSync(r.filePath, JSON.stringify(bundle), 'utf8');
    return { ok: true, path: r.filePath, size: fs.statSync(r.filePath).size, hasKey: hasKeyInBundle(bundle) };
  });

  ipcMain.handle('transfer:import', async () => {
    const r = await dialog.showOpenDialog({
      title: '选择备份文件',
      properties: ['openFile'],
      filters: [{ name: 'JSON 备份', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    let bundle;
    try {
      bundle = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    } catch (e) {
      return { ok: false, error: '文件不是有效的 JSON，可能已损坏。' };
    }
    return applyBundle(dataDir(), bundle);
  });

  ipcMain.handle('transfer:relaunch', () => {
    app.relaunch();
    app.exit(0);
  });
}

module.exports = { install, packBundle, applyBundle, validateBundle, hasKeyInBundle, FILES };
