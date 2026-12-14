/* 聊天可靠性：按会话草稿、粘贴识图、贴底滚动、分会话发送锁、群成员增删（不碰通讯录）。页面与测试共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ComposerKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function isPinnedToBottom(box, slop) {
    if (!box) return true;
    const s = slop == null ? 80 : slop;
    return box.scrollHeight - box.scrollTop - box.clientHeight <= s;
  }

  function collectClipboardFiles(cd) {
    const out = [];
    const seenRef = new Set();
    function add(f) {
      if (!f) return;
      if (seenRef.has(f)) return;
      seenRef.add(f);
      out.push(f);
    }
    if (cd && cd.files) {
      const files = cd.files;
      const n = files.length || 0;
      for (let i = 0; i < n; i++) add(typeof files.item === 'function' ? files.item(i) : files[i]);
    }
    const items = cd && cd.items;
    if (items) {
      const n = items.length || 0;
      for (let i = 0; i < n; i++) {
        const it = typeof items.item === 'function' ? items.item(i) : items[i];
        if (!it) continue;
        if (it.kind === 'file' && /^image\//i.test(it.type || '') && typeof it.getAsFile === 'function') add(it.getAsFile());
      }
    }
    return out;
  }

  function hexFromBuffer(buf) {
    const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u.length; i++) s += (u[i] + 256).toString(16).slice(1);
    return s;
  }

  async function hashFileContent(f) {
    if (!f) return '';
    try {
      const buf = await (f.arrayBuffer ? f.arrayBuffer() : Promise.resolve(null));
      if (!buf) return '';
      if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
        const dig = await crypto.subtle.digest('SHA-256', buf);
        return hexFromBuffer(dig);
      }
      try {
        const nodeCrypto = require('crypto');
        return nodeCrypto.createHash('sha256').update(Buffer.from(buf)).digest('hex');
      } catch (_) {
        return 'full:' + hexFromBuffer(buf);
      }
    } catch (_) {
      return '';
    }
  }

  async function dedupeClipboardFiles(files) {
    const list = Array.isArray(files) ? files.filter(Boolean) : [];
    const out = [];
    const hashes = new Set();
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (out.includes(f)) continue;
      const h = await hashFileContent(f);
      if (h && hashes.has(h)) continue; // 仅在全文内容相同去重，不用元数据或抽样碰撞当同一文件
      if (h) hashes.add(h);
      out.push(f);
    }
    return out;
  }

  function filesFromClipboard(cd) {
    const collected = collectClipboardFiles(cd);
    // 同步调用仍返回不去元数据去重的列表（同引用已合并）。需要内容去重时用 filesFromClipboardAsync。
    return collected;
  }

  function filesFromClipboardAsync(cd) {
    return dedupeClipboardFiles(collectClipboardFiles(cd));
  }

  function saveDraft(store, groupId, text) {
    const next = store && typeof store === 'object' ? store : {};
    if (!groupId) return next;
    next[groupId] = { text: String(text == null ? '' : text) };
    return next;
  }

  function loadDraft(store, groupId) {
    if (!store || !groupId || !store[groupId]) return '';
    return String(store[groupId].text || '');
  }

  function switchDraft(store, fromId, fromText, toId) {
    const next = saveDraft(store, fromId, fromText);
    return { store: next, text: loadDraft(next, toId) };
  }

  function isGroupSending(turns, groupId) {
    if (!groupId || !turns) return false;
    const t = turns[groupId];
    return !!(t && t.sending && t.ctl && !t.ctl.aborted);
  }

  function otherGroupSending(turns, groupId) {
    if (!turns) return false;
    return Object.keys(turns).some(function (id) { return id !== groupId && isGroupSending(turns, id); });
  }

  function recomputeSending(turns) {
    if (!turns) return false;
    return Object.keys(turns).some(function (id) { return !!(turns[id] && turns[id].sending && !(turns[id].ctl && turns[id].ctl.aborted && !turns[id].sending)); }) || Object.keys(turns).some(function (id) { return !!(turns[id] && turns[id].sending); });
  }

  function shouldBlockComposer(opts) {
    const o = opts || {};
    if (!o.groupId) return true;
    if (o.uploadBusy) return true;
    const sendingHere = !!o.sendingHere;
    const canInterrupt = !!o.canInterrupt;
    if (sendingHere && !canInterrupt) return true;
    return false;
  }

  function shouldMarkAtVisible(flags) {
    const f = flags || {};
    if (f.programmaticScroll) return false;
    if (f.documentHidden) return false;
    if (f.hasFocus === false) return false;
    return true;
  }

  function applyGroupMembers(memberIds, mode, picked, minKeep) {
    const cur = Array.isArray(memberIds) ? memberIds.slice() : [];
    const pick = [...new Set((picked || []).filter(Boolean))];
    const keep = minKeep == null ? 1 : minKeep;
    if (mode === 'add') {
      const set = new Set(cur);
      const added = [];
      pick.forEach(function (id) { if (!set.has(id)) { set.add(id); added.push(id); } });
      return { ok: true, memberIds: [...set], added: added, removed: [], addressBookTouched: false };
    }
    if (mode === 'remove') {
      const drop = new Set(pick);
      const next = cur.filter(function (id) { return !drop.has(id); });
      if (next.length < keep) return { ok: false, error: '群里至少保留 ' + keep + ' 个 AI 成员', memberIds: cur, added: [], removed: [], addressBookTouched: false };
      return { ok: true, memberIds: next, added: [], removed: cur.filter(function (id) { return drop.has(id); }), addressBookTouched: false };
    }
    if (mode === 'manage') {
      if (pick.length < keep) return { ok: false, error: '群里至少保留 ' + keep + ' 个 AI 成员', memberIds: cur, added: [], removed: [], addressBookTouched: false };
      const set = new Set(pick);
      const next = [];
      pick.forEach(function (id) { if (!next.includes(id)) next.push(id); });
      return {
        ok: true,
        memberIds: next,
        added: next.filter(function (id) { return cur.indexOf(id) < 0; }),
        removed: cur.filter(function (id) { return !set.has(id); }),
        addressBookTouched: false
      };
    }
    return { ok: false, error: '未知操作', memberIds: cur, added: [], removed: [], addressBookTouched: false };
  }

  return {
    isPinnedToBottom: isPinnedToBottom,
    collectClipboardFiles: collectClipboardFiles,
    hashFileContent: hashFileContent,
    dedupeClipboardFiles: dedupeClipboardFiles,
    filesFromClipboard: filesFromClipboard,
    filesFromClipboardAsync: filesFromClipboardAsync,
    saveDraft: saveDraft,
    loadDraft: loadDraft,
    switchDraft: switchDraft,
    isGroupSending: isGroupSending,
    otherGroupSending: otherGroupSending,
    recomputeSending: recomputeSending,
    shouldBlockComposer: shouldBlockComposer,
    shouldMarkAtVisible: shouldMarkAtVisible,
    applyGroupMembers: applyGroupMembers
  };
});