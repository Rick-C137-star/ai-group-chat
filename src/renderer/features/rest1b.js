(function(){
  const A = window.AIGC;
function stopRunningBoards(group, reason) {
  if (!group || !window.LeadTeam) return;
  (group.workBoards || []).forEach((b) => {
    if (b && b.status === 'running') {
      if (LeadTeam.pauseBoard) LeadTeam.pauseBoard(b, reason || '用户插话');
      else LeadTeam.stopBoard(b, reason || '用户插话');
    }
  });
  if (window.LeadTeamUI) LeadTeamUI.refresh();
}

function noteBoardAction(group, board, kind, result) {
  if (!group) return;
  const title = (board && (board.title || '这件事')) || '这件事';
  let content = '';
  if (kind === 'resume') content = '已恢复「' + title + '」的未完成部分。本轮不自动续跑模型，请再说具体事项让负责人接着做。已完成、失败、不接或已取消的项目保持原状。';
  else if (kind === 'resume-denied') content = (result && result.reason === 'cancelled') ? ('「' + title + '」已经取消，不能再继续。') : ('「' + title + '」现在不能恢复。');
  else if (kind === 'cancel') content = '已取消「' + title + '」，不会再自动继续。';
  if (!content) return;
  group.messages = group.messages || [];
  group.messages.push({ id: uid(), role: 'system-note', boardNote: true, content: content, ts: now() });
}

function hrScoreBoard(group, board) {
  if (!window.HrKit || !group || !board) return;
  try {
    HrKit.scoreBoard(state.data, group, board, { isTask: (t) => !!(window.Orchestrate && Orchestrate.isTaskInstruction && Orchestrate.isTaskInstruction(t)), shelf: state.data.shelf, aiName: (id) => (getAi(id) || {}).name || id });
  } catch (_) {}
}

function judgeSkillFeedback(group, text, prevTurnId, interrupted) {
  if (!window.ShelfKit || !state.data.shelf || !group) return;
  try {
    if (window.Orchestrate && Orchestrate.isStopOnly && Orchestrate.isStopOnly(text)) return;
    const negative = ShelfKit.isNegativeFeedback(text);
    ShelfKit.judgeUserFeedback(state.data.shelf, { groupId: group.id, negative, text, interrupted: !!interrupted });
    if (window.HrKit) HrKit.applyFeedback(state.data, group.id, prevTurnId, negative, state.data.shelf);
    if (window.ShelfUI) ShelfUI.refreshPill();
  } catch (_) {}
}

async function rawReplyAsAi(...args){ return AIGC.features.replyCore.rawReplyAsAi(...args); }

async function requestQuestionWeb(group,e,query,ctl){if(e.enabled===false||e.count>=EvidenceKit.MAX_REQUESTS)return;e.count++;let result;const previous=state.maintenance;state.maintenance=true;try{const req=query&&typeof query==='object'?query:{query:query,tool:'search'};result=await Promise.race([window.api.research({query:String(req.query||'').slice(0,700),tool:req.tool||'search',date:req.date||'',platform:req.platform||'',outlet:req.outlet||''}),ctl?ctl.promise.then(()=>null):new Promise(()=>{})]);}finally{state.maintenance=previous;state.sendingSince=Date.now();}if(!result||group.evidence!==e)return;EvidenceKit.acceptWebResult(e,result,group.evidence);}

async function prepareQuestionEvidence(group,user,text,cfg,ctl){const priv=window.PrivacyKit?PrivacyKit.turnPrivate(group,user):!!(user&&user.privateOnly);const e={turnId:user.id,question:text,count:0,enabled:cfg.networkEnabled!==false&&!priv&&!EvidenceKit.forbidsWeb(text),privateContext:priv,files:{text:'',sources:[]},web:{attempted:false,ok:false,sources:[]}};group.evidence=e;const active=window.ArchiveKit?ArchiveKit.activeMessages(state.data,group):group.messages;const pickedFiles=EvidenceKit.pickFiles(active,text,user);const chosen=pickedFiles.ids;if(chosen.length){e.files=await window.api.fileContext({ids:chosen,query:text,conversationId:group.id});e.files.sources=(e.files.sources||[]).map(s=>pickedFiles.mustIds.includes(s.id)?{...s,must:true}:s);}if(window.api.libraryRecall&&window.LibraryKit){try{const cat=await window.api.libraryRecall({query:text,conversationId:group.id,kind:group.kind||'group',mode:'shared',names:shelfNames(group)});if(cat&&(cat.text||(cat.sources||[]).length))e.files=LibraryKit.mergeFileContext(e.files,cat);}catch(_){}}const reports=active.filter(m=>m.recordingReport).slice(-2);if(reports.length&&/录像|录屏|日报|卡住|哪[里儿].*(错误|出错)|刚才.*分析/.test(text)){e.files.text+=(e.files.text?'\n':'')+'【本机会话内录像分析，仅抽样；转写如有也未人工核实】\n'+JSON.stringify(reports.map(m=>({summary:m.recordingReport.summary,parts:m.recordingReport.parts}))).slice(0,6500);e.files.sources??=[];e.files.sources.push(...reports.map(m=>({id:m.id,name:m.content,kind:'recording',hasText:true,vision:true,must:true})));}return e;}

function evidenceSnapshot(group,msg,reply){const e=group.evidence;if(!e||e.turnId!==msg.turnId)return;msg.webSources=(e.web?.sources||[]).map(s=>({title:s.title,url:s.url,kind:s.kind}));if(msg.aiLibrarySources?.length){e.files=e.files||{};e.files.sources=(e.files.sources||[]).concat(msg.aiLibrarySources);}msg.fileSources=EvidenceKit.usedFiles(e.files?.sources||[],reply||msg.content||'',[]);msg.webStatus=e.web?.ok?(e.web.intent?.targetDate?'已查到指定日期资料':'已联网'):e.web?.attempted?'未取到有效资料':'';}

function bindEvidenceUi(){const b=$('#btnAttach');if(b)b.onclick=()=>{const g=getGroup(state.data.activeGroupId);if(g)receiveFiles(()=>window.api.chooseFiles(),g.id);};document.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();});document.addEventListener('drop',e=>{if(e.dataTransfer?.files?.length){e.preventDefault();receiveBrowserFiles(e.dataTransfer.files);}});$('#inputBox').addEventListener('paste',e=>{const cd=e.clipboardData;if(!cd)return;const collected=window.ComposerKit?(ComposerKit.collectClipboardFiles?ComposerKit.collectClipboardFiles(cd):ComposerKit.filesFromClipboard(cd)):(cd.files&&Array.from(cd.files));if(!collected||!collected.length)return;e.preventDefault();const finish=files=>{if(files&&files.length)receiveBrowserFiles(files);};if(window.ComposerKit&&ComposerKit.filesFromClipboardAsync){ComposerKit.filesFromClipboardAsync(cd).then(finish).catch(()=>finish(collected));}else finish(collected);});$('#pendingFiles').onclick=async e=>{const p=e.target.closest('[data-preview-file]');if(p)return CaptureUI.preview(pendingFiles(state.data.activeGroupId)[Number(p.dataset.previewFile)]);const b=e.target.closest('[data-remove-file]');if(!b)return;const [f]=pendingFiles(state.data.activeGroupId).splice(Number(b.dataset.removeFile),1);if(f)await window.api.discardDraft(f.id);renderPendingFiles();syncSendButton();};document.addEventListener('click',e=>{const a=e.target.closest('a.source-link');if(a){e.preventDefault();window.api.openExternal(a.href);}const bo=e.target.closest('[data-brief-open]');if(bo){e.preventDefault();window.api.openBrief(bo.dataset.briefOpen);}const bs=e.target.closest('[data-brief-save]');if(bs){e.preventDefault();window.api.saveBrief(bs.dataset.briefSave);}const dopen=e.target.closest('[data-deliver-open]');if(dopen){e.preventDefault();if(window.api.deliverOpen)window.api.deliverOpen(dopen.dataset.deliverOpen).catch(()=>{});}const dsave=e.target.closest('[data-deliver-save]');if(dsave){e.preventDefault();if(window.api.deliverSave)window.api.deliverSave(dsave.dataset.deliverSave).catch(()=>{});}const mopen=e.target.closest('[data-media-open]');if(mopen){e.preventDefault();if(window.api.mediaOpen)window.api.mediaOpen(mopen.dataset.mediaOpen).catch(()=>{});}const msave=e.target.closest('[data-media-save]');if(msave){e.preventDefault();if(window.api.mediaSave)window.api.mediaSave(msave.dataset.mediaSave).catch(()=>{});}});}

