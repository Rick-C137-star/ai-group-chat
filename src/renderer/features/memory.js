(function(){
  const A = window.AIGC;
function renderMemoryBook() {
  const aiId = memoryBookState.aiId;
  const ai = aiId ? getAi(aiId) : null;
  if (!ai || !window.MemoryKit) return;
  const head = $('#mbHead');
  if (head) {
    head.innerHTML =
      `<span class="gp-avatar" style="background:${ai.color}">${avatarInner(ai)}</span>` +
      `<div class="mb-head-meta"><div class="mb-name">${escapeHtml(ai.name)} 的记忆本</div>` +
      `<div class="mb-sub">新私聊记忆默认可由同一AI跨场景使用（不是全员共用）；标「私密」只在原私聊用。旧私聊记忆保守保密。改说法请用「取代」，旧条会留在已过时里，不会偷偷删掉。</div></div>`;
  }
  const duty = $('#mbDuty');
  if (duty) duty.textContent = ai.duty || '（未填写）';
  const dmBtn = $('#mbOpenDm');
  if (dmBtn) {
    const g = getGroup(state.data.activeGroupId);
    const inThisDm = g && g.kind === 'dm' && (g.memberIds || [])[0] === ai.id;
    dmBtn.hidden = !!inThisDm;
  }
  const tabs = document.querySelectorAll('#mbTabs .mb-tab');
  tabs.forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === memoryBookState.tab);
  });

  const addBox = $('#mbAddText');
  if (addBox && memoryBookState.tab !== 'diary' && memoryBookState.tab !== 'impressions') {
    addBox.maxLength = MemoryKit.TEXT_MAX || 80;
    addBox.placeholder = '手动添加一条，例如：平不吃香菜';
  }
  if (memoryBookState.tab === 'diary' || memoryBookState.tab === 'impressions') {
    const candWrap = $('#mbCandidates');
    if (candWrap) { candWrap.hidden = true; candWrap.innerHTML = ''; }
    renderDiaryImpressionLists(ai);
    return;
  }
  const group = getGroup(state.data.activeGroupId);
  const ctx = { kind: (group && group.kind) || 'group', conversationId: group ? group.id : '', now: now() };
  const all = getMemories(ai.id);
  let list = memoryBookState.tab==='archived'?all.filter(m=>m.archived):MemoryKit.filterMemoriesForBook(all,memoryBookState.tab,ctx).filter(m=>!m.archived);
  const parts = MemoryKit.partitionBookLists(list, now());
  const active = parts.active;
  const ephemeral = parts.ephemeral;
  const superseded = parts.superseded;
  const count = $('#mbCount');
  if (count) {
    count.textContent =
      `共 ${active.length + ephemeral.length} 条` +
      (ephemeral.length ? ` · 本次例外 ${ephemeral.length}` : '') +
      (superseded.length ? ` · 已过时 ${superseded.length}` : '');
  }

  const candBox = getCandidates(ai.id);
  const candWrap = $('#mbCandidates');
  if (candWrap) {
    if (!candBox.length) {
      candWrap.hidden = true;
      candWrap.innerHTML = '';
    } else {
      candWrap.hidden = false;
      candWrap.innerHTML =
        `<div class="mb-section-title">想记住（候选 ${candBox.length}）</div>` +
        `<ul class="mb-list">` +
        candBox
          .map(
            (c) =>
              `<li class="mb-item" data-cand-id="${escapeHtml(c.id)}">` +
              `<div class="mb-text">${escapeHtml(c.text)}</div>` +
              `<div class="mb-item-actions"><span class="mb-tag src-inferred">我想记住</span>` +
              `<span class="mb-spacer"></span>` +
              `<button type="button" class="mb-act primary" data-cand="confirm">确认</button>` +
              `<button type="button" class="mb-act danger" data-cand="ignore">忽略</button></div></li>`
          )
          .join('') +
        `</ul>`;
      candWrap.querySelectorAll('[data-cand]').forEach((btn) => {
        btn.onclick = () => onInboxAction(ai.id, btn.closest('.mb-item').dataset.candId, btn.dataset.cand);
      });
    }
  }

  const ul = $('#mbList');
  if (!ul) return;
  ul.innerHTML = '';
  const renderItem = (m, faded) => {
    const li = document.createElement('li');
    li.className = 'mb-item' + (faded ? ' mb-faded' : '') + (m.conflict ? ' mb-conflict' : '');
    li.dataset.memId = m.id;
    if (memoryBookState.editingId === m.id) {
      const replacing = memoryBookState.replacingId === m.id;
      li.innerHTML =
        (replacing ? '<div class="mb-decision">取代后原说法会留在「已过时」，不会删除。</div>' : '') +
        `<textarea class="mb-edit-text" rows="2" maxlength="${MemoryKit.TEXT_MAX}">${escapeHtml(m.text)}</textarea>` +
        `<div class="mb-item-actions"><select class="mb-edit-source">${sourceOptionsHtml(m.source)}</select>` +
        `<select class="mb-edit-scope">${scopeOptionsHtml(m.scope || 'unscoped')}</select>` +
        `<select class="mb-edit-type">${typeOptionsHtml(m.type || 'fact')}</select>` +
        `<span class="mb-spacer"></span>` +
        `<button type="button" class="mb-act" data-act="cancel">取消</button>` +
        `<button type="button" class="mb-act primary" data-act="save">${replacing ? '确认取代' : '保存'}</button></div>`;
    } else {
      const used = m.hits ? ` · 用过 ${m.hits} 次` : '';
      const scopeLabel = MemoryKit.SCOPE_LABELS[m.scope] || '未归类';
      const typeLabel = MemoryKit.TYPE_LABELS[m.type] || '事实';
      const pinOn = !!m.pinned;
      const unscopedTip = m.needsScopeReview || m.scope === 'unscoped'
        ? `<span class="mb-warn">未归类：仅私聊可用，可改范围</span>`
        : '';
      const decisionLine =
        m.type === 'decision' && m.decision
          ? `<div class="mb-decision">${escapeHtml(MemoryKit.formatDecisionLine(m))}</div>`
          : '';
      const srcLink = m.sourceRef && !m.sourceDeleted
        ? `<button type="button" class="mb-act" data-act="source">原话</button>`
        : '';
      const epi = MemoryKit.isEphemeral(m);
      const epiTag = epi
        ? `<span class="mb-tag mb-ephemeral">本次例外</span>` +
          (m.expiresAt
            ? `<span class="mb-date">到期 ${escapeHtml(MemoryKit.formatExpireLabel(m.expiresAt))}</span>`
            : '')
        : '';
      const textShow = epi ? `（本次例外）${m.text}` : m.text;
      let replaceTrail = '';
      if (m.status === 'superseded' || m.replacedById) {
        const nxt = (list || []).find((x) => x && x.id === m.replacedById);
        const newText = (m.replaceHistory && m.replaceHistory.length && m.replaceHistory[m.replaceHistory.length - 1].toText) || (nxt && nxt.text) || '';
        replaceTrail = '<div class="mb-decision">已被取代（未删除）' + (newText ? ' → 「' + escapeHtml(newText) + '」' : '') + '</div>';
      }
      li.className =
        'mb-item' +
        (faded ? ' mb-faded' : '') +
        (m.conflict ? ' mb-conflict' : '') +
        (epi ? ' mb-ephemeral-item' : '');
      li.innerHTML =
        `<div class="mb-text"><input type="checkbox" class="mb-select" data-id="${escapeHtml(m.id)}"/> ${escapeHtml(textShow)}</div>${decisionLine}${replaceTrail}${unscopedTip}` +
        `<div class="mb-item-actions"><span class="mb-tag src-${escapeHtml(m.source)}">${escapeHtml(MemoryKit.SOURCE_LABELS[m.source] || '我推断的')}</span>` +
        `<span class="mb-tag scope-${escapeHtml(m.scope || 'unscoped')}">${escapeHtml(scopeLabel)}</span>` +
        `<span class="mb-tag type-tag">${escapeHtml(typeLabel)}</span>` +
        epiTag +
        (m.sourceDeleted?`<span class="mb-tag">${escapeHtml(m.sourceDeletedName||'来源会话已删除')}</span>`:'') +
        `<span class="mb-date">${escapeHtml(MemoryKit.formatDate(m.createdAt))}${used}</span>` +
        `<span class="mb-spacer"></span>` +
        (epi ? '' : `<label class="mb-pin"><input type="checkbox" data-act="pin"${pinOn ? ' checked' : ''}/> 很重要</label>`) +
        srcLink +
        `<button type="button" class="mb-act" data-act="${m.privateOnly?'share':'private'}">${m.privateOnly?'私密（点此允许带进群）':'标私密'}</button>`+
        `<button type="button" class="mb-act" data-act="${m.archived?'restore':'archive'}">${m.archived?'恢复':'归档'}</button>`+
        (faded ? '' : `<button type="button" class="mb-act" data-act="replace">取代</button>`) +
        (faded ? '' : `<button type="button" class="mb-act" data-act="edit">编辑</button>`) +
        (window.BeliefKit && !faded && !epi ? `<button type="button" class="mb-act" data-act="belief" title="这条其实是一个看法：转到「看法」里，带上「后来改了」的前后说法（记忆本身不动）">${(state.data.beliefs?.cards || []).some((c) => c.fromMemoryId === m.id) ? '看法时间线' : '转成看法'}</button>` : '') +
        (window.ShelfUI && !faded ? `<button type="button" class="mb-act" data-act="shelf">${window.ShelfKit && state.data.shelf && ShelfKit.cardFor(state.data.shelf, 'memory', m.id, memoryBookState.aiId) ? '书架位置' : '放上书架'}</button>` : '') +
        `<button type="button" class="mb-act danger" data-act="delete">删除</button></div>`;
    }
    ul.appendChild(li);
  };

  if (!active.length && !ephemeral.length && !superseded.length) {
    const li = document.createElement('li');
    li.className = 'mb-empty';
    li.textContent = '还没有记忆。在聊天里对 TA 说「记住……」，或在上面手动添加。';
    ul.appendChild(li);
  } else {
    if (ephemeral.length) {
      const head = document.createElement('li');
      head.className = 'mb-section-title';
      head.textContent = `本次例外（${ephemeral.length}）`;
      ul.appendChild(head);
      [...ephemeral]
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .forEach((m) => renderItem(m, false));
    }
    [...active]
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .forEach((m) => renderItem(m, false));
    if (superseded.length) {
      const fold = document.createElement('li');
      fold.className = 'mb-fold';
      fold.innerHTML = `<button type="button" class="mb-act" id="mbToggleSuperseded">${
        memoryBookState.showSuperseded ? '收起已过时' : `已过时 ${superseded.length} 条（点击展开）`
      }</button>`;
      ul.appendChild(fold);
      const btn = fold.querySelector('#mbToggleSuperseded');
      if (btn) {
        btn.onclick = () => {
          memoryBookState.showSuperseded = !memoryBookState.showSuperseded;
          renderMemoryBook();
        };
      }
      if (memoryBookState.showSuperseded) {
        [...superseded]
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .forEach((m) => renderItem(m, true));
      }
    }
  }
}

