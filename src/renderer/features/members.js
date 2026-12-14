(function(){
  const A = window.AIGC;
function allAis() {
  const custom = Array.isArray(state.data.customAis) ? state.data.customAis : [];
  const base = window.OrgKit ? OrgKit.mergeMembers(PRESET_AIS, custom) : [...PRESET_AIS, ...custom];
  const retired = new Set((state.data.retiredAiIds || []).filter(Boolean));
  return base.filter((ai) => ai && ai.id && !retired.has(ai.id)).map((ai) => (window.PeopleKit ? PeopleKit.decorate(ai, state.data.aiProfiles?.[ai.id] || {}) : ai));
}

function getAi(id) {
  return allAis().find((a) => a.id === id);
}

function isPresetAi(id) {
  return PRESET_AIS.some((a) => a.id === id);
}

function avatarInner(ai){return ai?.avatarImage?`<img class="av-img" src="${escapeHtml(ai.avatarImage)}" alt="">`:escapeHtml(ai?.short||String(ai?.name||'AI').slice(0,1));}

function showContacts() {
  setNav('contacts');
  renderContacts();
}

function renderContacts() {
  if (window.RepairUI && RepairUI.refreshEngineerSelect) RepairUI.refreshEngineerSelect();
  if (window.ContactsUI && typeof ContactsUI.render === 'function') {
    ContactsUI.render(state);
    return;
  }
  const ul = $('#contactsList');
  if (!ul) return;
  ul.innerHTML = '';
  const list = allAis();
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'session-empty';
    empty.textContent = '还没有 AI。点通讯录管理可新建一个。';
    ul.appendChild(empty);
    return;
  }
  list.forEach((ai) => {
    const li = document.createElement('button');
    li.type = 'button';
    li.className = 'ct-row';
    const sub=PeopleKit.labelFor?PeopleKit.labelFor(ai.id,state.config):PeopleKit.label(state.config.aiModels?.[ai.id],state.config&&state.config.defaultRoute);
    li.innerHTML = `<span class="ct-av" style="background:${ai.color}">${avatarInner(ai)}</span><span class="ct-row-name">${escapeHtml(displayNameOf(ai))}</span>`;
    li.title = sub || '查看资料';
    li.onclick = () => openAiHome(ai.id);
    ul.appendChild(li);
  });
}

function openNewGroupDialog() {
  const box = $('#ngMembers');
  box.innerHTML = '';
  allAis().forEach((ai, idx) => {
    const label = document.createElement('label');
    const tag = isPresetAi(ai.id) ? '预设' : '自定义';
    label.innerHTML = `
      <input type="checkbox" value="${ai.id}" ${idx < 3 ? 'checked' : ''} />
      <span class="member-dot" style="background:${ai.color}">${avatarInner(ai)}</span>
      <span>${escapeHtml(ai.name)}</span>
      <span class="role-tag">${escapeHtml(ai.title ? ai.title + ' · ' + tag : tag)}</span>`;
    box.appendChild(label);
  });
  $('#ngName').value = '';
  $('#newGroupDialog').showModal();
}

function openNewAiDialog() {
  $('#aiName').value = '';
  $('#aiShort').value = '';
  $('#aiSystem').value = '';
  if ($('#aiDuty')) $('#aiDuty').value = '';
  $('#aiApiKey').value = '';
  $('#aiBaseURL').value = '';
  $('#aiModel').value = '';
  if (window.IdentityKit) {
    const next = IdentityKit.nextNumberedName(state.data, PRESET_AIS);
    $('#aiName').value = next;
    $('#aiShort').value = next;
  }
  $('#newAiDialog').showModal();
  const n = $('#aiName');
  if (n) n.focus();
}

async function createAi(ev) {
  ev.preventDefault();
  const Kit = window.IdentityKit;
  let name = ($('#aiName').value || '').trim();
  if (!name && Kit) name = Kit.nextNumberedName(state.data, PRESET_AIS);
  if (!name) return;
  let short = ($('#aiShort').value || '').trim() || name.slice(0, 3);
  short = short.slice(0, 3);
  let system = ($('#aiSystem').value || '').trim();
  if (!system && Kit) system = Kit.NEUTRAL_SYSTEM;
  if (!system) return;
  const duty = (($('#aiDuty') && $('#aiDuty').value) || '').trim();
  // 新增不凭空写入模型或密钥：创建时不把表单里的密钥/地址/型号自动落到成员配置上。
  if (!Array.isArray(state.data.customAis)) state.data.customAis = [];
  const id = Kit ? Kit.newMemberId(state.data, PRESET_AIS, uid) : uid();
  const ai = Kit
    ? Kit.neutralizeCustom({ id: id, createdAt: now(), short: short, duty: duty }, name)
    : { id: id, name: name, short: short, color: '#6b7280', system: system, duty: duty, createdAt: now() };
  ai.short = short;
  if (system) ai.system = system;
  if (duty) ai.duty = duty;
  state.data.customAis.unshift(ai);
  const p = (typeof getProfile === 'function') ? getProfile(id) : ((state.data.aiProfiles || (state.data.aiProfiles = {}))[id] = { selfIntro: '' });
  p.displayName = name;
  p.avatarText = short;
  p.remark = '';
  p.title = p.title || '';
  p.dept = p.dept || '';
  p.duty = duty || p.duty || '';
  persist();
  $('#newAiDialog').close();
  showContacts();
  if (window.ContactsUI) ContactsUI.select(state, 'ai', ai.id);
  openAiHome(ai.id);
}

function deleteAi(aiId) {
  if (!aiId) return;
  const ai = (typeof getAi === 'function' ? getAi(aiId) : null) || { id: aiId, name: aiId };
  const label = (ai && (ai.name || ai.displayName)) || aiId;
  const ok = window.confirm('确认从通讯录删除「' + label + '」吗？\n内部编号会保留且永不复用，历史聊天和记忆仍挂在原编号上，不会串到后来的人。删除后不会自动清掉密钥配置。');
  if (!ok) return;
  if (!window.IdentityKit) return;
  const result = IdentityKit.retireMember(state.data, aiId, PRESET_AIS);
  if (!result.ok) {
    window.alert(result.error || '无法删除');
    return;
  }
  persist();
  try { const dlg = $('#aiHomeDialog'); if (dlg && dlg.open) dlg.close(); } catch (_) {}
  if (typeof showContacts === 'function') showContacts();
  if (typeof render === 'function') render();
}

function createGroup(ev) {
  ev.preventDefault();
  const name = ($('#ngName').value || '').trim();
  if (!name) return;
  const ids = [...$('#ngMembers').querySelectorAll('input:checked')].map((el) => el.value);
  if (ids.length < 2) {
    alert('请至少选择 2 个 AI 成员');
    return;
  }
  const g = {
    id: uid(),
    name,
    color: GROUP_COLORS[state.data.groups.length % GROUP_COLORS.length],
    memberIds: ids,
    kind: 'group',
    createdAt: now(),
    updatedAt: now(),
    messages: [
      {
        id: uid(),
        role: 'system-note',
        content:
          '群已创建。成员：' +
          ids.map((id) => getAi(id)?.name).join('、') +
          '。你可以开始提问。',
        ts: now()
      }
    ]
  };
  state.data.groups.unshift(g);
  switchActiveGroup(g.id,{persist:false});
  persist();
  $('#newGroupDialog').close();
  const search = $('#searchInput');
  if (search) search.value = '';
  showChats();
  render();
}
  A.features.members = { allAis, getAi, isPresetAi, avatarInner, showContacts, renderContacts, openNewGroupDialog, openNewAiDialog, createAi, deleteAi, createGroup };
})();
