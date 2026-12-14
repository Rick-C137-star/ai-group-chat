(function(){
  const A = window.AIGC;
function renderInboxBanner() {
  const box = $('#messageList');
  if (!box) return;
  let banner = $('#memoryInboxBanner');
  const group = getGroup(state.data.activeGroupId);
  if (!group || !window.MemoryKit) {
    if (banner) banner.remove();
    return;
  }
  const memberIds = group.memberIds || [];
  const n = MemoryKit.candidateCount(state.data.memoryCandidates, memberIds);
  if (!n) {
    if (banner) banner.remove();
    state.inboxOpen = false;
    return;
  }
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'memoryInboxBanner';
    banner.className = 'memory-inbox-banner';
    const empty = $('#emptyHint');
    if (empty && empty.parentElement === box) box.insertBefore(banner, empty.nextSibling);
    else box.insertBefore(banner, box.firstChild);
  }
  if (!state.inboxOpen) {
    banner.innerHTML =
      `<button type="button" class="inbox-summary" id="inboxToggle">AI 想记住 ${n} 条</button>`;
    const btn = $('#inboxToggle');
    if (btn) btn.onclick = () => { state.inboxOpen = true; renderInboxBanner(); };
    return;
  }
  const parts = ['<div class="inbox-head"><span>AI 想记住的候选（确认后才进记忆本）</span>',
    '<span class="mb-spacer"></span>',
    '<button type="button" class="mb-act" id="inboxConfirmAll">全部确认</button>',
    '<button type="button" class="mb-act" id="inboxIgnoreAll">全部忽略</button>',
    '<button type="button" class="mb-act" id="inboxCollapse">收起</button></div>',
    '<ul class="inbox-list">'];
  memberIds.forEach((aiId) => {
    const ai = getAi(aiId);
    const cands = getCandidates(aiId);
    cands.forEach((c) => {
      parts.push(
        `<li class="inbox-item" data-ai-id="${escapeHtml(aiId)}" data-cand-id="${escapeHtml(c.id)}">` +
        `<div class="mb-text"><strong>${escapeHtml(ai ? ai.name : aiId)}</strong>：${escapeHtml(c.text)}</div>` +
        `<div class="mb-item-actions">` +
        `<span class="mb-tag src-inferred">我想记住</span>` +
        `<span class="mb-spacer"></span>` +
        `<button type="button" class="mb-act primary" data-inbox="confirm">确认</button>` +
        `<button type="button" class="mb-act" data-inbox="edit">改写</button>` +
        `<button type="button" class="mb-act danger" data-inbox="ignore">忽略</button>` +
        `</div></li>`
      );
    });
  });
  parts.push('</ul>');
  banner.innerHTML = parts.join('');
  const collapse = $('#inboxCollapse');
  if (collapse) collapse.onclick = () => { state.inboxOpen = false; renderInboxBanner(); };
  const allC = $('#inboxConfirmAll');
  if (allC) allC.onclick = () => confirmAllCandidates(memberIds);
  const allI = $('#inboxIgnoreAll');
  if (allI) allI.onclick = () => ignoreAllCandidates(memberIds);
  banner.querySelectorAll('[data-inbox]').forEach((btn) => {
    btn.onclick = () => {
      const li = btn.closest('.inbox-item');
      if (!li) return;
      onInboxAction(li.dataset.aiId, li.dataset.candId, btn.dataset.inbox);
    };
  });
}

async function onInboxAction(aiId, candId, act) {
  const cand = findCandidate(aiId, candId);
  if (!cand) return;
  if (act === 'ignore') {
    removeCandidate(aiId, candId);
  } else if (act === 'confirm') {
    confirmCandidate(aiId, cand);
  } else if (act === 'edit') {
    const next = window.AskUI ? await AskUI.text({ title: '改写这条记忆，再收入', value: cand.text, multiline: true, rows: 3, okText: '改好收入' }) : null;
    if (next == null) return;
    if (!findCandidate(aiId, candId)) return;
    const t = MemoryKit.cleanText(next);
    if (!t) return;
    confirmCandidate(aiId, cand, t);
  }
  persist();
  renderInboxBanner();
  if (memoryBookState.aiId === aiId) renderMemoryBook();
}

function openFindChat() {
  const input = $('#findChatInput');
  const results = $('#findChatResults');
  if (input) input.value = '';
  if (results) results.innerHTML = '';
  $('#findChatDialog').showModal();
  if (input) {
    input.oninput = () => runFindChat();
    input.focus();
  }
}

function runFindChat() {
  const group = getGroup(state.data.activeGroupId);
  const results = $('#findChatResults');
  if (!group || !results) return;
  const q = ($('#findChatInput').value || '').trim().toLowerCase();
  results.innerHTML = '';
  if (!q) return;
  (group.messages || []).forEach((m) => {
    if(m.archiveId)return;
    if (m.role === 'system-note') return;
    const quoted = m.quote && m.quote.text ? `${m.quote.senderName || ''} ${m.quote.text}` : '';
    const content = `${m.content || ''} ${quoted}`.toLowerCase();
    if (!content.includes(q)) return;
    const who = m.role === 'user' ? '我' : m.name || 'AI';
    const li = document.createElement('li');
    const prefix = m.quote && m.quote.text ? `「${m.quote.senderName || ''}：${m.quote.text}」` : '';
    li.textContent = `${who} · ${formatTime(m.ts)}：${prefix}${(m.content || '').slice(0, 80)}`;
    results.appendChild(li);
  });
  if (!results.children.length) {
    const li = document.createElement('li');
    li.textContent = '没有匹配的记录';
    results.appendChild(li);
  }
}
  A.features.inbox = { renderInboxBanner, onInboxAction, openFindChat, runFindChat };
})();
