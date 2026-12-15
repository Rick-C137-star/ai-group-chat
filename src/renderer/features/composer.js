(function(){
  const A = window.AIGC;
function renderQuoteBar() {
  const bar = $('#quoteBar');
  if (!bar) return;
  const group = getGroup(state.data.activeGroupId);
  const quote = group ? state.pendingQuoteByGroup[group.id] : null;
  const nameEl = $('#quoteBarName');
  const textEl = $('#quoteBarText');
  if (!group || !quote) {
    bar.hidden = true;
    if (nameEl) nameEl.textContent = '';
    if (textEl) textEl.textContent = '';
    return;
  }
  bar.hidden = false;
  if (nameEl) nameEl.textContent = quote.senderName || '';
  if (textEl) textEl.textContent = quote.text || '';
}

function startQuote(messageId) {
  const group = getGroup(state.data.activeGroupId);
  if (!group || !window.QuoteKit) return;
  const m = (group.messages || []).find((x) => x.id === messageId);
  if (!m || m.role === 'system-note' || m.streaming) return;
  const quote = QuoteKit.makeQuote(m.id, messageSenderName(m), m.content, group.id);
  if (!quote) return;
  state.pendingQuoteByGroup[group.id] = quote;
  renderQuoteBar();
  const input = $('#inputBox');
  if (input) input.focus();
}

function clearPendingQuote(groupId) {
  if (groupId) delete state.pendingQuoteByGroup[groupId];
  else state.pendingQuoteByGroup = {};
  renderQuoteBar();
}

function takePendingQuote(groupId) {
  const raw = state.pendingQuoteByGroup[groupId];
  if (!raw) return null;
  delete state.pendingQuoteByGroup[groupId];
  return window.QuoteKit ? QuoteKit.normalizeQuote(raw) : null;
}

function renderSpeakerBar() {
  const bar = $('#speakerBar');
  const box = $('#speakerAvatars');
  const label = $('#speakerBarLabel');
  if (!bar || !box) return;
  const group = getGroup(state.data.activeGroupId);
  if (group && window.ButlerKit && typeof ButlerKit.isButlerDm === 'function' && !ButlerKit.shouldShowSpeakerBar(group, getAi)) {
    bar.hidden = true;
    box.innerHTML = '';
    bar.classList.remove('sk-open');
    return;
  }
  const members = group ? (group.memberIds || []).map(getAi).filter(Boolean) : [];
  const hiddenIds = new Set((group && state.speakerHiddenByGroup && state.speakerHiddenByGroup[group.id]) || []);
  const barMembers = members.filter((ai) => !hiddenIds.has(ai.id));
  if (!group || !members.length) {
    bar.hidden = true;
    box.innerHTML = '';
    return;
  }
  bar.hidden = false;
  const picked = new Set(state.speakerPickByGroup[group.id] || []);
  box.innerHTML = '';
  (barMembers.length ? barMembers : members).forEach((ai) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'speaker-avatar' + (picked.has(ai.id) ? ' on' : '');
    btn.dataset.aiId = ai.id;
    btn.title = picked.has(ai.id) ? `取消本轮指定「${ai.name}」` : `本轮只让「${ai.name}」说`;
    btn.innerHTML =
      `<span class="speaker-avatar-face" data-open-ai="${escapeHtml(ai.id)}" style="background:${ai.color}">${avatarInner(ai)}</span>` +
      `<span class="speaker-avatar-name">${escapeHtml(ai.name)}</span>`;
    box.appendChild(btn);
  });
  if(group.kind!=='dm'){const all=document.createElement('button');all.className='speaker-small-action'+(state.voluntaryAll?.[group.id]?' on':'');all.id='speakerAll';all.textContent='全员';all.title='未点名默认全员按需接话；此按钮清除本轮头像指定，纪要官可跳过';all.onclick=()=>{state.voluntaryAll??={};state.voluntaryAll[group.id]=!state.voluntaryAll[group.id];delete state.speakerPickByGroup[group.id];renderSpeakerBar()};box.appendChild(all);const manage=document.createElement('button');manage.className='speaker-small-action';manage.id='speakerManage';manage.textContent='增删';manage.onclick=()=>openPickMembers('speaker');box.appendChild(manage);}
  if (label) label.textContent = picked.size ? '只叫' : '本轮谁说';
}

function pushUserMessage(group, text) {
  const quote = takePendingQuote(group.id);
  const msg = {
    id: uid(),
    role: 'user',
    content: text,
    ts: now()
  };
  if (window.EvidenceKit && EvidenceKit.explicitTopicShift(text)) msg.topicBoundary = true;
  if (quote) msg.quote = quote;
  msg.attachments=pendingFiles(group.id).splice(0);
  msg.directVideoApproval=!!state.pendingDirectVideo?.[group.id];if(state.pendingDirectVideo)delete state.pendingDirectVideo[group.id];
  if(group.kind==='dm'&&msg.attachments.some(f=>['image','video'].includes(f.kind))&&!state.pendingMediaPublic?.[group.id])Object.assign(msg,{privateOnly:true,shareWithGroups:false,privateConversationId:group.id,privateMessageIds:[msg.id]});
  if(state.pendingMediaPublic)delete state.pendingMediaPublic[group.id];
  group.messages.push(msg);
  return msg;
}

function renderPendingFiles(){const box=$('#pendingFiles');if(!box)return;const g=getGroup(state.data.activeGroupId),files=g?pendingFiles(g.id):[];box.innerHTML=files.map((f,i)=>`<span class="pending-file">${f.kind==='image'?`<img src="${escapeHtml(f.thumbnail||f.url)}">`:''}${escapeHtml(f.name)} ${['image','video'].includes(f.kind)?`<button type="button" data-preview-file="${i}">预览</button>`:''}<button type="button" data-remove-file="${i}" title="取消并删除未发资料副本">×</button></span>`).join('')+(g?.kind==='dm'&&files.some(f=>['image','video'].includes(f.kind))?`<label class="pending-privacy"><input type="checkbox" id="pendingMediaPrivate" ${state.pendingMediaPublic?.[g.id]?'':'checked'}>本次图像/视频私密（只在本私聊使用）</label>`:'')+(files.some(f=>f.kind==='video')?`<label class="pending-privacy"><input type="checkbox" id="pendingDirectVideo" ${state.pendingDirectVideo?.[g.id]?'checked':''}>试验整段直传（含声音！≤12MB；失败改关键帧，默认关闭）</label>`:'');box.hidden=!files.length;$('#pendingDirectVideo')?.addEventListener('change',e=>{state.pendingDirectVideo??={};state.pendingDirectVideo[g.id]=e.target.checked});$('#pendingMediaPrivate')?.addEventListener('change',e=>{state.pendingMediaPublic??={};state.pendingMediaPublic[g.id]=!e.target.checked});}

async function sendMessage() {
  if (window.ComputerUI && ComputerUI.isBusy()) ComputerUI.stop('用户插话');
  const group = getGroup(state.data.activeGroupId);
  if (!group) return;

  const input = $('#inputBox');
  if (!input) return;
  const text = (input.value || '').trim() || (pendingFiles(group.id).length?'请读取这些资料，说出目前能确认的内容。':'');
  if (!text || state.uploadBusy) return;
  const interruptedTurn = !!state.sending; // 第3步：插话本身不算「接受了交付」

  if (isThisGroupSending(group.id)) {
    // 只打断当前这个会话；其它会话仍可继续。切会话本身不会走到这里。
    const d = (state.turns && state.turns[group.id]) || state.discussing || state.activeTurn;
    if (!d || d.groupId !== group.id || !d.ctl || d.ctl.aborted) return;
    d.ctl.abort();
    clearTypingEverywhere({ groupId: group.id });
    stopRunningBoards(group, '用户插话');
    renderMessages();
    if (state.data.activeGroupId === group.id) { input.value = ''; if (window.ComposerKit) state.draftByGroup = ComposerKit.saveDraft(state.draftByGroup || {}, group.id, ''); }
    syncSendButton();
    try { await (d.loopPromise || state.loopPromise); } catch (_) {}
    if (state.data.activeGroupId === group.id) input.value = text;
    if (isThisGroupSending(group.id)) return;
  }

  const taskItems=window.TaskCore?(TaskCore.parseAll?TaskCore.parseAll(text):(TaskCore.parse(text)?[TaskCore.parse(text)]:null)):null;
  if(taskItems&&taskItems.length){if(pendingFiles(group.id).length){group.messages.push({id:uid(),role:'system-note',content:'定时任务首版只处理文字；请先发送或取消附件，再单独创建任务。',ts:now()});persist();render();return;}const taskOks=taskItems.filter(p=>p&&!p.error);if(taskOks.length){input.value='';const chosen=consumeSpeakerPick(group.id);if(chosen.length===1)taskOks.forEach(p=>{p.aiId=chosen[0]});if(state.voluntaryAll)delete state.voluntaryAll[group.id];}await TaskUI.propose(group,text,taskItems);syncSendButton();return;}
  if(window.PrivacyKit&&PrivacyKit.command(text)){
    const previous=[...(group.messages||[])].reverse().find(m=>m.role==='user'&&!m.privacyCommand);
    const commandMsg=pushUserMessage(group,text);commandMsg.privacyCommand=true;
    input.value='';
    if(previous)setMessagePrivate(group,previous.id,true);
    else {group.messages.push({id:uid(),role:'system-note',content:'还没有上一条平的消息可标记；可悬停消息点“标私密”。',ts:now()});persist();render();}
    syncSendButton();return;
  }
  if(window.ArchiveKit){
    const command=ArchiveKit.parseCommand(text);
    if(command && command.action==='archive'){ input.value=''; await archiveProjectFromChat(group,command,text); return; }
    if(command && command.action==='restart'){
      const a=ArchiveKit.restartProject(state.data,group,command.name);
      if(a)group.messages.push({id:uid(),role:'system-note',content:`已重启 ${a.name}，会按原文恢复相关历史。入口：${a.restartEntry}`,ts:now()});
    }
  }
  let cfg;
  try {
    cfg = await window.api.getConfig();
  } catch (err) {
    group.messages.push({
      id: uid(),
      role: 'system-note',
      content: '读取配置失败：' + (err?.message || String(err) || '未知错误'),
      ts: now()
    });
    persist();
    render();
    syncSendButton();
    return;
  }
  if(group.deletedAt)return;
  state.config = cfg;
  const butlerInvolved = group.kind !== 'dm' || (window.ButlerKit && ButlerKit.isButlerDm(group, getAi));
  const butlerIssue = (butlerInvolved && window.ButlerKit && ButlerKit.butlerConfigIssue) ? ButlerKit.butlerConfigIssue(cfg) : '';
  if (butlerIssue) {
    const pickedNoButler = consumeSpeakerPick(group.id);
    const userMsgNoButler = pushUserMessage(group, text);
    handleRememberCommand(group, text, pickedNoButler, userMsgNoButler);
    group.messages.push({
      id: uid(),
      role: 'system-note',
      content: (window.AIGC_LANG === 'en' ? 'Send failed: ' : '发送未成功：') + butlerIssue,
      ts: now()
    });
    touchGroup(group);
    input.value = '';
    persist();
    render();
    syncSendButton();
    return;
  }
  const members = (group.memberIds || []).map(getAi).filter(Boolean);
  const anyRoleKey = members.some(a=>cfg.aiModels?.[a.id]?.hasKey||cfg.hasArkKey&&cfg.aiModels?.[a.id]?.provider==='ark');
  if (!cfg.hasKey && !anyRoleKey) {
    const pickedNoKey = consumeSpeakerPick(group.id);
    const userMsgNoKey = pushUserMessage(group, text);
    handleRememberCommand(group, text, pickedNoKey, userMsgNoKey);
    group.messages.push({
      id: uid(),
      role: 'system-note',
      content:
        '发送未成功：还没有可用的 API 密钥。请点左侧「设置」填默认密钥，或在「AI 角色」里给成员填专属 API。',
      ts: now()
    });
    touchGroup(group);
    input.value = '';
    persist();
    render();
    syncSendButton();
    return;
  }

  state.sendingSince = Date.now();
  let loopDone;
  const loopPromise = new Promise((r) => { loopDone = r; });
  state.loopPromise = loopPromise;
  const abortCtl=makeAbortCtl(group.id);
  state.activeTurn={groupId:group.id,ctl:abortCtl,loopPromise:loopPromise,sending:true};
  turnsMap()[group.id]={groupId:group.id,ctl:abortCtl,loopPromise:loopPromise,sending:true};
  refreshGlobalSending();
  state.forceScrollBottom = true;
  if (state.data.activeGroupId === group.id) { input.value = ''; input.style.height = ''; }
  if (window.ComposerKit) state.draftByGroup = ComposerKit.saveDraft(state.draftByGroup || {}, group.id, '');
  syncSendButton();
  updateStopTurnButton();

  let selectedIds = consumeSpeakerPick(group.id);
  const allMembers=!!state.voluntaryAll?.[group.id];if(state.voluntaryAll)delete state.voluntaryAll[group.id];
  const prevTurnId = (group.messages || []).filter((m) => m.role === 'user').slice(-1)[0]?.id;
  const userMsg = pushUserMessage(group, text);
  userMsg.turnId=userMsg.id;
  const quotedSource=(state.data.groups||[]).flatMap(g=>g.messages||[]).find(m=>m.id===userMsg.quote?.messageId);
  if(quotedSource?.privateOnly)Object.assign(userMsg,PrivacyKit.flags(group,quotedSource));
  if(window.ArchiveKit&&ArchiveKit.confidentialLast(state.data,group,text,userMsg))group.messages.push({id:uid(),role:'system-note',privacyNote:true,content:PrivacyKit.confirmation(group,true),ts:now()});
  if(!(userMsg.privateOnly&&group.kind!=='dm'))handleRememberCommand(group, text, selectedIds, userMsg);
  if(!(userMsg.privateOnly&&group.kind!=='dm'))judgeSkillFeedback(group, text, prevTurnId, interruptedTurn);
  applyQuietCommand(group, text, selectedIds);
  touchGroup(group);
  persist();
  try {
    render();
  } catch (err) {
    console.error('渲染失败', err);
  }


  function upsertWorkBoard(g, board) {
    if (!g || !board || !window.LeadTeam) return;
    g.workBoards = LeadTeam.upsertBoard(g.workBoards, board);
    if (board.status === 'done' || board.status === 'stopped') hrScoreBoard(g, board);
    if (window.LeadTeamUI) LeadTeamUI.refresh();
  }

  try {
    if(userMsg.privateOnly&&group.kind!=='dm')return;
    // 平只是喊停/让大家等他补充：只停下等待，不开新任务、不调模型
    if(window.Orchestrate&&Orchestrate.isStopOnly(text)&&group.kind!=='dm'&&!(userMsg.attachments&&userMsg.attachments.length)){stopRunningBoards(group, '用户先停着');group.messages.push({id:uid(),role:'system-note',stopOnlyNote:true,content:'好，大家先停着，等你补充。',ts:now()});auditTurn(group,'stop',{status:'stop-only'});persist();renderMessages();return;}
    if (window.LeadTeam && group.kind !== 'dm' && !(userMsg && userMsg.privateOnly)) {
      const cancelHit = LeadTeam.matchCancelBoard && LeadTeam.matchCancelBoard(group.workBoards, { groupId: group.id, text: text });
      if (cancelHit) {
        LeadTeam.stopBoard(cancelHit, '用户取消');
        upsertWorkBoard(group, cancelHit);
        noteBoardAction(group, cancelHit, 'cancel');
        auditTurn(group, 'stop', { status: 'board-cancel' });
        persist();
        renderMessages();
        return;
      }
      const resumeHit = LeadTeam.matchResumeBoard && LeadTeam.matchResumeBoard(group.workBoards, { groupId: group.id, text: text });
      if (resumeHit) {
        const r = LeadTeam.resumeBoard(resumeHit);
        upsertWorkBoard(group, resumeHit);
        noteBoardAction(group, resumeHit, r && r.ok ? 'resume' : 'resume-denied', r);
        auditTurn(group, r && r.ok ? 'resume' : 'stop', { status: r && r.ok ? 'board-resume' : 'board-resume-denied' });
        persist();
        renderMessages();
        return;
      }
    }
    const members = (group.memberIds || []).map(getAi).filter(Boolean);
    state.maintenance=true;
    try{await prepareSentMedia(group,userMsg,text,abortCtl);if(abortCtl.aborted)return;if(userMsg.topicBoundary){group.messages.push({id:uid(),role:'system-note',topicBoundary:true,content:(window.EvidenceKit&&EvidenceKit.topicBoundaryNote())||'【话题边界】此后以新话题为主。',ts:now()});}await prepareQuestionEvidence(group,userMsg,text,cfg,abortCtl);if (window.ArchiveKit) await maybeCompactContext(group);}finally{state.maintenance=false;state.sendingSince=Date.now();}
    if(group.deletedAt||abortCtl.aborted)return;
    if (window.ButlerKit && ButlerKit.isButlerDm(group, getAi)) {
      await runButlerSession({ group, userMsg, text, abortCtl, cfg });
      return;
    }
    const lookupPolicy=window.EvidenceKit?EvidenceKit.lookupPolicy(group.evidence):{single:false};
    if(lookupPolicy.missing){group.messages.push({id:uid(),role:'system-note',lookupNote:true,content:lookupPolicy.message,ts:now()});auditTurn(group,'stop',{status:'no-evidence',reason:'research-no-match'});persist();renderMessages();return;}
    const hostPath = window.ButlerKit && ButlerKit.chooseMessagePath
      ? ButlerKit.chooseMessagePath(group, getAi)
      : (group.kind !== 'dm' ? 'group-host' : 'dialogue');
    if (hostPath === 'group-host') {
      if (!window.ButlerKit) {
        group.messages.push({ id: uid(), role: 'system-note', content: '管家模块没有载入，本轮无法主持。没有改回程序点名。', ts: now() });
        persist();
        renderMessages();
        return;
      }
      const safetyReminderIssued = await maybeIssueSafetyReminder(group, text, abortCtl);
      if (abortCtl.aborted || group.deletedAt) return;
      const hosted = await runButlerSession({
        group, userMsg, text, abortCtl, cfg,
        groupMode: true,
        selectedIds,
        allMembers,
        members,
        safetyReminderIssued
      });
      if (hosted && hosted.failed && !hosted.aborted) {
        const already = (group.messages || []).some((m) => m.butlerSummary && /没有主持成|没有调用成功|没有给出可用/.test(String(m.content || '')));
        if (!already) {
          group.messages.push({
            id: uid(),
            role: 'system-note',
            content: '这次管家没有主持成。没有改回程序点名或词表派谁。',
            ts: now()
          });
        }
      }
      return;
    }
    if (window.Orchestrate && !window.LEGACY_STUBS) {
      const out = await Orchestrate.runDialogue({
        lookupOnly:!!lookupPolicy.single,
        groupId: group.id,
        userMessageId: userMsg && userMsg.id,
        privateOnly: !!(userMsg && userMsg.privateOnly),
        onBoard(board) { upsertWorkBoard(group, board); persist(); },
        boards: group.workBoards,
        members,
        userText: text,
        history: group.messages,
        speakCursor: group.speakCursor || 0,
        currentExecutorId: group.currentExecutorId || '',
        kind: group.kind || 'group',
        quoteSenderName: (userMsg.quote && userMsg.quote.senderName) || '',
        selectedIds,allMembers,
        maxExtraTurns: Orchestrate.MAX_EXTRA_TURNS,
        quiet: group.kind === 'dm' ? null : group.quiet || null,
        maxRounds: discussMaxRounds(),


        shouldStop: () => abortCtl.aborted || !!group.deletedAt,
        async assessConsensus(positions,round,replies){
          if(!window.ConsensusKit)return null;
          const fallback=members.find(a=>cfg.aiModels?.[a.id]?.provider&&cfg.aiModels[a.id].provider!=='deepseek'&&cfg.aiModels[a.id].hasKey);
          return Promise.race([ConsensusKit.assess(request=>chatWithAbort({...request,messages:withRulesFirst(request.messages,group)},abortCtl,group),{question:text,positions,round,replies,fallbackAiId:fallback?.id,stopped:()=>abortCtl.aborted||!!group.deletedAt}),abortCtl.promise.then(()=>null)]);
        },
        async assessProgress(before, after, round) {
          const response=await Promise.race([
            chatWithAbort({messages:withRulesFirst([
              {role:'system',content:'你是讨论进展核对器，不参与提案。只比对前后两轮主张和新增。只有真正新增证据、改变关键路线、成本/时间/验收门槛或新增会改变决策的约束才算实质进展。把同一意思换说法、为表格加字段、表头排版、备注、反复指定谁记一句话、继续抠文字细节，不算进展。未验证的假设不是新证据，但真正新提出的重要约束可以算。不要为让讨论多聊而假称有进展。只返回JSON：{"substantive":true或false,"reason":"一句可核对原因"}。'},
              {role:'user',content:JSON.stringify({originalQuestion:text.slice(0,1000),round,before,after})}
            ]),temperature:0.1},abortCtl,group),
            abortCtl.promise.then(()=>null),
            new Promise(resolve=>setTimeout(()=>resolve(null),25000))
          ]);
          if (!response || !response.ok || abortCtl.aborted) return null;
          try {
            const raw=String(response.content || '').match(/\{[\s\S]*\}/);
            const parsed=raw && JSON.parse(raw[0]);
            return parsed && typeof parsed.substantive==='boolean' ? parsed : null;
          } catch (_) {return null;}
        },
        async summarize(positions) {
          const claims = Object.values(positions).map(p => `${p.name}：${p.claim}；新增:${p.added || '无'}；还缺:${p.missing || '无'}；未验证:${p.unverified || '无'}`).join('\n');
          const response = await Promise.race([
            chatWithAbort({
              messages: withRulesFirst([
                { role: 'system', content: '你只整理共识，不参与决策。把所有人的最终主张及新增补充合并成一句自然中文，不漏重要限制条件。不要把还缺和未验证写进这句，程序会另行列出；不得称这些已解决。不加新观点，不说已执行，不写标题或称呼。长短按内容需要来写，不再人为卡字数。' },
                { role: 'user', content: '只根据下面所有成员的最终主张合并（不采纳旧方案）：\n' + claims }
              ]), temperature: 0.2
            }, abortCtl, group),
            abortCtl.promise.then(() => null),
            new Promise(resolve => setTimeout(() => resolve(null), 30000))
          ]);
          if (response && response.ok && !abortCtl.aborted) {
            const text = Orchestrate.parseStance(response.content || '').clean.trim();
            if (text && text.length <= 2000 && !text.includes('【')) return text;
          }
          return '';
        },
        onPlan(plan) {
          auditTurn(group,'plan',{candidates:(plan.responders||[]).map(a=>a.id),mode:plan.mode});
          group.speakCursor = plan.nextCursor || 0;
          if ((plan.responders||[]).length===1 && plan.responders[0] && (plan.mode==='executor'||plan.mode==='named'||plan.mode==='avatar'||plan.mode==='bound')) {
            group.currentExecutorId = plan.responders[0].id;
          }
          if (plan.discuss) {
            state.discussing = { groupId: group.id, ctl: abortCtl };
            syncSendButton();
          }
          if (plan.mode === 'silence' && !(plan.responders || []).length) {
            group.messages.push({
              id: uid(),
              role: 'system-note',
              content: '本轮按点名或闭嘴，没有安排 AI 发言。',
              ts: now()
            });
            persist();
            renderMessages();
          }
        },
        async reply(ai, cue) {
          if (cue) cue.abortCtl = abortCtl;
          const ret = await replyAsAi(group, ai, text, cue);
          if(ret?.skipped)return{content:'',skipped:true};
          if (ret && ret.aborted) return { content: '', aborted: true };
          const last = ret && ret.id ? ret : [...group.messages].reverse().find((m) => m.role === 'assistant' && m.aiId === ai.id);
          return {
            content: last && !last.error ? last.content || '' : '',
            messageId: last ? last.id : '',
            error: !!(last && last.error),
            stance: last && last.stance ? last.stance : null,

            attachments: last && (last.attachments || last.files),
            webSources: last && last.webSources
          };
        }
      });
      if (out && out.board) upsertWorkBoard(group, out.board);
      if(out?.discussion)await finishDiscussionWithScribe(group,out.discussion,abortCtl);
    } else {
      // P1：旧编排已删，直接让成员回答（私聊=该成员；群聊=第一个成员），避免静默无回复。
      const pick = group.kind === 'dm'
        ? members[0]
        : ((selectedIds && selectedIds.length ? members.find(a => selectedIds.includes(a.id)) : null) || members[0]);
      if (!pick) {
        group.messages.push({ id: uid(), role: 'system-note', content: '这个会话里没有可回复的成员。', ts: now() });
      } else {
        const ret = await replyAsAi(group, pick, text, { reason: 'reply', abortCtl });
        if (ret && ret.aborted) return;
      }
      persist();
      renderMessages();
    }
  } catch (err) {
    group.messages.push({
      id: uid(),
      role: 'system-note',
      content: '发送失败：' + (err?.message || String(err) || '未知错误'),
      ts: now()
    });
  } finally {
    const mineTurn = state.turns && state.turns[group.id] && state.turns[group.id].ctl === abortCtl;
    if (mineTurn) delete state.turns[group.id];
    if (state.discussing && state.discussing.groupId === group.id && state.discussing.ctl === abortCtl) state.discussing = null;
    refreshGlobalSending();
    if(state.activeTurn?.ctl===abortCtl)state.activeTurn=null;
    state.sendingSince = isThisGroupSending(state.data.activeGroupId) ? state.sendingSince : 0;
    if (abortCtl.aborted && !group.deletedAt) {
      clearTypingEverywhere({ groupId: group.id });
      stopRunningBoards(group, '用户插话');
      if (userMsg) userMsg.replyInterrupted = true;
      const already = (group.messages || []).some((m) => m.discussNote && m.content === '用户插话了，刚才的讨论先停下。' && m.ts >= ((userMsg && userMsg.ts) || 0));
      if (!already) group.messages.push({ id: uid(), role: 'system-note', discussNote: true, content: '用户插话了，刚才的讨论先停下。', ts: now() });
    }
    const newerTurn = !!(state.turns && state.turns[group.id] && state.turns[group.id].ctl && state.turns[group.id].ctl !== abortCtl);
    syncTypingHint();
    try {
      persist();
      if (!newerTurn) {
        syncSendButton();
        render();
        if (state.data.activeGroupId === group.id) input.focus();
        updateStopTurnButton();
      } else {
        updateStopTurnButton();
      }
    } catch (err) {
      console.error('收尾渲染失败', err);
    }
    if (loopDone) loopDone();
  }
}
  A.features.composer = { renderQuoteBar, startQuote, clearPendingQuote, takePendingQuote, renderSpeakerBar, pushUserMessage, renderPendingFiles, sendMessage };
})();