function bindMemoryBook() {
  const close = $('#mbClose');
  if (close) close.onclick = closeMemoryBook;
  const dlg = $('#memoryDialog');
  if (dlg) dlg.addEventListener('close', () => {
    memoryBookState.aiId = null;
    memoryBookState.editingId = null;
  });
  const ul = $('#mbList');
  if (ul) ul.addEventListener('click', onMemoryListClick);
  const add = $('#mbAddBtn');
  if (add) add.onclick = addMemoryManually;
  const mbBel = $('#mbBeliefs');
  if (mbBel) mbBel.onclick = () => { if (window.BeliefUI) BeliefUI.open({ aiId: memoryBookState.aiId || '' }); };
  const addText = $('#mbAddText');
  if (addText) {
    addText.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addMemoryManually();
      }
    });
  }
  const sel = $('#mbAddSource');
  if (sel && window.MemoryKit) sel.innerHTML = sourceOptionsHtml('user');
  const scopeSel = $('#mbAddScope');
  if (scopeSel && window.MemoryKit) {
    const g = getGroup(state.data.activeGroupId);
    scopeSel.innerHTML = scopeOptionsHtml((g && g.kind === 'dm') ? 'self' : 'group');
  }
  const typeSel = $('#mbAddType');
  if (typeSel && window.MemoryKit) typeSel.innerHTML = typeOptionsHtml('fact');
  const save = $('#mbIntroSave');
  if (save) save.onclick = saveSelfIntro;
  const ask = $('#mbIntroAsk');
  if (ask) ask.onclick = askSelfIntro;
  const dm = $('#mbOpenDm');
  if (dm) {
    dm.onclick = () => {
      const id = memoryBookState.aiId;
      closeMemoryBook();
      if (id) openDmWith(id);
    };
  }
  document.querySelectorAll('#mbTabs .mb-tab').forEach((tab) => {
    tab.onclick = () => {
      memoryBookState.tab = tab.dataset.tab || 'session';
      renderMemoryBook();
    };
  });
}

