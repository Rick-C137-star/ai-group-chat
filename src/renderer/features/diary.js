(function(){
  const A = window.AIGC;
function renderDiaryImpressionLists(ai) {
  const ul = $('#mbList');
  if (!ul) return;
  ul.innerHTML = '';
  const isDiary = memoryBookState.tab === 'diary';
  const list = isDiary ? getDiaries(ai.id) : getImpressions(ai.id);
  const items = (list || []).filter((x) => x && x.status !== 'deleted' && (isDiary ? true : !x.archived || memoryBookState.tab === 'archived' || x.status === 'superseded'));
  const supersededImps = isDiary ? [] : items.filter((x) => x.status === 'superseded');
  const visible = isDiary
    ? items.filter((x) => x.status !== 'deleted')
    : items.filter((x) => x.status !== 'deleted' && x.status !== 'superseded' && !x.archived);
  const count = $('#mbCount');
  if (count) {
    count.textContent = isDiary
      ? '日记 ' + visible.length + ' 条'
      : '长期印象 ' + visible.length + ' 条' + (supersededImps.length ? ' · 已过时 ' + supersededImps.length : '');
  }
  const add = $('#mbAddText');
  if (add) {
    add.maxLength = isDiary ? (MemoryKit.DIARY_MAX || 400) : (MemoryKit.IMPRESSION_MAX || 300);
    add.placeholder = isDiary ? '替 TA 记一笔日记（用平常的话）' : '手动写一条长期印象';
  }
  if (!visible.length && !supersededImps.length) {
    const li = document.createElement('li');
    li.className = 'mb-empty';
    li.textContent = isDiary
      ? '还没有日记。聊得多了，TA 会用自己的话记一笔；你也可以在上面先写一条。'
      : '还没有长期印象。这一页由 AI 自己写，用来给用户贴标签式的长期印象。需要时它会自己查阅；你也可以在上面写一条，或改、删已有的。';
    ul.appendChild(li);
    return;
  }
  visible
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .forEach((m) => {
      const li = document.createElement('li');
      li.className = 'mb-item';
      if (isDiary) li.dataset.diaryId = m.id;
      else li.dataset.impId = m.id;
      if (memoryBookState.editingId === m.id) {
        const max = isDiary ? (MemoryKit.DIARY_MAX || 400) : (MemoryKit.IMPRESSION_MAX || 300);
        li.innerHTML =
          '<textarea class="mb-edit-text" rows="3" maxlength="' + max + '">' + escapeHtml(m.text) + '</textarea>' +
          '<div class="mb-item-actions">' +
          (isDiary ? '' : '<select class="mb-edit-source">' + sourceOptionsHtml(m.source) + '</select>') +
          '<span class="mb-spacer"></span>' +
          '<button type="button" class="mb-act" data-act="cancel">取消</button>' +
          '<button type="button" class="mb-act primary" data-act="save">保存</button></div>';
      } else {
        const src = isDiary
          ? (m.sourceHint ? (MemoryKit.SOURCE_LABELS[m.sourceHint] || '') : '日记')
          : (MemoryKit.sourceLabelsOf ? MemoryKit.sourceLabelsOf(m) : (MemoryKit.SOURCE_LABELS[m.source] || ''));
        const infer = !isDiary && MemoryKit.hasInferred && MemoryKit.hasInferred(m) ? '<span class="mb-tag src-inferred">含推断，不能当事实</span>' : '';
        const merged = m.consolidatedInto ? '<span class="mb-tag">已整理进长期印象</span>' : '';
        const priv = m.privateOnly ? '<span class="mb-tag">私密</span>' : '';
        const pinOn = !isDiary && !!m.pinned;
        li.innerHTML =
          '<div class="mb-text">' + escapeHtml(m.text) + '</div>' +
          '<div class="mb-item-actions"><span class="mb-tag src-' + escapeHtml(m.source || m.sourceHint || 'user') + '">' + escapeHtml(src || (isDiary ? '日记' : '印象')) + '</span>' +
          infer + priv + merged +
          '<span class="mb-date">' + escapeHtml(MemoryKit.formatDate(m.createdAt)) + '</span>' +
          '<span class="mb-spacer"></span>' +
          (isDiary ? '' : '<label class="mb-pin"><input type="checkbox" data-act="pin"' + (pinOn ? ' checked' : '') + '/> 很重要</label>') +
          '<button type="button" class="mb-act" data-act="' + (m.privateOnly ? 'share' : 'private') + '">' + (m.privateOnly ? '取消私密' : '标私密') + '</button>' +
          '<button type="button" class="mb-act" data-act="edit">编辑</button>' +
          '<button type="button" class="mb-act danger" data-act="delete">删除</button></div>';
      }
      ul.appendChild(li);
    });
  if (!isDiary && supersededImps.length) {
    const fold = document.createElement('li');
    fold.className = 'mb-fold';
    fold.innerHTML = '<button type="button" class="mb-act" id="mbToggleImpSuperseded">' +
      (memoryBookState.showSuperseded ? '收起已过时' : ('已过时 ' + supersededImps.length + ' 条（点击展开）')) +
      '</button>';
    ul.appendChild(fold);
    const btn = fold.querySelector('#mbToggleImpSuperseded');
    if (btn) {
      btn.onclick = () => {
        memoryBookState.showSuperseded = !memoryBookState.showSuperseded;
        renderMemoryBook();
      };
    }
    if (memoryBookState.showSuperseded) {
      supersededImps
        .slice()
        .sort((a, b) => (b.replacedAt || b.createdAt || 0) - (a.replacedAt || a.createdAt || 0))
        .forEach((m) => {
          const li = document.createElement('li');
          li.className = 'mb-item is-superseded';
          li.dataset.impId = m.id;
          const src = MemoryKit.sourceLabelsOf ? MemoryKit.sourceLabelsOf(m) : (MemoryKit.SOURCE_LABELS[m.source] || '');
          li.innerHTML =
            '<div class="mb-text">' + escapeHtml(m.text) + '</div>' +
            '<div class="mb-item-actions"><span class="mb-tag">已修正</span>' +
            (src ? '<span class="mb-tag src-' + escapeHtml(m.source || 'user') + '">' + escapeHtml(src) + '</span>' : '') +
            '<span class="mb-date">' + escapeHtml(MemoryKit.formatDate(m.replacedAt || m.createdAt)) + '</span>' +
            '<span class="mb-spacer"></span>' +
            '<button type="button" class="mb-act danger" data-act="delete">删除</button></div>';
          ul.appendChild(li);
        });
    }
  }
}

function onDiaryImpClick(e) {
  const pin = e.target.closest('input[data-act="pin"]');
  const btn = e.target.closest('.mb-act');
  if (!pin && !btn) return true;
  const li = (pin || btn).closest('.mb-item');
  const aiId = memoryBookState.aiId;
  if (!li || !aiId) return true;
  const isDiary = memoryBookState.tab === 'diary';
  const list = isDiary ? getDiaries(aiId) : getImpressions(aiId);
  const id = isDiary ? li.dataset.diaryId : li.dataset.impId;
  const m = list.find((x) => x.id === id);
  if (!m) return true;
  if (pin && !isDiary) {
    MemoryKit.updateImpression(list, m.id, { pinned: !!pin.checked });
    persist();
    return true;
  }
  const act = btn && btn.dataset.act;
  if (act === 'edit') memoryBookState.editingId = m.id;
  else if (act === 'cancel') memoryBookState.editingId = null;
  else if (act === 'save') {
    const text = MemoryKit.cleanLongText
      ? MemoryKit.cleanLongText(li.querySelector('.mb-edit-text').value, isDiary ? MemoryKit.DIARY_MAX : MemoryKit.IMPRESSION_MAX)
      : MemoryKit.cleanText(li.querySelector('.mb-edit-text').value);
    if (!text) return true;
    if (isDiary) MemoryKit.updateDiary(list, m.id, { text });
    else {
      const srcSel = li.querySelector('.mb-edit-source');
      MemoryKit.updateImpression(list, m.id, { text, source: srcSel ? srcSel.value : m.source });
    }
    memoryBookState.editingId = null;
    persist();
  } else if (act === 'private' || act === 'share') {
    const priv = act === 'private';
    if (isDiary) {
      MemoryKit.updateDiary(list, m.id, { privateOnly: priv });
      if (priv) MemoryKit.propagateDiaryPrivacy(list, getImpressions(aiId), m.id);
    } else MemoryKit.updateImpression(list, m.id, { privateOnly: priv });
    persist();
  } else if (act === 'delete') {
    if (!confirm(isDiary ? '删除这条日记？' : '删除这条长期印象？')) return true;
    if (isDiary) MemoryKit.deleteDiary(list, m.id);
    else MemoryKit.deleteImpression(list, m.id);
    persist();
  } else return false;
  renderMemoryBook();
  return true;
}

async function maybeWriteDiary(group, ai) {
  if (!group || group.deletedAt || !ai || !window.MemoryKit || !MemoryKit.shouldWriteDiary) return;
  ensureMemoryData();
  const meta = getMemoryMeta(ai.id);
  meta.diaryCursor = meta.diaryCursor || {};
  const cur = meta.diaryCursor[group.id] || { at: 0, throughTs: 0 };
  const isDm = (group.kind || 'group') === 'dm';
  const msgs = MemoryKit.messagesForDiary(group.messages || [], {
    sinceTs: cur.throughTs || 0,
    excludePrivate: !isDm
  });
  if (!MemoryKit.shouldWriteDiary({ newMessageCount: msgs.length, lastDiaryAt: cur.at, now: now() })) return;
  const anyPrivate = isDm && msgs.some((m) => MemoryKit.isPrivateItem(m));
  let res;
  try {
    res = await Promise.race([
      window.api.chat({
        messages: withRulesFirst(MemoryKit.buildDiaryMessages({ ai, recentMessages: msgs, privateBatch: anyPrivate })),
        temperature: 0.7,
        aiId: ai.id,
        apiKey: ai.apiKey || '',
        baseURL: ai.baseURL || '',
        model: ai.model || ''
      }),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: '超时（30秒）' }), 30000))
    ]);
  } catch (_) {
    return;
  }
  const lastTs = msgs.reduce((n, m) => Math.max(n, m.ts || 0), cur.throughTs || 0);
  meta.diaryCursor[group.id] = { at: now(), throughTs: lastTs };
  if (!res || !res.ok) {
    persist();
    return;
  }
  const parsed = MemoryKit.parseDiary(res.content);
  if (parsed && parsed.text) {
    MemoryKit.addDiary(getDiaries(ai.id), {
      text: parsed.text,
      conversationId: group.id,
      scope: isDm ? 'private' : 'group',
      privateOnly: anyPrivate,
      sourceHint: parsed.sourceHint,
      sources: parsed.sources,
      messageIds: msgs.map((m) => m.id),
      fromTs: msgs.reduce((n, m) => Math.min(n, m.ts || Date.now()), lastTs),
      toTs: lastTs
    }, now());
  }
  persist();
  if (memoryBookState.aiId === ai.id) renderMemoryBook();
}
  A.features.diary = { renderDiaryImpressionLists, onDiaryImpClick, maybeWriteDiary };
})();