async function archiveModelCall(group,messages) {
  const ai=getAi((group.memberIds||[])[0])||{};
  try {return await Promise.race([
    window.api.chat({messages:withRulesFirst(messages,group),temperature:0.1,aiId:ai.id,apiKey:ai.apiKey||'',baseURL:ai.baseURL||'',model:ai.model||''}),
    new Promise(r=>setTimeout(()=>r({ok:false,error:'摘要超时'}),30000))
  ]);}catch(_){return{ok:false};}
}

function archiveJson(text) {try{const m=String(text||'').match(/\{[\s\S]*\}/);return m?JSON.parse(m[0]):null;}catch(_){return null;}}

async function maybeCompactContext(group) {
  const privacyEpoch=state.data.privacyEpoch||0;
  const source=ArchiveKit.digestSource(state.data,group);if(!source.length)return;
  state.maintenance=true;
  try{
    const prior=group.contextDigest;
    const input=prior?[{id:'previous_digest',role:'assistant',name:'上次已抽查的旧摘要',content:prior.summary},...source]:source;
    const result=await summarizeArchiveSource(group,input,'较旧对话');
    if(group.deletedAt||(state.data.privacyEpoch||0)!==privacyEpoch)return;
    group.contextDigest={summary:result.summary,throughId:source[source.length-1].id,sourceIds:[...(prior?.sourceIds||[]),...source.map(m=>m.id)],check:result.check,createdAt:now()};
    persist();
  }finally{state.maintenance=false;}
}

