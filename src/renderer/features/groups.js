(function(){
  const A = window.AIGC;
function renderGroupPanel() {
  const group = getGroup(state.data.activeGroupId);
  const panel = $('#groupPanel');
  if (!panel) return;
  if (!group || !state.panelOpen) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const title = $('#groupPanelTitle');
  const isDm = group.kind === 'dm';
  if (title) title.textContent = isDm ? '聊天信息' : '群聊信息';
  const nameInput = $('#gpNameInput');
  if (nameInput) {
    nameInput.value = group.name || '';
    nameInput.disabled = false;
  }
  const addBtn = $('#btnAddMember');
  const removeBtn = $('#btnRemoveMember');
  const actions = $('#gpMemberActions');
  if (actions) actions.hidden = isDm;
  if (addBtn) addBtn.hidden = isDm;
  if (removeBtn) removeBtn.hidden = isDm;
  const leaveBtn = $('#btnLeaveGroup');
  if (leaveBtn) leaveBtn.textContent = isDm ? '删除聊天' : '删除并退出';
  const hint = $('#gpHint');
  if (hint) {
    hint.textContent = isDm
      ? '这是与单个 AI 的私聊。点头像打开个人主页，可设备注、模型或进记忆本。'
      : '点成员头像打开个人主页（备注、模型、私聊、记忆本）。添加/移出只改本群成员，不会删除通讯录里的人，也不会把私聊或私密内容塞进这个群。';
  }

  const box = $('#gpMembers');
  if (!box) return;
  box.innerHTML = '';
  // 真人：群聊里显示；私聊只显示 AI 对方
  if (!isDm) {
    const me = document.createElement('button');
    me.type = 'button';
    me.className = 'gp-member';
    me.innerHTML = `<span class="gp-avatar" style="background:${HUMAN.color}">${escapeHtml(HUMAN.short)}</span><span class="gp-member-name">${escapeHtml(HUMAN.name)}</span><span class="gp-member-role">${escapeHtml(HUMAN.title||'')}</span>`;
    me.title = '我（真人）';
    box.appendChild(me);
  }

  (group.memberIds || []).forEach((id) => {
    const ai = getAi(id);
    const btn = document.createElement('button');
    btn.type = 'button';
    if (!ai) {
      const nm = (window.GoneAiNotice && GoneAiNotice.lookupName(id, '', state.data, typeof PRESET_AIS !== 'undefined' ? PRESET_AIS : [])) || '已删除成员';
      btn.className = 'gp-member gp-member-gone';
      btn.title = '该成员已删除，无法查看主页';
      btn.setAttribute('data-open-ai', id);
      btn.setAttribute('data-open-ai-name', nm);
      btn.innerHTML = `<span class="gp-avatar" style="background:#666">${escapeHtml(String(nm).slice(0, 1) || '?')}</span><span class="gp-member-name">${escapeHtml(nm)}</span><span class="gp-member-role">已删除</span>`;
      box.appendChild(btn);
      return;
    }
    btn.className = 'gp-member';
    btn.title = `打开 ${ai.name} 的个人主页`;
    btn.innerHTML = `<span class="gp-avatar" style="background:${ai.color}">${avatarInner(ai)}</span><span class="gp-member-name">${escapeHtml(ai.name)}</span>`;
    btn.onclick = () => openAiHome(ai.id);
    box.appendChild(btn);
  });
}

function openPickMembers(mode) {
  const group = getGroup(state.data.activeGroupId);
  if (!group || group.kind === 'dm') return;
  state.pickMode = mode;
  const title = $('#pickMembersTitle');
  const list = $('#pickMembersList');
  if (!list) return;
  list.innerHTML = '';
  if (mode === 'speaker') {
    if (title) title.textContent = '本轮快捷栏显示哪些成员（不改群成员）';
    const hidden = new Set(state.speakerHiddenByGroup?.[group.id] || []);
    (group.memberIds || []).forEach((id) => {
      const ai = getAi(id);
      if (!ai) return;
      const label = document.createElement('label');
      label.innerHTML = `<input type="checkbox" value="${escapeHtml(ai.id)}" ${hidden.has(ai.id) ? '' : 'checked'}><span>${escapeHtml(ai.name)}</span>`;
      list.appendChild(label);
    });
  } else if(mode==='manage'){if(title)title.textContent='增减群成员';allAis().forEach(ai=>{const label=document.createElement('label');label.innerHTML=`<input type="checkbox" value="${escapeHtml(ai.id)}" ${(group.memberIds||[]).includes(ai.id)?'checked':''}><span>${escapeHtml(ai.name)}</span>${ai.title?`<small class="role-tag">${escapeHtml(ai.title)}</small>`:''}`;list.appendChild(label)});}
  else if (mode === 'add') {
    if (title) title.textContent = '添加成员';
    const existing = new Set(group.memberIds || []);
    const candidates = allAis().filter((a) => !existing.has(a.id));
    if (!candidates.length) {
      list.innerHTML = '<p class="hint">没有可添加的角色了。可先去通讯录新建。</p>';
    }
    candidates.forEach((ai) => {
      const label = document.createElement('label');
      label.innerHTML = `
        <input type="checkbox" value="${ai.id}" />
        <span class="member-dot" style="background:${ai.color}">${avatarInner(ai)}</span>
        <span>${escapeHtml(ai.name)}</span>`;
      list.appendChild(label);
    });
  } else {
    if (title) title.textContent = '移出成员';
    (group.memberIds || []).forEach((id) => {
      const ai = getAi(id);
      if (!ai) return;
      const label = document.createElement('label');
      label.innerHTML = `
        <input type="checkbox" value="${ai.id}" />
        <span class="member-dot" style="background:${ai.color}">${avatarInner(ai)}</span>
        <span>${escapeHtml(ai.name)}</span>`;
      list.appendChild(label);
    });
  }
  $('#pickMembersDialog').showModal();
}

function applyPickMembers(ev) {
  ev.preventDefault();
  const group = getGroup(state.data.activeGroupId);
  if (!group) return;
  const ids = [...$('#pickMembersList').querySelectorAll('input:checked')].map((el) => el.value);
  if (state.pickMode === 'speaker') {
    state.speakerHiddenByGroup = state.speakerHiddenByGroup || {};
    const hidden = (group.memberIds || []).filter((id) => !ids.includes(id));
    state.speakerHiddenByGroup[group.id] = hidden;
    $('#pickMembersDialog').close();
    renderSpeakerBar();
    return;
  }
  if(state.pickMode==='manage'){const r=window.ComposerKit?ComposerKit.applyGroupMembers(group.memberIds||[],'manage',ids,1):{ok:!!ids.length,memberIds:ids,error:ids.length?'':'群里至少保留1个AI'};if(!r.ok)return alert(r.error||'群里至少保留1个AI');group.memberIds=r.memberIds;if(group.quiet){group.quiet.onlyIds=group.quiet.onlyIds.filter(id=>ids.includes(id));if(!group.quiet.onlyIds.length)group.quiet=null}delete state.speakerPickByGroup[group.id];touchGroup(group);persist();$('#pickMembersDialog').close();render();return;}
  if (!ids.length) {
    $('#pickMembersDialog').close();
    return;
  }
  if (state.pickMode === 'add' || state.pickMode === 'remove') {
    const r = window.ComposerKit ? ComposerKit.applyGroupMembers(group.memberIds || [], state.pickMode, ids, 1) : null;
    if (r && !r.ok) { alert(r.error || '无法修改群成员'); return; }
    if (r) group.memberIds = r.memberIds;
    else if (state.pickMode === 'add') { const set = new Set(group.memberIds || []); ids.forEach((id) => set.add(id)); group.memberIds = [...set]; }
    else {
      if ((group.memberIds || []).length - ids.length < 1) { alert('群里至少保留 1 个 AI 成员'); return; }
      group.memberIds = (group.memberIds || []).filter((id) => !ids.includes(id));
    }
    const names = (state.pickMode === 'add' ? (r && r.added || ids) : (r && r.removed || ids)).map((id) => getAi(id)?.name || id).join('、');
    group.messages.push({ id: uid(), role: 'system-note', content: (state.pickMode === 'add' ? '已添加成员：' : '已移出成员：') + names, ts: now() });
  }
  touchGroup(group);
  persist();
  $('#pickMembersDialog').close();
  state.pickMode = null;
  render();
}

function closeGroupPanel(updateState = true) {
  const panel = $('#groupPanel');
  if (panel) panel.hidden = true;
  if (updateState) state.panelOpen = false;
}

function openGroupPanel() {
  const group = getGroup(state.data.activeGroupId);
  if (!group) return;
  state.panelOpen = true;
  const panel = $('#groupPanel');
  if (panel) panel.hidden = false;
  renderGroupPanel();
}

function toggleGroupPanel() {
  if (state.panelOpen) closeGroupPanel();
  else openGroupPanel();
}

function saveGroupName() {
  const group = getGroup(state.data.activeGroupId);
  if (!group) return;
  const name = ($('#gpNameInput').value || '').trim();
  if (!name) return;
  group.name = name;
  touchGroup(group);
  persist();
  render();
}
  A.features.groups = { renderGroupPanel, openPickMembers, applyPickMembers, closeGroupPanel, openGroupPanel, toggleGroupPanel, saveGroupName };
})();
