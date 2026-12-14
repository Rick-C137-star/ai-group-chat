(function(){
  const A = window.AIGC;
async function maybeExtractMemories(group, ai, userText, replyText, cue, isRememberCommand) {
  if (group && (group.ephemeral || group.butlerScratch)) return;
  if (group.deletedAt || !window.MemoryKit || !ai || !String(replyText || '').trim()) return;
  if (isTurnAborted(group, cue) || (cue && cue.abortCtl && cue.abortCtl.aborted)) return;
  ensureMemoryData();
  const meta = state.data.memoryMeta[ai.id] || (state.data.memoryMeta[ai.id] = { repliesSinceExtract: 0 });
  const go = MemoryKit.shouldExtract({
    userText,
    cueReason: cue && cue.reason,
    repliesSinceExtract: meta.repliesSinceExtract || 0,
    isRememberCommand
  });
  if (!go) {
    meta.repliesSinceExtract = (meta.repliesSinceExtract || 0) + 1;
    return;
  }
  meta.repliesSinceExtract = 0;
  const sourceReply=[...group.messages].reverse().find(m=>m.role==='assistant'&&m.aiId===ai.id);
  const webRefs=sourceReply?.webSources||[];const fileRefs=sourceReply?.fileSources||[];
  const list = getMemories(ai.id);
  const recentMessages = (window.ArchiveKit ? ArchiveKit.activeMessages(state.data,group) : group.messages || [])
    .filter((m) => m && m.role !== 'system-note' && !m.streaming)
    .slice(-10)
    .map((m) => ({ id: m.id, role: m.role, name: m.name, content: m.content }));
  let res;
  try {
    const extractCtl=(cue&&cue.abortCtl)||(state.activeTurn&&state.activeTurn.groupId===group.id&&state.activeTurn.ctl)||null;
    if(extractCtl&&extractCtl.aborted)return;
    res = await Promise.race([
      chatWithAbort({
        messages: withRulesFirst(MemoryKit.buildExtractMessages({
          aiName: ai.name,
          duty: ai.duty || '',
          userText,
          replyText: window.ReplyFold ? ReplyFold.contextText(replyText) : replyText,
          existing: list.filter(m=>MemoryKit.visibleInContext(m,{kind:group.kind||'group',conversationId:group.id})),
          recentMessages
        }),group),
        temperature: 0.2,
        aiId: ai.id, apiKey: ai.apiKey || '',
        baseURL: ai.baseURL || '',
        model: ai.model || ''
      }, extractCtl, group),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false }), 30000)),
      extractCtl?extractCtl.promise.then(()=>({ok:false,aborted:true,cancelled:true})):new Promise(()=>{})
    ]);
    if(res&&(res.aborted||res.cancelled))return;
  } catch (_) {
    return;
  }
  if (group.deletedAt || !res || !res.ok) return;
  const extracted = MemoryKit.parseExtraction(res.content);
  const split = MemoryKit.splitExtractionForInbox(extracted, recentMessages, {
    kind: group.kind || 'group',
    conversationId: group.id
  });
  let added = 0;
  const tombs = getTombstones(ai.id);
  split.direct.forEach((x) => {
    const source=(group.messages||[]).find(m=>m.id===x.sourceRef?.messageId);
    if(source?.archiveId)return;
    Object.assign(x,window.ArchiveKit?ArchiveKit.privacyFor(group,source||{privateOnly:true}):{});
    const r = MemoryKit.addMemory(list, x, now(), {
      messages: recentMessages,
      tombstones: tombs
    });
    if (r.added) added += 1;
  });
  let cand = 0;
  const box = getCandidates(ai.id);
  split.candidates.forEach((c) => {
    const source=(group.messages||[]).find(m=>m.id===c.sourceRef?.messageId);
    if(source?.archiveId)return;
    Object.assign(c,window.ArchiveKit?ArchiveKit.privacyFor(group,source||{privateOnly:true}):{});
    if(webRefs.length||fileRefs.length){c.source='material';c.materialRef={type:webRefs.length?'web':'file',urls:webRefs.map(s=>s.url),files:fileRefs.map(s=>s.name),retrievedAt:now()};}
    if (MemoryKit.matchesTombstone(tombs, c.text, c.sourceRef)) return;
    const dupInMem = MemoryKit.findDuplicate(list, c.text);
    const dupInBox = MemoryKit.findDuplicate(box, c.text);
    if (dupInMem || dupInBox) return;
    box.push(c);
    cand += 1;
  });
  if (added || cand) {
    persist();
    if (memoryBookState.aiId === ai.id) renderMemoryBook();
    renderInboxBanner();
  }
}