async function onMemoryListClick(e) {
  if (memoryBookState.tab === 'diary' || memoryBookState.tab === 'impressions') {
    onDiaryImpClick(e);
    return;
  }
  const pin = e.target.closest('input[data-act="pin"]');
  const btn = e.target.closest('.mb-act');
  if (!pin && !btn) return;
  const li = (pin || btn).closest('.mb-item');
  const aiId = memoryBookState.aiId;
  if (!li || !aiId) return;
  const list = getMemories(aiId);
  const m = list.find((x) => x.id === li.dataset.memId);
  if (!m) return;
  if (pin) {
    m.pinned = !!pin.checked;
    persist();
    return;
  }
  const act = btn.dataset.act;
  if (act === 'edit') {
    memoryBookState.editingId = m.id;
    memoryBookState.replacingId = null;
  } else if (act === 'replace') {
    memoryBookState.editingId = m.id;
    memoryBookState.replacingId = m.id;
  } else if (act === 'cancel') {
    memoryBookState.editingId = null;
    memoryBookState.replacingId = null;
  } else if (act === 'save') {
    const text = MemoryKit.cleanText(li.querySelector('.mb-edit-text').value);
    if (!text) return;
    const source = li.querySelector('.mb-edit-source').value;
    const scopeSel = li.querySelector('.mb-edit-scope');
    const typeSel = li.querySelector('.mb-edit-type');
    const scope = scopeSel ? scopeSel.value : m.scope;
    const type = typeSel ? typeSel.value : m.type;
    const wantReplace = memoryBookState.replacingId === m.id || text !== m.text;
    if (wantReplace && MemoryKit.replaceMemory) {
      const r = MemoryKit.replaceMemory(list, m.id, { text, source, scope, type }, now(), { actor: 'user' });
      if (!r.ok) {
        const st = document.querySelector('#mbAddStatus');
        if (st) st.textContent = r.rejected === 'not_active' ? '只能取代仍有效的记忆。' : '取代没有完成。';
        return;
      }
    } else {
      m.source = source;
      if (scopeSel) {
        m.scope = scope;
        if (m.scope !== 'unscoped') delete m.needsScopeReview;
        if (m.scope === 'group' || m.scope === 'private') {
          const g = getGroup(state.data.activeGroupId);
          if (g && !m.conversationId) m.conversationId = g.id;
        }
      }
      if (typeSel) m.type = type;
    }
    memoryBookState.editingId = null;
    memoryBookState.replacingId = null;
    persist();
  } else if (['private','share','archive','restore'].includes(act) && window.ArchiveKit){
    if(act==='share'&&m.privateMessageIds?.length){$('#mbAddStatus').textContent='请先取消原消息的私密标记；这条记忆仍由私密原文产生。';return;}
    ArchiveKit.batchMemories(state.data,aiId,[m.id],act,MemoryKit);persist();
  } else if (act === 'delete') {
    if (!confirm('删除这条记忆？')) return;
    MemoryKit.deleteMemory(list, m.id, getTombstones(aiId), getCandidates(aiId));
    if (window.ShelfKit && state.data.shelf) ShelfKit.dropRef(state.data.shelf, 'memory', m.id, aiId); // 书架上指向它的索引卡一并下架
    if(window.ArchiveKit)ArchiveKit.invalidateDeletedSummaries(state.data);
    persist();
    renderInboxBanner();
  } else if (act === 'belief' && window.BeliefKit && window.BeliefUI) {
    const bs = BeliefKit.ensure(state.data);
    const had = (bs.cards || []).find((c) => c.fromMemoryId === m.id);
    if (had) { BeliefUI.open({ chainId: had.chainId }); return; }
    const topic = window.AskUI ? await AskUI.text({ title: '转成看法', hint: '「' + String(m.text || '') + '」\n记忆本里这条不会动；它「后来改了」之前的说法会一起放进时间线。', placeholder: '这条看法是关于什么的？（话题，例如：门店主打时段）', value: String(m.text || '').slice(0, 20), okText: '转成看法' }) : null;
    if (topic == null) return;
    const r = BeliefKit.fromMemory(bs, list, m.id, { topic, aiId, holder: 'ping' });
    if (!r.ok) { $('#mbAddStatus').textContent = r.error; return; }
    persist();
    BeliefUI.open({ chainId: r.card.chainId });
    return;
  } else if (act === 'shelf' && window.ShelfUI) {
    ShelfUI.place({ kind: 'memory', refId: m.id, aiId, title: m.text, summary: '', privateOnly: !!(m.privateOnly || m.scope === 'private'), conversationId: m.conversationId || '' });
    return;
  } else if (act === 'source') {
    jumpToMemorySource(m);
    return;
  }
  renderMemoryBook();
}