function openArchiveUi() {
  const dlg=$('#archiveDialog');const group=getGroup(state.data.activeGroupId);if(!dlg||!group)return;
  $('#archiveName').value=group.name;$('#archiveStatus').value='已搁置';renderArchiveList();if(!dlg.open)dlg.showModal();
}

function renderArchiveList() {
  const group=getGroup(state.data.activeGroupId);const list=$('#projectArchiveList');if(!list||!group)return;
  ArchiveKit.ensure(state.data);
  const rows=state.data.projectArchives.filter(a=>a.groupId===group.id);
  list.innerHTML=rows.length?rows.slice().reverse().map(a=>`<li class="mb-item"><b>${escapeHtml(a.name)} · ${escapeHtml(a.status)}</b><p>${escapeHtml(a.summary)}</p><p>重启入口：${escapeHtml(a.restartEntry)}</p><p class="hint">${a.check?.ok?'摘要已自动抽查原文':'保守原文摘录'} · 原文${a.messageIds.length}条</p><button class="ghost-btn" data-project-act="history" data-id="${escapeHtml(a.id)}">查看完整历史</button> <button class="primary-btn" data-project-act="restart" data-id="${escapeHtml(a.id)}">重启项目</button></li>`).join(''):'<li class="hint">还没有归档项目。</li>';
}

async function chatWithAbort(payload, ctl, group) {
  if (ctl && ctl.aborted) return { ok: false, aborted: true, cancelled: true, notSent: true };
  const req = attachChatAbort(payload, ctl, group);
  try {
    const result = await window.api.chat(req);
    if (ctl && ctl.aborted) return Object.assign({}, result || {}, { ok: false, aborted: true, cancelled: true });
    return result;
  } catch (err) {
    if (ctl && ctl.aborted) return { ok: false, aborted: true, cancelled: true, error: (err && err.message) || String(err) };
    throw err;
  }
}

