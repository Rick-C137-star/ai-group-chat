(function(){
  const A = window.AIGC;
function shelfNames(group) { try { return allAis().map((a) => a && a.name).filter(Boolean).concat(((group && group.memberIds) || []).map((id) => (getAi(id) || {}).name).filter(Boolean)); } catch (_) { return []; } }

function getMemories(aiId) {
  ensureMemoryData();
  if (!Array.isArray(state.data.memories[aiId])) state.data.memories[aiId] = [];
  return state.data.memories[aiId];
}

function getTombstones(aiId) {
  ensureMemoryData();
  if (!Array.isArray(state.data.memoryTombstones[aiId])) state.data.memoryTombstones[aiId] = [];
  return state.data.memoryTombstones[aiId];
}

function getProfile(aiId) {
  ensureMemoryData();
  if (!state.data.aiProfiles[aiId]) state.data.aiProfiles[aiId] = { selfIntro: '' };
  return state.data.aiProfiles[aiId];
}

function getDiaries(aiId) {
  ensureMemoryData();
  if (!Array.isArray(state.data.diaries[aiId])) state.data.diaries[aiId] = [];
  return state.data.diaries[aiId];
}

function buildSourceRefFromUserMsg(group, userMsg) {
  if (!group || !userMsg || !userMsg.id) return null;
  return {
    conversationId: group.id,
    messageId: userMsg.id,
    quote: String(userMsg.content || '').replace(/\s+/g, ' ').trim().slice(0, 40)
  };
}

function sharedGlobalMemories(aiId) {
  ensureMemoryData();
  const own = getMemories(aiId);
  const out = [];
  Object.keys(state.data.memories || {}).forEach((id) => {
    if (id === aiId) return;
    (state.data.memories[id] || []).forEach((m) => {
      if (!m || m.archived || m.privateOnly || m.privateMessageIds?.length || m.scope !== 'global' || (m.status && m.status !== 'active')) return;
      if (MemoryKit.findDuplicate(own, m.text) || MemoryKit.findDuplicate(out, m.text)) return;
      out.push(m);
    });
  });
  return out;
}

function lastPreview(group) {
  const msgs = (group.messages || []).filter((m) => m.role !== 'system-note');
  const last = msgs[msgs.length - 1];
  if (!last) return '暂无消息';
  const text = (last.content || '').replace(/\s+/g, ' ').slice(0, 36);
  // 私聊：会话标题已经是对方名字，预览不再重复发送者名字
  if (group && group.kind === 'dm') return text || '…';
  const who = last.role === 'user' ? '我' : last.name || 'AI';
  return `${who}：${text || '…'}`;
}

function persist() {
  if (window.AIGC && window.AIGC.readOnly) return Promise.resolve({ ok: true, readonly: true });
  if (window.api?.saveChats) {
    return window.api.saveChats(state.data).then(r=>{state.data._taskRev=Math.max(state.data._taskRev||0,r.revision||0);let added=false;for(const x of r.taskMessagesAdded||[]){const g=getGroup(x.conversationId);if(g&&x.message.ts>(g.clearedAt||0)&&!g.messages.some(m=>m.id===x.message.id)){g.messages.push(x.message);g.updatedAt=Math.max(g.updatedAt||0,x.message.ts);added=true}}if(added)render();});
  }
}

async function loadPersisted() {
  try {
    const saved = await window.api.loadChats();
    if (saved && Array.isArray(saved.groups)) {
      state.data = saved;
      if (!Array.isArray(state.data.customAis)) state.data.customAis = [];
      ensureMemoryData();
      state.data.groups.forEach((g) => {
        if (!g.updatedAt) g.updatedAt = groupActivityTs(g) || g.createdAt || now();
        if (!Array.isArray(g.messages)) g.messages = [];
        if (!Array.isArray(g.memberIds)) g.memberIds = [];
        if (!g.kind) g.kind = (g.memberIds || []).length <= 1 ? 'dm' : 'group';
      });
      migrateAllMemories();
      if(window.ArchiveKit){ArchiveKit.ensure(state.data);ArchiveKit.migratePrivacy(state.data);}
      if (window.RulesKit) RulesKit.ensureRules(state.data);
      // 公司岗位：只升级仍是旧默认的职责；不动群成员、名字和头像
      if (window.OrgKit) OrgKit.migrate(state.data, PRESET_AIS);
      if (window.IdentityKit) {
        const mig = IdentityKit.migrateOnce(state.data, PRESET_AIS);
        const policy = IdentityKit.migrateExecutorPolicy ? IdentityKit.migrateExecutorPolicy(state.data) : { changed: false };
        const neu = IdentityKit.migrateNeutralSystemTemplates ? IdentityKit.migrateNeutralSystemTemplates(state.data, PRESET_AIS) : { changed: false };
        const seed = window.MemberSeedKit && MemberSeedKit.ensureMembers ? MemberSeedKit.ensureMembers(state.data) : { changed: false };
        const butlerSeed = window.MemberSeedKit && MemberSeedKit.ensureButlerMember ? MemberSeedKit.ensureButlerMember(state.data) : { changed: false };
        if (mig.changed || policy.changed || neu.changed || seed.changed || butlerSeed.changed) {
          persist();
          if (typeof renderContacts === 'function') renderContacts();
        }
      }
      if (!Array.isArray(state.data.retiredAiIds)) state.data.retiredAiIds = [];
      if (!getGroup(state.data.activeGroupId)) {
        state.data.activeGroupId = state.data.groups[0]?.id || null;
      }
      if (window.LeadTeam && LeadTeam.reconcileLoadedGroups) LeadTeam.reconcileLoadedGroups(state.data.groups);
      // 把升级后的字段写回本地，避免只停在内存里
      persist();
    }
  } catch (_) {}
}

function syncAtMeAll() {
  if (!window.AtMeKit) return;
  let changed = false;
  for (const g of state.data.groups || []) if (AtMeKit.sync(g)) changed = true;
  if (changed) persist();
}

function renderAtPill() {
  const pill = $('#atPill');
  if (!pill || !window.AtMeKit) return;
  const g = getGroup(state.data.activeGroupId);
  const n = AtMeKit.count(g);
  pill.hidden = !n;
  pill.textContent = n ? `${n}条@你` : '';
  observeAtMe(g);
}

function toggleSpeaker(aiId) {
  const group = getGroup(state.data.activeGroupId);
  if (!group || !aiId) return;
  if(state.voluntaryAll)delete state.voluntaryAll[group.id];
  const cur = new Set(state.speakerPickByGroup[group.id] || []);
  if (cur.has(aiId)) cur.delete(aiId);
  else cur.add(aiId);
  state.speakerPickByGroup[group.id] = [...cur];
  renderSpeakerBar();
}

function consumeSpeakerPick(groupId) {
  const ids = (state.speakerPickByGroup[groupId] || []).slice();
  delete state.speakerPickByGroup[groupId];
  return ids;
}

function ensureEmptyHint(box) {
  let empty = $('#emptyHint');
  if (!empty) {
    empty = document.createElement('div');
    empty.id = 'emptyHint';
    empty.className = 'empty-hint';
    empty.innerHTML =
      '<p>从左侧选择群聊，或点击「＋」新建</p>' +
      '<p class="muted">只有你是真人，其余成员都是 AI</p>';
  }
  if (empty.parentElement !== box) box.appendChild(empty);
  return empty;
}

function mentionize(html){const h=window.MentionKit?MentionKit.highlightHtml(html,allAis()):html;return window.AtMeKit?AtMeKit.highlightMe(h):h;}

function selfEditNote(group,content){group.messages.push({id:uid(),role:'system-note',selfEdit:true,content,ts:now()});}

async function applySelfEdit(group,ai,se,userText){if(!window.MentionKit||!group||(!se.rename&&!se.avatar))return;const cfg=selfEditSettings();if(!cfg.enabled){selfEditNote(group,`${ai.name} 想${se.rename?'改名':'换头像'}，但设置里已关闭“允许AI自己改名、换头像”，没有改。`);persist();renderMessages();return;}
 const p=getProfile(ai.id),asked=MentionKit.userAsked(userText);
 if(se.rename){const can=MentionKit.canEdit(p,'name',now(),{userAsked:asked}),chk=MentionKit.checkName(se.rename,{selfId:ai.id,members:allAis(),humanName:HUMAN.name});const old=getAi(ai.id)?.name||ai.name;
  if(!can.ok)selfEditNote(group,`${old} 想改名为「${se.rename}」，没改：${can.reason}（一天一次，平要求时不限）。`);
  else if(!chk.ok)selfEditNote(group,`${old} 想改名为「${se.rename}」，没改：${chk.reason}。`);
  else{MentionKit.pushHistory(p,{id:uid(),kind:'name',at:now(),by:'self',from:p.displayName||'',to:chk.name,fromLabel:old});p.displayName=chk.name;for(const g of state.data.groups||[])if(g.kind==='dm'&&g.memberIds?.[0]===ai.id)g.name=getAi(ai.id).name;selfEditNote(group,`${old} 改名为「${chk.name}」${p.remark?'（你给它设过备注名，界面仍优先显示备注名）':''}。职责不变，可在它的个人主页撤销。`);}}
 if(se.avatar){const can=MentionKit.canEdit(p,'avatar',now(),{userAsked:asked});const nm=getAi(ai.id)?.name||ai.name;
  if(!can.ok)selfEditNote(group,`${nm} 想换头像，没换：${can.reason}（一天一次，平要求时不限）。`);
   else{let img='',source='本地生成',why='';
   if(!img)img=MentionKit.localAvatarSvg(se.avatar,ai.id);
   MentionKit.pushHistory(p,{id:uid(),kind:'avatar',at:now(),by:'self',from:{avatarImage:p.avatarImage||'',avatarText:p.avatarText||'',avatarColor:p.avatarColor||''},to:{avatarImage:img},desc:se.avatar,source});p.avatarImage=img;
   selfEditNote(group,`${nm} 换了新头像（${source}${why?'；文生图没用上：'+why:''}；描述：${se.avatar.slice(0,40)}）。职责不变，可在它的个人主页撤销。`);}}
 persist();render();}

function undoSelfEdit(aiId,entryId){const p=getProfile(aiId);const before=getAi(aiId)?.name;const e=MentionKit.undo(p,entryId);if(!e)return;for(const g of state.data.groups||[])if(g.kind==='dm'&&g.memberIds?.[0]===aiId)g.name=getAi(aiId).name;const g=getGroup(state.data.activeGroupId);if(g&&(g.memberIds||[]).includes(aiId))selfEditNote(g,e.kind==='name'?`平撤销了改名：${before} 恢复为「${getAi(aiId).name}」。`:`平撤销了 ${getAi(aiId).name} 的新头像，恢复原头像。`);persist();render();}

function selfEditLogHtml(aiId){const p=getProfile(aiId),log=(p.selfEditLog||[]).slice().reverse().slice(0,10);const clear=p.avatarImage?'<button type="button" class="ghost-btn" data-clear-avatar="1">移除头像图片（恢复头像字）</button>':'';if(!log.length)return `<p class="hint">还没有改名/换头像记录。</p>${clear}`;return log.map(e=>`<div class="edit-log-row"><span>${formatTime(e.at)} · ${e.kind==='name'?`改名：${escapeHtml(e.fromLabel||'')} → ${escapeHtml(e.to)}`:`换头像${e.to?.avatarImage?` <img class="edit-log-img" src="${escapeHtml(e.to.avatarImage)}" alt="">`:''}（${escapeHtml(e.source||'')}：${escapeHtml(String(e.desc||'').slice(0,30))}）`}${e.by==='self'?'':'（平）'}</span>${e.undone?'<em>已撤销</em>':`<button type="button" class="ghost-btn" data-undo-edit="${escapeHtml(e.id)}">撤销</button>`}</div>`).join('')+clear;}

function bindMentionPicker(){const input=$('#inputBox');if(!input||!window.MentionKit)return;let picker=$('#mentionPicker');if(!picker){picker=document.createElement('div');picker.id='mentionPicker';picker.className='mention-picker';picker.hidden=true;$('#composer').appendChild(picker);}let chips=$('#mentionChips');if(!chips){chips=document.createElement('div');chips.id='mentionChips';chips.className='mention-chips';chips.hidden=true;$('#composer').insertBefore(chips,$('#composer .composer-box'));}let list=[],sel=0;
 const members=()=>{const g=getGroup(state.data.activeGroupId);return g&&g.kind!=='dm'?(g.memberIds||[]).map(getAi).filter(Boolean):[];};
 const query=()=>{const m=input.value.slice(0,input.selectionStart).match(/[@＠]([^\s@＠，,。！？!?]{0,10})$/);return m?{q:m[1],start:input.selectionStart-m[0].length}:null;};
 const close=()=>{picker.hidden=true;list=[];};
 const draw=()=>{picker.innerHTML=list.map((ai,i)=>`<button type="button" class="mention-option${i===sel?' on':''}" data-mention-pick="${i}"><span class="member-dot" style="background:${ai.color}">${avatarInner(ai)}</span>${escapeHtml(ai.name)}<small>${escapeHtml(String(ai.duty||'').slice(0,16))}</small></button>`).join('');};
 const refreshChips=()=>{const found=MentionKit.findMentions(input.value,members());chips.hidden=!found.length;chips.innerHTML=found.length?'将点名：'+found.map(f=>`<span class="mention-chip">@${escapeHtml(f.name)}<button type="button" data-unmention="${escapeHtml(f.name)}" title="去掉">×</button></span>`).join('')+'<small>被@的人一定会回答</small>':'';};
 const open=()=>{const q=query();const ms=members();if(!q||!ms.length)return close();list=ms.filter(a=>!q.q||a.name.includes(q.q)||(a.aliases||[]).some(x=>x.includes(q.q)));if(!list.length)return close();sel=Math.min(sel,list.length-1);draw();picker.hidden=false;};
 const pick=i=>{const ai=list[i],q=query();if(!ai||!q)return close();input.setRangeText('@'+ai.name+' ',q.start,input.selectionStart,'end');close();input.dispatchEvent(new Event('input'));input.focus();};
 input.addEventListener('input',()=>{sel=0;open();refreshChips();});input.addEventListener('click',open);input.addEventListener('blur',()=>setTimeout(close,150));
 input.addEventListener('keydown',e=>{if(picker.hidden||!list.length||e.isComposing)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopImmediatePropagation();sel=(sel+(e.key==='ArrowDown'?1:list.length-1))%list.length;draw();}else if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();e.stopImmediatePropagation();pick(sel);}else if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();}},true);
 picker.addEventListener('mousedown',e=>{const b=e.target.closest('[data-mention-pick]');if(b){e.preventDefault();pick(Number(b.dataset.mentionPick));}});
 chips.addEventListener('click',e=>{const b=e.target.closest('[data-unmention]');if(!b)return;const n=b.dataset.unmention;input.value=input.value.split('@'+n+' ').join('').split('@'+n).join('').split('＠'+n).join('');input.dispatchEvent(new Event('input'));input.focus();});
 window.refreshMentionChips=refreshChips;}

