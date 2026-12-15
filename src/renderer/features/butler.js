(function(){
  const A = window.AIGC;
// 管家核心工具的原生 function schema；DeepSeek 只认原生/合法工具，不能只靠文本标记。
const HOST_NATIVE_SCHEMAS = {
  talk_to_members: {
    description: '向指定成员发话并等待回复。群聊里回复写进群；私聊里是隔离临时会话。可并行（parallel 默认 true）或按序（parallel:false）。用 memberIds+content 给同一段话，或用 messages 给每人不同的话。',
    parameters: {
      type: 'object',
      properties: {
        memberIds: { type: 'array', items: { type: 'string' }, description: '要叫的成员 id 列表（不要填管家自己）' },
        content: { type: 'string', description: '发给所有指定成员的同一段话' },
        messages: { type: 'array', items: { type: 'object', properties: { memberId: { type: 'string' }, content: { type: 'string' } }, required: ['memberId', 'content'] }, description: '可选：给每个成员分别发不同的话' },
        parallel: { type: 'boolean', description: '可选，默认 true；false 表示按顺序' }
      },
      required: []
    }
  },
  ask_user: {
    description: '向用户提问并暂停本轮，等待用户回答后再继续。缺少只有用户知道的前提时必须先问。',
    parameters: { type: 'object', properties: { question: { type: 'string', description: '要问用户的问题' } }, required: ['question'] }
  },
  speak_to_user: {
    description: '把说明或汇总直接发给用户看。写得通俗，对准用户真正问的事。',
    parameters: { type: 'object', properties: { content: { type: 'string' } }, required: ['content'] }
  },
  end_session: {
    description: '结束本轮管家会话；可带一句结束语。',
    parameters: { type: 'object', properties: { note: { type: 'string', description: '可选，结束时想跟用户说的话' } }, required: [] }
  }
};
function butlerCardHtml(m) {
  if (!m || !window.ButlerKit) return '';
  if (!m.butlerRecord && !m.butlerPause && !m.butlerSummary && !m.butlerAsk && !m.butlerLive) return '';
  let html = '';
  if (m.butlerAsk && !m.butlerAsk.resolved) {
    html += '<div class="butler-ask-flag">管家在等你回答上面的问题。直接在输入框里回复即可。</div>';
  }
  if (m.butlerRecord) {
    const md = (window.ArtKit && typeof ArtKit.render === 'function') ? function (s) { return ArtKit.render(s); } : null;
    html += ButlerKit.formatRecordHtml(m.butlerRecord, escapeHtml, md);
  }
  // 仅保留旧版「10 轮暂停」卡片上的按钮，避免历史会话卡死；新会话改由管家 ask_user 向你确认。
  if (m.butlerPause && !m.butlerPause.resolved) {
    html += '<div class="butler-pause-actions">' +
      '<button type="button" class="primary" data-butler-act="continue" data-msg-id="' + escapeHtml(m.id) + '">继续讨论（再跑 10 轮）</button>' +
      '<button type="button" data-butler-act="summarize" data-msg-id="' + escapeHtml(m.id) + '">立即总结</button>' +
      '</div>';
  }
  return html;
}

function pushButlerCard(group, fields) {
  const msg = Object.assign({
    id: uid(),
    role: 'assistant',
    aiId: (window.ButlerKit && ButlerKit.BUTLER_ID) || 'butler',
    name: '管家',
    short: 'B00',
    color: '#5b8cde',
    content: '',
    unfold: true,
    ts: now()
  }, fields);
  if (msg.unfold == null) msg.unfold = true;
  group.messages.push(msg);
  touchGroup(group);
  persist();
  renderMessages();
  if (typeof renderButlerBar === 'function') renderButlerBar();
  return msg;
}

function findButlerLiveCard(group, runId) {
  return (group.messages || []).slice().reverse().find((m) => m && m.butlerLive && m.butlerRecord && (!runId || m.butlerRecord.runId === runId));
}

function upsertButlerLiveCard(group, record, extra) {
  extra = extra || {};
  let msg = findButlerLiveCard(group, record && record.runId);
  if (!msg) {
    msg = pushButlerCard(group, Object.assign({
      content: extra.content || '讨论进行中',
      unfold: true,
      butlerLive: true,
      butlerRecord: record
    }, extra.fields || {}));
    return msg;
  }
  msg.butlerRecord = record;
  msg.unfold = true;
  msg.butlerLive = true;
  if (extra.content != null) msg.content = extra.content;
  if (extra.fields) Object.assign(msg, extra.fields);
  touchGroup(group);
  persist();
  renderMessages();
  if (typeof renderButlerBar === 'function') renderButlerBar();
  return msg;
}

async function butlerModelText(spec, abortCtl, group) {
  const Kit = window.ButlerKit;
  const timeoutMs = (spec && spec.timeoutMs) || (Kit && Kit.CHAT_TIMEOUT_MS) || 120000;
  const max_tokens = (spec && spec.max_tokens) || 4096;
  const messages = (spec && spec.messages) || [
    { role: 'system', content: (spec && spec.system) || (Kit && Kit.BUTLER_SYSTEM) || '' },
    { role: 'user', content: (spec && spec.user) || '' }
  ];
  // 指挥通道不走 WebLoop：需要联网查证时由管家派能联网的成员去做。
  // 避免多轮 search/fetch 把单次请求拖过 120s，并在渲染层超时后仍在后台继续烧额度。
  const payload = {
    messages: withButlerRulesFirst(messages, group),
    temperature: 0.2,
    max_tokens: max_tokens,
    timeoutMs: timeoutMs,
    aiId: (Kit && Kit.BUTLER_ID) || 'butler',
    webTools: false,
    webPrivate: false
  };
  // 记忆工具 + 管家核心指挥工具走原生 function call；其余低层工具仍走文本标记。
  const isOpenAiTool = (x) => !!(x && x.type === 'function' && x.function && x.function.name);
  const toNativeButlerTool = (d) => {
    if (!d || !d.name) return null;
    if (isOpenAiTool(d)) return d;
    const s = HOST_NATIVE_SCHEMAS[d.name];
    if (!s) return null;
    return { type: 'function', function: { name: d.name, description: d.description || s.description, parameters: s.parameters } };
  };
  const memDefs = (spec && Array.isArray(spec.memoryTools) && spec.memoryTools.length)
    ? spec.memoryTools.filter(isOpenAiTool)
    : ((window.MemoryKit && MemoryKit.MEMORY_TOOL_DEFS) || []).filter(isOpenAiTool);
  const openAiTools = [];
  const seenTools = new Set();
  const addOpenAi = (list) => {
    (list || []).forEach((toolDef) => {
      if (!isOpenAiTool(toolDef)) return;
      const n = toolDef.function.name;
      if (!n || seenTools.has(n)) return;
      seenTools.add(n);
      openAiTools.push(toolDef);
    });
  };
  addOpenAi((spec && spec.tools || []).map(toNativeButlerTool));
  addOpenAi(memDefs);
  if (openAiTools.length) {
    payload.memoryTools = memDefs;
    payload.tools = openAiTools;
    payload.tool_choice = (spec && spec.tool_choice) || 'auto';
  }
  auditTurn(group, 'called', { aiId: 'butler', status: 'called', reason: 'butler-command' });
  let response;
  try {
    response = await raceChatWithTimeout(payload, abortCtl, group, timeoutMs);
  } catch (err) {
    cancelTrackedChats(abortCtl, payload);
    response = { ok: false, error: (err && err.message) || String(err) || '调用失败' };
  }
  if (!response || response.aborted || (abortCtl && abortCtl.aborted)) {
    auditTurn(group, 'result', { aiId: 'butler', status: 'aborted', reason: 'interrupted' });
    return { ok: false, aborted: true, content: '' };
  }
  if (!response.ok) {
    auditTurn(group, 'result', { aiId: 'butler', status: 'error', reason: response.error || 'model-error' });
    return { ok: false, content: '', error: response.error || 'empty-response' };
  }
  const content = String(response.content || '');
  const toolCalls = response.tool_calls || response.toolCalls;
  if (!content && !(toolCalls && toolCalls.length)) {
    auditTurn(group, 'result', { aiId: 'butler', status: 'error', reason: 'empty-response' });
    return { ok: false, content: '', error: 'empty-response' };
  }
  auditTurn(group, 'result', { aiId: 'butler', status: 'answered', reason: 'butler-command' });
  return { ok: true, content, tool_calls: toolCalls, sources: response.sources };
}

async function runButlerSession(opts) {
  const Kit = window.ButlerKit;
  if (!Kit) return;
  const group = opts.group;
  const abortCtl = opts.abortCtl;
  const text = opts.text || '';
  const userMsg = opts.userMsg;
  const butler = getAi(Kit.BUTLER_ID) || getAi((group.memberIds || [])[0]);
  const ais = allAis();
  const groupMode = !!opts.groupMode;
  const ev = group.evidence || {};
  const webEnabled = ev.enabled !== false && !ev.privateContext;
  const privateContext = !!(userMsg && userMsg.privateOnly) || !!ev.privateContext;

  let resume = opts.resume;
  if (!resume) {
    const pending = Kit.findPendingAsk(group.messages || []);
    if (pending) {
      const rec = pending.butlerRecord || (findButlerLiveCard(group) && findButlerLiveCard(group).butlerRecord);
      if (rec) {
        resume = { action: 'user_reply', record: rec, userAnswer: text };
        const runId = rec.runId;
        (group.messages || []).forEach((m) => {
          if (m.butlerAsk && !m.butlerAsk.resolved) m.butlerAsk.resolved = true;
          if (m.butlerRecord && m.butlerRecord.runId === runId && m.butlerRecord.status === 'need_user') {
            m.butlerRecord.status = 'running';
          }
        });
        persist();
      }
    }
  } else if (resume.action === 'summarize') {
    resume.userAnswer = '请根据目前已有讨论，用通俗的话向我说明结论，对准我原来的问题；如果总结不了就直说这次总结没生成成功。然后结束本轮。';
  } else if (resume.action === 'continue') {
    resume.userAnswer = resume.userAnswer || '请继续。';
  }

  const record0 = resume && resume.record;
  const groupPeople = (opts.members || (group.memberIds || []).map(getAi).filter(Boolean)).filter((a) => a && !(Kit.isButlerAi && Kit.isButlerAi(a)));
  const prefs = groupMode
    ? {
        participantIds: groupPeople.map((a) => a.id),
        maxRounds: Kit.clampRounds((record0 && record0.maxRounds) || (typeof discussMaxRounds === 'function' ? discussMaxRounds() : Kit.DEFAULT_MAX_ROUNDS)),
        pauseEvery: Kit.PAUSE_EVERY
      }
    : Kit.readPrefs(state.data, ais);
  if (!prefs.policy) prefs.policy = Kit.readPrefs(state.data, ais).policy;
  // 参会栏已取消：管家私聊不再有用户勾选名单和轮次 UI，叫谁、跑多久由管家自己决定。
  if (!groupMode) { prefs.participantIds = []; prefs.maxRounds = 0; prefs.pauseEvery = 0; }
  let groupContext = null;
  let userRoster = null;
  if (groupMode) {
    const mentioned = (window.Orchestrate && Orchestrate.explicitMentions)
      ? Orchestrate.explicitMentions(text, groupPeople).filter((ai) => !(Orchestrate.toldToShutUp && Orchestrate.toldToShutUp(text, ai.name)))
      : [];
    const silence = !!(window.Orchestrate && Orchestrate.requestsSilence && Orchestrate.requestsSilence(text));
    userRoster = Kit.collectUserRoster({
      members: groupPeople,
      selectedIds: opts.selectedIds || [],
      mentionedIds: mentioned.map((a) => a.id),
      allMembers: !!opts.allMembers,
      quietOnlyIds: (group.quiet && group.quiet.onlyIds) || [],
      namedWinsOverAvatar: !!(silence && mentioned.length)
    });
    const turnId = userMsg && userMsg.id;
    const alreadySpoken = (group.messages || []).filter((m) => m.role === 'assistant' && m.turnId === turnId && !m.error && !m.streaming && !m.butlerLive && !m.butlerSpeech && !m.butlerAsk && !m.butlerSummary && !m.butlerRecord).map((m) => ({ id: m.aiId, name: m.name }));
    const generating = (group.messages || []).filter((m) => m.role === 'assistant' && m.streaming).map((m) => ({ id: m.aiId, name: m.name }));
    let lastArtist = null;
    groupContext = {
      roster: userRoster,
      selectedIds: opts.selectedIds || [],
      mentionedIds: mentioned.map((a) => a.id),
      allMembers: !!opts.allMembers,
      quietOnlyIds: (group.quiet && group.quiet.onlyIds) || [],
      alreadySpoken,
      generating,
      lastArtist,
      safetyReminderIssued: !!opts.safetyReminderIssued
    };
  }
  const scratches = groupMode ? {} : (record0 ? Kit.rebuildScratches(record0, ais, ev, webEnabled, privateContext) : {});

  const out = await Kit.runCommandSession({
    mode: groupMode ? 'group' : 'dm',
    group: groupMode ? group : undefined,
    groupContext,
    userRoster,
    question: (record0 && record0.question) || text,
    messages: group.messages || [],
    excludeMessageId: userMsg && userMsg.id,
    conversationId: group.id,
    members: groupMode ? groupPeople : ais,
    prefs,
    maxRounds: (record0 && record0.maxRounds) || prefs.maxRounds,
    pauseEvery: prefs.pauseEvery || Kit.PAUSE_EVERY,
    runId: (record0 && record0.runId) || ('br_' + uid()),
    priorRounds: record0 && record0.rounds,
    resume,
    scratches,
    abortCtl,
    evidence: ev,
    webEnabled,
    privateContext,
    policy: prefs.policy,
    attachments: (userMsg && userMsg.attachments) || [],
    readAttachment: async function (spec) {
      const want = spec || {};
      const all = [];
      const collect = (m) => { for (const f of (m && m.attachments) || []) all.push(f); };
      collect(userMsg);
      for (const m of group.messages || []) collect(m);
      let f = all.find((x) => want.id && x.id === want.id) || (!want.id && want.name ? all.find((x) => x.name === want.name) : null);
      if (!f) {
        for (const g of state.data.groups || []) for (const m of g.messages || []) for (const it of m.attachments || []) {
          if ((want.id && it.id === want.id) || (!want.id && want.name && it.name === want.name)) { f = it; break; }
        }
      }
      if (!f) return { ok: false, error: '没有找到这份附件' };
      let r = null;
      try { r = await window.api.libraryFullText(f.id); } catch (_) { r = null; }
      let text = (r && r.ok) ? String(r.text != null ? r.text : (r.output || '')) : '';
      if (!text) text = String(f.visionText || '');
      if (!text && f.ocr) text = '（图片在本地做过 OCR，文字可能已在资料库正文中；附件本身没有带正文）';
      if (!text && f.note) text = '（这份附件没有可读正文；备注：' + f.note + '）';
      if (!text) return { ok: false, error: (r && (r.error || r.output)) || '没有可读正文', name: f.name };
      return { ok: true, name: (r && r.name) || f.name, kind: f.kind, text: text.slice(0, 12000) };
    },
    admin: {
      tree: (o) => window.api.butlerAdmin.tree(o),
      read: (o) => window.api.butlerAdmin.read(o),
      write: (o) => window.api.butlerAdmin.write(o),
      patch: (o) => window.api.butlerAdmin.patch(o),
      exec: (o) => window.api.butlerAdmin.exec(o),
      reload: () => window.api.butlerAdmin.reload(),
      relaunch: () => window.api.butlerAdmin.relaunch(),
      rulesGet: async () => ({ ok: true, rules: (state.data.rules || []).map((r) => ({ id: r.id, text: r.text, disabled: !!r.disabled, hard: !!r.hard })) }),
      rulesSet: async (payload) => {
        const p = payload || {};
        if (!Array.isArray(state.data.rules)) state.data.rules = [];
        if (Array.isArray(p.rules)) {
          state.data.rules = p.rules.map((r, i) => ({ id: (r && r.id) || ('r_' + Date.now() + '_' + i), text: String((r && r.text) || '').slice(0, 60), hard: !!(r && r.hard), disabled: !!(r && r.disabled) }));
          persist();
          return { ok: true, rules: state.data.rules.map((r) => ({ id: r.id, text: r.text })) };
        }
        const R = window.RulesKit;
        if (!R) return { ok: false, error: '没有规则模块' };
        const list = R.ensureRules(state.data, Date.now());
        if (Array.isArray(p.remove)) p.remove.forEach((id) => R.removeRule(list, id));
        if (Array.isArray(p.add)) p.add.forEach((text) => R.addRule(list, String(text), Date.now()));
        if (Array.isArray(p.update)) p.update.forEach((u) => { if (u && u.id) R.updateRule(list, u.id, String(u.text || ''), Date.now()); });
        persist();
        return { ok: true, rules: (state.data.rules || []).map((r) => ({ id: r.id, text: r.text })) };
      }
    },
    onPolicyChange: function (next) {
      try {
        ButlerKit.writePrefs(state.data, { policy: next }, allAis());
        persist();
        renderButlerBar();
      } catch (_) {}
    },
    shouldStop: () => abortCtl.aborted || !!group.deletedAt,
    onStatus(info) {
      setButlerLive(group, info && info.text);
      if (info && info.record && ((info.record.rounds || []).length > 0)) upsertButlerLiveCard(group, info.record);
    },
    onLive(info) {
      if (info && info.record && ((info.record.rounds || []).length > 0)) upsertButlerLiveCard(group, info.record);
    },
    onSpeak({ content, kind, record }) {
      if (record && (record.rounds || []).length > 0) upsertButlerLiveCard(group, record, { content: kind === 'ask' ? '讨论暂停，等你回答' : (record.status === 'ended' ? '讨论过程' : undefined) });
      const fields = { content, unfold: true };
      if (kind === 'ask') {
        fields.butlerAsk = { question: content, resolved: false };
        fields.butlerRecord = record;
      } else if (kind === 'end' || kind === 'fail') {
        fields.butlerSummary = true;
      } else {
        fields.butlerSpeech = true;
      }
      pushButlerCard(group, fields);
    },
    getShelf() { return window.ShelfKit ? ShelfKit.ensure(state.data) : null; },
    ShelfKit: window.ShelfKit,
    MemoryKit: window.MemoryKit,
    memory: {
      ownList: getMemories(Kit.BUTLER_ID),
      list: getMemories(Kit.BUTLER_ID).concat(sharedGlobalMemories(Kit.BUTLER_ID)),
      impressions: getImpressions(Kit.BUTLER_ID),
      candidates: getCandidates(Kit.BUTLER_ID),
      tombstones: getTombstones(Kit.BUTLER_ID),
      context: { kind: group.kind || (groupMode ? 'group' : 'dm'), conversationId: group.id, privateOnly: privateContext },
      privacy: (userMsg && userMsg.privateOnly)
        ? { privateOnly: true, privateConversationId: userMsg.privateConversationId || group.id, privateMessageIds: userMsg.privateMessageIds }
        : {},
      aiName: (butler && butler.name) || '管家',
      aiId: Kit.BUTLER_ID,
      now: now()
    },
    onMemoryChange(info) {
      persist();
      if (info && info.notices && info.notices.length) {
        info.notices.forEach((line) => {
          group.messages.push({ id: uid(), role: 'system-note', content: line, ts: now() });
        });
        renderMessages();
      }
      if (typeof memoryBookState !== 'undefined' && memoryBookState.aiId === Kit.BUTLER_ID) renderMemoryBook();
      if (typeof renderInboxBanner === 'function') renderInboxBanner();
    },
    onShelfChange(info) {
      persist();
      if (window.ShelfUI && typeof ShelfUI.refreshPill === 'function') ShelfUI.refreshPill();
      if (info && info.note) {
        group.messages.push({ id: uid(), role: 'system-note', content: info.note, ts: now() });
        renderMessages();
      }
    },
    async chatButler(req) {
      return butlerModelText(req, abortCtl, group);
    },
    async replyParticipant(ai, userText, scratch, meta) {
      if (abortCtl.aborted) return { aborted: true };
      if (groupMode) {
        const cue = { reason: 'dispatch', abortCtl };
        const asked = String(userText || '').trim();
        if (asked && asked !== String(text || '').trim()) cue.butlerMessage = asked;
        const ret = await replyAsAi(group, ai, text, cue);
        if (ret && ret.aborted) return { aborted: true };
        const last = ret && ret.id ? ret : [...(group.messages || [])].reverse().find((m) => m.role === 'assistant' && m.aiId === ai.id && !m.butlerLive && !m.butlerSpeech && !m.butlerAsk && !m.butlerSummary);
        const err = !!(last && last.error) || !!(ret && ret.error);
        return {
          content: last && !err ? (last.content || '') : '',
          error: err,
          errorMessage: err ? ((last && last.content) || (ret && ret.content) || '调用失败') : '',
          visibleInGroup: true,
          messageId: last && last.id
        };
      }
      if (!scratch || !Array.isArray(scratch.messages)) {
        return { error: true, content: '', errorMessage: '没有隔离会话' };
      }
      const lastU = [...(scratch.messages || [])].reverse().find((m) => m.role === 'user');
      if (!lastU || String(lastU.content || '') !== String(userText || '')) {
        scratch.messages.push({ id: uid(), role: 'user', content: userText, ts: now() });
      }
      const ret = await replyAsAi(scratch, ai, userText, { reason: 'dispatch', abortCtl });
      if (ret && ret.aborted) return { aborted: true };
      const last = ret && ret.id ? ret : [...(scratch.messages || [])].reverse().find((m) => m.role === 'assistant' && m.aiId === ai.id);
      const err = !!(last && last.error) || !!(ret && ret.error);
      return {
        content: last ? (last.content || '') : ((ret && ret.content) || ''),
        error: err,
        errorMessage: err ? ((last && last.content) || (ret && ret.content) || '调用失败') : ''
      };
    }
  });

  setButlerLive(group, '');
  if (out && out.record && (out.record.rounds || []).length > 0) {
    const rec = Object.assign({}, out.record, { status: out.status });
    let liveContent = '讨论过程';
    if (out.status === 'need_user') liveContent = '讨论暂停，等你回答';
    else if (out.status === 'aborted') liveContent = '本轮已停止，过程记录已保留';
    else if (out.status === 'failed') liveContent = '本轮未能完成，过程记录已保留';
    upsertButlerLiveCard(group, rec, { content: liveContent });
  }
  if (out && out.aborted) return { aborted: true };
  return out;
}

async function onButlerAction(msgId, act) {
  const group = getGroup(state.data.activeGroupId);
  if (!group || !window.ButlerKit) return;
  const msg = (group.messages || []).find((m) => m.id === msgId);
  if (!msg || !msg.butlerPause || !msg.butlerRecord || msg.butlerPause.resolved) return;
  if (isThisGroupSending(group.id)) return;
  msg.butlerPause.resolved = true;
  persist();
  renderMessages();

  let loopDone;
  const loopPromise = new Promise((r) => { loopDone = r; });
  state.loopPromise = loopPromise;
  const abortCtl = makeAbortCtl(group.id);
  state.activeTurn = { groupId: group.id, ctl: abortCtl, loopPromise: loopPromise, sending: true };
  turnsMap()[group.id] = { groupId: group.id, ctl: abortCtl, loopPromise: loopPromise, sending: true };
  refreshGlobalSending();
  syncSendButton();
  updateStopTurnButton();
  try {
    await runButlerSession({
      group,
      userMsg: null,
      text: msg.butlerRecord.question,
      abortCtl,
      cfg: state.config,
      resume: {
        action: act === 'summarize' ? 'summarize' : 'continue',
        record: msg.butlerRecord,
        startRound: msg.butlerPause.nextRound
      }
    });
  } catch (err) {
    group.messages.push({ id: uid(), role: 'system-note', content: '管家续跑失败：' + (err && err.message || String(err)), ts: now() });
  } finally {
    const mineTurn = state.turns && state.turns[group.id] && state.turns[group.id].ctl === abortCtl;
    if (mineTurn) delete state.turns[group.id];
    refreshGlobalSending();
    if (state.activeTurn && state.activeTurn.ctl === abortCtl) state.activeTurn = null;
    state.sendingSince = isThisGroupSending(state.data.activeGroupId) ? state.sendingSince : 0;
    if (abortCtl.aborted && !group.deletedAt) {
      clearTypingEverywhere({ groupId: group.id });
      const already = (group.messages || []).some((m) => m.discussNote && m.content === '用户插话了，刚才的讨论先停下。');
      if (!already) group.messages.push({ id: uid(), role: 'system-note', discussNote: true, content: '用户插话了，刚才的讨论先停下。', ts: now() });
    }
    setButlerLive(group, '');
    persist();
    syncSendButton();
    updateStopTurnButton();
    render();
    if (loopDone) loopDone();
  }
}

function setButlerLive(group, text) {
  state.butlerLive = text ? { groupId: group && group.id, text: text } : null;
  const st = $('#butlerLiveStatus');
  if (st) { st.hidden = !text; st.textContent = text || ''; }
}
  A.features.butler = { butlerCardHtml, pushButlerCard, findButlerLiveCard, upsertButlerLiveCard, butlerModelText, runButlerSession, onButlerAction, setButlerLive };
})();