function discussMaxRounds() {
  const n = Number(state.data.discussMaxRounds);
  return n >= 1 && n <= 50 ? Math.floor(n) : (window.Orchestrate ? Orchestrate.DISCUSS_MAX_ROUNDS : 50);
}

function clearQuiet() {
  const group = getGroup(state.data.activeGroupId);
  if (!group || !group.quiet) return;
  group.quiet = null;
  group.messages.push({ id: uid(), role: 'system-note', content: '已解除安静，大家都可以说话了。', ts: now() });
  persist();
  render();
}

function renderQuietBar() {
  const bar = $('#quietBar');
  const label = $('#quietBarText');
  if (!bar || !label) return;
  const group = getGroup(state.data.activeGroupId);
  if (!group || group.kind === 'dm' || !group.quiet) {
    bar.hidden = true;
    return;
  }
  const names = (group.quiet.onlyIds || []).map((id) => getAi(id)?.name).filter(Boolean).join('、');
  label.textContent = names ? `现在只让 ${names} 说话` : '现在大家都在安静';
  bar.hidden = false;
}

async function finishDiscussionWithScribe(group,d,ctl){if(!d||group.deletedAt)return;if(d.outcome==='aborted'||!['consensus','deadlock'].includes(d.outcome))return finishDiscussion(group,d);const members=(group.memberIds||[]).map(getAi).filter(Boolean),scribe=members.find(a=>a.id==='scribe'||/纪要/.test(a.name+' '+a.duty))||members[0];if(!scribe)return finishDiscussion(group,d);auditTurn(group,'summary',{aiId:scribe.id,status:'called',reason:'summary'});const source=[...group.messages].reverse().find(m=>m.role==='user');let response;try{response=await Promise.race([window.api.chat({aiId:scribe.id,temperature:.2,messages:withRulesFirst([{role:'system',content:PrivacyKit.prompt(group,scribe.name)+'\n你现在是本次讨论的收尾纪要员，不再参与辩论。只基于给出的主张和未核实点，用大白话、短句。先写结论，随后写【详情】，分点列“大家同意的”“还有分歧的（谁怎么看）”“需要用户做的事”“未核实的”。没分歧写无；没证据不说已完成；别把建议说成用户已同意。不得生成新的规则提议或继续召集讨论。长短按内容需要来写，不再人为卡字数。'},{role:'user',content:JSON.stringify({question:source?.content||'',outcome:d.outcome,rounds:d.rounds,positions:d.positions,unverified:d.unresolved})}],group)}),ctl.promise.then(()=>({aborted:true}))]);}catch(_){}auditTurn(group,'result',{aiId:scribe.id,status:ctl.aborted?'aborted':response?.ok?'answered':'error',reason:ctl.aborted?'interrupted':response?.ok?'summary':'model-error'});if(group.deletedAt||ctl.aborted)return finishDiscussion(group,{...d,outcome:'aborted'});if(!response?.ok)return finishDiscussion(group,d);let text=String(response.content||'').replace(/【立场[^】]*】/g,'');if(!text.includes('【详情】')){const lines=text.split('\n');text=lines.shift()+'\n【详情】'+lines.join('\n')}const m={id:uid(),role:'assistant',aiId:scribe.id,name:scribe.name,short:scribe.short,color:scribe.color,content:text,discussionSummary:true,discussionOutcome:d.outcome,turnId:source?.id,modelInfo:{provider:response.provider,model:response.model},ts:now()};if(source?.privateOnly)Object.assign(m,PrivacyKit.flags(group,source));group.messages.push({id:uid(),role:'system-note',discussNote:true,content:`讨论${d.rounds}轮，${d.outcome==='consensus'?'已有共识':'还没谈拢，请用户拍板'}。${scribe.name}整理如下。`,ts:now()});group.messages.push(m);persist();renderMessages();}

