/* 模块27：在现有 Library（复制/抽文本/切块）上挂资料目录 catalog.json。不另起一份文件库。 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { spawn } = require('node:child_process');
const Kit = require('../shared/library-kit');

function attachCatalog(library) {
  const catPath = path.join(library.root, 'catalog.json');

  function load() {
    try {
      const raw = JSON.parse(fs.readFileSync(catPath, 'utf8'));
      if (Array.isArray(raw)) return raw;
      if (raw && Array.isArray(raw.items)) return raw.items;
    } catch (_) {}
    return [];
  }

  function save() {
    const tmp = catPath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, items: library.catalog }, null, 0), 'utf8');
    fs.renameSync(tmp, catPath);
  }

  library.catalog = load();

  library.publicCatalog = function (e) {
    if (!e) return null;
    const file = e.fileId && library.items[e.fileId] ? library.public(library.items[e.fileId]) : null;
    return {
      id: e.id,
      fileId: e.fileId,
      title: e.title,
      summary: e.summary,
      addedAt: e.addedAt,
      addedBy: e.addedBy,
      scope: e.scope,
      ownerId: e.ownerId || '',
      conversationId: e.conversationId || '',
      privateOnly: !!e.privateOnly,
      sourceType: e.sourceType,
      url: e.url || '',
      hasLocalText: !!e.hasLocalText,
      proposalStatus: e.proposalStatus || 'accepted',
      proposedBy: e.proposedBy || '',
      proposalNote: e.proposalNote || '',
      status: e.status || 'active',
      file: file ? { id: file.id, name: file.name, size: file.size, kind: file.kind, chunkCount: file.chunkCount, status: file.status } : null
    };
  };

  library.listCatalog = function (filter) {
    const f = filter || {};
    return (library.catalog || [])
      .filter((e) => e && e.status !== 'deleted')
      .filter((e) => {
        if (f.pendingOnly) return Kit.isPending(e);
        if (f.excludePending) return !Kit.isPending(e);
        return true;
      })
      .map((e) => library.publicCatalog(e));
  };

  library.addCatalog = function (input, ts) {
    const entry = Kit.makeEntry(input, ts);
    const dup = (library.catalog || []).find(
      (x) =>
        x &&
        x.status !== 'deleted' &&
        ((entry.fileId && x.fileId === entry.fileId && x.scope === entry.scope && (x.ownerId || '') === (entry.ownerId || '')) ||
          (entry.url && x.url === entry.url && x.scope === entry.scope))
    );
    if (dup && dup.proposalStatus === 'pending' && entry.proposalStatus === 'accepted') {
      Object.assign(dup, entry, { id: dup.id, addedAt: dup.addedAt });
      save();
      return { added: true, item: library.publicCatalog(dup), updated: true };
    }
    if (dup && !Kit.isPending(dup) && entry.proposalStatus !== 'pending') {
      return { added: false, rejected: 'duplicate', item: library.publicCatalog(dup) };
    }
    library.catalog.push(entry);
    save();
    return { added: true, item: library.publicCatalog(entry) };
  };

  library.catalogFromFile = async function (fileId, meta, ts) {
    const e = library.items[fileId];
    if (!e) return { added: false, rejected: 'missing-file' };
    let text = '';
    try {
      text = await fsp.readFile(path.join(library.root, fileId + '.txt'), 'utf8');
    } catch (_) {}
    const sum = Kit.makeSummary(text, (meta && meta.title) || e.name);
    return library.addCatalog(
      Object.assign({}, meta || {}, {
        fileId,
        title: sum.title,
        summary: (meta && meta.summary) || sum.summary,
        hasLocalText: !!text,
        sourceType: (meta && meta.sourceType) || 'file'
      }),
      ts
    );
  };

  library.updateCatalog = function (id, patch) {
    const item = (library.catalog || []).find((x) => x && x.id === id);
    if (!item || item.status === 'deleted') return null;
    if (patch && patch.title) item.title = String(patch.title).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (patch && patch.summary != null) item.summary = String(patch.summary).slice(0, 280);
    if (patch && patch.scope) {
      const s = Kit.normScope(patch.scope, patch);
      item.scope = s.scope;
      item.privateOnly = !!s.privateOnly;
    }
    if (patch && patch.ownerId != null) item.ownerId = String(patch.ownerId);
    if (patch && patch.conversationId != null) item.conversationId = String(patch.conversationId);
    if (patch && patch.proposalStatus) item.proposalStatus = patch.proposalStatus;
    if (item.privateOnly && !item.privateConversationId) {
      item.privateConversationId = item.conversationId || '';
    }
    save();
    return library.publicCatalog(item);
  };

  library.setProposal = function (id, status) {
    const item = (library.catalog || []).find((x) => x && x.id === id);
    if (!item) return null;
    if (status === 'accepted') {
      item.proposalStatus = 'accepted';
      item.status = 'active';
    } else if (status === 'ignored') {
      item.proposalStatus = 'ignored';
    } else if (status === 'pending') {
      item.proposalStatus = 'pending';
    }
    save();
    return library.publicCatalog(item);
  };

  library.deleteCatalog = async function (id, opts) {
    const idx = (library.catalog || []).findIndex((x) => x && x.id === id);
    if (idx < 0) return { ok: false };
    const item = library.catalog[idx];
    item.status = 'deleted';
    item.deletedAt = Date.now();
    save();
    const fileId = item.fileId;
    if (opts && opts.deleteFile && fileId) {
      const still = (library.catalog || []).some((x) => x && x.id !== id && x.status !== 'deleted' && x.fileId === fileId);
      if (!still) await library.discard(fileId).catch(() => {});
    }
    return { ok: true };
  };

  library.searchCatalog = function (query, ctx) {
    const q = String(query || '').trim();
    return (library.catalog || [])
      .filter((e) => e && e.status !== 'deleted')
      .filter((e) => !q || Kit.scoreBlob((e.title || '') + ' ' + (e.summary || '') + ' ' + (e.url || ''), q) > 0)
      .map((e) => library.publicCatalog(e));
  };

  library.recall = async function (query, ctx, opts) {
    const texts = {};
    for (const e of library.catalog || []) {
      if (!e || e.status === 'deleted' || Kit.isPending(e)) continue;
      const key = e.fileId || e.id;
      if (e.fileId) {
        try {
          texts[e.fileId] = await fsp.readFile(path.join(library.root, e.fileId + '.txt'), 'utf8');
        } catch (_) {
          texts[e.fileId] = '';
        }
      }
    }
    return Kit.recallFromCatalog(library.catalog, texts, query, ctx, opts);
  };

  library.pendingCount = function () {
    return (library.catalog || []).filter((e) => e && e.status !== 'deleted' && Kit.isPending(e) && e.proposalStatus === 'pending').length;
  };

  library.catalogSize = function () {
    let bytes = 0;
    let files = 0;
    try {
      for (const n of fs.readdirSync(library.root)) {
        const st = fs.statSync(path.join(library.root, n));
        if (st.isFile()) {
          files++;
          bytes += st.size;
        }
      }
    } catch (_) {}
    return { bytes, files, items: (library.catalog || []).filter((e) => e && e.status !== 'deleted').length };
  };

  function runPs(command) {
    return new Promise((resolve, reject) => {
      const p = spawn('powershell.exe', ['-NoProfile', '-Command', command], { windowsHide: true });
      let err = '';
      p.stderr.on('data', (d) => {
        err += d.toString();
      });
      p.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(err || 'powershell exit ' + code));
      });
    });
  }

  library.exportArchive = async function (destZip) {
    save();
    library.save();
    const dest = String(destZip);
    if (fs.existsSync(dest)) fs.rmSync(dest, { force: true });
    const src = library.root.replace(/'/g, "''");
    const out = dest.replace(/'/g, "''");
    await runPs("Compress-Archive -Path (Join-Path '" + src + "' '*') -DestinationPath '" + out + "' -Force");
    const st = fs.statSync(dest);
    return { ok: true, path: dest, size: st.size, ...library.catalogSize() };
  };

  library.importArchive = async function (srcZip) {
    const src = String(srcZip);
    if (!fs.existsSync(src)) return { ok: false, error: '找不到备份文件' };
    const tmp = path.join(library.root, '_import_' + Date.now());
    fs.mkdirSync(tmp, { recursive: true });
    try {
      const inPath = src.replace(/'/g, "''");
      const outPath = tmp.replace(/'/g, "''");
      await runPs("Expand-Archive -LiteralPath '" + inPath + "' -DestinationPath '" + outPath + "' -Force");
      let rootDir = tmp;
      if (!fs.existsSync(path.join(tmp, 'index.json')) && !fs.existsSync(path.join(tmp, 'catalog.json'))) {
        const kids = fs.readdirSync(tmp);
        if (kids.length === 1 && fs.statSync(path.join(tmp, kids[0])).isDirectory()) rootDir = path.join(tmp, kids[0]);
      }
      let added = 0;
      const idxFile = path.join(rootDir, 'index.json');
      if (fs.existsSync(idxFile)) {
        let incoming = {};
        try {
          incoming = JSON.parse(fs.readFileSync(idxFile, 'utf8')) || {};
        } catch (_) {}
        for (const id of Object.keys(incoming)) {
          const e = incoming[id];
          if (!e || library.items[id]) continue;
          const base = e.file || id + (e.ext || '');
          const from = path.join(rootDir, base);
          const txtFrom = path.join(rootDir, id + '.txt');
          if (fs.existsSync(from)) fs.copyFileSync(from, path.join(library.root, path.basename(base)));
          if (fs.existsSync(txtFrom)) fs.copyFileSync(txtFrom, path.join(library.root, id + '.txt'));
          library.items[id] = e;
          added++;
        }
        library.save();
      }
      const catFile = path.join(rootDir, 'catalog.json');
      let catAdded = 0;
      if (fs.existsSync(catFile)) {
        let incomingCat = [];
        try {
          const raw = JSON.parse(fs.readFileSync(catFile, 'utf8'));
          incomingCat = Array.isArray(raw) ? raw : raw.items || [];
        } catch (_) {}
        const have = new Set((library.catalog || []).filter((x) => x && x.status !== 'deleted').map((x) => x.id));
        incomingCat.forEach((e) => {
          if (!e || !e.id || have.has(e.id)) return;
          library.catalog.push(e);
          have.add(e.id);
          catAdded++;
        });
        save();
      }
      return { ok: true, filesAdded: added, catalogAdded: catAdded, ...library.catalogSize() };
    } finally {
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
      } catch (_) {}
    }
  };

  return library;
}

module.exports = { attachCatalog };