function briefImageHtml(f){const id=escapeHtml(f.id||'');return `<div class="brief-card"><img class="brief-img" src="${escapeHtml(f.url||f.thumbnail||'')}" alt="图片" data-brief-open="${id}" title="点击查看大图"/><div class="brief-actions"><button type="button" class="ghost-btn" data-brief-open="${id}">查看大图</button><button type="button" class="ghost-btn" data-brief-save="${id}">保存图片</button></div></div>`;}

function discussionProgressHtml(m) {
  if (!m.discussRound || !m.stance || m.streaming || (m.content || '').includes('【详情】')) return '';
  const p = m.stance;
  return `<details class="discussion-progress"><summary>本轮新增 / 还缺 / 未验证</summary><div>新增：${escapeHtml(p.added === undefined ? '未说明' : p.added || '无')}</div><div>还缺：${escapeHtml(p.missing === undefined ? '未说明' : p.missing || '无')}</div><div>未验证：${escapeHtml(p.unverified === undefined ? '本轮主张未核实' : p.unverified || '无')}</div></details>`;
}

function currentInputText(){const input=$('#inputBox');return input?input.value:'';}

function applyInputText(text){const input=$('#inputBox');if(!input)return;input.value=text||'';try{input.dispatchEvent(new Event('input'));}catch(_){}}