function finishDiscussion(group, d) {
  if(group.deletedAt)return;
  if (!d) return;
  if (d.outcome === 'aborted') {
    group.messages.push({ id: uid(), role: 'system-note', discussNote: true, content: '用户插话了，刚才的讨论先停下。', ts: now() });
  } else if (d.outcome === 'consensus' && d.rounds >= 1) {
    group.messages.push({ id: uid(), role: 'system-note', discussNote: true, consensusSources: d.positions, content: `大家谈拢了：${d.consensus || d.proposal}${(d.unresolved || []).length ? '\n仍未验证/待补：' + d.unresolved.join('；') : ''}`, ts: now() });
  } else if (d.outcome === 'deadlock') {
    group.messages.push({
      id: uid(),
      role: 'system-note',
      discussNote: true,
      discussCard: { sides: d.sides, rounds: d.rounds, reason: d.reason, explanation: d.stallExplanation || '', unresolved: d.unresolved || [] },
      content: '还没谈拢：' + d.sides.map((x) => `${x.name}主张${x.claim}`).join('；') + '，请用户拍板。' + ((d.unresolved || []).length ? '\n仍未验证/待补：' + d.unresolved.join('；') : ''),
      ts: now()
    });
  } else if (d.outcome === 'roundLimit') {
    group.messages.push({ id: uid(), role: 'system-note', discussNote: true, content: '讨论已达 ' + (d.rounds || 50) + ' 轮上限，先停在这里。', ts: now() });
  } else if (d.outcome === 'complete' && d.rounds >= 1) {
    group.messages.push({ id: uid(), role: 'system-note', discussNote: true, content: '讨论进行了 ' + d.rounds + ' 轮后结束。', ts: now() });
  }
}

function renderButlerBar() { /* 参会栏已取消：管家自己决定叫谁，不再需要用户勾选名单 */ }

function bindButlerBar() { /* 参会栏已取消 */ }

async function maybeIssueSafetyReminder(group, text, abortCtl) {
  if (!group || group.kind === 'dm' || !group.quiet) return false;
  if (!window.Orchestrate || !Orchestrate.needsSafetyBreak || !Orchestrate.needsSafetyBreak(text)) return false;
  const allowed = new Set((group.quiet.onlyIds || []).map(String));
  const members = (group.memberIds || []).map(getAi).filter(Boolean);
  const breaker = members.find((a) => {
    if (!a) return false;
    if (window.ButlerKit && ButlerKit.isButlerAi && ButlerKit.isButlerAi(a)) return false;
    if (window.Orchestrate && Orchestrate.isScribe && Orchestrate.isScribe(a)) return false;
    return !allowed.has(a.id);
  });
  if (!breaker) return false;
  await replyAsAi(group, breaker, text, { reason: 'safety-break', abortCtl });
  return true;
}

function showChats() {
  setNav('chats');
}

function displayNameOf(ai){
  try{const p=(typeof getProfile==='function')?getProfile(ai.id):null;if(p&&p.displayName)return p.displayName;}catch(e){}
  return ai.name;
}

function showSessionMenu(id,x,y){const m=$('#sessionContextMenu');if(!getGroup(id)||!m)return;m.dataset.groupId=id;m.hidden=false;m.style.left=Math.max(8,Math.min(x,innerWidth-160))+'px';m.style.top=Math.max(8,Math.min(y,innerHeight-64))+'px';m.querySelector('button').focus();}

function leaveOrDeleteSession(id=state.data.activeGroupId){const g=getGroup(id);if(!g)return;deleteSessionId=id;$('#sessionContextMenu').hidden=true;$('#deleteSessionTitle').textContent=g.kind==='dm'?'删除聊天':'删除并退出';$('#deleteSessionText').textContent=`确定删除「${g.name}」吗？删除后聊天记录会清空，不能恢复。AI成员和其他私聊不受影响；已存长期记忆保留，但会标记来源会话已删除。` ;$('#deleteSessionDialog').showModal();}