function buildContextMeterSnapshot(group){
  if(!group||!window.ContextMeter)return null;
  const members=(group.memberIds||[]).map(getAi).filter(Boolean);
  const ai=members[0]||(group.peerId?getAi(group.peerId):null)||{id:'',name:'',system:''};
  const roster=members.map((a)=>a.name).join('、')||(ai.name||'');
  const draft=typeof currentInputText==='function'?currentInputText():'';
  const lastUser=[...(group.messages||[])].reverse().find((m)=>m&&m.role==='user');
  const userText=String(draft||(lastUser&&lastUser.content)||'');
  const cfg=state.config||{};
  const priv=window.PrivacyKit&&lastUser?PrivacyKit.turnPrivate(group,lastUser):!!(lastUser&&lastUser.privateOnly);
  const netOn=cfg.networkEnabled!==false&&!priv&&!(window.EvidenceKit&&EvidenceKit.forbidsWeb(userText));
  const hasWeb=!!(group.evidence&&group.evidence.web&&group.evidence.web.ok);
  const persona=(window.IdentityKit&&IdentityKit.effectiveSystem)?IdentityKit.effectiveSystem(ai):((ai&&ai.system)||'');
  const identity=(window.MemoryKit&&MemoryKit.buildIdentityBlock&&ai)?MemoryKit.buildIdentityBlock(ai,typeof getProfile==='function'?getProfile(ai.id):{}):'';
  const focus='';
  const speakRule='';
  let memoryBlock='';
  try{
    if(window.MemoryKit&&ai&&ai.id){
      const allMem=(typeof getMemories==='function'?getMemories(ai.id):[]);
      memoryBlock=MemoryKit.memoryToolHint?MemoryKit.memoryToolHint(allMem,now()):(MemoryKit.MEMORY_TOOL_HINT||'');
    }
  }catch(_){memoryBlock='';}
  const restSystem=window.MemoryKit&&MemoryKit.composeSystem?MemoryKit.composeSystem({persona,identity,memory:'',speakRule,focus}):[persona,speakRule,focus].filter(Boolean).join('\n');
  const privacy=window.PrivacyKit?PrivacyKit.conversation(group,ai.name):'';
  const digest=group.contextDigest?'【旧对话摘要】'+group.contextDigest.summary:'';
  const projectBlock=window.ArchiveKit?ArchiveKit.archiveContext(state.data,group,userText):'';
  const clock=(window.Clock?(Clock.block(now())+'\n'+(Clock.relativeBlock?Clock.relativeBlock(userText,now()):'')):'');
  const kits={ArchiveKit:window.ArchiveKit,EvidenceKit:window.EvidenceKit,QuoteKit:window.QuoteKit};
  const transcript=window.ContextMeter.buildTranscript(group,state.data,kits);
  const head=window.ContextMeter.sessionHead(group,ai,roster,'',transcript);
  const headOnly=head.slice(0,Math.max(0,head.length-(transcript||'（暂无历史）').length));
  const toolBits=[
    (window.EvidenceKit&&netOn&&hasWeb)?EvidenceKit.INSTRUCTIONS:'',
    window.OnDemandKit?OnDemandKit.hint():'',
    (window.MediaKit?MediaKit.promptFor(ai):''),
    window.RepairUI?RepairUI.promptFor(group,ai,null,userText):'',
    window.ComputerUI&&ComputerUI.promptHint?ComputerUI.promptHint(ai):''
  ];
  let skills='', beliefs='', library='';
  // 技能卡改为由模型调用 list_skills / read_skill 加载，不再按原话关键词自动塞入。
  try{
    if(window.BeliefKit&&typeof BeliefKit.recall==='function'){const b=BeliefKit.recall({aiId:ai.id,text:userText});if(b)beliefs=typeof b==='string'?b:(b.text||'');}
  }catch(_){}
  const evidenceBlock=window.EvidenceKit?EvidenceKit.block(group.evidence):'';
  const lastLine='\n【用户这次要你回答的原话】'+userText;
  const parts={
    system:window.ContextMeter.join([restSystem,privacy,digest,projectBlock,clock,headOnly]),
    tools:window.ContextMeter.join(toolBits),
    messages:(transcript||'（暂无历史）')+lastLine,
    memory:window.ContextMeter.join([memoryBlock,skills,beliefs,library,evidenceBlock])
  };
  const models=members.length?members.map(routeForMeter):[routeForMeter(ai)];
  return {
    parts,
    opts:{
      models,
      messageCount:3,
      lastPromptTokens:window.ContextMeter.lastPromptUsage(group)
    }
  };
}