function hideNewMsgHint(){const h=$('#newMsgHint');if(h)h.hidden=true;}

function showNewMsgHint(){const h=$('#newMsgHint');if(h)h.hidden=false;}

function turnsMap(){if(!state.turns)state.turns={};return state.turns;}

function refreshGlobalSending(){
  const any=window.ComposerKit?ComposerKit.recomputeSending(state.turns):Object.values(turnsMap()).some(t=>t&&t.sending);
  state.sending=!!any||Object.values(turnsMap()).some(t=>t&&t.sending);
}

function abortGroupTurn(group,reason){
  if(!group)return false;
  const t=turnsMap()[group.id]||(state.activeTurn&&state.activeTurn.groupId===group.id?state.activeTurn:null);
  const d=state.discussing&&state.discussing.groupId===group.id?state.discussing:null;
  let hit=false;
  if(t&&t.ctl&&!t.ctl.aborted){t.ctl.abort();hit=true;}
  if(d&&d.ctl&&!d.ctl.aborted){d.ctl.abort();hit=true;}
  clearTypingEverywhere({groupId:group.id});
  stopRunningBoards(group,reason||'用户停止');
  return hit;
}

function updateStopTurnButton(){
  const btn=$('#btnStopTurn');
  if(!btn)return;
  const id=state.data&&state.data.activeGroupId;
  btn.hidden=!isThisGroupSending(id);
}

