/* 消息引用：摘要、存储形状、写进模型上下文的那一行；按稳定编号定位原消息。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.QuoteKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const QUOTE_TEXT_MAX = 300;
  const HIGHLIGHT_MS = 2600;
  const REASONS = {
    empty: '这条引用没有可跳转的信息。',
    missing: '找不到原来的消息，可能已删除或不可用。',
    archived: '原消息已归档，无法跳转。',
    ambiguous: '有多条相同内容，无法确定要跳到哪一条。',
    foreign: '原消息不在当前会话，无法跳转。',
    unloaded: '原消息尚未显示，需要先定位加载。'
  };

  function summarizeQuoteText(text) {
    const flat = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!flat) return '';
    if (flat.length <= QUOTE_TEXT_MAX) return flat;
    return flat.slice(0, QUOTE_TEXT_MAX) + '…';
  }

  function makeQuote(messageId, senderName, text, conversationId) {
    const summary = summarizeQuoteText(text);
    if (!summary) return null;
    const name = String(senderName || '').trim() || '未知';
    const id = messageId == null ? '' : String(messageId);
    const quote = { messageId: id, senderName: name, text: summary };
    const cid = conversationId == null ? '' : String(conversationId).trim();
    if (cid) quote.conversationId = cid;
    return quote;
  }

  function normalizeQuote(quote) {
    if (!quote || typeof quote !== 'object') return null;
    return makeQuote(quote.messageId, quote.senderName, quote.text, quote.conversationId);
  }

  /** 例：引用 分析师：…\\n\\n平：… */
  function formatQuotedUserLine(content, quote) {
    const body = `用户：${content == null ? '' : String(content)}`;
    const q = normalizeQuote(quote);
    if (!q) return body;
    return `引用 ${q.senderName}：${q.text}\n\n${body}`;
  }

  function fail(status, message) {
    return { status: status, message: message || undefined, reason: REASONS[status] || REASONS.missing };
  }

  function legacyTextMatches(quote, message) {
    const qt = summarizeQuoteText(quote && quote.text);
    const mt = summarizeQuoteText(message && message.content);
    if (!qt || !mt) return false;
    if (mt === qt) return true;
    const stem = qt.endsWith('…') ? qt.slice(0, -1) : qt;
    return !!(stem && mt.indexOf(stem) === 0);
  }

  function defaultSenderName(message) {
    return String((message && (message.senderName || message.name)) || '').trim();
  }

  function visibility(message, opts) {
    if (message && message.archiveId) return fail('archived', message);
    const rendered = opts && opts.renderedIds;
    if (rendered) {
      const set = rendered instanceof Set ? rendered : new Set(rendered);
      const id = message && message.id;
      if (id != null && !set.has(id) && !set.has(String(id))) return fail('unloaded', message);
    }
    return { status: 'found', message: message, reason: '' };
  }

  /**
   * 只在传入的当前会话消息里定位，绝不扫描其他群。
   * 有 messageId 时只按编号，不再用文本猜。
   * 无编号的旧引用：仅当同会话、非归档、文本（及可取得的发送者）唯一匹配时才算有把握。
   */
  function locateQuoteTarget(quote, messages, opts) {
    opts = opts || {};
    if (!quote || typeof quote !== 'object') return fail('empty');
    const currentId = opts.conversationId != null ? String(opts.conversationId) : '';
    const qCid = quote.conversationId == null ? '' : String(quote.conversationId).trim();
    if (qCid && currentId && qCid !== currentId) return fail('foreign');
    const list = Array.isArray(messages) ? messages : [];
    const mid = quote.messageId == null ? '' : String(quote.messageId).trim();
    if (mid) {
      const msg = list.find((m) => m && String(m.id) === mid);
      if (!msg) return fail('missing');
      return visibility(msg, opts);
    }
    const q = normalizeQuote(quote);
    if (!q) return fail('empty');
    const getName = typeof opts.senderName === 'function' ? opts.senderName : defaultSenderName;
    const wantName = String(q.senderName || '').trim();
    const visible = [];
    const archived = [];
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!m || !legacyTextMatches(q, m)) continue;
      if (wantName && wantName !== '未知') {
        const n = getName(m);
        if (n && n !== wantName) continue;
      }
      if (m.archiveId) archived.push(m);
      else visible.push(m);
    }
    if (visible.length === 1) return visibility(visible[0], opts);
    if (visible.length > 1) return fail('ambiguous');
    if (archived.length === 1) return fail('archived', archived[0]);
    if (archived.length > 1) return fail('ambiguous');
    return fail('missing');
  }

  function expandWindowToMessage(messages, view, messageId) {
    const list = Array.isArray(messages) ? messages : [];
    const id = messageId == null ? '' : String(messageId);
    if (!id) return { status: 'missing', view: view || { start: 0, end: 0 }, expanded: false };
    const idx = list.findIndex((m) => m && String(m.id) === id);
    const start0 = view && view.start != null ? view.start | 0 : 0;
    const end0 = view && view.end != null ? view.end | 0 : start0 + ((view && view.limit) || list.length);
    if (idx < 0) return { status: 'missing', index: -1, view: { start: start0, end: end0 }, expanded: false };
    let start = start0;
    let end = end0;
    let expanded = false;
    if (idx < start) {
      start = idx;
      expanded = true;
    }
    if (idx >= end) {
      end = idx + 1;
      expanded = true;
    }
    return { status: 'found', index: idx, view: { start: start, end: end }, expanded: expanded };
  }

  function cssEscape(id) {
    const s = String(id);
    if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(s);
    return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function findMessageRow(root, messageId) {
    if (!root || typeof root.querySelector !== 'function') return null;
    const id = messageId == null ? '' : String(messageId);
    if (!id) return null;
    return root.querySelector('.msg-row[data-msg-id="' + cssEscape(id) + '"]');
  }

  function applyQuoteHighlight(row, opts) {
    opts = opts || {};
    const cls = opts.className || 'msg-highlight';
    const root = opts.root;
    if (root && typeof root.querySelectorAll === 'function') {
      const prev = root.querySelectorAll('.' + cls);
      for (let i = 0; i < prev.length; i++) {
        if (prev[i] && prev[i].classList) prev[i].classList.remove(cls);
      }
    }
    if (!row || !row.classList) return { ok: false };
    row.classList.add(cls);
    if (typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ behavior: opts.behavior || 'smooth', block: 'center' });
    }
    return { ok: true, messageId: row.dataset ? row.dataset.msgId : undefined };
  }

  function scheduleHighlightClear(row, opts, onClear) {
    opts = opts || {};
    const cls = opts.className || 'msg-highlight';
    const ms = opts.durationMs != null ? opts.durationMs : HIGHLIGHT_MS;
    const timer = { id: null };
    const clear = function () {
      if (timer.id != null) {
        clearTimeout(timer.id);
        timer.id = null;
      }
      if (row && row.classList) row.classList.remove(cls);
      if (typeof onClear === 'function') onClear();
    };
    if (typeof setTimeout === 'function' && ms >= 0) timer.id = setTimeout(clear, ms);
    return clear;
  }

  function quoteBlockHtml(quote, escapeHtml) {
    const q = normalizeQuote(quote);
    if (!q) return '';
    const esc = typeof escapeHtml === 'function' ? escapeHtml : function (s) { return String(s); };
    const idAttr = q.messageId ? ' data-quote-msg-id="' + esc(q.messageId) + '"' : '';
    const label = '查看' + q.senderName + '的原消息';
    return (
      '<button type="button" class="quote-block" data-quote-jump="1"' + idAttr + ' aria-label="' + esc(label) + '">' +
      '<span class="quote-block-name">' + esc(q.senderName) + '</span>' +
      '<span class="quote-block-text">' + esc(q.text) + '</span>' +
      '</button>'
    );
  }

  return {
    QUOTE_TEXT_MAX,
    HIGHLIGHT_MS,
    REASONS,
    summarizeQuoteText,
    makeQuote,
    normalizeQuote,
    formatQuotedUserLine,
    locateQuoteTarget,
    expandWindowToMessage,
    cssEscape,
    findMessageRow,
    applyQuoteHighlight,
    scheduleHighlightClear,
    quoteBlockHtml
  };
});
