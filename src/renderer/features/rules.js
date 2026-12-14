(function(){
  const A = window.AIGC;
function getRules() {
  if (!window.RulesKit) return [];
  return RulesKit.ensureRules(state.data);
}

function withRulesFirst(messages, group) {
  if (!Array.isArray(messages)) return messages;
  const rules = window.RulesKit ? RulesKit.buildRulesBlock(getRules()) : '';
  const guard = (window.RulesKit && RulesKit.buildGuardBlock) ? RulesKit.buildGuardBlock() : '【程序硬保护】改本软件须先备份，经用户验收同意后才能替换正式版；不得擅自改密钥、配置、规则或自我修复审批流程；没有证据不要编造已经完成、已经查到或已经改好。';
  const honesty = (window.PromptIntent && PromptIntent.HONESTY_LINE) ? PromptIntent.HONESTY_LINE : '';
  const privacy = window.PrivacyKit ? PrivacyKit.prompt(group) : '';
  const block = [rules, guard, honesty, privacy].filter(Boolean).join('\n\n');
  const list = messages.slice();
  if (list[0] && list[0].role === 'system') list[0] = { ...list[0], content: block + '\n\n' + list[0].content };
  else list.unshift({ role: 'system', content: block });
  return list;
}

function withButlerRulesFirst(messages, group) {
  if (!Array.isArray(messages)) return messages;
  const rules = window.RulesKit ? RulesKit.buildRulesBlock(getRules(), { role: 'butler' }) : '';
  const guard = '';
  const honesty = (window.PromptIntent && PromptIntent.HONESTY_LINE) ? PromptIntent.HONESTY_LINE : '';
  const privacy = window.PrivacyKit ? PrivacyKit.prompt(group) : '';
  const block = [rules, guard, honesty, privacy].filter(Boolean).join('\n\n');
  const list = messages.slice();
  if (list[0] && list[0].role === 'system') list[0] = { ...list[0], content: block + '\n\n' + list[0].content };
  else list.unshift({ role: 'system', content: block });
  return list;
}

function ruleProposalHtml(m) {
  const p = m && m.ruleProposal;
  if (!p) return '';
  let foot = '';
  if (p.status === 'pending') {
    foot =
      `<div class="rp-actions">` +
      `<button type="button" class="ghost-btn rp-btn" data-rp-act="reject" data-msg-id="${escapeHtml(m.id)}">不同意</button>` +
      `<button type="button" class="primary-btn rp-btn" data-rp-act="approve" data-msg-id="${escapeHtml(m.id)}">同意</button>` +
      `</div>`;
  } else if (p.status === 'approved') {
    foot = `<div class="rp-status ok">你已同意，规则已更新</div>`;
  } else if (p.status === 'failed') {
    foot = `<div class="rp-status">没改成：${escapeHtml(p.error || '')}</div>`;
  } else {
    foot = `<div class="rp-status">你没同意，规则不变</div>`;
  }
  return (
    `<div class="rule-proposal" data-rp-id="${escapeHtml(p.id)}">` +
    `<div class="rp-title">提议改规则</div>` +
    `<div class="rp-text">${escapeHtml(p.desc || p.text || '')}</div>` +
    `<div class="rp-hint">规则只有你能改。点「同意」才会写进规则。</div>` +
    foot +
    `</div>`
  );
}

function dutyProposalHtml(m) {
  const p = m && m.dutyProposal;
  if (!p) return '';
  let foot = '';
  if (p.status === 'pending') {
    foot =
      `<div class="rp-actions">` +
      `<button type="button" class="ghost-btn rp-btn" data-dp-act="reject" data-msg-id="${escapeHtml(m.id)}">不同意</button>` +
      `<button type="button" class="primary-btn rp-btn" data-dp-act="approve" data-msg-id="${escapeHtml(m.id)}">同意</button>` +
      `</div>`;
  } else if (p.status === 'approved') {
    foot = `<div class="rp-status ok">你已同意，职责已更新</div>`;
  } else {
    foot = `<div class="rp-status">你没同意，职责不变</div>`;
  }
  return (
    `<div class="rule-proposal" data-dp-id="${escapeHtml(p.id || '')}">` +
    `<div class="rp-title">提议改职责</div>` +
    `<div class="rp-text">${escapeHtml((getAi(m.aiId)?.name || '这位 AI') + '：把职责改为「' + (p.text || '') + '」')}</div>` +
    `<div class="rp-hint">职责只有你能改。点「同意」后才会生效。</div>` +
    foot +
    `</div>`
  );
}

function applyDutyText(aiId, text) {
  const duty = String(text || '').trim().slice(0, 200);
  if (!duty) return { ok: false, error: '职责不能为空' };
  const p = getProfile(aiId);
  p.duty = duty;
  const custom = (state.data.customAis || []).find((a) => a.id === aiId);
  if (custom) custom.duty = duty;
  return { ok: true, duty };
}

function onDutyProposalAction(msgId, act, groupId) {
  const group = getGroup(groupId || state.data.activeGroupId);
  if (!group) return;
  const m = (group.messages || []).find((x) => x.id === msgId);
  if (!m || !m.dutyProposal || m.dutyProposal.status !== 'pending') return;
  const p = m.dutyProposal;
  if (act === 'approve') {
    const r = applyDutyText(m.aiId, p.text);
    if (r.ok) {
      p.status = 'approved';
      p.decidedAt = now();
      group.messages.push({ id: uid(), role: 'system-note', content: `平同意了 ${m.name || 'AI'} 的提议，职责改为「${r.duty}」。`, ts: now() });
    } else {
      p.status = 'failed';
      p.error = r.error;
    }
  } else {
    p.status = 'rejected';
    p.decidedAt = now();
    group.messages.push({ id: uid(), role: 'system-note', content: `平没同意 ${m.name || 'AI'} 的职责提议，职责不变。`, ts: now() });
  }
  persist();
  render();
}

function onRuleProposalAction(msgId, act, groupId) {
  const group = getGroup(groupId || state.data.activeGroupId);
  if (!group) return;
  const m = (group.messages || []).find((x) => x.id === msgId);
  if (!m || !m.ruleProposal || m.ruleProposal.status !== 'pending') return;
  const p = m.ruleProposal;
  if (act === 'approve' && window.RulesKit) {
    const r = RulesKit.applyProposal(getRules(), p, now());
    if (r.ok) {
      p.status = 'approved';
      p.decidedAt = now();
      group.messages.push({ id: uid(), role: 'system-note', ruleDecision: 'approved', content: `用户同意了 ${m.name || 'AI'} 的提议：${String(p.desc || '').replace(/[。.]+$/, '')}。规则已更新，现在就生效。`, ts: now() });
    } else {
      p.status = 'failed';
      p.error = r.error;
    }
  } else {
    p.status = 'rejected';
    p.decidedAt = now();
    group.messages.push({ id: uid(), role: 'system-note', ruleDecision: 'rejected', content: `用户没同意 ${m.name || 'AI'} 的提议，规则不变。`, ts: now() });
  }
  persist();
  renderMessages();
  if (rulesState.open) renderRulesPage();
  updateRulesBadge();
}

function updateRulesBadge() {
  const b = document.getElementById('btnRulesBadge');
  if (!b || !window.RulesKit) return;
  const n = RulesKit.pendingProposals(state.data.groups).length;
  b.textContent = n ? String(n) : '';
  b.hidden = !n;
}

function openRulesPage() {
  const dlg = $('#rulesDialog');
  if (!dlg) return;
  rulesState.open = true;
  rulesState.editingId = null;
  const st = $('#rulesStatus');
  if (st) st.textContent = '';
  renderRulesPage();
  if (!dlg.open) dlg.showModal();
}

function closeRulesPage() {
  const dlg = $('#rulesDialog');
  rulesState.open = false;
  if (dlg && dlg.open) dlg.close();
}

function renderRulesPage() {
  const ul = $('#rulesList');
  if (!ul || !window.RulesKit) return;
  const list = getRules();
  const off = list.filter((r) => r.disabled).length;
  const cnt = $('#rulesCount');
  if (cnt) cnt.textContent = `${list.length} / ${RulesKit.MAX_RULES} 条` + (off ? `（${off} 条已停用）` : '');
  ul.innerHTML = list
    .map((r, i) => {
      const badge = r.hard ? '<span class="rule-badge" title="除了提醒 AI，程序还会自己检查">程序把关</span>' : '';
      const from = r.from === 'proposal' ? '<span class="rule-from" title="AI 提议、你同意后加入">AI提议</span>' : '';
      const moves =
        `<button type="button" class="ghost-btn rule-mv" data-rule-act="up" title="上移"${i === 0 ? ' disabled' : ''}>↑</button>` +
        `<button type="button" class="ghost-btn rule-mv" data-rule-act="down" title="下移"${i === list.length - 1 ? ' disabled' : ''}>↓</button>`;
      if (rulesState.editingId === r.id) {
        return (
          `<li class="rule-item editing" data-rule-id="${escapeHtml(r.id)}">` +
          `<span class="rule-no">${i + 1}</span>` +
          `<input class="rule-edit-input" type="text" maxlength="200" value="${escapeHtml(r.text)}" />` +
          `<span class="rule-len hint"></span>` +
          `<button type="button" class="primary-btn" data-rule-act="save">保存</button>` +
          `<button type="button" class="ghost-btn" data-rule-act="cancel">取消</button>` +
          `</li>`
        );
      }
      return (
        `<li class="rule-item${r.disabled ? ' off' : ''}" draggable="true" data-rule-id="${escapeHtml(r.id)}" title="可以拖动调整顺序">` +
        `<span class="rule-drag" aria-hidden="true">⋮⋮</span>` +
        `<span class="rule-no">${i + 1}</span>` +
        `<span class="rule-text" data-rule-act="edit" title="点一下修改">${escapeHtml(r.text)}</span>${badge}${from}` +
        `<label class="rule-on" title="停用后 AI 暂时不用遵守，随时可以再打开"><input type="checkbox" data-rule-act="toggle"${r.disabled ? '' : ' checked'} />启用</label>` +
        moves +
        `<button type="button" class="ghost-btn" data-rule-act="edit">改</button>` +
        `<button type="button" class="ghost-btn danger" data-rule-act="del">删</button>` +
        `</li>`
      );
    })
    .join('');
  const block = RulesKit.buildRulesBlock(list);
  const fitAll = list.every((r) => r.disabled || block.includes(r.text));
  const warn = $('#rulesWarn');
  if (warn) warn.textContent = fitAll ? '' : '规则太长了，最后几条可能塞不进去，建议精简几句。';
  const addBtn = $('#rulesAddBtn');
  const full = list.length >= RulesKit.MAX_RULES;
  if (addBtn) addBtn.title = full ? `已经 ${RulesKit.MAX_RULES} 条了，先删一条再加` : '';
  const addText = $('#rulesAddText');
  if (addText) addText.placeholder = full ? `已满 ${RulesKit.MAX_RULES} 条，先删一条再加` : '加一条，例如：回答里不用英文缩写';
  renderRulesLen();
  renderRulesPending();
  updateRulesBadge();
  const inp = ul.querySelector('.rule-edit-input');
  if (inp && document.activeElement !== inp) { inp.focus(); inp.select(); }
}

function renderRulesLen() {
  const max = RulesKit.MAX_RULE_LEN;
  const show = (input, el) => {
    if (!input || !el) return;
    const n = String(input.value || '').replace(/\s+/g, ' ').trim().length;
    el.textContent = `${n}/${max}`;
    el.classList.toggle('over', n > max);
  };
  show($('#rulesAddText'), $('#rulesAddLen'));
  const li = document.querySelector('#rulesList .rule-item.editing');
  if (li) show(li.querySelector('.rule-edit-input'), li.querySelector('.rule-len'));
}

function renderRulesPending() {
  const box = $('#rulesPending');
  if (!box || !window.RulesKit) return;
  const list = RulesKit.pendingProposals(state.data.groups);
  if (!list.length) { box.innerHTML = '<p class="hint">现在没有等你决定的 AI 提议。</p>'; return; }
  box.innerHTML =
    `<div class="rules-pending-title">AI 的提议（${list.length} 条等你决定）</div>` +
    list
      .map(
        (p) =>
          `<div class="rules-pending-item" data-group-id="${escapeHtml(p.groupId)}" data-msg-id="${escapeHtml(p.msgId)}">` +
          `<div class="rp-text"><b>${escapeHtml(p.aiName)}</b>（${escapeHtml(p.groupName || '会话')}）：${escapeHtml(p.desc)}</div>` +
          `<div class="rp-actions">` +
          `<button type="button" class="ghost-btn" data-pend-act="goto">去看原话</button>` +
          `<button type="button" class="ghost-btn" data-pend-act="reject">不同意</button>` +
          `<button type="button" class="primary-btn" data-pend-act="approve">同意</button>` +
          `</div></div>`
      )
      .join('');
}

function onRulesPendingClick(e) {
  const btn = e.target.closest('[data-pend-act]');
  if (!btn) return;
  const item = btn.closest('.rules-pending-item');
  const gid = item.dataset.groupId, mid = item.dataset.msgId, act = btn.dataset.pendAct;
  if (act === 'goto') {
    closeRulesPage();
    switchActiveGroup(gid,{focus:false});
    setTimeout(() => { const el = document.querySelector(`[data-rp-id] [data-msg-id="${CSS.escape(mid)}"]`); if (el) el.scrollIntoView({ block: 'center' }); }, 50);
    return;
  }
  onRuleProposalAction(mid, act, gid);
  const st = $('#rulesStatus');
  if (st) st.textContent = act === 'approve' ? '已同意，规则已更新（如果没改成，提议卡片上会写原因）。' : '已拒绝，规则不变。';
  renderRulesPage();
}

function bindRulesDrag(ul) {
  ul.addEventListener('dragstart', (e) => {
    const li = e.target.closest('.rule-item');
    if (!li || li.classList.contains('editing')) return;
    rulesDrag.id = li.dataset.ruleId;
    li.classList.add('dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', rulesDrag.id); } catch (_) {}
  });
  ul.addEventListener('dragover', (e) => {
    if (!rulesDrag.id) return;
    e.preventDefault();
    ul.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target'));
    const li = e.target.closest('.rule-item');
    if (li) li.classList.add('drop-target');
  });
  ul.addEventListener('drop', (e) => {
    if (!rulesDrag.id) return;
    e.preventDefault();
    const li = e.target.closest('.rule-item');
    const list = getRules();
    const to = li ? list.findIndex((x) => x.id === li.dataset.ruleId) : list.length - 1;
    const r = RulesKit.moveRuleTo(list, rulesDrag.id, to);
    rulesDrag.id = null;
    if (r.ok && r.moved) { persist(); const st = $('#rulesStatus'); if (st) st.textContent = '顺序调好了，下一句话起生效。'; }
    renderRulesPage();
  });
  ul.addEventListener('dragend', () => { rulesDrag.id = null; ul.querySelectorAll('.dragging,.drop-target').forEach((x) => x.classList.remove('dragging', 'drop-target')); });
}

function addRuleFromPage() {
  const input = $('#rulesAddText');
  const st = $('#rulesStatus');
  const text = (input && input.value) || '';
  const r = RulesKit.addRule(getRules(), text, now(), { from: 'human' });
  if (st) st.textContent = r.ok ? '加好了，下一句话起所有 AI 都会遵守。' : r.error;
  if (r.ok && input) input.value = '';
  persist();
  renderRulesPage();
}

function onRulesListClick(e) {
  const btn = e.target.closest('[data-rule-act]');
  if (!btn) return;
  const li = btn.closest('.rule-item');
  const id = li && li.dataset.ruleId;
  const act = btn.dataset.ruleAct;
  const st = $('#rulesStatus');
  const list = getRules();
  if (act === 'edit') {
    if (rulesState.editingId === id) return;
    rulesState.editingId = id;
  } else if (act === 'cancel') {
    rulesState.editingId = null;
  } else if (act === 'save') {
    const inp = li.querySelector('.rule-edit-input');
    const r = RulesKit.updateRule(list, id, inp ? inp.value : '', now());
    if (st) st.textContent = r.ok ? '改好了，下一句话起生效。' : r.error;
    if (r.ok) rulesState.editingId = null;
    persist();
  } else if (act === 'toggle') {
    const r = RulesKit.setRuleEnabled(list, id, btn.checked, now());
    if (st) st.textContent = r.ok ? (btn.checked ? '已启用，下一句话起生效。' : '已停用，AI 暂时不用遵守这条（还留在列表里）。') : r.error;
    persist();
  } else if (act === 'up' || act === 'down') {
    const r = RulesKit.moveRule(list, id, act === 'up' ? -1 : 1);
    if (st) st.textContent = r.ok ? '顺序调好了，下一句话起生效。' : r.error;
    persist();
  } else if (act === 'del') {
    const rule = list.find((x) => x.id === id);
    if (rule && !confirm(`删掉这条规则？\n${rule.text}`)) return;
    const r = RulesKit.removeRule(list, id);
    if (st) st.textContent = r.ok ? '删掉了，下一句话起生效。' : r.error;
    persist();
  }
  renderRulesPage();
}

function resetRulesToDefault() {
  if (!confirm('恢复成最开始的 6 条基础规则？你自己加的会被清掉。')) return;
  state.data.rules = RulesKit.defaultRules(now());
  persist();
  const st = $('#rulesStatus');
  if (st) st.textContent = '已恢复默认。';
  renderRulesPage();
}

function bindRulesPage() {
  const atPill = $('#atPill');
  if (atPill) atPill.onclick = jumpToAtMe;
  window.addEventListener('focus', () => renderAtPill());
  const ids = ['btnOpenRules', 'btnOpenRulesGp', 'btnRules'];
  ids.forEach((id) => {
    const b = document.getElementById(id);
    if (b) b.onclick = openRulesPage;
  });
  const close = $('#rulesClose');
  if (close) close.onclick = closeRulesPage;
  const dlg = $('#rulesDialog');
  if (dlg) dlg.addEventListener('close', () => { rulesState.open = false; rulesState.editingId = null; });
  const ul = $('#rulesList');
  if (ul) {
    ul.addEventListener('click', onRulesListClick);
    ul.addEventListener('input', renderRulesLen);
    ul.addEventListener('keydown', (e) => {
      const inp = e.target.closest('.rule-edit-input');
      if (!inp) return;
      if (e.key === 'Enter') { e.preventDefault(); inp.closest('.rule-item').querySelector('[data-rule-act="save"]').click(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); rulesState.editingId = null; renderRulesPage(); }
    });
    bindRulesDrag(ul);
  }
  const pend = $('#rulesPending');
  if (pend) pend.addEventListener('click', onRulesPendingClick);
  const add = $('#rulesAddBtn');
  if (add) add.onclick = addRuleFromPage;
  const addText = $('#rulesAddText');
  if (addText) addText.addEventListener('input', renderRulesLen);
  if (addText) addText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addRuleFromPage(); }
  });
  const reset = $('#rulesReset');
  if (reset) reset.onclick = resetRulesToDefault;
}
  A.features.rules = { getRules, withRulesFirst, withButlerRulesFirst, ruleProposalHtml, dutyProposalHtml, applyDutyText, onDutyProposalAction, onRuleProposalAction, updateRulesBadge, openRulesPage, closeRulesPage, renderRulesPage, renderRulesLen, renderRulesPending, onRulesPendingClick, bindRulesDrag, addRuleFromPage, onRulesListClick, resetRulesToDefault, bindRulesPage };
})();