function routeForMeter(ai){
  const cfg=state.config||{};
  const row=ai&&cfg.aiModels&&cfg.aiModels[ai.id];
  const provider=(row&&row.provider)||cfg.defaultProvider||'deepseek';
  const model=String((row&&row.model)||(provider==='deepseek'?cfg.model||'deepseek-chat':provider==='openai'?(cfg.openaiModel||''):'')||'').trim();
  return { aiId: ai&&ai.id||'', name: ai&&ai.name||'', provider, model };
}

function refreshContextMeter(){
  const btn=$('#btnContextMeter');
  const pop=$('#contextMeterPop');
  if(!window.ContextMeter||!btn)return;
  const group=typeof getGroup==='function'?getGroup(state.data&&state.data.activeGroupId):null;
  if(!group||group.deletedAt){ContextMeter.hide(btn,pop);return;}
  try{
    const snap=buildContextMeterSnapshot(group);
    if(!snap){ContextMeter.hide(btn,pop);return;}
    ContextMeter.paint(btn,pop,ContextMeter.measure(snap.parts,snap.opts));
    ContextMeter.bind(btn,pop);
  }catch(_){/* 指示器失败不得影响聊天 */}
}

function scheduleContextMeter(){
  clearTimeout(contextMeterTimer);
  contextMeterTimer=setTimeout(refreshContextMeter,180);
}

