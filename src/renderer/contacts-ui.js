/* 通讯录：微信桌面端式左列表 + 右详情。只改布局与展示，不向模型注入提示、不发模型请求。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ContactsUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ui = { sel: null, q: '', fold: { groups: false, people: false } };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }

  function visibleGroups(data) {
    return ((data && data.groups) || []).filter((g) => g && g.id && g.kind === 'group' && !g.deletedAt);
  }

  function sharedGroups(data, aiId) {
    if (!aiId) return [];
    return visibleGroups(data).filter((g) => (g.memberIds || []).includes(aiId));
  }

  function matchText(q, parts) {
    const n = norm(q);
    if (!n) return true;
    return parts.some((p) => p && norm(p).indexOf(n) >= 0);
  }

  function matchAi(ai, q, cfg) {
    if (!q) return true;
    const label = (typeof PeopleKit !== 'undefined' && PeopleKit.labelFor) ? PeopleKit.labelFor(ai.id, cfg) : '';
    return matchText(q, [ai.name, ai.originalName, ai.remark, ai.id, ai.short, ai.title, ai.dept, ai.duty, label]);
  }

  function matchGroup(g, q, getAi) {
    if (!q) return true;
    const names = (g.memberIds || []).map((id) => getAi && getAi(id)).filter(Boolean).map((a) => a.name);
    return matchText(q, [g.name, g.id].concat(names));
  }

  function modelInfo(aiId, cfg) {
    if (typeof PeopleKit !== 'undefined' && PeopleKit.labelFor) return PeopleKit.labelFor(aiId, cfg) || '';
    return '';
  }

  function imageModelOf(aiId, cfg) {
    const row = cfg && cfg.aiModels && cfg.aiModels[aiId];
    const m = row && (row.imageModel || '');
    return String(m || '').trim();
  }

  function subtitleOf(ai) {
    const bits = [ai.title, ai.dept].filter(Boolean);
    if (bits.length) return bits.join(' · ');
    if (ai.id) return (window.AIGC_LANG === 'en' ? 'ID ' : '编号 ') + ai.id;
    return '';
  }

  function getUi(state) {
    if (!state.contactsUi) state.contactsUi = { sel: null, q: '', fold: { groups: false, people: false } };
    if (!state.contactsUi.fold) state.contactsUi.fold = { groups: false, people: false };
    return state.contactsUi;
  }

  function avatarHtml(entity, cls) {
    const color = esc(entity.color || '#3a3a3a');
    const inner = (typeof avatarInner === 'function')
      ? avatarInner(entity)
      : esc((entity.short || String(entity.name || '').slice(0, 1) || ''));
    return '<span class="' + cls + '" style="background:' + color + '">' + inner + '</span>';
  }

  function closeMenus() {
    ['contactsManageMenu', 'ctMoreMenu', 'ctShareMenu'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = true;
    });
    const more = document.getElementById('ctMoreBtn');
    if (more) more.setAttribute('aria-expanded', 'false');
  }

  function renderList(state) {
    const box = document.getElementById('contactsList');
    if (!box || !state || !state.data) return;
    const st = getUi(state);
    const q = st.q || '';
    const getAiFn = typeof getAi === 'function' ? getAi : () => null;
    const people = (typeof allAis === 'function' ? allAis() : []).filter((ai) => matchAi(ai, q, state.config));
    const groups = visibleGroups(state.data).filter((g) => matchGroup(g, q, getAiFn));
    const sel = st.sel || null;
    const fold = st.fold;
    const section = (key, title, count, itemsHtml) => {
      const closed = !!fold[key];
      return '<div class="ct-sec" data-sec="' + key + '">'
        + '<button type="button" class="ct-sec-hd" data-ct-fold="' + key + '" aria-expanded="' + (closed ? 'false' : 'true') + '">'
        + '<span class="ct-sec-arrow">' + (closed ? '>' : 'v') + '</span>'
        + '<span class="ct-sec-name">' + esc(title) + '</span>'
        + '<span class="ct-sec-count">' + count + '</span>'
        + '</button>'
        + (closed ? '' : '<div class="ct-sec-body">' + (itemsHtml || '<div class="ct-empty-mini">没有匹配项</div>') + '</div>')
        + '</div>';
    };
    const groupRows = groups.map((g) => {
      const on = sel && sel.kind === 'group' && sel.id === g.id;
      return '<button type="button" class="ct-row' + (on ? ' on' : '') + '" data-ct-kind="group" data-ct-id="' + esc(g.id) + '">'
        + avatarHtml(g, 'ct-av')
        + '<span class="ct-row-name">' + esc(g.name || '未命名群聊') + '</span>'
        + '</button>';
    }).join('');
    const peopleRows = people.map((ai) => {
      const on = sel && sel.kind === 'ai' && sel.id === ai.id;
      return '<button type="button" class="ct-row' + (on ? ' on' : '') + '" data-ct-kind="ai" data-ct-id="' + esc(ai.id) + '">'
        + avatarHtml(ai, 'ct-av')
        + '<span class="ct-row-name">' + esc(ai.name || ai.id) + '</span>'
        + '</button>';
    }).join('');
    box.innerHTML = section('groups', '群聊', groups.length, groupRows)
      + section('people', 'AI 成员 / 联系人', people.length, peopleRows);
  }

  function fieldRow(label, value, extra) {
    if (value == null || value === '') return '';
    return '<div class="ct-field"><div class="ct-k">' + esc(label) + '</div><div class="ct-v">' + value + (extra || '') + '</div></div>';
  }

  function renderEmpty(el) {
    el.innerHTML = '<div class="ct-empty"><p>选择一位联系人或一个群聊</p><span>查看资料、发消息或管理成员</span></div>';
  }

  function renderAiDetail(el, ai, state) {
    const T = (v) => (window.AIGC_I18N && AIGC_I18N.enData) ? AIGC_I18N.enData(v) : v;
    const cfg = state.config || {};
    const data = state.data || {};
    const sub = subtitleOf(ai);
    const model = modelInfo(ai.id, cfg);
    const img = imageModelOf(ai.id, cfg);
    const intro = T(String(ai.duty || '').trim() || String((typeof getProfile === 'function' && getProfile(ai.id).selfIntro) || '').trim());
    const remark = String(ai.remark || '').trim();
    const style = T(String((typeof getProfile === 'function' && getProfile(ai.id).chatStyle) || '').trim());
    const groups = sharedGroups(data, ai.id);
    const shareBtn = groups.length
      ? '<button type="button" class="ct-link" id="ctSharedBtn" data-ct-shared="' + esc(ai.id) + '">' + groups.length + '个</button>'
      : '0个';
    const shareList = groups.length
      ? '<div id="ctShareMenu" class="ct-menu ct-share-menu" hidden>' + groups.map((g) =>
        '<button type="button" class="ct-menu-item" data-ct-kind="group" data-ct-id="' + esc(g.id) + '">' + esc(g.name) + '</button>'
      ).join('') + '</div>'
      : '';
    el.innerHTML = '<div class="ct-card">'
      + '<div class="ct-idrow">'
      + avatarHtml(ai, 'ct-av-lg')
      + '<div class="ct-idmeta"><div class="ct-idname">' + esc(ai.name || ai.id) + '</div>'
      + (sub ? '<div class="ct-idsub">' + esc(sub) + '</div>' : '')
      + '</div>'
      + '<button type="button" class="ct-more" id="ctMoreBtn" aria-haspopup="menu" aria-expanded="false" title="更多" aria-label="更多">…</button>'
      + '<div id="ctMoreMenu" class="ct-menu" hidden role="menu">'
      + '<button type="button" class="ct-menu-item" data-ct-act="edit" role="menuitem">编辑资料</button>'
      + '<button type="button" class="ct-menu-item" data-ct-act="avatar" role="menuitem">更换头像</button>'
      + '<button type="button" class="ct-menu-item" data-ct-act="memory" role="menuitem">记忆本</button>'
      + '<button type="button" class="ct-menu-item danger" data-ct-act="delete" role="menuitem">从通讯录删除</button>'
      + '</div>'
      + '</div>'
      + '<div class="ct-rule"></div>'
      + '<div class="ct-block"><div class="ct-block-title">基本资料</div>'
      + fieldRow('岗位', esc(intro || (ai.title || '') || '未填写'))
      + fieldRow('对话模型', esc(model || '未配置'))
      + (img ? fieldRow('生图模型', esc(img)) : '')
      + (remark ? fieldRow('备注', esc(remark)) : '')
      + (style ? fieldRow('角色补充', esc(style)) : '')
      + fieldRow('编号', esc(ai.id))
      + '</div>'
      + '<div class="ct-rule"></div>'
      + '<div class="ct-block"><div class="ct-block-title">更多信息</div>'
      + '<div class="ct-field"><div class="ct-k">共同群聊</div><div class="ct-v ct-v-rel">' + shareBtn + shareList + '</div></div>'
      + '<div class="ct-field"><div class="ct-k">记忆与技能</div><div class="ct-v"><button type="button" class="ct-link" data-ct-act="memory">记忆本 / 个人主页</button></div></div>'
      + '</div>'
      + '<div class="ct-rule"></div>'
      + '<div class="ct-actions">'
      + '<button type="button" class="ct-act" data-ct-act="dm"><span class="ct-act-ico" aria-hidden="true">💬</span><span>发消息</span></button>'
      + '<button type="button" class="ct-act" data-ct-act="edit"><span class="ct-act-ico" aria-hidden="true">✎</span><span>编辑资料</span></button>'
      + '<button type="button" class="ct-act" data-ct-act="memory"><span class="ct-act-ico" aria-hidden="true">📒</span><span>记忆本</span></button>'
      + '</div>'
      + '</div>';
  }

  function renderGroupDetail(el, group, state) {
    const getAiFn = typeof getAi === 'function' ? getAi : () => null;
    const members = (group.memberIds || []).map((id) => getAiFn(id)).filter(Boolean);
    const n = members.length;
    const faces = members.slice(0, 16).map((ai) => avatarHtml(ai, 'ct-av-sm')).join('')
      + (n > 16 ? '<span class="ct-more-count">+' + (n - 16) + '</span>' : '');
    el.innerHTML = '<div class="ct-card">'
      + '<div class="ct-idrow">'
      + avatarHtml(group, 'ct-av-lg')
      + '<div class="ct-idmeta"><div class="ct-idname">' + esc(group.name || '未命名群聊') + '</div>'
      + '<div class="ct-idsub">' + n + ' 名成员</div></div>'
      + '<button type="button" class="ct-more" id="ctMoreBtn" aria-haspopup="menu" aria-expanded="false" title="更多" aria-label="更多">…</button>'
      + '<div id="ctMoreMenu" class="ct-menu" hidden role="menu">'
      + '<button type="button" class="ct-menu-item" data-ct-act="open-group" role="menuitem">进入群聊</button>'
      + '<button type="button" class="ct-menu-item" data-ct-act="group-info" role="menuitem">群聊信息</button>'
      + '</div>'
      + '</div>'
      + '<div class="ct-rule"></div>'
      + '<div class="ct-block"><div class="ct-block-title">基本资料</div>'
      + fieldRow('群名', esc(group.name || '未命名群聊'))
      + fieldRow('成员', n + ' 人')
      + '</div>'
      + '<div class="ct-rule"></div>'
      + '<div class="ct-block"><div class="ct-block-title">成员</div>'
      + '<div class="ct-faces">' + (faces || '<span class="ct-muted">暂无成员</span>') + '</div>'
      + '</div>'
      + '<div class="ct-rule"></div>'
      + '<div class="ct-actions">'
      + '<button type="button" class="ct-act" data-ct-act="open-group"><span class="ct-act-ico" aria-hidden="true">💬</span><span>发消息</span></button>'
      + '<button type="button" class="ct-act" data-ct-act="group-info"><span class="ct-act-ico" aria-hidden="true">ℹ</span><span>群聊信息</span></button>'
      + '</div>'
      + '</div>';
  }

  function renderDetail(state) {
    const el = document.getElementById('contactsDetail');
    if (!el || !state) return;
    const st = getUi(state);
    const sel = st.sel;
    if (!sel) { renderEmpty(el); return; }
    if (sel.kind === 'ai') {
      const ai = typeof getAi === 'function' ? getAi(sel.id) : null;
      if (!ai) { st.sel = null; renderEmpty(el); return; }
      renderAiDetail(el, ai, state);
      return;
    }
    if (sel.kind === 'group') {
      const g = ((state.data && state.data.groups) || []).find((x) => x && x.id === sel.id && x.kind === 'group' && !x.deletedAt);
      if (!g) { st.sel = null; renderEmpty(el); return; }
      renderGroupDetail(el, g, state);
    }
  }

  function render(state) {
    renderList(state || (typeof window !== 'undefined' ? window.state : null) || {});
    renderDetail(state || (typeof window !== 'undefined' ? window.state : null) || {});
  }

  function select(state, kind, id) {
    const st = getUi(state);
    st.sel = kind && id ? { kind: kind, id: id } : null;
    closeMenus();
    render(state);
  }

  function openGroup(state, id, withPanel) {
    if (typeof switchActiveGroup === 'function') switchActiveGroup(id);
    if (typeof showChats === 'function') showChats();
    if (withPanel && typeof openGroupPanel === 'function') openGroupPanel();
  }

  function doAct(state, act) {
    const st = getUi(state);
    const sel = st.sel;
    if (!sel) return;
    if (act === 'dm' && sel.kind === 'ai' && typeof openDmWith === 'function') return openDmWith(sel.id);
    if (act === 'edit' && sel.kind === 'ai' && typeof openAiHome === 'function') return openAiHome(sel.id);
    if (act === 'avatar' && sel.kind === 'ai' && typeof openAiHome === 'function') return openAiHome(sel.id);
    if (act === 'memory' && sel.kind === 'ai' && typeof openMemoryBook === 'function') return openMemoryBook(sel.id);
    if (act === 'delete' && sel.kind === 'ai' && typeof deleteAi === 'function') return deleteAi(sel.id);
    if (act === 'open-group' && sel.kind === 'group') return openGroup(state, sel.id, false);
    if (act === 'group-info' && sel.kind === 'group') return openGroup(state, sel.id, true);
  }

  function bind() {
    const pane = document.getElementById('contactsPane');
    if (!pane || pane.dataset.ctBound) return;
    pane.dataset.ctBound = '1';
    const search = document.getElementById('contactsSearch');
    if (search) {
      search.addEventListener('input', () => {
        const st = getUi(state);
        st.q = search.value || '';
        render(state);
      });
    }
    const manage = document.getElementById('btnContactsManage');
    const manageMenu = document.getElementById('contactsManageMenu');
    if (manage && manageMenu) {
      manage.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = manageMenu.hidden;
        closeMenus();
        manageMenu.hidden = !next;
      });
    }
    const newGroup = document.getElementById('btnNewGroupFromContacts');
    if (newGroup) newGroup.addEventListener('click', () => {
      closeMenus();
      if (typeof openNewGroupDialog === 'function') openNewGroupDialog();
    });
    pane.addEventListener('click', (e) => {
      const fold = e.target.closest('[data-ct-fold]');
      if (fold) {
        const key = fold.getAttribute('data-ct-fold');
        const st = getUi(state);
        st.fold[key] = !st.fold[key];
        render(state);
        return;
      }
      const shareItem = e.target.closest('#ctShareMenu [data-ct-kind][data-ct-id]');
      if (shareItem) {
        select(state, shareItem.getAttribute('data-ct-kind'), shareItem.getAttribute('data-ct-id'));
        return;
      }
      const row = e.target.closest('[data-ct-kind][data-ct-id]');
      if (row && !e.target.closest('#ctMoreMenu') && !e.target.closest('[data-ct-act]')) {
        select(state, row.getAttribute('data-ct-kind'), row.getAttribute('data-ct-id'));
        return;
      }
      const more = e.target.closest('#ctMoreBtn');
      if (more) {
        e.preventDefault();
        e.stopPropagation();
        const menu = document.getElementById('ctMoreMenu');
        if (menu) {
          const next = menu.hidden;
          closeMenus();
          menu.hidden = !next;
          more.setAttribute('aria-expanded', next ? 'true' : 'false');
        }
        return;
      }
      const share = e.target.closest('#ctSharedBtn');
      if (share) {
        e.preventDefault();
        e.stopPropagation();
        const menu = document.getElementById('ctShareMenu');
        if (menu) { closeMenus(); menu.hidden = false; }
        return;
      }
      const act = e.target.closest('[data-ct-act]');
      if (act) {
        e.preventDefault();
        closeMenus();
        doAct(state, act.getAttribute('data-ct-act'));
      }
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#contactsPane')) closeMenus();
      else if (!e.target.closest('.ct-menu') && !e.target.closest('#btnContactsManage') && !e.target.closest('#ctMoreBtn') && !e.target.closest('#ctSharedBtn')) {
        closeMenus();
      }
    });
  }

  return {
    ui: ui,
    getUi: getUi,
    visibleGroups: visibleGroups,
    sharedGroups: sharedGroups,
    matchAi: matchAi,
    matchGroup: matchGroup,
    matchText: matchText,
    modelInfo: modelInfo,
    imageModelOf: imageModelOf,
    subtitleOf: subtitleOf,
    select: select,
    render: render,
    renderList: renderList,
    renderDetail: renderDetail,
    doAct: doAct,
    bind: bind,
    closeMenus: closeMenus
  };
});