async function askSelfIntro() {
  const aiId = memoryBookState.aiId;
  const ai = aiId ? getAi(aiId) : null;
  if (!ai || !window.MemoryKit) return;
  const st = $('#mbIntroStatus');
  const btn = $('#mbIntroAsk');
  if (st) st.textContent = `${ai.name} 正在写…`;
  if (btn) btn.disabled = true;
  let res;
  try {
    res = await Promise.race([
      window.api.chat({
        messages: withRulesFirst(MemoryKit.buildSelfIntroMessages(ai, getProfile(aiId).selfIntro || '')),
        temperature: 0.8,
        aiId: ai.id, apiKey: ai.apiKey || '',
        baseURL: ai.baseURL || '',
        model: ai.model || ''
      }),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: '超时（30秒）' }), 30000))
    ]);
  } catch (err) {
    res = { ok: false, error: err?.message || String(err) };
  }
  if (btn) btn.disabled = false;
  if (memoryBookState.aiId !== aiId) return;
  if (!res || !res.ok) {
    if (st) st.textContent = '没写成：' + ((res && res.error) || '调用失败');
    return;
  }
  const text = String(res.content || '').replace(/^[「“"]+|[」”"]+$/g, '').trim().slice(0, 300);
  const intro = $('#mbIntro');
  if (intro) intro.value = text;
  if (st) st.textContent = 'TA 写好了，看看满意就点「保存」。';
}

function openDmWith(aiId) {
  const ai = getAi(aiId);
  if (!ai) return;
  let dm = state.data.groups.find(
    (g) => g.kind === 'dm' && (g.memberIds || [])[0] === aiId
  );
  if (!dm) {
    dm = {
      id: uid(),
      name: ai.name,
      color: ai.color,
      memberIds: [aiId],
      kind: 'dm',
      createdAt: now(),
      updatedAt: now(),
      messages: [
        {
          id: uid(),
          role: 'system-note',
          content: `已与「${ai.name}」开始私聊。`,
          ts: now()
        }
      ]
    };
    state.data.groups.unshift(dm);
  }
  switchActiveGroup(dm.id);
  showChats();
}