function setMessagePrivate(group,messageId,on){
  if(!window.PrivacyKit||!PrivacyKit.mark(state.data,group,messageId,on))return;
  if(window.ArchiveKit)ArchiveKit.invalidatePrivateSummaries(state.data);
  group.messages.push({id:uid(),role:'system-note',privacyNote:true,content:!on&&group.messages.find(m=>m.id===messageId)?.privateOnly?'仍关联私密原文，请先取消原消息的私密标记。':PrivacyKit.confirmation(group,on),ts:now()});
  touchGroup(group);persist();render();
}

function toggleMessagePrivate(messageId){const group=getGroup(state.data.activeGroupId);const m=group?.messages.find(m=>m.id===messageId&&m.role==='user');if(m)setMessagePrivate(group,messageId,!m.privateOnly);}

function buildTranscript(group, opts) {
  if (window.ContextMeter && ContextMeter.buildTranscript) {
    return ContextMeter.buildTranscript(group, state.data, {
      ArchiveKit: window.ArchiveKit,
      EvidenceKit: window.EvidenceKit,
      QuoteKit: window.QuoteKit
    }, opts);
  }
  return '';
}

function visionChatFields(group){const e=group&&group.evidence;if(!group)return null;if(e&&e.privateContext&&group.kind!=='dm')return{conversationId:group.id,ids:[],reason:'private'};const ids=[],seen=new Set();const okFile=f=>f&&f.id&&(f.kind==='image'||f.kind==='video');const isPriv=m=>group.kind!=='dm'&&m&&m.privateOnly;const push=id=>{if(id&&!seen.has(id)){seen.add(id);ids.push(id);}};const pushMsg=m=>{if(!m||isPriv(m))return;for(const f of m.attachments||[])if(okFile(f))push(f.id);};const msgs=group.messages||[];const turn=e&&e.turnId?msgs.find(m=>m&&m.id===e.turnId):null;pushMsg(turn);const qid=turn&&turn.quote&&turn.quote.messageId;if(qid)pushMsg(msgs.find(m=>m&&m.id===qid));const EK=(typeof window!=='undefined'&&window.EvidenceKit)||(typeof globalThis!=='undefined'&&globalThis.EvidenceKit);if(EK&&EK.pendingBurstMessages){for(const m of EK.pendingBurstMessages(msgs,turn||{id:e&&e.turnId})){if(EK.burstCarry(msgs,turn||{id:e&&e.turnId},m))pushMsg(m);}}const sources=(e&&e.files&&e.files.sources)||[];for(const s of sources){if(s&&s.must&&s.id&&(s.kind==='image'||s.kind==='video'))push(s.id);}for(const s of sources){if(s&&s.id&&(s.kind==='image'||s.kind==='video'))push(s.id);}return{conversationId:group.id,messageId:e&&e.turnId,ids:ids.slice(0,8)};}

