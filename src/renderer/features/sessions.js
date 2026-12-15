(function(){
  const A = window.AIGC;
function getGroup(id) {
  return state.data.groups.find((g) => g.id === id);
}

function groupActivityTs(group) {
  if (!group) return 0;
  let ts = group.updatedAt || group.createdAt || 0;
  const msgs = group.messages || [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m && m.ts && m.role !== 'system-note') {
      ts = Math.max(ts, m.ts);
      break;
    }
  }
  return ts || 0;
}

function formatSessionTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const nowD = new Date();
  const sameDay =
    d.getFullYear() === nowD.getFullYear() &&
    d.getMonth() === nowD.getMonth() &&
    d.getDate() === nowD.getDate();
  if (sameDay) return formatTime(ts);
  const yesterday = new Date(nowD);
  yesterday.setDate(yesterday.getDate() - 1);
  const isY =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (isY) return '昨天';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  if (d.getFullYear() === nowD.getFullYear()) return `${mm}/${dd}`;
  return `${d.getFullYear()}/${mm}/${dd}`;
}

function touchGroup(group) {
  if (!group) return;
  group.updatedAt = now();
}

function sortedGroups() {
  return [...state.data.groups].sort((a, b) => {
    const tb = groupActivityTs(b);
    const ta = groupActivityTs(a);
    if (tb !== ta) return tb - ta;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

function isThisGroupSending(groupId){
  if(!groupId)return false;
  if(window.ComposerKit&&ComposerKit.isGroupSending(state.turns,groupId))return true;
  if(state.activeTurn&&state.activeTurn.groupId===groupId&&state.sending&&state.activeTurn.ctl&&!state.activeTurn.ctl.aborted)return true;
  if(state.discussing&&state.discussing.groupId===groupId&&state.discussing.ctl&&!state.discussing.ctl.aborted)return true;
  return false;
}
function renderSessions() {
  syncAtMeAll();
  const rawQ = ($('#searchInput')?.value || '').trim();
  const q = rawQ.toLowerCase();
  const hero = $('#sessionHero'), heroTitle = $('#heroTitle'), heroSub = $('#heroSub');
  const list = $('#sessionList');
  if (!list) return;
  list.innerHTML = '';

  const allSorted = sortedGroups();
  const active = getGroup(state.data.activeGroupId) || allSorted[0] || null;
  let heroDismissed = false;
  try { heroDismissed = localStorage.getItem('aigc.hero.dismissed') === '1'; } catch (_) {}
  if (hero) {
    if (active && !heroDismissed) {
      hero.hidden = false;
      if (heroTitle) heroTitle.textContent = active.kind === 'dm' ? (getAi((active.memberIds||[])[0])?.name || active.name) : active.name;
      if (heroSub) {
        const last = (active.messages||[]).slice().reverse().find(m=>m && m.content && m.role !== 'system-note');
        heroSub.textContent = last ? String(last.content).replace(/\s+/g,' ').slice(0,40) : '继续这段对话';
      }
    } else hero.hidden = true;
  }
  const filtered = allSorted.filter((g) => {
    if (!q) return true;
    return (g.name || '').toLowerCase().includes(q);
  });

  if (!filtered.length) {
    const empty = document.createElement('li');
    empty.className = 'session-empty';
    empty.textContent = rawQ ? `没有匹配「${rawQ}」的群聊` : '暂无会话，点右上角＋新建';
    list.appendChild(empty);
    return;
  }

  filtered.forEach((g) => {
    const li = document.createElement('li');
    li.className = 'session-item' + (g.id === state.data.activeGroupId ? ' active' : '');
    li.setAttribute('role', 'button');
    li.dataset.groupId = g.id;
    li.tabIndex=0;li.oncontextmenu=e=>{e.preventDefault();showSessionMenu(g.id,e.clientX,e.clientY);};
    li.onkeydown=e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();const b=li.getBoundingClientRect();showSessionMenu(g.id,b.left+30,b.top+20);}};
    if (g.kind === 'dm') li.classList.add('dm');
    const ai0 = g.kind === 'dm' ? getAi((g.memberIds || [])[0]) : null;
    const avatarText = ai0 ? ai0.short : (g.name || '群').slice(0, 2);
    const avatarHtml = ai0 ? avatarInner(ai0) : escapeHtml(avatarText);
    const avatarColor = ai0 ? ai0.color : (g.color || '#07c160');
    const act = groupActivityTs(g);
    li.innerHTML = `
      <div class="session-avatar" style="background:${avatarColor}">${avatarHtml}</div>
      <div class="session-meta">
        <div class="session-top">
          <div class="session-name">${escapeHtml(g.name)}</div>
          <div class="session-time">${escapeHtml(formatSessionTime(act))}</div>
        </div>
        <div class="session-preview">${window.AtMeKit && AtMeKit.count(g) ? '<span class="at-tag">[有人@我]</span>' : ''}${escapeHtml(lastPreview(g))}</div>
      </div>`;
    li.onclick = () => {
      if (g.id !== state.data.activeGroupId) switchActiveGroup(g.id);
      else { state.panelOpen = false; render(); const input = $('#inputBox'); if (input) input.focus(); }
    };
    list.appendChild(li);
  });
}

function switchActiveGroup(nextId,opts){
  const o=opts||{};
  const Kit=window.ComposerKit;
  const prev=state.data.activeGroupId;
  const box=$('#messageList');
  if(prev&&box){
    state.scrollByGroup=state.scrollByGroup||{};
    state.scrollByGroup[prev]={top:box.scrollTop,pinned:Kit?Kit.isPinnedToBottom(box):false};
  }
  if(Kit)state.draftByGroup=Kit.switchDraft(state.draftByGroup||{},prev,currentInputText(),nextId).store;
  state.data.activeGroupId=nextId;
  if(o.panelOpen!==true)state.panelOpen=false;
  if(o.persist!==false)persist();
  if(o.render!==false)render();
  if(Kit)applyInputText(Kit.loadDraft(state.draftByGroup,nextId));
  syncSendButton();
  updateStopTurnButton();
  if(o.focus!==false){const input=$('#inputBox');if(input)input.focus();}
}

  A.features.sessions = { getGroup, groupActivityTs, formatSessionTime, touchGroup, sortedGroups, isThisGroupSending, renderSessions, switchActiveGroup };
})();
