(function(){
  const A = window.AIGC;
async function rawReplyAsAi(group, ai, userText, cue) {
  if (isTurnAborted(group, cue) || (group && group.deletedAt)) return { aborted: true };
  state.sendingSince=Date.now();
  const msg = {
    id: uid(),
    role: 'assistant',
    aiId: ai.id,
    name: ai.name,
    short: ai.short,
    color: ai.color,
    content: '',
    turnId:[...(group.messages||[])].reverse().find(m=>m.role==='user')?.id,
    privateOnly:false,
    streaming: true,
    ts: now()
  };
  group.messages.push(msg);
  renderMessages();
  const typing = $('#typingHint');
  if (typing) {
    typing.textContent = cue && cue.reason === 'handoff'
      ? `${ai.name} 正在接话…`
      : `${ai.name} 正在输入…`;
  }

  const rosterAis = (group.memberIds || []).map(getAi).filter(Boolean);
  const roster = rosterAis.map((a) => a.name).join('、');
  const otherNames = rosterAis.filter((a) => a.id !== ai.id).map((a) => a.name);
  const focus = window.Orchestrate ? Orchestrate.focusLine(cue) : '';
  const briefMode = !!(group.evidence && group.evidence.turnId === msg.turnId && group.evidence.web?.intent?.brief);
  let cueLine = window.Orchestrate ? Orchestrate.buildCueLine(cue, { otherNames }) : '';
  if (cue && cue.butlerMessage) {
    const asked = String(cue.butlerMessage || '').trim();
    if (asked) cueLine = (cueLine ? cueLine + '\n' : '') + '管家请你回应：' + asked;
  }
  if (briefMode && cue?.reason === 'dispatch') cueLine += '\n这次是做新闻简报：用外部资料里已核对的条目来整理，怎么分工、挑多少条由你们自己判断；标题和摘要用中文并附原链接，不编。出图用已有画图工具即可。没有可用画图通道就直说缺什么；程序不会用备用模板假装已经设计好。';
  else if (briefMode && (cue?.reason === 'collab' || cue?.reason === 'assigned')) cueLine += '\n这次是做新闻简报：认领还没人做的部分，用外部资料里真实存在的条目写中文标题、摘要并附原链接。条数和写法自己判断，不编。';
  if (window.RepairUI && /^repair-/.test(cue?.reason || '')) cueLine = RepairUI.cueLine(cue);
  if (cue?.reason === 'draw' && cue.briefData) cueLine = `用户要一张「${cue.briefData.source}新闻简报」图片。下面是程序已核对过链接的条目（JSON，只能用这些，不增不编，标题/摘要可再精简但不改意思），你自己设计版式出图。页脚写明来源「${cue.briefData.source} 公开 RSS，只读标题和摘要」和抓取时间。\n` + JSON.stringify(cue.briefData);
  if (briefMode && cue?.reason === 'final') cueLine = '请把大家挑的新闻整理成程序能解析的 JSON 代码块，格式：{"title":"新闻简报","items":[{"section":"板块中文名","headline":"中文标题","summary":"中文摘要","url":"外部资料里该条的原链接，必须一字不差"}]}。只能用外部资料里真实存在的条目和链接，不得编造。若没有人出图，程序不会用备用模板充数，只保留已核对的文字条目。';
  const transcript = cue?.lookupOnly ? '用户当前查询：'+userText : cue && cue.reason === 'discuss'
    ? Orchestrate.discussionContext(window.ArchiveKit?ArchiveKit.activeMessages(state.data,group):group.messages, userText, cue.positions)
    : buildTranscript(group, { hideAiIds: cue && cue.hideAiIds });
  const speakRule = ''; // 不再注入程序写的说话模板；compose 仍可接收空串
  let identity = '';
  let memoryBlock = '';
  if (window.MemoryKit) {
    identity = MemoryKit.buildIdentityBlock(ai, getProfile(ai.id));
    // 专属记忆按需召回，不每轮注入条目
    memoryBlock = MemoryKit.memoryToolHint ? MemoryKit.memoryToolHint(getMemories(ai.id), now()) : (MemoryKit.MEMORY_TOOL_HINT || '');
    const userTurn=(group.messages||[]).find(m=>m&&m.id===msg.turnId);
    const turnPriv=window.PrivacyKit?PrivacyKit.turnPrivate(group,userTurn):!!(userTurn&&userTurn.privateOnly);
    if(turnPriv){if(group.evidence)group.evidence.privateContext=true;const src=userTurn&&userTurn.privateOnly?userTurn:(window.PrivacyKit&&PrivacyKit.quotedMessage(group,userTurn))||userTurn||{privateOnly:true};Object.assign(msg,PrivacyKit.flags(group,src.privateOnly?src:Object.assign({},src,{privateOnly:true})));}
  }
  // 普通成员不再注入规则列表、诚实底线等程序教法；这些只在管家指挥通道（withRulesFirst）注入。
  // CAS-6 R4：用量记账和出片预算只留在程序后台/界面，不再塞进每轮普通对话。
  const cfoUsage = '';
  if (cue?.reason === 'project-stage') msg.projectStage = cue.stage;
  if (cue?.reason === 'project-stage' && (cue.stage === 'plan' || cue.stage === 'stills') && (!group.project || group.project.turnId !== msg.turnId)) { group.project = { turnId: msg.turnId, startedAt: now(), cast: [], stillsMode: '', final: null, mode: cue.stage === 'stills' ? 'stilltest' : 'full' }; persist(); }
  const projectSourceBlock = '';
  function personaFor(ai) {
    if (window.IdentityKit && typeof IdentityKit.effectiveSystem === 'function') return IdentityKit.effectiveSystem(ai);
    return (ai && ai.system) || '';
  }
  const restSystem = window.MemoryKit
    ? MemoryKit.composeSystem({ persona: personaFor(ai), identity, memory: memoryBlock, speakRule, focus })
    : [personaFor(ai), speakRule, focus].filter(Boolean).join('\n');
  const projectBlock=window.ArchiveKit?ArchiveKit.archiveContext(state.data,group,userText):'';
  const lastUserTurnId = (group.messages||[]).filter(m=>m.role==='user').slice(-1)[0]?.id;
  const answeredThisTurn = (group.messages||[]).some(m=>m.role==='assistant'&&m.turnId===lastUserTurnId&&!m.error&&!m.streaming);
  const hasWeb = !!(group.evidence && group.evidence.web && group.evidence.web.ok);
  const systemBody = [
    restSystem,
    window.PrivacyKit ? PrivacyKit.conversation(group, ai.name) : '',
    group.contextDigest ? '【旧对话摘要】'+group.contextDigest.summary : '',
    cfoUsage,
    projectSourceBlock,
    projectBlock,
    (window.EvidenceKit && group.evidence && group.evidence.enabled!==false && !group.evidence.privateContext && hasWeb) ? EvidenceKit.INSTRUCTIONS : '',
    window.OnDemandKit?OnDemandKit.hint():'',
    window.RepairUI?RepairUI.promptFor(group,ai,cue,userText):'',
    window.ComputerUI&&ComputerUI.promptHint?ComputerUI.promptHint(ai):'',
    cue?.lookupOnly?'本轮是程序发起的资料查询，不是用户新打的聊天。下面给出指定日期/平台的实际结果和来源。':'',

    window.Clock?Clock.block(now()):'',
    window.Clock?Clock.relativeBlock(userText,now()):''
  ].filter(Boolean).join('\n\n');
  // 本轮已发言的人：提醒写在最后一条消息里（离生成最近，比写在system里管用）
  const turnSpeakers = (group.messages||[]).filter(m=>m.role==='assistant'&&m.turnId===lastUserTurnId&&!m.error&&!m.streaming&&m.id!==msg.id).map(m=>m.name);
  let turnNote = '';
  if (group.kind!=='dm' && turnSpeakers.length && cue?.reason!=='final' && cue?.reason!=='summary') {
    turnNote = '【本轮情况】用户说完后，' + [...new Set(turnSpeakers)].join('、') + ' 已经发言（见记录末尾）。';
  }
  // 技能卡改为由模型调用 list_skills / read_skill 加载进本轮，不再按原话关键词自动召回全文。
  let aiSkills = '';
  // V1.2 第4步：相关才调出看法（只给现在的说法，改过的带一句「此前曾认为…」）；某个 AI 自己的只给它，私密的只在原私聊
  let aiBeliefs = '';
  if (window.BeliefKit && state.data.beliefs && !cue?.lookupOnly) {
    try {
      const bl = BeliefKit.recallBeliefs(state.data.beliefs, userText || '', { aiId: ai.id, kind: group.kind || 'group', conversationId: group.id }, { names: shelfNames(group), aiName: (id) => (getAi(id) || {}).name || '' });
      if (bl.text) { aiBeliefs = bl.text; msg.beliefIds = bl.ids; }
    } catch (_) {}
  }
  let aiLibrary = '';
  if (window.api.libraryRecall) {
    try {
      const cat = await window.api.libraryRecall({ query: userText, conversationId: group.id, kind: group.kind || 'group', mode: 'ai', aiId: ai.id, names: shelfNames(group) });
      if (cat && cat.text) {
        aiLibrary = cat.text;
        msg.aiLibrarySources = cat.sources || [];
      }
    } catch (_) {}
  }
  if (isTurnAborted(group, cue) || group.deletedAt) {
    const drop = group.messages.indexOf(msg);
    if (drop >= 0) group.messages.splice(drop, 1);
    syncTypingHint();
    renderMessages();
    return { aborted: true };
  }
  const messages = makeConversationMessages(group,ai,{systemBody,roster,focus,cueLine,speakRule,transcript,userText,turnNote,aiLibrary,aiSkills,aiBeliefs});
  // R9c：美工每轮自动看到素材清单（注入 system）；清单变化才落 system-note
  if (window.MediaKit && MediaKit.availableFor(ai) && window.api.mediaMaterials) {
    try {
      const mats = await window.api.mediaMaterials();
      if (mats && mats.ok && messages[0] && messages[0].role === 'system') {
        const files = (mats.files || []).slice(0, 30).map((f) => f.name + '｜' + (f.duration || '?') + 's｜' + (f.width || '?') + 'x' + (f.height || '?') + (f.hasAudio ? '｜有音轨' : '｜无音轨')).join('\n') || '（空）';
        messages[0] = Object.assign({}, messages[0], { content: String(messages[0].content || '') + '\n\n【素材目录】\n' + files });
        const hash = files;
        if (state.data.mediaListHash !== hash) {
          state.data.mediaListHash = hash;
          group.messages.push({ id: uid(), role: 'system-note', content: '程序：素材清单已更新（' + (mats.files || []).length + ' 个文件）。', ts: now() });
          persist();
        }
      }
    } catch (_) {}
  }

  // 非流式 + 超时，避免 stream 挂死导致发送按钮永久灰掉
  const wantsLong = false || cue?.reason === 'repair-code' || cue?.reason === 'project-stage' || /交付文件|【画图|【成片|【改代码|【电脑:/.test(String(userText||''));
  const artistTurn = wantsLong; // 按实际要做的事给足长度和时间，不按岗位 id
  const evGate = group.evidence;
  const willWeb = !!(window.EvidenceKit && evGate && evGate.enabled !== false && !evGate.privateContext);
  const TIMEOUT_MS = artistTurn || willWeb ? 170000 : 45000;
  const prevMaint = state.maintenance; if (artistTurn) state.maintenance = true;
  const ev = group.evidence;
  const allowWebTools = !!(window.EvidenceKit && ev && ev.enabled !== false && !ev.privateContext && !(EvidenceKit.forbidsWeb && EvidenceKit.forbidsWeb(userText)));
  let result;
  try {
    result = await Promise.race([
      chatWithAbort(withVision({
        ...(artistTurn ? { max_tokens: 8192, timeoutMs: 165000 } : {}),
        ...memoryToolPayload(),
        ...(allowWebTools ? { webTools: true, webPrivate: false, max_tokens: 16384, timeoutMs: Math.max(artistTurn ? 165000 : 0, 120000) } : { webTools: false }),
        messages,
        temperature: 0.7,
        aiId:ai.id
      }, group), (cue && cue.abortCtl) || (state.activeTurn && state.activeTurn.groupId === group.id && state.activeTurn.ctl) || null, group),
      new Promise((resolve) =>
        setTimeout(() => resolve({ ok: false, error: '回复超时（' + Math.round(TIMEOUT_MS / 1000) + '秒），请再发一次' }), TIMEOUT_MS)
      ),
      // 模块9：讨论中平插话 → 立刻放弃这次回复
      (cue && cue.abortCtl) || (state.activeTurn && state.activeTurn.groupId === group.id && state.activeTurn.ctl) ? ((cue && cue.abortCtl) || state.activeTurn.ctl).promise.then(() => ({ ok: false, aborted: true })) : new Promise(() => {})
    ]);
  } catch (err) {
    result = { ok: false, error: err?.message || String(err) || '调用异常' };
  } finally { if (artistTurn) { state.maintenance = prevMaint; state.sendingSince = Date.now(); } }

  if (isTurnAborted(group, cue) || (result && result.aborted) || group.deletedAt) {
    result = { ok: false, aborted: true };
  }
  if(group.deletedAt)return {aborted:true};
  // R9b：美工首答若因记忆/说明书工具循环报 422（tool_call_id），无工具重试一次，避免回复在生图前夭折
  let mediaNoToolsRetry = false;
  if (window.MediaKit && MediaKit.availableFor(ai) && result && !result.ok && /tool_call_id|HTTP 422|422/.test(String(result.error || ''))) {
    try {
      const retryCtl = (cue && cue.abortCtl) || (state.activeTurn && state.activeTurn.groupId === group.id && state.activeTurn.ctl) || null;
      result = await chatWithAbort(withVision({ messages, temperature: 0.7, aiId: ai.id }, group), retryCtl, group);
      mediaNoToolsRetry = !!(result && result.ok);
    } catch (_) {}
  }
  // 模块23：回复里有【电脑:…】且总开关开着 → 程序执行并把结果交回这个 AI
  if (window.ComputerUI && result?.ok) result = await ComputerUI.loop({ group, ai, messages, result, cue, chatOpts: withVision({ aiId: ai.id, temperature: 0.4 }, group), chat: (payload)=>chatWithAbort(payload, (cue && cue.abortCtl) || (state.activeTurn && state.activeTurn.groupId === group.id && state.activeTurn.ctl) || null, group) });
  if (!mediaNoToolsRetry && window.MemoryKit && MemoryKit.runMemoryToolLoop && result && result.ok && !isTurnAborted(group, cue) && !group.deletedAt) {
    const memAbort = (cue && cue.abortCtl) || (state.activeTurn && state.activeTurn.groupId === group.id && state.activeTurn.ctl) || null;
    const memUserTurn = (group.messages || []).find((m) => m && m.id === msg.turnId);
    const memPrivacy = (window.ArchiveKit && memUserTurn && typeof ArchiveKit.privacyFor === 'function')
      ? ArchiveKit.privacyFor(group, memUserTurn)
      : (memUserTurn && memUserTurn.privateOnly
        ? { privateOnly: true, privateConversationId: memUserTurn.privateConversationId, privateMessageIds: memUserTurn.privateMessageIds }
        : {});
    const memTurnPriv = !!(memPrivacy && memPrivacy.privateOnly) || (window.PrivacyKit && memUserTurn
      ? !!PrivacyKit.turnPrivate(group, memUserTurn)
      : !!(memUserTurn && memUserTurn.privateOnly));
    result = await MemoryKit.runMemoryToolLoop({
      result,
      messages,
      cue,
      now: now(),
      context: { kind: group.kind || 'group', conversationId: group.id, privateOnly: memTurnPriv },
      privacy: memPrivacy,
      list: getMemories(ai.id).concat(sharedGlobalMemories(ai.id)),
      ownList: getMemories(ai.id),
      candidates: getCandidates(ai.id),
      impressions: getImpressions(ai.id),
      tombstones: getTombstones(ai.id),
      aiName: ai.name,
      ai: ai,
      group: group,
      msg: msg,
      shelf: state.data && state.data.shelf,
      chatOpts: withVision(Object.assign({ aiId: ai.id, temperature: 0.4 }, memoryToolPayload(), allowWebTools ? { webTools: true, webPrivate: false } : { webTools: false }), group),
      chat: (payload) => chatWithAbort(payload, memAbort, group)
    });
    if (result.memoryToolNotices && result.memoryToolNotices.length) {
      result.memoryToolNotices.forEach((line) => {
        group.messages.push({ id: uid(), role: 'system-note', content: line, ts: now() });
      });
      persist();
      if (typeof memoryBookState !== 'undefined' && memoryBookState.aiId === ai.id) renderMemoryBook();
      renderInboxBanner();
    }
  }
  // R9b：记忆/说明书循环若把美工回复弄成 422，无工具重试一次
  if (window.MediaKit && MediaKit.availableFor(ai) && result && !result.ok && /tool_call_id|HTTP 422|422/.test(String(result.error || ''))) {
    try {
      const retryCtl2 = (cue && cue.abortCtl) || (state.activeTurn && state.activeTurn.groupId === group.id && state.activeTurn.ctl) || null;
      result = await chatWithAbort(withVision({ messages, temperature: 0.7, aiId: ai.id }, group), retryCtl2, group);
    } catch (_) {}
  }
  if(result?.ok&&result.provider)msg.modelInfo={provider:result.provider,model:result.model,prompt_tokens:(result.usage&&result.usage.prompt_tokens)||undefined,completion_tokens:(result.usage&&result.usage.completion_tokens)||undefined};
  if (result && result.aborted) {
    const i = group.messages.indexOf(msg);
    if (i >= 0) group.messages.splice(i, 1);
    renderMessages();
    return { aborted: true };
  }

  if (!result || !result.ok) {
    msg.streaming = false;
    msg.error = true;
    msg.content = (result && result.error) || '调用失败';
    group.messages.push({
      id: uid(),
      role: 'system-note',
      content: `${ai.name} 回复失败：${msg.content}`,
      ts: now()
    });
    persist();
    renderMessages();
    return msg;
  }

  if (cue && cue.task === 'pick-one' && window.Orchestrate && otherNames.length) {
    const rosterForPick = rosterAis.filter((a) => a.id !== ai.id);
    const picked = Orchestrate.detectFollowupTargets(result.content || '', rosterForPick, ai.id);
    if (!picked.length) {
      try {
        const retry = await Promise.race([
          chatWithAbort(withVision({
            messages: messages.concat([
              { role: 'assistant', content: result.content || '' },
              {
                role: 'user',
                content:
                  `程序识别的点名句式是「我点某全名：」加一道短题。请改写成这个句式。名字只能是：${otherNames.join('、')}。`
              }
            ]),
            temperature: 0.4,
            aiId:ai.id
          }, group), cue && cue.abortCtl, group),
          new Promise((resolve) =>
            setTimeout(() => resolve({ ok: false, error: '点名重试超时' }), 30000)
          )
        ]);
        if (
          retry &&
          retry.ok &&
          retry.content &&
          Orchestrate.detectFollowupTargets(retry.content, rosterForPick, ai.id).length
        ) {
          result = retry;
        }
      } catch (_) {}
    }
  }

  if(window.Orchestrate&&Orchestrate.isSkipReply(result.content)){group.messages=group.messages.filter(m=>m.id!==msg.id);persist();renderMessages();return{skipped:true,content:''};}
  if(window.EvidenceKit){
    state.webProgress=null; try{syncTypingHint();}catch(_){}
    if(result&&Array.isArray(result.sources)&&result.sources.length&&group.evidence){
      EvidenceKit.acceptWebResult(group.evidence, Object.assign({attempted:true,ok:true,sources:result.sources,errors:result.errors||[]}, result.web||{}), group.evidence);
    }
    const need=EvidenceKit.parseToolRequest(result.content||'', now());
    const e=group.evidence;
    if(need.tool && e && EvidenceKit.canRequest(e,need) && !cue?.abortCtl?.aborted){
      if(need.missing&&need.missing.length){await EvidenceKit.fulfillRequest(e,group.evidence,need,null);}
      else {await requestQuestionWeb(group,e,need,cue?.abortCtl);}
      if(cue?.abortCtl?.aborted){const i=group.messages.indexOf(msg);if(i>=0)group.messages.splice(i,1);return{aborted:true};}
      const retryMessages=messages.concat([{role:'assistant',content:need.clean||'需要查公开资料'}, {role:'user',content:EvidenceKit.followupNote(e)+EvidenceKit.block(e)+'\n【用户这次要你回答的原话】'+String(userText||'')}]);
      try{const retry=await Promise.race([chatWithAbort(withVision({messages:retryMessages,temperature:0.4,aiId:ai.id}, group), cue&&cue.abortCtl, group),new Promise(r=>setTimeout(()=>r({ok:false,error:'续写超时（45秒）'}),45000)),cue?.abortCtl?cue.abortCtl.promise.then(()=>({aborted:true})):new Promise(()=>{})]);if(retry?.aborted){const i=group.messages.indexOf(msg);if(i>=0)group.messages.splice(i,1);return{aborted:true};}const continued=EvidenceKit.followupContinueResult(retry);if(!continued||!continued.ok){msg.streaming=false;msg.error=true;msg.content=(continued&&continued.error)||'调用失败';group.messages.push({id:uid(),role:'system-note',content:`${ai.name} 回复失败：${msg.content}`,ts:now()});persist();renderMessages();return msg;}result=continued;}catch(err){const continued=EvidenceKit.followupContinueResult(null,err);msg.streaming=false;msg.error=true;msg.content=(continued&&continued.error)||'调用失败';group.messages.push({id:uid(),role:'system-note',content:`${ai.name} 回复失败：${msg.content}`,ts:now()});persist();renderMessages();return msg;}
    }else if(need.tool && !need.clean){result={ok:true,content:EvidenceKit.requestBlockReason(e,need)};}
    result.content=EvidenceKit.parseToolRequest(result.content||'', now()).clean;
    evidenceSnapshot(group,msg,result.content);
  }

  // 模型问时间：【需要时间:…】由程序直接回答并重试一次；不把标记露给平
  if (window.Clock && Clock.parseNeed) {
    const tn = Clock.parseNeed(result.content || '');
    if (tn.query && !cue?.abortCtl?.aborted) {
      try {
        const retry = await Promise.race([chatWithAbort(withVision({ messages: messages.concat([{ role: 'assistant', content: tn.clean || '需要确认时间' }, { role: 'user', content: '【程序时钟回答】' + Clock.answer(tn.query, now()) + '\n请直接给出完整回答，不要再写【需要时间】。\n【用户这次要你回答的原话】' + String(userText||'') }]), temperature: 0.4, aiId: ai.id }, group), cue && cue.abortCtl, group), new Promise((r) => setTimeout(() => r({ ok: false, error: '续写超时（45秒）' }), 45000)), cue?.abortCtl ? cue.abortCtl.promise.then(() => ({ aborted: true })) : new Promise(() => {})]);
        if (retry?.aborted) { const i = group.messages.indexOf(msg); if (i >= 0) group.messages.splice(i, 1); renderMessages(); return { aborted: true }; }
        const continued = Clock.continueResult(retry, null, tn.clean);
        if (continued && continued.aborted) { const i = group.messages.indexOf(msg); if (i >= 0) group.messages.splice(i, 1); renderMessages(); return { aborted: true }; }
        if (!(continued && continued.keepFirst)) {
          if (!continued || !continued.ok) { msg.streaming = false; msg.error = true; msg.content = (continued && continued.error) || '调用失败'; group.messages.push({ id: uid(), role: 'system-note', content: `${ai.name} 回复失败：${msg.content}`, ts: now() }); persist(); renderMessages(); return msg; }
          result = continued;
        }
      } catch (err) {
        const continued = Clock.continueResult(null, err, tn.clean);
        if (continued && continued.aborted) { const i = group.messages.indexOf(msg); if (i >= 0) group.messages.splice(i, 1); renderMessages(); return { aborted: true }; }
        if (!(continued && continued.keepFirst)) { msg.streaming = false; msg.error = true; msg.content = (continued && continued.error) || '调用失败'; group.messages.push({ id: uid(), role: 'system-note', content: `${ai.name} 回复失败：${msg.content}`, ts: now() }); persist(); renderMessages(); return msg; }
      }
    }
    if (result && result.ok) result.content = Clock.parseNeed(result.content || '').clean;
  }
  if (isTurnAborted(group, cue) || (group && group.deletedAt)) {
    const i = group.messages.indexOf(msg);
    if (i >= 0) group.messages.splice(i, 1);
    renderMessages();
    return { aborted: true };
  }
  return await AIGC.features.replyFinalize.finalizeReply({ group, ai, msg, result, cue, userText, messages });
}

  A.features.replyCore = { rawReplyAsAi };
})();
