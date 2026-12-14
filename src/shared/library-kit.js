/* 模块27 本地资料库（纯函数）：范围/私密可见性、摘录摘要、按需召回、建议解析。供主进程、页面与测试共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LibraryKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const SCOPES = ['shared', 'ai', 'group', 'private'];
  const SCOPE_LABELS = { shared: '共享', ai: '某AI专用', group: '本群', private: '私密' };
  const MAX_DOCS = 3;
  const MAX_CHUNKS = 3;
  const DOC_CHARS = 3300;
  const TOTAL_CHARS = 9500;
  const CHUNK_STEP = 900;
  const CHUNK_SIZE = 1100;

  function tokens(q) {
    const s = String(q || '').toLowerCase();
    const out = s.match(/[a-z0-9_$]{2,}|[\u4e00-\u9fff]{2,}/g) || [];
    for (const x of [...out]) {
      if (/[\u4e00-\u9fff]/.test(x)) {
        for (let i = 0; i < x.length - 1; i++) out.push(x.slice(i, i + 2));
      }
    }
    return [...new Set(out)].slice(0, 100);
  }

  function chunks(text) {
    const raw = String(text || '');
    const out = [];
    for (let i = 0; i < raw.length && out.length < 2000; i += CHUNK_STEP) {
      out.push({ n: out.length + 1, text: raw.slice(i, i + CHUNK_SIZE) });
    }
    return out;
  }

  function scoreBlob(text, query) {
    const ts = tokens(query);
    if (!ts.length) return 0;
    const low = String(text || '').toLowerCase();
    if (!low) return 0;
    return ts.reduce((n, t) => n + (low.includes(t) ? t.length : 0), 0);
  }

  function pickChunks(rows, query, limit) {
    const cap = limit == null ? MAX_CHUNKS : limit;
    const ts = tokens(query);
    return (rows || [])
      .map((c, i) => ({
        ...c,
        score:
          ts.reduce(
            (n, t) =>
              n +
              (String(c.text || '')
                .toLowerCase()
                .includes(t)
                ? t.length
                : 0),
            0,
          ) + (i === 0 ? 0.01 : 0),
      }))
      .sort((a, b) => b.score - a.score || a.n - b.n)
      .slice(0, cap)
      .sort((a, b) => a.n - b.n);
  }

  function makeSummary(text, title) {
    const raw = String(text || '')
      .replace(/\s+/g, ' ')
      .trim();
    const heads = String(text || '')
      .split(/\n/)
      .map((l) => l.trim())
      .filter((l) => /^#{1,3}\s+\S/.test(l) || /^[一二三四五六七八九十]+[、．.、]/.test(l))
      .slice(0, 3)
      .map((l) => l.replace(/^#+\s*/, '').replace(/^[一二三四五六七八九十]+[、．.、]\s*/, ''));
    const body = raw.slice(0, 180);
    const t = String(title || heads[0] || body.slice(0, 40) || '未命名资料')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    const summary = ((heads.length ? heads.join('；') + '。' : '') + body).slice(0, 280);
    return { title: t, summary };
  }

  function isPrivateEntry(e) {
    return !!(e && (e.privateOnly || e.scope === 'private'));
  }

  function isPending(e) {
    return !!(e && (e.proposalStatus === 'pending' || e.proposalStatus === 'ignored'));
  }

  function visibleInContext(entry, ctx) {
    if (!entry || entry.status === 'deleted') return false;
    if (isPending(entry)) return false;
    const kind = (ctx && ctx.kind) || 'group';
    const cid = ctx && ctx.conversationId ? String(ctx.conversationId) : '';
    if (isPrivateEntry(entry)) {
      if (kind !== 'dm') return false;
      const home = String(entry.privateConversationId || entry.conversationId || '');
      return !home || home === cid;
    }
    if (entry.scope === 'ai') {
      return !!(ctx && ctx.aiId && String(ctx.aiId) === String(entry.ownerId || ''));
    }
    if (entry.scope === 'group') {
      return kind === 'group' && entry.conversationId && String(entry.conversationId) === cid;
    }
    return true;
  }

  function visibleForSharedEvidence(entry, ctx) {
    if (!entry || entry.scope === 'ai') return false;
    return visibleInContext(entry, ctx);
  }

  function visibleForAiLibrary(entry, ctx) {
    if (!entry || entry.scope !== 'ai') return false;
    return visibleInContext(entry, ctx);
  }

  function normScope(scope, extra) {
    const s = SCOPES.indexOf(scope) >= 0 ? scope : 'shared';
    const out = { scope: s, privateOnly: s === 'private' || !!(extra && extra.privateOnly) };
    if (out.privateOnly) out.scope = 'private';
    return out;
  }

  function makeEntry(input, ts) {
    const t = ts || Date.now();
    const scoped = normScope(input && input.scope, input);
    const title =
      String((input && input.title) || '未命名资料')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80) || '未命名资料';
    const entry = {
      id: (input && input.id) || 'lib_' + t.toString(36) + '_' + Math.random().toString(36).slice(2, 8),
      fileId: (input && input.fileId) || null,
      title,
      summary: String((input && input.summary) || '').slice(0, 280),
      addedAt: (input && input.addedAt) || t,
      addedBy: (input && input.addedBy) || 'user',
      scope: scoped.scope,
      ownerId: input && input.ownerId ? String(input.ownerId) : '',
      conversationId: input && input.conversationId ? String(input.conversationId) : '',
      privateOnly: !!scoped.privateOnly,
      sourceType: (input && input.sourceType) || (input && input.url ? 'url' : 'file'),
      url: input && input.url ? String(input.url).trim().slice(0, 500) : '',
      hasLocalText: !!(input && input.hasLocalText),
      proposalStatus: input && input.proposalStatus ? input.proposalStatus : 'accepted',
      proposedBy: (input && input.proposedBy) || '',
      proposalNote: (input && input.proposalNote) || '',
      status: (input && input.status) || 'active',
    };
    if (entry.privateOnly) {
      entry.privateConversationId = String((input && (input.privateConversationId || input.conversationId)) || '');
    }
    return entry;
  }

  function scoreEntry(entry, text, query) {
    const head = ((entry && entry.title) || '') + ' ' + ((entry && entry.summary) || '');
    return scoreBlob(head, query) * 1.4 + scoreBlob(text || '', query);
  }

  function formatDoc(entry, chunkRows, query) {
    const picked = pickChunks(chunkRows, query, MAX_CHUNKS).filter((c) => (c.score || 0) > 0);
    if (!picked.length) return { item: '', source: null, score: 0 };
    const head = `【资料库：${entry.title}】范围${SCOPE_LABELS[entry.scope] || entry.scope}${entry.url ? '，书签 ' + entry.url : ''}。${entry.summary || ''}\n`;
    const lines = picked.map((c) => `片段${c.n}：${c.text}`).join('\n');
    const item = (head + lines).slice(0, DOC_CHARS);
    const source = {
      id: entry.fileId || entry.id,
      catalogId: entry.id,
      name: entry.title,
      kind: entry.sourceType || 'file',
      hasText: true,
      fromLibrary: true,
      scope: entry.scope,
    };
    return { item, source, score: scoreEntry(entry, chunkRows.map((c) => c.text).join('\n'), query) };
  }

  /**
   * entries + textsById (fileId or entry.id → 全文)
   * mode: 'shared' | 'ai'
   */
  function recallFromCatalog(entries, textsById, query, ctx, opts) {
    const o = opts || {};
    const mode = o.mode || 'shared';
    const q = String(query || '').trim();
    if (!q || tokens(q).length === 0) return { text: '', sources: [] };
    const vis = (entries || []).filter((e) =>
      mode === 'ai' ? visibleForAiLibrary(e, ctx) : visibleForSharedEvidence(e, ctx),
    );
    const scoredAll = vis
      .map((e) => {
        const key = e.fileId || e.id;
        const text = (textsById && (textsById[key] || textsById[e.id] || textsById[e.fileId])) || '';
        if (!e.hasLocalText && !text) return null;
        const base = scoreEntry(e, text, q);
        // 书架判出的分类 / 标签只给本来就相关的条目加分，不会把无关文档拉进来
        const bonus = base > 0 && o.boost ? Number(o.boost[e.id] || 0) : 0;
        const s = base + bonus;
        return s > 0 ? { e, text, s } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.s - a.s);
    const best = scoredAll.length ? scoredAll[0].s : 0;
    const floor = Math.max(3, best * 0.5);
    const scored = scoredAll.filter((row) => row.s >= floor).slice(0, o.maxDocs != null ? o.maxDocs : MAX_DOCS);

    let text = '';
    const sources = [];
    for (const row of scored) {
      const formatted = formatDoc(row.e, chunks(row.text), q);
      if (!formatted.item || formatted.score <= 0) continue;
      if (text && text.length + formatted.item.length > (o.maxChars != null ? o.maxChars : TOTAL_CHARS)) continue;
      text += formatted.item + '\n';
      sources.push(formatted.source);
    }
    return { text, sources };
  }

  function mergeFileContext(a, b) {
    const left = a || { text: '', sources: [] };
    const right = b || { text: '', sources: [] };
    const keysOf = (s) => [s.id, s.catalogId].filter(Boolean);
    const seen = new Set((left.sources || []).flatMap((s) => (s ? keysOf(s) : [])));
    const sources = (left.sources || []).slice();
    (right.sources || []).forEach((s) => {
      if (!s) return;
      const ks = keysOf(s);
      if (ks.some((k) => seen.has(k))) return;
      ks.forEach((k) => seen.add(k));
      sources.push(s);
    });
    let text = String(left.text || '');
    const add = String(right.text || '');
    if (add) text = text ? text + '\n' + add : add;
    if (text.length > TOTAL_CHARS) text = text.slice(0, TOTAL_CHARS);
    return { text, sources };
  }

  const PROPOSAL_RE = /【建议收入资料库[：:]([^】]{1,200})】/g;

  function parseProposal(content) {
    const raw = String(content || '');
    const out = [];
    const re = new RegExp(PROPOSAL_RE.source, 'g');
    let m;
    while ((m = re.exec(raw))) {
      const body = String(m[1] || '').trim();
      if (!body) continue;
      const parts = body.split(/[｜|]/);
      const title = (parts[0] || '').trim().slice(0, 80);
      const second = (parts[1] || '').trim();
      if (!title) continue;
      const item = { title, raw: m[0] };
      if (/^https?:\/\//i.test(second)) item.url = second.slice(0, 500);
      else if (second) item.fileHint = second.slice(0, 180);
      out.push(item);
    }
    return out;
  }

  function stripProposals(content) {
    return String(content || '')
      .replace(new RegExp(PROPOSAL_RE.source, 'g'), '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return {
    SCOPES,
    SCOPE_LABELS,
    MAX_DOCS,
    MAX_CHUNKS,
    tokens,
    chunks,
    scoreBlob,
    pickChunks,
    makeSummary,
    isPrivateEntry,
    isPending,
    visibleInContext,
    visibleForSharedEvidence,
    visibleForAiLibrary,
    normScope,
    makeEntry,
    scoreEntry,
    recallFromCatalog,
    mergeFileContext,
    parseProposal,
    stripProposals,
  };
});
