/* 上下文用量指示器：纯本地估算，不向模型注入提示，不额外发模型请求。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ContextMeter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const HISTORY_LIMIT = 40;
  const ASSISTANT_SLICE = 1500;
  /* CAS-19：温和历史预算。不按 1M 窗口无限膨胀；最近若干条与当前用户原话始终完整。 */
  const HISTORY_TOKEN_BUDGET = 10000;
  const RECENT_KEEP = 8;
  const OLD_LINE_SOFT = 480;
  const MSG_OVERHEAD = 4;
  const DEFAULT_LIMIT = 128000;
  const COLORS = {
    system: '#8b7ce0',
    tools: '#5b8def',
    messages: '#3ecf8e',
    memory: '#e6a23c'
  };
  const LABELS = {
    system: '系统提示词',
    tools: '工具定义',
    messages: '对话消息',
    memory: '记忆与资料'
  };
  // 客观公开参数或明确标注的参考上限。不编造未经说明的更大窗口。
  const WINDOW_TABLE = [
    { test: /deepseek-v4-pro|deepseek-v4-flash|deepseek-flash/i, tokens: 1048576, source: 'DeepSeek 官方公开上下文长度 1,048,576（deepseek-flash / v4）' },
    { test: /deepseek-reasoner|deepseek-chat/i, tokens: 128000, source: 'deepseek-chat / reasoner 公开资料为 128K 参考上限（旧模型名，若已转到 flash 则以服务商为准）' },
    { test: /doubao|seed-1|seed-evolving|^ep-/i, tokens: 128000, source: '豆包各接入点窗口不一，未单独标明时按 128K 参考上限' },
    { test: /gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-6/i, tokens: 128000, source: '该系列常用参考上限 128K（本程序配置未单独声明窗口）' },
    { test: /gpt-3\.5/i, tokens: 16384, source: '参考上限 16K' },
    { test: /^grok-/i, tokens: 128000, source: 'Grok 各型号窗口不一，未在本程序单独声明时按 128K 参考上限（非官方保证，未编造更大窗口）' }
  ];

  function estimateTokens(text) {
    const s = String(text || '');
    if (!s) return 0;
    let cjk = 0, other = 0;
    for (const ch of s) {
      const c = ch.charCodeAt(0);
      if (
        (c >= 0x3400 && c <= 0x9fff) ||
        (c >= 0xf900 && c <= 0xfaff) ||
        (c >= 0x3040 && c <= 0x30ff) ||
        (c >= 0xac00 && c <= 0xd7af) ||
        (c >= 0xff00 && c <= 0xffef) ||
        (c >= 0x3000 && c <= 0x303f)
      ) cjk += 1;
      else other += 1;
    }
    // 中文约 1.6 字/tok，拉丁等约 4 字符/tok（与 usage.js 无现成估算函数，本模块统一启发式）
    return Math.max(0, Math.round(cjk / 1.6 + other / 4));
  }

  function formatTokens(n) {
    const x = Math.max(0, Number(n) || 0);
    if (x >= 1000000) {
      const m = x / 1048576;
      const s = m >= 10 ? String(Math.round(m)) : String(Math.round(m * 10) / 10);
      return s + 'M';
    }
    if (x >= 1000) {
      const k = x / 1000;
      const s = k >= 100 ? String(Math.round(k)) : String(Math.round(k * 10) / 10);
      return s + 'K';
    }
    return String(Math.round(x));
  }

  function resolveWindow(model, provider) {
    const name = String(model || '').trim();
    for (let i = 0; i < WINDOW_TABLE.length; i++) {
      const row = WINDOW_TABLE[i];
      if (row.test.test(name)) {
        return { tokens: row.tokens, model: name, provider: provider || '', source: row.source, unknown: false };
      }
    }
    return {
      tokens: DEFAULT_LIMIT,
      model: name || '未知模型',
      provider: provider || '',
      source: '未知模型，按 128K 参考上限（非官方保证，未编造更大窗口）',
      unknown: true
    };
  }

  function pickWindow(models) {
    const list = Array.isArray(models) && models.length ? models : [{ model: '', provider: '' }];
    const resolved = list.map((m) => Object.assign({
      member: m.name || '',
      aiId: m.aiId || ''
    }, resolveWindow(m.model, m.provider)));
    resolved.sort((a, b) => a.tokens - b.tokens || String(a.model).localeCompare(String(b.model)));
    const min = resolved[0];
    const diverse = resolved.some((r) => r.tokens !== min.tokens);
    return Object.assign({}, min, { members: resolved, diverse: diverse });
  }

  function lastPromptUsage(group) {
    const msgs = (group && group.messages) || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      const tok = m && m.modelInfo && Number(m.modelInfo.prompt_tokens);
      if (m && m.role === 'assistant' && tok > 0) {
        const stale = msgs.slice(i + 1).some((x) => x && (x.role === 'user' || x.role === 'assistant') && !x.streaming);
        return { tokens: tok, stale: !!stale, model: (m.modelInfo && m.modelInfo.model) || '' };
      }
    }
    return null;
  }

  function historyMessages(data, group, kits) {
    const Archive = (kits && kits.ArchiveKit) || (typeof ArchiveKit !== 'undefined' ? ArchiveKit : null);
    if (Archive && typeof Archive.historyForModel === 'function') {
      return Archive.historyForModel(data || {}, group) || [];
    }
    const msgs = (group && group.messages) || [];
    return msgs.filter((m) => m && !m.streaming && !m.error).slice(-HISTORY_LIMIT);
  }

  function clipText(s, max) {
    const t = String(s == null ? '' : s);
    if (t.length <= max) return t;
    return t.slice(0, Math.max(0, max - 6)) + '…（已节选）';
  }
  function formatHistoryLine(m, kits, hide) {
    const EK = (kits && kits.EvidenceKit) || (typeof EvidenceKit !== 'undefined' ? EvidenceKit : null);
    const QK = (kits && kits.QuoteKit) || (typeof QuoteKit !== 'undefined' ? QuoteKit : null);
    if (m.role === 'system-note' && (m.ruleDecision || m.discussNote || m.privacyNote)) {
      return { keep: 'note', prefix: '（系统：', body: String(m.content || ''), suffix: '）', role: 'system-note' };
    }
    if (m.role === 'system-note' || m.streaming || m.error || m.superseded) return null;
    if (m.role === 'user') {
      const raw = String(m.content || '');
      const line = QK && QK.formatQuotedUserLine ? QK.formatQuotedUserLine(raw, m.quote) : ('用户：' + raw);
      const formatted = EK && EK.formatUserTranscriptLine ? EK.formatUserTranscriptLine(m, line) : line;
      const prefix = formatted.slice(0, Math.max(0, formatted.length - raw.length));
      const usesRaw = raw && formatted.endsWith(raw);
      return { keep: 'user', prefix: usesRaw ? prefix : '', body: usesRaw ? raw : formatted, suffix: '', role: 'user', raw: raw, line: formatted, quote: m.quote };
    }
    if (m.role === 'assistant') {
      if (hide.has(m.aiId)) return null;
      const prefix = 'AI成员 ' + (m.name || '') + '（观点，仅供参考，未必正确）：';
      return { keep: 'assistant', prefix: prefix, body: String(m.content || ''), suffix: '', role: 'assistant' };
    }
    return null;
  }
  function lineText(row, body) {
    if (row.line && body === row.raw) return (row.prefix || '') + body + (row.suffix || '');
    if (row.line && body !== row.raw) return clipText(row.line, (row.prefix || '').length + body.length + 6);
    return (row.prefix || '') + body + (row.suffix || '');
  }
  function budgetTranscript(rows, kits) {
    const QK = (kits && kits.QuoteKit) || (typeof QuoteKit !== 'undefined' ? QuoteKit : null);
    const core = rows.filter((r) => r.role === 'user' || r.role === 'assistant');
    const recent = new Set(core.slice(-RECENT_KEEP));
    const lastUser = [...rows].reverse().find((r) => r.role === 'user');
    function isProtected(r) { return r === lastUser || recent.has(r); }
    const bodies = rows.map((r) => {
      if (isProtected(r)) return r.body;
      if (r.role === 'assistant') return r.body.length > ASSISTANT_SLICE ? r.body.slice(0, ASSISTANT_SLICE) : r.body;
      return r.body;
    });
    function render(bs, dropped) {
      const lines = [];
      rows.forEach((r, i) => { if (!dropped[i]) lines.push(lineText(r, bs[i])); });
      if (lastUser && QK && QK.normalizeQuote) {
        const q = QK.normalizeQuote(lastUser.quote);
        if (q) lines.push('（用户最新一句是在引用「' + q.senderName + '」的原话，请针对这句被引内容回应。）');
      }
      return lines.join('\n');
    }
    const dropped = rows.map(() => false);
    let text = render(bodies, dropped);
    if (estimateTokens(text) <= HISTORY_TOKEN_BUDGET) return text;
    /* 先温和收口较旧的长句，不碰最近核心和当前用户原话 */
    for (let i = 0; i < rows.length; i++) {
      if (isProtected(rows[i])) continue;
      if (bodies[i].length > OLD_LINE_SOFT) bodies[i] = clipText(bodies[i], OLD_LINE_SOFT);
    }
    text = render(bodies, dropped);
    if (estimateTokens(text) <= HISTORY_TOKEN_BUDGET) return text;
    /* 仍超预算则从最旧的非保护消息整条放下，最近核心保留 */
    for (let i = 0; i < rows.length; i++) {
      if (isProtected(rows[i]) || dropped[i]) continue;
      dropped[i] = true;
      text = render(bodies, dropped);
      if (estimateTokens(text) <= HISTORY_TOKEN_BUDGET) return text;
    }
    return text;
  }
  function buildTranscript(group, data, kits, opts) {
    const hide = new Set((opts && opts.hideAiIds) || []);
    const hist = historyMessages(data, group, kits);
    const rows = [];
    for (let i = 0; i < hist.length; i++) {
      const row = formatHistoryLine(hist[i], kits, hide);
      if (row) rows.push(row);
    }
    return budgetTranscript(rows, kits);
  }

  function sessionHead(group, ai, roster, cueLine, transcript) {
    const name = (group && group.name) || '';
    const kind = group && group.kind === 'dm' ? '当前私聊' : '当前群聊';
    const an = (ai && ai.name) || '';
    return kind + '「' + name + '」。\n\n'
      + (cueLine ? cueLine + '\n\n' : '')
      + '下面是当前会话记录（按时间顺序）。请你作为「' + an + '」，根据用户刚刚说的话发言，直接说内容，不要在开头加「' + an + '：」。\n\n'
      + (transcript || '（暂无历史）');
  }

  function join(parts) {
    return (Array.isArray(parts) ? parts : [parts]).map((x) => String(x || '').trim()).filter(Boolean).join('\n\n');
  }

  function measure(parts, opts) {
    const o = opts || {};
    const p = parts || {};
    const sys = String(p.system || '');
    const tools = String(p.tools || '');
    const msgs = String(p.messages || '');
    const memory = String(p.memory || '');
    const messageCount = Number.isFinite(Number(o.messageCount)) ? Number(o.messageCount) : 3;
    const systemTok = estimateTokens(sys);
    const toolsTok = estimateTokens(tools);
    const messagesTok = estimateTokens(msgs);
    const memoryTok = estimateTokens(memory);
    const overhead = Math.max(0, messageCount) * MSG_OVERHEAD;
    let used = systemTok + toolsTok + messagesTok + memoryTok + overhead;
    if (!Number.isFinite(used) || used < 0) used = 0;
    const win = pickWindow(o.models);
    const limit = Math.max(1, Number(win.tokens) || DEFAULT_LIMIT);
    const pctRaw = (used / limit) * 100;
    const percent = Math.max(0, Math.min(100, Math.round(Number.isFinite(pctRaw) ? pctRaw : 0)));
    const last = o.lastPromptTokens || null;
    const lastValid = !!(last && last.tokens > 0 && !last.stale);
    return {
      used: used,
      limit: limit,
      percent: percent,
      parts: {
        system: { tokens: systemTok, chars: sys.length },
        tools: { tokens: toolsTok, chars: tools.length },
        messages: { tokens: messagesTok, chars: msgs.length },
        memory: { tokens: memoryTok, chars: memory.length }
      },
      overhead: overhead,
      window: win,
      lastMeasured: lastValid ? { tokens: last.tokens, label: '上轮实测 ' + formatTokens(last.tokens) + ' tok' } : null,
      estimated: true
    };
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function ringColor(percent) {
    if (percent >= 90) return '#fa5151';
    if (percent >= 75) return '#e6a23c';
    return '#07c160';
  }

  function caption(win) {
    if (!win) return '按当前窗口实际入模内容本地估算。';
    const model = win.model || '未知模型';
    const lim = formatTokens(win.tokens);
    if (win.diverse) {
      return '群内模型上限不同，按最小上限「' + model + ' / ' + lim + '」估算。' + (win.source || '') + '。分项为本地估算。';
    }
    if (win.unknown) return '当前参考模型「' + model + '」。' + (win.source || '按 128K 参考上限') + '。按当前窗口实际入模内容本地估算。';
    return '当前参考模型「' + model + '」，上限 ' + lim + '。' + (win.source || '') + '。按当前窗口实际入模内容本地估算。';
  }

  function popHtml(measured) {
    const m = measured || measure({}, {});
    const last = m.lastMeasured ? '<span class="ctx-meter-measured">' + escapeHtml(m.lastMeasured.label) + '</span>' : '<span class="ctx-meter-measured">分项为本地估算</span>';
    const segs = ['system', 'tools', 'messages', 'memory'];
    const total = Math.max(1, m.used);
    const bars = segs.map((k) => {
      const tok = m.parts[k].tokens;
      const w = Math.max(tok > 0 ? 0.6 : 0, (tok / total) * 100);
      return '<i class="ctx-meter-seg ctx-meter-seg-' + k + '" style="width:' + w.toFixed(2) + '%;background:' + COLORS[k] + '"></i>';
    }).join('');
    const rows = segs.map((k) => {
      const tok = m.parts[k].tokens;
      const hide = k === 'memory' && tok <= 0 ? ' hidden' : '';
      return '<div class="ctx-meter-row"' + hide + '><span><i class="ctx-meter-dot" style="background:' + COLORS[k] + '"></i>' + LABELS[k] + '</span><span>~' + escapeHtml(formatTokens(tok)) + '</span></div>';
    }).join('');
    return '<div class="ctx-meter-pop-hd">'
      + '<div id="ctxMeterPopTitle">上下文已用 ' + m.percent + '%</div>'
      + '<div class="ctx-meter-hd-right">~' + escapeHtml(formatTokens(m.used)) + ' / ' + escapeHtml(formatTokens(m.limit)) + '</div>'
      + '</div>'
      + '<div class="ctx-meter-pop-sub">' + last + '</div>'
      + '<div class="ctx-meter-bar" aria-hidden="true">' + bars + '</div>'
      + rows
      + '<p class="ctx-meter-note">' + escapeHtml(caption(m.window)) + '</p>';
  }

  function applyRing(svg, percent, color) {
    if (!svg) return;
    const arc = svg.querySelector('.ctx-meter-arc');
    if (!arc) return;
    const r = Number(arc.getAttribute('r') || 7);
    const c = 2 * Math.PI * r;
    const p = Math.max(0, Math.min(100, percent));
    arc.style.strokeDasharray = String(c);
    arc.style.strokeDashoffset = String(c * (1 - p / 100));
    arc.style.stroke = color || ringColor(p);
  }

  function paint(btn, pop, measured) {
    const m = measured || measure({}, {});
    if (btn) {
      btn.hidden = false;
      btn.setAttribute('aria-label', '上下文已用 ' + m.percent + '%');
      const pctEl = btn.querySelector('.ctx-meter-pct') || (typeof document !== 'undefined' ? document.getElementById('ctxMeterPct') : null);
      if (pctEl) pctEl.textContent = m.percent + '%';
      applyRing(btn.querySelector('.ctx-meter-ring'), m.percent, ringColor(m.percent));
    }
    if (pop) pop.innerHTML = popHtml(m);
    return m;
  }

  function hide(btn, pop) {
    if (btn) btn.hidden = true;
    if (pop) { pop.hidden = true; pop.innerHTML = ''; }
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function setOpen(btn, pop, open) {
    if (!pop || !btn) return;
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) btn.classList.add('ctx-on');
    else btn.classList.remove('ctx-on');
  }

  function bind(btn, pop, opts) {
    if (!btn || !pop || btn.dataset.ctxBound) return;
    btn.dataset.ctxBound = '1';
    const hover = { on: false };
    let overTimer = 0;
    const open = () => setOpen(btn, pop, true);
    const close = () => setOpen(btn, pop, false);
    btn.addEventListener('mouseenter', () => { hover.on = true; clearTimeout(overTimer); open(); });
    btn.addEventListener('mouseleave', () => {
      hover.on = false;
      overTimer = setTimeout(() => { if (!hover.on && !btn.classList.contains('ctx-pinned')) close(); }, 180);
    });
    pop.addEventListener('mouseenter', () => { hover.on = true; clearTimeout(overTimer); open(); });
    pop.addEventListener('mouseleave', () => {
      hover.on = false;
      overTimer = setTimeout(() => { if (!hover.on && !btn.classList.contains('ctx-pinned')) close(); }, 180);
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = pop.hidden;
      if (next) btn.classList.add('ctx-pinned');
      else btn.classList.remove('ctx-pinned');
      setOpen(btn, pop, next);
    });
    document.addEventListener('click', (e) => {
      if (!pop.hidden && !btn.contains(e.target) && !pop.contains(e.target)) {
        btn.classList.remove('ctx-pinned');
        close();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { btn.classList.remove('ctx-pinned'); close(); }
    });
    if (opts && typeof opts.onBind === 'function') opts.onBind({ open, close });
  }

  return {
    HISTORY_LIMIT: HISTORY_LIMIT,
    HISTORY_TOKEN_BUDGET: HISTORY_TOKEN_BUDGET,
    RECENT_KEEP: RECENT_KEEP,
    OLD_LINE_SOFT: OLD_LINE_SOFT,
    ASSISTANT_SLICE: ASSISTANT_SLICE,
    ASSISTANT_SLICE: ASSISTANT_SLICE,
    DEFAULT_LIMIT: DEFAULT_LIMIT,
    COLORS: COLORS,
    LABELS: LABELS,
    estimateTokens: estimateTokens,
    formatTokens: formatTokens,
    resolveWindow: resolveWindow,
    pickWindow: pickWindow,
    lastPromptUsage: lastPromptUsage,
    historyMessages: historyMessages,
    clipText: clipText,
    budgetTranscript: budgetTranscript,
    buildTranscript: buildTranscript,
    sessionHead: sessionHead,
    join: join,
    measure: measure,
    popHtml: popHtml,
    paint: paint,
    hide: hide,
    bind: bind,
    setOpen: setOpen,
    caption: caption
  };
});