function jumpToMemorySource(m) {
  const ref = m && m.sourceRef;
  if (!ref || !ref.messageId) {
    alert(ref && ref.quote ? `原话：「${ref.quote}」\n（没有消息编号，无法跳转）` : '这条没有原话链接');
    return;
  }
  const cid = ref.conversationId || m.conversationId;
  const group = cid ? getGroup(cid) : null;
  if (!group) {
    alert((ref.quote ? `原话：「${ref.quote}」\n` : '') + '原消息所在会话已不在。');
    return;
  }
  const msg = (group.messages || []).find((x) => x.id === ref.messageId);
  closeMemoryBook();
  switchActiveGroup(group.id,{persist:false,render:false,focus:false});
  state.panelOpen = false;
  if (!msg) {
    state.highlightMsgId = null;
    persist();
    render();
    alert((ref.quote ? `原话：「${ref.quote}」\n` : '') + '原消息已不在。');
    return;
  }
  state.highlightMsgId = msg.id;
  persist();
  render();
  requestAnimationFrame(() => {
    const el = document.querySelector(`.msg-row[data-msg-id="${CSS.escape(msg.id)}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      state.highlightMsgId = null;
      const still = document.querySelector('.msg-row.msg-highlight');
      if (still) still.classList.remove('msg-highlight');
    }, 2600);
  });
}
  A.features.memory = { renderMemoryBook, bindMemoryBook, onMemoryListClick, jumpToMemorySource };
})();