function confirmDeleteSession(){const id=deleteSessionId;if(!id||!getGroup(id))return;if(state.data.activeGroupId===id)$('#inputBox').value='';state.activeTurn?.groupId===id&&state.activeTurn.ctl.abort();state.discussing?.groupId===id&&state.discussing.ctl.abort();clearPendingQuote(id);delete state.speakerPickByGroup[id];if(state.speakerHiddenByGroup)delete state.speakerHiddenByGroup[id];if(state.pendingFiles)delete state.pendingFiles[id];SessionKit.deleteSession(state.data,id);state.panelOpen=false;deleteSessionId=null;$('#deleteSessionDialog').close();persist();render();syncSendButton();}

function bindSessionDeletion(){const menu=$('#sessionContextMenu');menu.querySelector('button').onclick=()=>leaveOrDeleteSession(menu.dataset.groupId);$('#deleteSessionCancel').onclick=()=>{$('#deleteSessionDialog').close();deleteSessionId=null;};$('#deleteSessionConfirm').onclick=confirmDeleteSession;document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.hidden=true;});document.addEventListener('keydown',e=>{if(e.key==='Escape')menu.hidden=true;});}

function archiveOnBookOpen(aiId) {
  if (!window.MemoryKit || !MemoryKit.lazyArchive) return;
  const n = MemoryKit.lazyArchive(getMemories(aiId), now()) + MemoryKit.lazyArchive(getImpressions(aiId), now());
  if (n) persist();
}

function sourceOptionsHtml(selected) {
  return MemoryKit.SOURCES.map(
    (s) => `<option value="${s}"${s === selected ? ' selected' : ''}>${escapeHtml(MemoryKit.SOURCE_LABELS[s])}</option>`
  ).join('');
}

function scopeOptionsHtml(selected) {
  return MemoryKit.SCOPES.map(
    (s) => `<option value="${s}"${s === selected ? ' selected' : ''}>${escapeHtml(MemoryKit.SCOPE_LABELS[s])}</option>`
  ).join('');
}

function typeOptionsHtml(selected) {
  return MemoryKit.TYPES.map(
    (s) => `<option value="${s}"${s === selected ? ' selected' : ''}>${escapeHtml(MemoryKit.TYPE_LABELS[s])}</option>`
  ).join('');
}
  A.features.rest1b = { stopRunningBoards, noteBoardAction, hrScoreBoard, judgeSkillFeedback, rawReplyAsAi, requestQuestionWeb, prepareQuestionEvidence, evidenceSnapshot, bindEvidenceUi, archiveModelCall, archiveJson, maybeCompactContext, openArchiveUi, renderArchiveList, chatWithAbort, discussMaxRounds, clearQuiet, renderQuietBar, finishDiscussionWithScribe, finishDiscussion, renderButlerBar, bindButlerBar, maybeIssueSafetyReminder, showChats, displayNameOf, showSessionMenu, leaveOrDeleteSession, confirmDeleteSession, bindSessionDeletion, archiveOnBookOpen, sourceOptionsHtml, scopeOptionsHtml, typeOptionsHtml };
  Object.assign(window, { stopRunningBoards, noteBoardAction, hrScoreBoard, judgeSkillFeedback, rawReplyAsAi, requestQuestionWeb, prepareQuestionEvidence, evidenceSnapshot, bindEvidenceUi, archiveModelCall, archiveJson, maybeCompactContext, openArchiveUi, renderArchiveList, chatWithAbort, discussMaxRounds, clearQuiet, renderQuietBar, finishDiscussionWithScribe, finishDiscussion, renderButlerBar, bindButlerBar, maybeIssueSafetyReminder, showChats, displayNameOf, showSessionMenu, leaveOrDeleteSession, confirmDeleteSession, bindSessionDeletion, archiveOnBookOpen, sourceOptionsHtml, scopeOptionsHtml, typeOptionsHtml });
})();