function memoryToolPayload(){const mem=(window.MemoryKit&&MemoryKit.MEMORY_TOOL_DEFS)||[];const load=(window.OnDemandKit&&OnDemandKit.TOOL_DEFS)||[];const tools=mem.concat(load);return tools.length?{tools:tools,memoryTools:mem,loadTools:load,extraTools:load,tool_choice:'auto'}:{};}

function withVision(opts,group){const v=visionChatFields(group);return v?Object.assign({},opts,{vision:v}):opts;}

function auditTurn(group,phase,extra={}){try{window.api.auditTurn?.({phase,conversationId:group.id,turnId:group.evidence?.turnId,...extra})?.catch(()=>{});}catch(_){}}

async function replyAsAi(group,ai,userText,cue){auditTurn(group,'called',{aiId:ai.id,round:cue?.round,status:'called',reason:'reply'});try{const ret=await rawReplyAsAi(group,ai,userText,cue);const status=ret?.skipped?'skipped':ret?.aborted?'aborted':ret?.error?'error':'answered';auditTurn(group,'result',{aiId:ai.id,round:cue?.round,status,reason:status==='skipped'?'no-new-content':status==='error'?'model-error':status==='aborted'?'interrupted':'reply',diag:ret&&ret.diag});return ret;}catch(err){auditTurn(group,'result',{aiId:ai.id,status:'error',reason:'model-error'});throw err;}}

function liveAbortCtl(group, cue) {
  return (cue && cue.abortCtl) || (state.activeTurn && group && state.activeTurn.groupId === group.id && state.activeTurn.ctl) || null;
}

function isTurnAborted(group, cue) {
  const ctl = liveAbortCtl(group, cue);
  return !!(ctl && ctl.aborted);
}

function clearTypingEverywhere(opts) {
  const tip = document.getElementById('typingHint');
  if (tip && !state.uploadBusy) tip.textContent = '';
  const gid = opts && opts.groupId;
  (state.data.groups || []).forEach((g) => {
    if (gid && g.id !== gid) return;
    if (!Array.isArray(g.messages)) return;
    g.messages = g.messages.filter((m) => !m.streaming);
  });
}
  A.features.rest1 = { shelfNames, getMemories, getTombstones, getProfile, getDiaries, buildSourceRefFromUserMsg, sharedGlobalMemories, lastPreview, persist, loadPersisted, syncAtMeAll, renderAtPill, toggleSpeaker, consumeSpeakerPick, ensureEmptyHint, mentionize, selfEditNote, applySelfEdit, undoSelfEdit, selfEditLogHtml, bindMentionPicker, briefImageHtml, discussionProgressHtml, currentInputText, applyInputText, hideNewMsgHint, showNewMsgHint, turnsMap, refreshGlobalSending, abortGroupTurn, updateStopTurnButton, routeForMeter, refreshContextMeter, scheduleContextMeter, setMessagePrivate, toggleMessagePrivate, buildTranscript, visionChatFields, memoryToolPayload, withVision, auditTurn, replyAsAi, liveAbortCtl, isTurnAborted, clearTypingEverywhere };
  Object.assign(window, { shelfNames, getMemories, getTombstones, getProfile, getDiaries, buildSourceRefFromUserMsg, sharedGlobalMemories, lastPreview, persist, loadPersisted, syncAtMeAll, renderAtPill, toggleSpeaker, consumeSpeakerPick, ensureEmptyHint, mentionize, selfEditNote, applySelfEdit, undoSelfEdit, selfEditLogHtml, bindMentionPicker, briefImageHtml, discussionProgressHtml, currentInputText, applyInputText, hideNewMsgHint, showNewMsgHint, turnsMap, refreshGlobalSending, abortGroupTurn, updateStopTurnButton, routeForMeter, refreshContextMeter, scheduleContextMeter, setMessagePrivate, toggleMessagePrivate, buildTranscript, visionChatFields, memoryToolPayload, withVision, auditTurn, replyAsAi, liveAbortCtl, isTurnAborted, clearTypingEverywhere });
})();
