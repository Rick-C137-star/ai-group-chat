/* V1.2 第2步：分类书架界面。平在这里一层层下钻、按标签筛、搜索、看技能卡、确认 AI 建议的技能、删除。
   书架只放索引卡（标题 + 一句摘要），资料全文仍在资料库、记忆原文仍在记忆本。 */
(function () {
  const K = () => window.ShelfKit;
  let deps = {};
  const ui = { catId: '', tag: '', query: '', view: 'browse', editId: '', placeInput: null, unshelved: [], libIds: null };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function st() { return deps.getState ? deps.getState() : window.state; }
  function shelf() { return K().ensure(st().data); }
  function save() { if (deps.persist) deps.persist(); else if (typeof persist === 'function') persist(); }
  function aiOf(id) { const f = deps.getAi || window.getAi; return id && typeof f === 'function' ? f(id) : null; }
  function aiName(id) { const a = aiOf(id); return (a && a.name) || id || ''; }
  function activeGroup() { const f = deps.getGroup || window.getGroup; const s = st(); return typeof f === 'function' && s && s.data ? f(s.data.activeGroupId) : null; }
  function aiList() {
    if (typeof allAis === 'function') {
      try { const live = allAis(); if (Array.isArray(live) && live.length) return live.filter((a) => a && a.id); } catch (_) {}
    }
    const s = st(); const ids = new Set(); const out = [];
    const push = (a) => { if (a && a.id && !ids.has(a.id)) { ids.add(a.id); out.push(a); } };
    ((s.data && s.data.customAis) || []).forEach(push);
    ['analyst', 'executor', 'critic', 'creative', 'scribe', 'artist', 'engineer', 'cfo', 'data_clerk', 'editor'].forEach((id) => push(aiOf(id)));
    ((s.data && s.data.groups) || []).forEach((g) => (g.memberIds || []).forEach((id) => push(aiOf(id))));
    return out;
  }
  function setStatus(t) { const el = $('#shelfStatus'); if (el) el.textContent = t || ''; }

  function ensureDialog() {
    let dlg = $('#shelfDialog');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'shelfDialog';
    dlg.className = 'memory-dialog shelf-dialog';
    dlg.innerHTML =
      '<div class="mb-body">' +
      '<header class="mb-header"><div class="mb-head"><strong>书架</strong> <span class="hint">分类索引：资料库、记忆本、技能卡都能放上来；一条可以挂在多个分类（主位置 + 标签）。</span></div>' +
      '<button type="button" id="shelfClose" class="icon-btn" title="关闭">×</button></header>' +
      '<div class="mb-add"><input id="shelfSearch" type="text" placeholder="搜索：输入一句话，会先判断属于哪一类再往下找" />' +
      '<button type="button" class="primary-btn" id="shelfNewSkill">新建技能卡</button><button type="button" class="ghost-btn" id="shelfBeliefs" title="看法（我相信什么）和时间线">看法</button></div>' +
      '<div id="shelfMain"></div><p id="shelfStatus" class="hint" role="status"></p></div>';
    document.body.appendChild(dlg);
    $('#shelfClose', dlg).onclick = () => dlg.close();
    $('#shelfSearch', dlg).addEventListener('input', (e) => { ui.query = e.target.value.trim(); ui.tag = ''; ui.view = 'browse'; render(); });
    $('#shelfNewSkill', dlg).onclick = () => { ui.view = 'skillForm'; ui.editId = ''; render(); };
    $('#shelfBeliefs', dlg).onclick = () => { if (window.BeliefUI) BeliefUI.open({ aiId: '' }); };
    $('#shelfMain', dlg).addEventListener('click', onClick);
    return dlg;
  }

  function catOptions(selected) {
    const sh = shelf();
    const rows = [];
    const walk = (pid, depth) => K().childrenOf(sh, pid).forEach((c) => {
      rows.push(`<option value="${esc(c.id)}"${c.id === selected ? ' selected' : ''}>${'　'.repeat(depth)}${esc(c.name)}</option>`);
      walk(c.id, depth + 1);
    });
    walk('', 0);
    return '<option value="">（先不分类）</option>' + rows.join('');
  }

  function kindLabel(it) {
    if (it.kind === 'skill') return '技能卡' + (it.ref && it.ref.scope === 'ai' ? '·' + aiName(it.ref.ownerAiId) + '自己的' : '·全公司');
    if (it.kind === 'library') return '资料库';
    if (it.kind === 'memory') return '记忆·' + aiName(it.aiId);
    if (it.kind === 'belief') return '看法';
    return it.kind;
  }

  function memoryIds(aiId) {
    const s = st();
    const list = s && s.data && s.data.memories ? s.data.memories[aiId] : null;
    return Array.isArray(list) ? new Set(list.map((m) => m && m.id)) : null;
  }
  function beliefChains() {
    const s = st();
    return window.BeliefKit && s && s.data && s.data.beliefs ? new Set((s.data.beliefs.cards || []).map((c) => c && c.chainId)) : null;
  }
  function itemRow(it, why) {
    const sh = shelf();
    const gone = it.kind !== 'skill' && K().cardMissing(it, { libIds: ui.libIds, memoryIds, beliefChains: beliefChains() });
    const path = it.categoryId ? K().pathText(sh, it.categoryId) : '未分类';
    const tags = (it.tags || []).map((t) => `<span class="shelf-chip small" data-sh-act="tag" data-tag="${esc(t)}">#${esc(t)}</span>`).join('');
    const life = it.kind === 'skill' && it.ref ? ` · 第${it.ref.version}版 · ${esc(K().LIFECYCLE_LABELS[it.ref.lifecycle] || '')} · 成功${it.ref.successCount || 0}次 · 失败${it.ref.failCount || 0}次${it.ref.needsReview ? ' · 失败偏多，请你看看' : ''}${it.ref.shareRequest && it.ref.shareRequest.status === 'pending' ? ' · 申请交给全公司' : ''}` : '';
    return `<li class="mb-item" data-sh-kind="${esc(it.kind)}" data-sh-id="${esc(it.id)}"><div class="mb-text">${esc(it.title)}</div>` +
      (it.summary ? `<div class="mb-decision">${esc(it.summary)}</div>` : '') +
      `<div class="mb-item-actions"><span class="mb-tag">${esc(kindLabel(it))}</span><span class="mb-date">${esc(path)}${life}${it.privateOnly ? ' · 私密' : ''}</span>${gone ? `<span class="mb-tag shelf-gone">${it.kind === 'memory' ? '原记忆已删除' : it.kind === 'belief' ? '原看法找不到了' : '原资料已删除'}</span>` : ''}${why ? `<span class="mb-date">（${esc(why)}）</span>` : ''}${tags}` +
      `<span class="mb-spacer"></span>` +
      (it.kind === 'skill' ? `<button type="button" class="mb-act" data-sh-act="view">查看</button><button type="button" class="mb-act" data-sh-act="edit">编辑</button>` : (it.kind === 'belief' ? `<button type="button" class="mb-act" data-sh-act="belief">看时间线</button>` : '') + `<button type="button" class="mb-act" data-sh-act="move">改位置/标签</button>`) +
      `<button type="button" class="mb-act danger" data-sh-act="delete">${it.kind === 'skill' ? '删除' : '下架'}</button></div></li>`;
  }
  const listHtml = (title, rows) => rows.length ? `<div class="mb-section-title">${esc(title)}</div><ul class="mb-list">${rows.join('')}</ul>` : '';

  // CAS-23b：技能建议改由管家评估并收纳，书架不再展示建议确认面板。

  function renderShares() {
    const rows = K().pendingShares(shelf());
    if (!rows.length) return '';
    return '<div class="mb-section"><div class="mb-section-title">待你同意：申请交给全公司共用（同意后别的 AI 也能调出）</div><ul class="mb-list">' +
      rows.map((k) => `<li class="mb-item" data-sh-kind="skill" data-sh-id="${esc(k.id)}"><div class="mb-text">${esc(k.title)}</div>` +
        `<div class="mb-decision">${esc(K().LIFECYCLE_LABELS[k.lifecycle] || '')} · 第${k.version}版 · 成功${k.successCount || 0}次 · 失败${k.failCount || 0}次<br>步骤：${esc(k.steps.join('；'))}</div>` +
        `<div class="mb-item-actions"><span class="mb-date">${esc(k.shareRequest.by || aiName(k.ownerAiId))} 申请${k.lifecycle !== 'verified' && k.lifecycle !== 'solid' ? ' · 注意：现在不是已验证状态' : ''}</span><span class="mb-spacer"></span>` +
        '<button type="button" class="mb-act primary" data-sh-act="shareYes">同意</button><button type="button" class="mb-act" data-sh-act="shareNo">不同意</button><button type="button" class="mb-act" data-sh-act="view">查看</button></div></li>').join('') + '</ul></div>';
  }
  function renderReview() {
    const rows = K().needsReviewList(shelf());
    if (!rows.length) return '';
    return '<div class="mb-section"><div class="mb-section-title">失败偏多的技能（程序不会自动废弃，由你决定）</div><ul class="mb-list">' +
      rows.map((k) => `<li class="mb-item" data-sh-kind="skill" data-sh-id="${esc(k.id)}"><div class="mb-text">${esc(k.title)}</div><div class="mb-decision">${esc(k.needsReview.why)}</div>` +
        '<div class="mb-item-actions"><span class="mb-spacer"></span><button type="button" class="mb-act" data-sh-act="edit">改做法</button><button type="button" class="mb-act danger" data-sh-act="retire">废弃</button><button type="button" class="mb-act" data-sh-act="keep">先留着</button><button type="button" class="mb-act" data-sh-act="view">查看</button></div></li>').join('') + '</ul></div>';
  }

  function renderBrowse() {
    const sh = shelf();
    const items = K().itemsOf(sh);
    const nbp = window.BeliefKit && st().data.beliefs ? BeliefKit.pendingProposals(st().data.beliefs).length : 0;
    let html = renderShares() + renderReview() + (nbp ? `<div class="mb-section"><div class="mb-row"><div class="mb-section-title">有 ${nbp} 条看法修正等你确认（AI 提议的，你同意才生效）</div><span class="mb-spacer"></span><button type="button" class="mb-act primary" data-sh-act="openBeliefs">去看看</button></div></div>` : '');
    const tags = K().allTags(sh);
    if (tags.length) {
      html += '<div class="mb-row shelf-tags"><span class="mb-field-label">标签</span>' +
        tags.map((t) => `<span class="shelf-chip${t.tag === ui.tag ? ' on' : ''}" data-sh-act="tag" data-tag="${esc(t.tag)}">#${esc(t.tag)} ${t.count}</span>`).join('') +
        (ui.tag ? '<span class="shelf-chip" data-sh-act="tag" data-tag="">清除标签</span>' : '') + '</div>';
    }
    if (ui.query) {
      const r = K().search(sh, ui.query, { items });
      html += `<div class="hint">判断为：${r.located.length ? esc(r.located.map((c) => c.name).join(' → ')) : '没判断出分类，只按标签和关键词找'}</div>`;
      html += listHtml('找到的', r.results.slice(0, 40).map((x) => itemRow(x.item, x.why.join('、'))));
      if (!r.results.length) html += '<p class="hint">没找到。</p>';
      return html;
    }
    if (ui.tag) {
      html += listHtml('标签 #' + ui.tag, K().byTag(sh, ui.tag, { items }).map((it) => itemRow(it)));
      return html;
    }
    const n = K().listNode(sh, ui.catId, { items });
    html += '<div class="mb-row shelf-crumbs"><span class="shelf-chip" data-sh-act="go" data-cat="">书架</span>' +
      n.path.map((c) => `<span>›</span><span class="shelf-chip" data-sh-act="go" data-cat="${esc(c.id)}">${esc(c.name)}</span>`).join('') + '</div>';
    html += '<div class="mb-row">' + n.children.map((c) => `<span class="shelf-chip cat" data-sh-act="go" data-cat="${esc(c.id)}">${esc(c.name)}</span>`).join('') +
      `<button type="button" class="mb-act" data-sh-act="addcat">+${n.node ? '小类' : '大类'}</button>` +
      (n.node ? '<button type="button" class="mb-act" data-sh-act="editcat">改名/别名</button><button type="button" class="mb-act danger" data-sh-act="delcat">删这一类</button>' : '') + '</div>';
    if (n.node && (n.node.aliases || []).length) html += `<div class="hint">别名（口语叫法，A/B 表示同一个东西）：${esc(n.node.aliases.join('、'))}</div>`;
    html += listHtml(n.node ? '放在这一类' : '还没分类的', n.primary.map((it) => itemRow(it)));
    html += listHtml('下面小类里的', n.below.map((it) => itemRow(it)));
    html += listHtml('用标签挂到这一类的', n.tagged.map((it) => itemRow(it)));
    if (!n.node) {
      const rows = ui.unshelved.map((e) => `<li class="mb-item" data-lib-ref="${esc(e.id)}"><div class="mb-text">${esc(e.title)}</div>` +
        (e.summary ? `<div class="mb-decision">${esc(String(e.summary).slice(0, 120))}</div>` : '') +
        `<div class="mb-item-actions"><span class="mb-tag">资料库</span><span class="mb-spacer"></span><button type="button" class="mb-act" data-sh-act="placeLib">放上书架</button></div></li>`);
      html += listHtml('资料库里还没上架的', rows);
    }
    if (!n.primary.length && !n.below.length && !n.tagged.length && n.node) html += '<p class="hint">这一类还没有东西。</p>';
    return html;
  }

  const FIELD_LABELS = { trigger: '什么时候用', notFor: '不要用在', steps: '步骤', expected: '预期结果', check: '怎么判断成没成' };
  function when(t) { try { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); } catch (_) { return ''; } }
  function stageHint(k) {
    const R = K().RULES;
    if (k.lifecycle === 'trial' || k.lifecycle === 'corrected') return '（这一版成功满 ' + R.verifyMinSuccess + ' 次、失败不超过 ' + R.verifyMaxFail + ' 次 → 已验证）';
    if (k.lifecycle === 'verified') return '（这一版成功满 ' + R.solidMinSuccess + ' 次、失败不超过两成 → 固化）';
    if (k.lifecycle === 'retired') return '（不会再调出给 AI）';
    if (k.lifecycle === 'proposed') return '（待管家评估）';
    return '';
  }
  function renderSkillView(k) {
    const sh = shelf();
    const lines = [
      ['放在', k.categoryId ? K().pathText(sh, k.categoryId) : '未分类'],
      ['标签', (k.tags || []).join('、')],
      ['别名', (k.aliases || []).join('、')],
      ['归属', k.scope === 'ai' ? aiName(k.ownerAiId) + ' 自己的（只在它回答时调出）' : '全公司共用'],
      ['私密', k.privateOnly ? '是（只在对应私聊里用）' : ''],
      ['什么时候用（触发条件）', k.trigger],
      ['什么情况下不要用', k.notFor],
      ['预期结果', k.expected],
      ['怎么判断成没成', k.check],
      ['阶段', (K().LIFECYCLE_LABELS[k.lifecycle] || k.lifecycle) + stageHint(k)],
      ['版本', '第 ' + k.version + ' 版'],
      ['成功 / 失败（全部）', (k.successCount || 0) + ' / ' + (k.failCount || 0) + ' · 被调出 ' + (k.useCount || 0) + ' 次'],
      ['这一版成功 / 失败', (k.verSuccess || 0) + ' / ' + (k.verFail || 0)],
      ['共用申请', k.shareRequest ? ({ pending: '等你同意', approved: '你已同意，现在全公司共用', rejected: '你没同意（第 ' + k.shareRequest.version + ' 版）' }[k.shareRequest.status] || '') + (k.shareRequest.by ? '（' + k.shareRequest.by + ' 申请）' : '') : ''],
      ['原来是谁的', k.originAiId ? aiName(k.originAiId) + ' 自己的，后来交给全公司' : ''],
      ['验证状态', k.verificationStatus || ''],
      ['学习日期', k.learnedDay || ''],
      ['来源', Array.isArray(k.sources) && k.sources.length ? k.sources.map((s) => (s.title ? s.title + ' ' : '') + s.url).join('；') : '']
    ].filter((x) => x[1]);
    const share = k.scope === 'ai' && k.proposalStatus === 'accepted' && !(k.shareRequest && k.shareRequest.status === 'pending') ? K().canShare(k) : null;
    const uses = (k.uses || []).slice(-12).reverse();
    const usesHtml = uses.length ? '<div class="mb-field-label">最近使用（程序按平的下一句判断；你可以手动改）：</div><ul class="shelf-steps">' + uses.map((u) =>
      `<li data-use-id="${esc(u.id)}">${esc(when(u.at))} · ${esc(u.aiName || aiName(u.aiId))} · 第${u.version}版 · <strong>${esc({ pending: '待定', success: '成功', fail: '失败' }[u.outcome] || u.outcome)}</strong>${u.note ? '（' + esc(u.note) + (u.by === '平' ? '，你定的' : '') + '）' : (u.by === '平' ? '（你定的）' : '')} ` +
      '<button type="button" class="mb-act" data-sh-act="useOk">记成功</button><button type="button" class="mb-act" data-sh-act="useFail">记失败</button></li>').join('') + '</ul>' : '<div class="hint">还没有使用记录：被调出并交了回复后会记一次。</div>';
    const stageHtml = (k.stageLog || []).length ? '<div class="mb-field-label">阶段变化：</div><ul class="shelf-steps">' + k.stageLog.slice(-10).map((x) => `<li>${esc(when(x.at))} ${esc(K().LIFECYCLE_LABELS[x.from] || x.from || '')} → ${esc(K().LIFECYCLE_LABELS[x.to] || x.to)}：${esc(x.why)}（${esc(x.by)}）</li>`).join('') + '</ul>' : '';
    return `<div class="mb-section" data-sh-kind="skill" data-sh-id="${esc(k.id)}"><div class="mb-section-title">技能卡：${esc(k.title)}</div>` +
      lines.map((x) => `<div><span class="mb-field-label">${esc(x[0])}：</span>${esc(x[1])}</div>`).join('') +
      `<div><span class="mb-field-label">步骤：</span><ol class="shelf-steps">${k.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>` +
      (k.needsReview ? `<div class="shelf-gone mb-tag">${esc(k.needsReview.why)}</div>` : '') +
      ((k.corrections || []).length ? '<div class="mb-field-label">矫正记录：</div><ul class="shelf-steps">' + k.corrections.map((c) => `<li>${esc(when(c.at))} 第${c.fromVersion}版 → 第${c.toVersion}版，${esc(c.by)}，改了：${esc((c.changed || []).map((x) => FIELD_LABELS[x] || x).join('、'))}${c.note ? '；' + esc(c.note) : ''}</li>`).join('') + '</ul>' : '') +
      stageHtml + usesHtml +
      (share && !share.ok ? `<div class="hint">申请交给全公司：${esc(share.error)}</div>` : '') +
      '<div class="mb-row"><button type="button" class="mb-act" data-sh-act="edit">编辑（改做法会升一版）</button>' +
      ((k.versions || []).length ? '<button type="button" class="mb-act" data-sh-act="revert">退回上一版</button>' : '') +
      (share && share.ok ? '<button type="button" class="mb-act" data-sh-act="shareNow">交给全公司共用</button>' : '') +
      (k.scope === 'ai' && k.proposalStatus === 'accepted' && !k.privateOnly && K().promotePreview ? '<button type="button" class="mb-act" data-sh-act="promoteNow">提升为共用（先预览）</button>' : '') +
      (k.shareRequest && k.shareRequest.status === 'pending' ? '<button type="button" class="mb-act primary" data-sh-act="shareYes">同意交给全公司</button><button type="button" class="mb-act" data-sh-act="shareNo">不同意</button>' : '') +
      (k.needsReview ? '<button type="button" class="mb-act" data-sh-act="keep">先留着</button>' : '') +
      (k.lifecycle === 'retired' ? '<button type="button" class="mb-act" data-sh-act="restore">恢复试用</button>' : (k.proposalStatus === 'accepted' ? '<button type="button" class="mb-act danger" data-sh-act="retire">废弃</button>' : '')) +
      '<button type="button" class="mb-act danger" data-sh-act="delete">删除</button><span class="mb-spacer"></span><button type="button" class="mb-act" data-sh-act="back">返回书架</button></div></div>';
  }

  function renderSkillForm(k) {
    const g = activeGroup();
    const isDm = g && g.kind === 'dm';
    const v = k || { scope: 'company', steps: [], tags: [], aliases: [] };
    const owner = aiList().map((a) => `<option value="${esc(a.id)}"${a.id === v.ownerAiId ? ' selected' : ''}>${esc(window.IdentityKit&&IdentityKit.formatMemberLabel?IdentityKit.formatMemberLabel(a):a.name)}</option>`).join('');
    return `<div class="mb-section shelf-form" data-sh-id="${esc(k ? k.id : '')}"><div class="mb-section-title">${k ? '编辑技能卡（改了做法会升一版，旧版保留）' : '新建技能卡'}</div>` +
      `<label>标题 <input id="skTitle" type="text" value="${esc(v.title || '')}" /></label>` +
      `<label>放在哪一类 <select id="skCat">${catOptions(v.categoryId || ui.catId)}</select></label>` +
      `<label>标签（逗号分隔，可以挂到别的分类，比如「数学」） <input id="skTags" type="text" value="${esc((v.tags || []).join('，'))}" /></label>` +
      `<label>别名（口语叫法） <input id="skAliases" type="text" value="${esc((v.aliases || []).join('，'))}" /></label>` +
      `<label>归属 <select id="skScope"><option value="company"${v.scope !== 'ai' ? ' selected' : ''}>全公司共用</option><option value="ai"${v.scope === 'ai' ? ' selected' : ''}>某个 AI 自己的</option></select></label>` +
      `<label id="skOwnerRow"${v.scope === 'ai' ? '' : ' hidden'}>给谁 <select id="skOwner">${owner}</select></label>` +
      (isDm || v.privateOnly ? `<label><input id="skPrivate" type="checkbox"${v.privateOnly ? ' checked' : ''} /> 私密（只在${v.privateOnly ? '原来那个' : '这个'}私聊里用）</label>` : '') +
      `<label>什么时候用（触发条件） <input id="skTrigger" type="text" value="${esc(v.trigger || '')}" /></label>` +
      `<label>什么情况下不要用 <input id="skNotFor" type="text" value="${esc(v.notFor || '')}" /></label>` +
      `<label>步骤（一行一步） <textarea id="skSteps" rows="5">${esc((v.steps || []).join('\n'))}</textarea></label>` +
      `<label>预期结果 <input id="skExpected" type="text" value="${esc(v.expected || '')}" /></label>` +
      `<label>怎么判断成没成 <input id="skCheck" type="text" value="${esc(v.check || '')}" /></label>` +
      (k && k.proposalStatus === 'accepted' ? '<label>这次为什么改（记进矫正记录，可空） <input id="skNote" type="text" /></label>' : '') +
      `<div class="mb-row"><button type="button" class="primary-btn" data-sh-act="saveSkill">保存</button><button type="button" class="ghost-btn" data-sh-act="back">取消</button></div></div>`;
  }

  function renderPlaceForm(input) {
    const sh = shelf();
    const old = K().cardFor(sh, input.kind, input.refId, input.aiId || '');
    const v = old || input;
    return `<div class="mb-section shelf-form"><div class="mb-section-title">${old ? '改书架位置' : '放上书架'}：${esc(String(input.title || '').slice(0, 60))}</div>` +
      '<p class="hint">书架上只放索引卡（标题 + 一句摘要），原文仍在' + (input.kind === 'memory' ? '记忆本' : input.kind === 'belief' ? '「看法」（仍算看法，不算事实；改看法时这张卡跟着更新）' : '资料库') + '里。</p>' +
      `<label>放在哪一类 <select id="plCat">${catOptions(v.categoryId || '')}</select></label>` +
      `<label>标题 <input id="plTitle" type="text" value="${esc(String(v.title || '').slice(0, 80))}" /></label>` +
      `<label>一句话摘要 <input id="plSummary" type="text" value="${esc(v.summary || '')}" /></label>` +
      `<label>标签（逗号分隔） <input id="plTags" type="text" value="${esc((v.tags || []).join('，'))}" /></label>` +
      `<label>别名 <input id="plAliases" type="text" value="${esc((v.aliases || []).join('，'))}" /></label>` +
      '<div class="mb-row"><button type="button" class="primary-btn" data-sh-act="savePlace">放好</button>' +
      (old ? '<button type="button" class="mb-act danger" data-sh-act="unplace">从书架拿下</button>' : '') +
      '<button type="button" class="ghost-btn" data-sh-act="back">取消</button></div></div>';
  }

  function render() {
    const main = $('#shelfMain');
    if (!main) return;
    const sh = shelf();
    if (ui.view === 'skill') { const k = K().skillById(sh, ui.editId); main.innerHTML = k ? renderSkillView(k) : ''; if (!k) { ui.view = 'browse'; return render(); } }
    else if (ui.view === 'skillForm') main.innerHTML = renderSkillForm(ui.editId ? K().skillById(sh, ui.editId) : null);
    else if (ui.view === 'place' && ui.placeInput) main.innerHTML = renderPlaceForm(ui.placeInput);
    else { ui.view = 'browse'; main.innerHTML = renderBrowse(); }
    const scope = $('#skScope');
    if (scope) scope.onchange = () => { const r = $('#skOwnerRow'); if (r) r.hidden = scope.value !== 'ai'; };
    refreshPill();
  }

  async function loadUnshelved() {
    ui.unshelved = [];
    if (!window.api || !window.api.libraryList) return;
    try {
      const data = await window.api.libraryList({ query: '' });
      const sh = shelf();
      ui.libIds = new Set(((data && data.items) || []).filter((e) => e && e.status !== 'deleted').map((e) => e.id));
      ui.unshelved = ((data && data.items) || []).filter((e) => e.proposalStatus !== 'pending' && e.proposalStatus !== 'ignored' && !K().cardFor(sh, 'library', e.id));
    } catch (_) {}
  }

  function readSkillForm() {
    const val = (id) => { const el = $('#' + id); return el ? el.value : ''; };
    const scope = val('skScope') === 'ai' ? 'ai' : 'company';
    const g = activeGroup();
    const priv = $('#skPrivate') ? $('#skPrivate').checked : false;
    return {
      title: val('skTitle'), categoryId: val('skCat'), tags: val('skTags'), aliases: val('skAliases'), scope,
      ownerAiId: scope === 'ai' ? val('skOwner') : '', privateOnly: priv,
      trigger: val('skTrigger'), notFor: val('skNotFor'), steps: val('skSteps').split('\n'), expected: val('skExpected'), check: val('skCheck')
    , _note: val('skNote'), _conv: priv && g && g.kind === 'dm' ? g.id : '' };
  }

  async function onClick(e) {
    const btn = e.target.closest('[data-sh-act]');
    if (!btn) return;
    const act = btn.dataset.shAct;
    const sh = shelf();
    const host = btn.closest('[data-sh-id]');
    const id = host ? host.dataset.shId : '';
    const kind = host ? host.dataset.shKind : '';
    if (act === 'go') { ui.catId = btn.dataset.cat || ''; ui.tag = ''; ui.view = 'browse'; return render(); }
    if (act === 'tag') { ui.tag = btn.dataset.tag || ''; ui.query = ''; const s = $('#shelfSearch'); if (s) s.value = ''; ui.view = 'browse'; return render(); }
    if (act === 'back') { ui.view = 'browse'; ui.placeInput = null; return render(); }
    if (act === 'openBeliefs') { if (window.BeliefUI) BeliefUI.open({ aiId: '' }); return; }
    if (act === 'addcat') {
      const name = window.AskUI ? await AskUI.text({ title: ui.catId ? '在「' + K().pathText(sh, ui.catId) + '」下面加一个小类' : '加一个大类', placeholder: '分类名', okText: '加上' }) : null;
      if (!name || !String(name).trim()) return;
      const r = K().addCategory(sh, { name, parentId: ui.catId });
      if (!r.ok) return setStatus(r.error);
      save(); setStatus('已加分类「' + r.category.name + '」。'); return render();
    }
    if (act === 'editcat') {
      const c = K().catById(sh, ui.catId); if (!c) return;
      const f = window.AskUI ? await AskUI.form({ title: '改分类「' + c.name + '」', okText: '保存', fields: [{ key: 'name', label: '分类名', value: c.name }, { key: 'aliases', label: '别名（逗号分隔；同一个东西的不同叫法写成 A/B，比如 记叙文/叙事文）', value: (c.aliases || []).join('，') }] }) : null;
      if (!f) return;
      K().updateCategory(sh, c.id, { name: f.name, aliases: f.aliases }); save(); return render();
    }
    if (act === 'delcat') {
      const c = K().catById(sh, ui.catId); if (!c || !confirm('删掉分类「' + c.name + '」？')) return;
      const r = K().removeCategory(sh, c.id);
      if (!r.ok) return setStatus(r.error);
      ui.catId = c.parentId || ''; save(); setStatus('已删分类。'); return render();
    }
    if (act === 'placeLib') {
      const li = btn.closest('[data-lib-ref]'); const e2 = ui.unshelved.find((x) => x.id === (li && li.dataset.libRef)); if (!e2) return;
      return place({ kind: 'library', refId: e2.id, title: e2.title, summary: String(e2.summary || '').slice(0, 120), privateOnly: !!e2.privateOnly || e2.scope === 'private', conversationId: e2.conversationId || '' });
    }
    if (act === 'savePlace' && ui.placeInput) {
      const val = (x) => ($('#' + x) ? $('#' + x).value : '');
      const r = K().placeCard(sh, Object.assign({}, ui.placeInput, { categoryId: val('plCat'), title: val('plTitle') || ui.placeInput.title, summary: val('plSummary'), tags: val('plTags'), aliases: val('plAliases') }));
      if (!r.ok) return setStatus(r.error);
      save(); setStatus('已放上书架：' + K().pathText(sh, r.card.categoryId));
      ui.catId = r.card.categoryId; ui.view = 'browse'; ui.placeInput = null; await loadUnshelved(); render(); if (deps.renderMemoryBook) deps.renderMemoryBook(); return;
    }
    if (act === 'unplace' && ui.placeInput) {
      const c = K().cardFor(sh, ui.placeInput.kind, ui.placeInput.refId, ui.placeInput.aiId || '');
      if (c) K().removeCard(sh, c.id);
      save(); ui.view = 'browse'; ui.placeInput = null; await loadUnshelved(); render(); if (deps.renderMemoryBook) deps.renderMemoryBook(); return;
    }
    if (act === 'saveSkill') {
      const f = readSkillForm();
      const conv = f._conv; const note = f._note; delete f._conv; delete f._note;
      if (!String(f.title).trim()) return setStatus('请写个标题。');
      if (f.privateOnly) f.conversationId = conv || (ui.editId && (K().skillById(sh, ui.editId) || {}).conversationId) || '';
      else f.conversationId = '';
      if (f.scope === 'ai' && !f.ownerAiId) return setStatus('「某个 AI 自己的」要选给谁。');
      let k;
      if (ui.editId) {
        const old = K().skillById(sh, ui.editId);
        if (old && old.proposalStatus === 'pending') return setStatus('待评估的技能由管家决定是否收入，不在这里确认。');
        k = K().updateSkill(sh, ui.editId, f, '平', note);
        if (!k) return setStatus('没找到这张技能卡。');
        if (!k.steps.length) return setStatus('技能卡至少要写一步怎么做。');
      } else {
        const r = K().addSkill(sh, Object.assign(f, { createdBy: 'user' }));
        if (!r.ok) return setStatus(r.error);
        k = r.skill;
      }
      save(); ui.view = 'skill'; ui.editId = k.id; setStatus('已保存（第 ' + k.version + ' 版）。'); return render();
    }
    if (kind === 'skill') {
      if (act === 'view') { ui.view = 'skill'; ui.editId = id; return render(); }
      if (act === 'edit') { ui.view = 'skillForm'; ui.editId = id; return render(); }
      if (act === 'retire') { if (!confirm('废弃「' + ((K().skillById(sh, id) || {}).title || '') + '」？废弃后不会再调出给 AI，记录都留着，可以恢复。')) return; K().retireSkill(sh, id, '平'); save(); setStatus('已废弃，不会再调出。'); return render(); }
      if (act === 'restore') { K().restoreSkill(sh, id, '平'); save(); setStatus('已恢复，重新试用验证。'); return render(); }
      if (act === 'keep') { K().dismissReview(sh, id); save(); setStatus('好，先留着。'); return render(); }
      if (act === 'shareYes') { const k = K().decideShare(sh, id, true, '平'); if (k) { save(); setStatus('已同意：「' + k.title + '」现在全公司共用。'); } return render(); }
      if (act === 'shareNo') { const k = K().decideShare(sh, id, false, '平'); if (k) { save(); setStatus('已不同意，「' + k.title + '」仍是它自己的。'); } return render(); }
      if (act === 'shareNow') {
        const k = K().skillById(sh, id); if (!k) return;
        if (!confirm('把「' + k.title + '」交给全公司共用？同意后别的 AI 也会在相关时调出它。')) return;
        const r = K().requestShare(sh, id, '平'); if (!r.ok) return setStatus(r.error);
        K().decideShare(sh, id, true, '平'); save(); setStatus('已交给全公司共用。'); return render();
      }
      if (act === 'promoteNow') {
        if (!K().promotePreview) return setStatus('请先重启应用后再提升共用。');
        const prev = K().promotePreview(sh, id);
        if (!prev.ok) return setStatus(prev.error);
        const k = prev.skill;
        const src = (k.sources || []).map((s) => s.url || s.title).join('\n');
        let msg = '预览后再决定是否提升为全公司共用（只有你会看到这张确认，AI 或网页不能自己提升）。\n\n标题：' + k.title + '\n第 ' + k.version + ' 版 · ' + (k.lifecycle || '') + '\n归属：' + (aiName(k.ownerAiId) || k.ownerAiId) + ' 自己的\n什么时候用：' + (k.trigger || '（没写）') + '\n不要用在：' + (k.notFor || '（没写）') + '\n步骤：' + (k.steps || []).join('；') + '\n怎么判断成没成：' + (k.check || '（没写）') + (src ? '\n来源：\n' + src : '\n来源：（无）');
        if (prev.conflict) {
          msg += '\n\n已有同名共用技能「' + prev.conflict.title + '」（第 ' + prev.conflict.version + ' 版）。确认后会升版并保留旧版，不会静默覆盖。取消则不做。';
          if (!confirm(msg)) return;
          const r = K().promoteByUser(sh, id, '平', { overwrite: true });
          if (!r.ok) return setStatus(r.error);
          save(); setStatus('已升版共用「' + r.skill.title + '」，现在是第 ' + r.skill.version + ' 版，旧版保留。'); return render();
        }
        if (!confirm(msg)) return;
        const r = K().promoteByUser(sh, id, '平');
        if (!r.ok) return setStatus(r.error);
        save(); setStatus('已把「' + r.skill.title + '」提升为全公司共用。来源和版本都还在。'); return render();
      }
      if (act === 'useOk' || act === 'useFail') {
        const li = btn.closest('[data-use-id]'); if (!li) return;
        K().setUseOutcome(sh, id, li.dataset.useId, act === 'useOk' ? 'success' : 'fail', '平', act === 'useOk' ? '平手动记成功' : '平手动记失败');
        save(); return render();
      }
      if (act === 'revert') { const k = K().revertSkill(sh, id, '平'); if (k) { save(); setStatus('已退回，现在是第 ' + k.version + ' 版（旧版都留着）。'); } return render(); }
      if (act === 'delete') { if (!confirm('删除这张技能卡？')) return; K().deleteSkill(sh, id); save(); ui.view = 'browse'; setStatus('已删除。'); return render(); }
    } else if (kind === 'library' || kind === 'memory' || kind === 'belief') {
      const c = (sh.cards || []).find((x) => x.id === id); if (!c) return;
      if (act === 'belief' && window.BeliefUI) return BeliefUI.open({ chainId: c.refId });
      if (act === 'move') return place({ kind: c.kind, refId: c.refId, aiId: c.aiId, title: c.title, summary: c.summary, privateOnly: c.privateOnly, conversationId: c.conversationId });
      if (act === 'delete') { if (!confirm('从书架拿下这张索引卡？原' + (c.kind === 'memory' ? '记忆' : c.kind === 'belief' ? '看法' : '资料') + '不会删。')) return; K().removeCard(sh, id); save(); await loadUnshelved(); setStatus('已从书架拿下。'); render(); if (deps.renderMemoryBook) deps.renderMemoryBook(); }
    }
  }

  async function open(opts) {
    const dlg = ensureDialog();
    if (opts && opts.view) ui.view = opts.view; else if (ui.view !== 'place') ui.view = 'browse';
    await loadUnshelved();
    render();
    if (!dlg.open) dlg.showModal();
  }
  function place(input) {
    ui.placeInput = input; ui.view = 'place';
    return open({ view: 'place' });
  }
  function refreshPill() {
    const pill = $('#shelfPill');
    if (!pill || !K()) return;
    const s = st(); if (!s || !s.data) return;
    const sh = K().ensure(s.data);
    const ns = K().pendingShares ? K().pendingShares(sh).length : 0;
    const nr = K().needsReviewList ? K().needsReviewList(sh).length : 0;
    const nb = window.BeliefKit && s.data.beliefs ? BeliefKit.pendingProposals(s.data.beliefs).length : 0;
    const parts = [ns ? ns + '条共用申请' : '', nr ? nr + '条技能失败偏多' : '', nb ? nb + '条看法修正待确认' : ''].filter(Boolean);
    pill.hidden = !parts.length;
    pill.textContent = parts.join('、');
  }
  function bind(d) {
    deps = d || {};
    const b = $('#btnShelf'); if (b) b.onclick = () => open();
    const b2 = $('#btnOpenShelf'); if (b2) b2.onclick = () => open();
    const p = $('#shelfPill'); if (p) p.onclick = () => { const s = st(); const sh = s && s.data ? K().ensure(s.data) : null; const onlyBeliefs = window.BeliefUI && sh && !K().pendingShares(sh).length && !K().needsReviewList(sh).length; if (onlyBeliefs) BeliefUI.open({ aiId: '' }); else open(); };
    refreshPill();
  }
  window.ShelfUI = { bind, open, place, refreshPill, render };
})();
