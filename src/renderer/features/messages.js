(function(){
  const A = window.AIGC;
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function messageSenderName(m) {
  if (!m) return '未知';
  if (m.role === 'user') return HUMAN.name;
  return m.name || 'AI';
}

function quoteBlockHtml(quote) {
  return window.QuoteKit && QuoteKit.quoteBlockHtml ? QuoteKit.quoteBlockHtml(quote, escapeHtml) : '';
}

function jumpToQuotedMessage(quote) {
  const group = getGroup(state.data.activeGroupId);
  if (!window.QuoteKit) return false;
  const box = $('#messageList');
  const rendered = [];
  if (box && box.querySelectorAll) {
    box.querySelectorAll('.msg-row[data-msg-id]').forEach((el) => {
      if (el.dataset && el.dataset.msgId) rendered.push(el.dataset.msgId);
    });
  }
  const loc = QuoteKit.locateQuoteTarget(quote, group ? group.messages : [], {
    conversationId: group && group.id,
    renderedIds: rendered,
    senderName: messageSenderName
  });
  if (loc.status === 'unloaded' && loc.message && loc.message.id) {
    state.highlightMsgId = loc.message.id;
    renderMessages();
    const row = QuoteKit.findMessageRow($('#messageList'), loc.message.id);
    if (row) {
      if (quoteHighlightClear) quoteHighlightClear();
      QuoteKit.applyQuoteHighlight(row, { root: $('#messageList') });
      quoteHighlightClear = QuoteKit.scheduleHighlightClear(row, {}, () => {
        state.highlightMsgId = null;
        quoteHighlightClear = null;
      });
      return true;
    }
    state.highlightMsgId = null;
    alert(loc.reason || '原消息尚未显示，需要先定位加载。');
    return false;
  }
  if (loc.status !== 'found' || !loc.message) {
    alert((loc && loc.reason) || '找不到原来的消息。');
    return false;
  }
  state.highlightMsgId = loc.message.id;
  let row = QuoteKit.findMessageRow(box, loc.message.id);
  if (!row) {
    renderMessages();
    row = QuoteKit.findMessageRow($('#messageList'), loc.message.id);
  }
  if (!row) {
    state.highlightMsgId = null;
    alert('找不到原来的消息，可能已删除或不可用。');
    return false;
  }
  if (quoteHighlightClear) quoteHighlightClear();
  QuoteKit.applyQuoteHighlight(row, { root: $('#messageList') || box });
  quoteHighlightClear = QuoteKit.scheduleHighlightClear(row, {}, () => {
    state.highlightMsgId = null;
    quoteHighlightClear = null;
  });
  return true;
}

function bubbleContentHtml(m) {
 const raw=m.content||'';const files=(m.briefImage)&&m.attachments?.[0]?briefImageHtml(m.attachments[0]):window.EvidenceKit?EvidenceKit.attachmentsHtml(m.attachments,escapeHtml):'';const drawErrHtml=m.drawError?`<div class="bubble-error">生图没成功：${escapeHtml(m.drawError)}</div>`:'';const editErrHtml=m.editError?`<div class="bubble-error">剪辑没成功：${escapeHtml(m.editError)}</div>`:'';
 if(m.streaming||m.error||m.role!=='assistant'||!window.ReplyFold)return drawErrHtml+editErrHtml+files+`<div class="bubble-text">${m.streaming?escapeHtml(raw):mentionize(escapeHtml(raw))}</div>`;
 const shouldUnfold=!!(m.unfold||m.butlerSummary||m.butlerSpeech||m.butlerAsk||m.butlerLive);const parsed=shouldUnfold&&ReplyFold.unfold?ReplyFold.unfold(raw):ReplyFold.parseReply(raw);const sources=window.EvidenceKit?EvidenceKit.sourcesHtml(m,escapeHtml):'';
 const badge=m.webStatus?`<small class="web-badge">${escapeHtml(m.webStatus)}</small>`:'';
 const main=badge+files+`<div class="bubble-text">${mentionize(window.ArtKit?ArtKit.render(parsed.short||raw):escapeHtml(parsed.short||raw))}</div>`;
 if(!parsed.detail&&!sources&&!m.modelInfo)return main;
 return main+`<div class="bubble-detail" hidden>${m.modelInfo?`<p class="model-label">模型：${escapeHtml(PeopleKit.label(m.modelInfo))}</p>`:''}${mentionize(window.ArtKit?ArtKit.render(parsed.detail||''):escapeHtml(parsed.detail||''))}${sources}</div><button type="button" class="detail-toggle" aria-expanded="false"${parsed.detail?` data-hint="约 ${Math.max(10,Math.round(String(parsed.detail).replace(/\s+/g,'').length/10)*10)} 字"`:''}>展开详情</button>`;
}

function renderMessages() {
  updateRulesBadge();
  setTimeout(renderAtPill, 0);
  const group = getGroup(state.data.activeGroupId);
  const box = $('#messageList');
  const composer = $('#composer');
  const title = $('#chatTitle');
  const sub = $('#chatSub');
  const btnMore = $('#btnMore');
  if (!box || !composer || !title || !sub) return;

  if (!group) {
    title.textContent = '选择一个群聊';
    sub.textContent = '多 AI 协作 · 场景一';
    composer.hidden = true;
    if (btnMore) btnMore.hidden = true;
    closeGroupPanel();
    clearMessageNodes(box);
    const empty = ensureEmptyHint(box);
    empty.hidden = false;
    return;
  }

  const empty = ensureEmptyHint(box);
  empty.hidden = true;
  composer.hidden = false;
  if (btnMore) btnMore.hidden = false;
  title.textContent = group.kind==='dm'?(getAi(group.memberIds?.[0])?.name||group.name):group.name;
  if (group.kind === 'dm') {
    const ai = getAi((group.memberIds || [])[0]);
    sub.textContent = ai ? (ai.title || ai.duty || 'AI 成员') : 'AI 成员';
  } else {
    const names = (group.memberIds || []).map((id) => getAi(id)?.name || id).join('、');
    sub.textContent = `成员 ${(group.memberIds || []).length + 1} 人`;
  }

  const sameGroup = state._renderedGroupId === (group && group.id);
  const Kit = window.ComposerKit;
  const saved = (state.scrollByGroup || {})[group.id];
  const pinNow = state.forceScrollBottom || (sameGroup ? (Kit ? Kit.isPinnedToBottom(box) : true) : (!saved || saved.pinned));
  const prevTop = sameGroup ? box.scrollTop : (saved ? saved.top : 0);
  const detailsMap = (window.ButlerKit && ButlerKit.captureDetailsState) ? ButlerKit.captureDetailsState(box) : null;
  clearMessageNodes(box);
  (group.messages || []).forEach((m) => {
    if(m.archiveId)return;
    if(m.recordingReport){const r=m.recordingReport;const card=document.createElement('div');card.className='recording-report';card.innerHTML=`<strong>${m.privateOnly?'🔒 ':''}${r.daily?'录像日报':'录像分析'}${r.cancelled?'（已停止后续）':''}</strong><div>画面抽样 · 覆盖约${Math.round(r.coverageSeconds/60)}分钟 · ${r.parts.some(p=>p.audioTranscribed)?'含本机机器转写（未人工核实）':'未取得可用音频转写'}</div><p>${escapeHtml(r.summary.length>160?r.summary.slice(0,160)+'…':r.summary)}</p><details class="reply-details"><summary>展开详情：完整日报、分段时间线与依据</summary><div>${escapeHtml(r.summary)}</div>${r.parts.map(p=>`<h4>${escapeHtml(p.time)} · ${Math.round(p.seconds)}秒</h4><div>${escapeHtml(p.text)}</div>`).join('')}</details>`;box.appendChild(card);return;}
      if (m.role === 'system-note') {
      const tip = document.createElement('div');
      tip.className = 'sys-note' + (m.ruleCheck ? ' rule-note' : '') + (m.discussNote ? ' discuss-note' : '');
      if (m.discussCard && Array.isArray(m.discussCard.sides)) {
        tip.className = 'discuss-card';
        tip.innerHTML =
          `<div class="dc-title">还没谈拢，请你拍板</div>` +
          m.discussCard.sides
            .map((x) => `<div class="dc-side"><b>${escapeHtml(x.name)}</b>：${escapeHtml(x.claim || '')}</div>`)
            .join('') +
          ((m.discussCard.unresolved || []).length ? `<details class="dc-hint"><summary>仍未验证/待补（${m.discussCard.unresolved.length}项，点开查看）</summary>${escapeHtml(m.discussCard.unresolved.join('；'))}</details>` : '') +
          `<div class="dc-hint">讨论了 ${m.discussCard.rounds} 轮${m.discussCard.reason === 'noProgress' ? '，本轮没有新增内容' : m.discussCard.reason === 'stalled' ? '，连续两轮没有新进展' : ''}。直接回一句你的决定就行。</div>`;
        box.appendChild(tip);
        return;
      }
      if (window.ComputerUI && typeof ComputerUI.renderConfirmNote === 'function' && m.computerConfirm) {
        ComputerUI.renderConfirmNote(tip, m);
      } else if (window.ComputerUI && typeof ComputerUI.renderRollbackNote === 'function' && m.computerRollbacks) {
        ComputerUI.renderRollbackNote(tip, m);
      } else if (m.discussNote && String(m.content || '').includes('\n仍未验证/待补：')) {
        const parts=m.content.split('\n仍未验证/待补：');
        tip.innerHTML=escapeHtml(parts[0])+`<details><summary>仍未验证/待补（点开查看）</summary>${escapeHtml(parts.slice(1).join('；'))}</details>`;
      } else tip.textContent = m.content;
      box.appendChild(tip);
      return;
    }
    const row = document.createElement('div');
    const isMe = m.role === 'user';
    row.className = 'msg-row ' + (isMe ? 'me' : 'ai');
    if (m.id) row.dataset.msgId = m.id;
    if (state.highlightMsgId && m.id === state.highlightMsgId) row.classList.add('msg-highlight');
    const color = isMe ? HUMAN.color : getAi(m.aiId)?.color || m.color || '#999';
    const short = isMe ? HUMAN.short : getAi(m.aiId)?.short || m.short || 'AI';
    const name = isMe ? HUMAN.name : getAi(m.aiId)?.name || m.name || 'AI';
    const roleTitle = isMe ? '' : (t => t && t !== name ? t : '')(String(getAi(m.aiId)?.title || '').trim()); // 模块39：名字旁的岗位标签，只用成员档案里的头衔
    if (!isMe) row.style.setProperty('--rc', color);
    const canQuote = !m.streaming && String(m.content || '').trim();
    const quoteBtn = canQuote
      ? `<button type="button" class="quote-btn" data-msg-id="${escapeHtml(m.id)}" title="引用这条消息">引用</button>`
      : '';
    const copyBtn = canQuote
      ? `<button type="button" class="copy-btn" data-copy-msg="${escapeHtml(m.id)}" title="复制这条消息">复制</button>`
      : '';
    const privacyButton = isMe ? `<button type="button" class="privacy-btn" data-private-msg="${escapeHtml(m.id)}" aria-label="${m.privateOnly?'取消私密':'标私密'}">${m.privateOnly?'取消私密':'标私密'}</button>` : '';
    row.innerHTML = `
      <div class="msg-avatar" ${!isMe&&m.aiId?`data-open-ai="${escapeHtml(m.aiId)}" data-open-ai-name="${escapeHtml(name)}" role="button" tabindex="0" title="打开个人主页"`:""} style="background:${color}">${!isMe&&getAi(m.aiId)?.avatarImage?avatarInner(getAi(m.aiId)):escapeHtml(short)}</div>
      <div class="msg-body">
        <div class="msg-name"><span class="msg-who"${!isMe&&m.aiId?` data-open-ai="${escapeHtml(m.aiId)}" data-open-ai-name="${escapeHtml(name)}" role="button" tabindex="0" title="打开个人主页"`:''}>${escapeHtml(name)}</span>${isMe&&HUMAN.title?'<span class="msg-sep"> · </span><span class="msg-role">'+escapeHtml(HUMAN.title)+'</span>':''}${!isMe&&roleTitle?'<span class="msg-sep"> · </span><span class="msg-role">'+escapeHtml(roleTitle)+'</span>':''}${!isMe&&m.aiId?'<span class="msg-meta"> · '+escapeHtml(PeopleKit.label(m.modelInfo||state.config.aiModels?.[m.aiId]||{provider:'deepseek',model:state.config.model}))+'</span>':''}<span class="msg-meta"> · ${formatTime(m.ts)}</span>${m.discussRound ? `<span class="msg-meta"> · 第${m.discussRound}轮</span>` : ''}${m.privateOnly?' <span class="private-lock" title="私密：不进入群聊上下文或召回">🔒 私密</span>':''}</div>
        <div class="bubble-line">
          <div class="bubble${m.error ? ' error' : ''}${m.streaming ? ' streaming' : ''}">${quoteBlockHtml(m.quote)}${bubbleContentHtml(m)}${butlerCardHtml(m)}${discussionProgressHtml(m)}${ruleProposalHtml(m)}${dutyProposalHtml(m)}${window.RepairUI?RepairUI.cardHtml(m):''}${window.TaskUI?TaskUI.card(m,group):''}</div>
          ${copyBtn}${quoteBtn}${privacyButton}
        </div>
      </div>`;
    box.appendChild(row);
  });
  if (detailsMap && window.ButlerKit && ButlerKit.restoreDetailsState) ButlerKit.restoreDetailsState(box, detailsMap);
  state.programmaticScroll = true;
  requestAnimationFrame(() => {
    try {
      if (state.highlightMsgId) {
        const el = box.querySelector(`.msg-row[data-msg-id="${CSS.escape(state.highlightMsgId)}"]`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }
      if (pinNow) { box.scrollTop = box.scrollHeight; hideNewMsgHint(); }
      else {
        box.scrollTop = prevTop;
        if (!Kit || !Kit.isPinnedToBottom(box)) showNewMsgHint();
        else hideNewMsgHint();
      }
    } finally {
      state._renderedGroupId = group.id;
      state.forceScrollBottom = false;
      setTimeout(() => { state.programmaticScroll = false; }, 240);
    }
  });
}

function scrollMessagesToBottom() {
  const box = $('#messageList');
  if (!box) return;
  state.programmaticScroll = true;
  requestAnimationFrame(() => {
    box.scrollTop = box.scrollHeight;
    hideNewMsgHint();
    setTimeout(() => { state.programmaticScroll = false; }, 240);
  });
}

function clearMessageNodes(box) {
  [...box.children].forEach((child) => {
    if (child.id !== 'emptyHint' && child.id !== 'memoryInboxBanner') child.remove();
  });
}
  A.features.messages = { escapeHtml, messageSenderName, quoteBlockHtml, jumpToQuotedMessage, bubbleContentHtml, renderMessages, scrollMessagesToBottom, clearMessageNodes };
})();
