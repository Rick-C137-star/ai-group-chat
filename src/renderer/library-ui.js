/* 模块27 资料库界面：查看/搜索/删除、收入文件或网页、确认 AI 建议、单独导出导入。 */
(function () {
  function $(sel, root) { return (root || document).querySelector(sel); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function scopeLabel(e) {
    const map = (window.LibraryKit && LibraryKit.SCOPE_LABELS) || { shared: '共享', ai: '某AI专用', group: '本群', private: '私密' };
    if (e.scope === 'ai' && e.ownerId && typeof getAi === 'function') {
      const ai = getAi(e.ownerId);
      return (ai && ai.name ? ai.name + '专用' : map.ai);
    }
    return map[e.scope] || e.scope || '共享';
  }

  function shelfCard(id) {
    return window.ShelfKit && typeof state !== 'undefined' && state.data && state.data.shelf ? ShelfKit.cardFor(state.data.shelf, 'library', id) : null;
  }
  function shelfPath(id) {
    const c = shelfCard(id);
    return c ? ShelfKit.pathText(state.data.shelf, c.categoryId) : '';
  }
  let lastItems = [];

  function status() {
    return $('#libStatus');
  }

  function setStatus(text) {
    const el = status();
    if (el) el.textContent = text || '';
  }

  function ais() {
    if (typeof allAis === 'function') return allAis();
    if (typeof defaultAis !== 'undefined' && state && state.data) {
      return (state.data.customAis || []).concat([]);
    }
    return (state && state.data && state.data.customAis) || [];
  }

  function fillAiSelect() {
    const sel = $('#libOwner');
    if (!sel) return;
    const list = (typeof getAi === 'function' && state.data)
      ? (function () {
          const ids = new Set();
          const out = [];
          (state.data.customAis || []).forEach((a) => { if (a && a.id) { ids.add(a.id); out.push(a); } });
          ['analyst', 'executor', 'critic', 'creative', 'scribe', 'artist', 'engineer', 'cfo', 'data_clerk', 'editor'].forEach((id) => {
            const a = getAi(id);
            if (a && !ids.has(a.id)) { ids.add(a.id); out.push(a); }
          });
          if (typeof allAis === 'function') { try { allAis().forEach((a) => { if (a && a.id && !ids.has(a.id)) { ids.add(a.id); out.push(a); } }); } catch (_) {} }
          (state.data.groups || []).forEach((g) => (g.memberIds || []).forEach((id) => {
            const a = getAi(id);
            if (a && !ids.has(a.id)) { ids.add(a.id); out.push(a); }
          }));
          return out;
        })()
      : [];
    if (typeof allAis === 'function') {
      try {
        const live = allAis();
        if (Array.isArray(live) && live.length) list = live.filter((a) => a && a.id);
      } catch (_) {}
    } else if (typeof getAi === 'function') {
      list = list.map((a) => (a && a.id && getAi(a.id)) || a).filter((a) => a && a.id);
    }
    sel.innerHTML = '<option value="">选择成员</option>' + list.map((a) => `<option value="${esc(a.id)}">${esc(window.IdentityKit&&IdentityKit.formatMemberLabel?IdentityKit.formatMemberLabel(a):a.name)}</option>`).join('');
  }

  async function refresh(query) {
    if (!window.api || !window.api.libraryList) return;
    const data = await window.api.libraryList({ query: query || ($('#libSearch') && $('#libSearch').value) || '' });
    const items = (data && data.items) || [];
    lastItems = items;
    const pending = items.filter((e) => e.proposalStatus === 'pending');
    const active = items.filter((e) => e.proposalStatus !== 'pending' && e.proposalStatus !== 'ignored');
    const box = $('#libList');
    const pend = $('#libPending');
    if (pend) {
      pend.hidden = !pending.length;
      pend.innerHTML = pending.length
        ? '<div class="mb-section-title">待你确认（AI 建议收入，不会自动保存）</div><ul class="mb-list">' +
          pending
            .map(
              (e) =>
                `<li class="mb-item" data-lib-id="${esc(e.id)}"><div class="mb-text">${esc(e.title)}</div>` +
                `<div class="mb-item-actions"><span class="mb-tag">${esc(e.url || e.proposalNote || '建议')}</span>` +
                (e.proposedBy ? `<span class="mb-date">由 ${esc(e.proposedBy)} 建议</span>` : '') +
                `<span class="mb-spacer"></span>` +
                `<button type="button" class="mb-act primary" data-lib-act="accept">收入</button>` +
                `<button type="button" class="mb-act" data-lib-act="ignore">忽略</button></div></li>`
            )
            .join('') +
          '</ul>'
        : '';
    }
    if (box) {
      box.innerHTML = active.length
        ? active
            .map((e) => {
              const meta = [
                scopeLabel(e),
                e.hasLocalText ? '有本地全文' : e.url ? '网页书签（无正文）' : '无正文',
                e.file && e.file.size ? Math.round(e.file.size / 1024) + ' KB' : ''
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                `<li class="mb-item" data-lib-id="${esc(e.id)}"><div class="mb-text">${esc(e.title)}</div>` +
                (e.summary ? `<div class="mb-decision">${esc(e.summary)}</div>` : '') +
                `<div class="mb-item-actions"><span class="mb-tag scope-${esc(e.scope || 'shared')}">${esc(meta)}</span>` +
                `<span class="mb-spacer"></span>` +
                (window.ShelfUI ? `<button type="button" class="mb-act" data-lib-act="shelf">${shelfCard(e.id) ? '书架：' + esc(shelfPath(e.id)) : '放上书架'}</button>` : '') +
                `<button type="button" class="mb-act danger" data-lib-act="delete">删除</button></div></li>`
              );
            })
            .join('')
        : '<li class="mb-empty">还没有收入资料。可点「添加文件」把文档放进本机资料库，或把聊天里发过的文件收入进来。</li>';
    }
    const pill = $('#libPill');
    if (pill) {
      pill.hidden = !pending.length;
      pill.textContent = pending.length ? pending.length + '条资料待收入' : '';
    }
    const size = data && data.size;
    if (size && $('#libSizeHint')) {
      const mb = (size.bytes / (1024 * 1024)).toFixed(2);
      $('#libSizeHint').textContent = `本机资料库约 ${mb} MB，${size.items} 条目录，${size.files} 个文件。`;
    }
  }

  async function addFiles() {
    if (!window.api.libraryAddFiles) return;
    const group = typeof getGroup === 'function' ? getGroup(state.data.activeGroupId) : null;
    const scope = ($('#libScope') && $('#libScope').value) || 'shared';
    setStatus('正在复制并抽取正文…');
    const r = await window.api.libraryAddFiles({
      scope,
      ownerId: scope === 'ai' ? ($('#libOwner') && $('#libOwner').value) || '' : '',
      conversationId: group ? group.id : '',
      privateOnly: scope === 'private',
      kind: group && group.kind
    });
    if (r && r.canceled) { setStatus(''); return; }
    const n = (r && r.added) || 0;
    setStatus(n ? `已收入 ${n} 份。全文只保存在这台电脑。` : (r && r.error) || '没有收入新文件。');
    await refresh();
  }

  async function addUrl() {
    const url = ($('#libUrl') && $('#libUrl').value || '').trim();
    if (!url) { setStatus('请先填写网址。'); return; }
    const group = typeof getGroup === 'function' ? getGroup(state.data.activeGroupId) : null;
    const scope = ($('#libScope') && $('#libScope').value) || 'shared';
    const r = await window.api.libraryAddUrl({
      url,
      title: ($('#libUrlTitle') && $('#libUrlTitle').value) || '',
      scope,
      ownerId: scope === 'ai' ? ($('#libOwner') && $('#libOwner').value) || '' : '',
      conversationId: group ? group.id : '',
      privateOnly: scope === 'private'
    });
    if (r && r.added) {
      if ($('#libUrl')) $('#libUrl').value = '';
      if ($('#libUrlTitle')) $('#libUrlTitle').value = '';
      setStatus('已记下这个网址（书签）。联网检索还没作为全文入库前，提问时不会把网页正文塞进去。');
    } else setStatus((r && r.error) || '没有记下。');
    await refresh();
  }

  async function addFromChat() {
    const group = typeof getGroup === 'function' ? getGroup(state.data.activeGroupId) : null;
    if (!group) { setStatus('请先打开一个会话。'); return; }
    const scope = ($('#libScope') && $('#libScope').value) || 'shared';
    const ids = [];
    (group.messages || []).forEach((m) => (m.attachments || []).forEach((f) => { if (f && f.id) ids.push(f.id); }));
    if (!ids.length) { setStatus('当前会话还没有已发送的文件。'); return; }
    const r = await window.api.libraryFromAttachments({
      ids,
      scope,
      ownerId: scope === 'ai' ? ($('#libOwner') && $('#libOwner').value) || '' : '',
      conversationId: group.id,
      privateOnly: scope === 'private' || (group.kind === 'dm' && scope === 'private')
    });
    setStatus(r && r.added ? `已从本会话收入 ${r.added} 份。` : '这些文件已经在资料库里，或无法收入。');
    await refresh();
  }

  async function onListClick(e) {
    const btn = e.target.closest('[data-lib-act]');
    const li = e.target.closest('[data-lib-id]');
    if (!btn || !li) return;
    const id = li.dataset.libId;
    const act = btn.dataset.libAct;
    if (act === 'shelf' && window.ShelfUI) {
      const e2 = lastItems.find((x) => x.id === id);
      if (!e2) return;
      const d = $('#libraryDialog');
      if (d && d.open) d.close();
      ShelfUI.place({ kind: 'library', refId: e2.id, title: e2.title, summary: String(e2.summary || '').slice(0, 120), privateOnly: !!e2.privateOnly || e2.scope === 'private', conversationId: e2.conversationId || '' });
      return;
    }
    if (act === 'delete') {
      if (!confirm('从资料库目录里删掉这一条？原聊天里已发送的附件不会跟着删。')) return;
      await window.api.libraryDelete({ id, deleteFile: false });
      // 书架上指向这条资料的索引卡一并下架
      if (window.ShelfKit && typeof state !== 'undefined' && state.data && state.data.shelf && ShelfKit.dropRef(state.data.shelf, 'library', id) && typeof persist === 'function') persist();
    } else if (act === 'accept') {
      await window.api.libraryDecide({ id, status: 'accepted' });
    } else if (act === 'ignore') {
      await window.api.libraryDecide({ id, status: 'ignored' });
    }
    await refresh();
    setStatus(act === 'delete' ? '已删除。' : act === 'accept' ? '已收入资料库。' : '已忽略这条建议。');
  }

  async function doExport() {
    setStatus('正在打包资料库…');
    const r = await window.api.libraryExport();
    if (r && r.canceled) { setStatus(''); return; }
    if (r && r.ok) {
      const mb = (r.size / (1024 * 1024)).toFixed(2);
      setStatus(`已导出资料库（约 ${mb} MB，${r.items || 0} 条）。这个压缩包不含聊天密钥；和「导出全部数据」是分开的。`);
    } else setStatus((r && r.error) || '导出没有完成。');
  }

  async function doImport() {
    if (!confirm('导入会把备份里还没有的资料补进本机资料库，已有的条目不会覆盖。要继续吗？')) return;
    setStatus('正在导入…');
    const r = await window.api.libraryImport();
    if (r && r.canceled) { setStatus(''); return; }
    if (r && r.ok) setStatus(`已导入：新文件 ${r.filesAdded || 0} 个，新目录 ${r.catalogAdded || 0} 条。`);
    else setStatus((r && r.error) || '导入没有完成。');
    await refresh();
  }

  function openLibrary() {
    const dlg = $('#libraryDialog');
    if (!dlg) return;
    fillAiSelect();
    refresh();
    if (!dlg.open) dlg.showModal();
  }

  function bindLibraryUi() {
    const openBtn = $('#btnLibrary');
    if (openBtn) openBtn.onclick = openLibrary;
    const open2 = $('#btnOpenLibrary');
    if (open2) open2.onclick = openLibrary;
    const pill = $('#libPill');
    if (pill) pill.onclick = openLibrary;
    const toShelf = $('#libOpenShelf');
    if (toShelf) toShelf.onclick = () => { const d = $('#libraryDialog'); if (d && d.open) d.close(); if (window.ShelfUI) ShelfUI.open(); };
    const close = $('#libClose');
    if (close) close.onclick = () => { const d = $('#libraryDialog'); if (d && d.open) d.close(); };
    const search = $('#libSearch');
    if (search) search.addEventListener('input', () => refresh(search.value));
    const add = $('#libAddFiles');
    if (add) add.onclick = addFiles;
    const urlBtn = $('#libAddUrl');
    if (urlBtn) urlBtn.onclick = addUrl;
    const fromChat = $('#libFromChat');
    if (fromChat) fromChat.onclick = addFromChat;
    const list = $('#libList');
    if (list) list.addEventListener('click', onListClick);
    const pend = $('#libPending');
    if (pend) pend.addEventListener('click', onListClick);
    const exp = $('#libExport');
    if (exp) exp.onclick = doExport;
    const imp = $('#libImport');
    if (imp) imp.onclick = doImport;
    const exp2 = $('#btnExportLibrary');
    if (exp2) exp2.onclick = doExport;
    const imp2 = $('#btnImportLibrary');
    if (imp2) imp2.onclick = doImport;
    const scope = $('#libScope');
    if (scope) {
      scope.onchange = () => {
        const row = $('#libOwnerRow');
        if (row) row.hidden = scope.value !== 'ai';
      };
    }
  }

  window.LibraryUI = { bind: bindLibraryUi, open: openLibrary, refresh, pendingCount: async function () {
    if (!window.api.libraryList) return 0;
    const data = await window.api.libraryList({ pendingOnly: true });
    return ((data && data.items) || []).length;
  } };
})();