async function executeDeliver(group, ai, msg, parsed) {
  if (!parsed || !window.api || !window.api.deliverWrite) return;
  const got = [];
  const notes = [];
  for (const b of (parsed.blocks || [])) {
    let r;
    try { r = await window.api.deliverWrite({ conversationId: group.id, aiId: ai.id, filename: b.filename, content: b.content }); }
    catch (_) { r = { ok: false, written: false, error: '写入失败，未交付' }; }
    if (r && r.ok && r.written && r.file && r.file.size > 0 && r.file.id) {
      got.push({ id: r.file.id, name: r.file.name, kind: (r.file.kind || 'text'), size: r.file.size, ext: r.file.ext, generated: true, note: '已写入受控生成目录，可打开或另存为' });
    } else {
      notes.push('程序：未交付「' + (b.filename || '') + '」——' + ((r && r.error) || '写入失败') + '。没有生成附件。');
    }
  }
  for (const r of (parsed.rejected || [])) {
    notes.push('程序：拒绝交付「' + (r.filename || '') + '」——' + (r.error || '未写入文件') + '。没有生成附件。');
  }
  if (got.length) {
    msg.attachments = (msg.attachments || []).concat(got);
    msg.deliveredFiles = true;
    const receipt = '程序：已交付 ' + got.length + ' 个可打开附件（' + got.map((x) => x.name).join('、') + '）。可在气泡中打开或另存为。';
    msg.content = (msg.content && msg.content !== '（无内容返回）' ? msg.content + '\n' : '') + receipt;
  }
  notes.forEach((n) => group.messages.push({ id: uid(), role: 'system-note', content: n, ts: now(), forMsgId: msg.id }));
  touchGroup(group);
  persist();
  renderMessages();
}

function applyQuietCommand(group, text, selectedIds) {
  if (!window.Orchestrate || group.kind === 'dm') return;
  const members = (group.memberIds || []).map(getAi).filter(Boolean);
  const cmd = Orchestrate.parseQuietCommand(text, members);
  if (!cmd) return;
  if (cmd.action === 'clear') {
    if (!group.quiet) return;
    group.quiet = null;
    group.messages.push({ id: uid(), role: 'system-note', content: '已解除安静，大家都可以说话了。', ts: now() });
    return;
  }
  let ids = cmd.onlyIds;
  if (!ids.length && selectedIds && selectedIds.length) ids = selectedIds.slice();
  // 只说「其他人先别说话」没点名：「其他人」指刚才说话那位之外的人
  if (!ids.length && /其他|其余|别人/.test(text)) {
    const last = [...(group.messages || [])].reverse().find((m) => m.role === 'assistant' && m.aiId && !m.error);
    if (last && (group.memberIds || []).includes(last.aiId)) ids = [last.aiId];
  }
  group.quiet = { onlyIds: ids, since: now() };
  const names = ids.map((id) => getAi(id)?.name).filter(Boolean).join('、');
  group.messages.push({
    id: uid(),
    role: 'system-note',
    content: names ? `好的，接下来只让 ${names} 说话，直到你说「解禁」或「大家说说」。` : '好的，大家先安静，直到你说「解禁」或「大家说说」。',
    ts: now()
  });
}

async function raceChatWithTimeout(payload, abortCtl, group, timeoutMs) {
  const base = Object.assign({}, payload || {});
  if (!base.requestId) base.requestId = 'chat_' + uid();
  const req = attachChatAbort(base, abortCtl, group);
  let timer = 0;
  const waitMs = Math.max(1000, Number(timeoutMs) || 120000) + 2000;
  const timeoutP = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: 'timeout', timedOut: true }), waitMs);
  });
  const abortP = abortCtl && abortCtl.promise
    ? abortCtl.promise.then(() => ({ ok: false, aborted: true }))
    : new Promise(() => {});
  let response;
  try {
    response = await Promise.race([chatWithAbort(req, abortCtl, group), abortP, timeoutP]);
  } catch (err) {
    cancelTrackedChats(abortCtl, req);
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (response && (response.timedOut || response.error === 'timeout') && !(abortCtl && abortCtl.aborted)) {
    cancelTrackedChats(abortCtl, req);
  }
  return response;
}
  A.features.misc1 = { maybeExtractMemories, buildContextMeterSnapshot, askSelfIntro, openDmWith, executeDeliver, applyQuietCommand, raceChatWithTimeout };
})();
