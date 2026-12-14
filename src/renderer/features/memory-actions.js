(function(){
  const A = window.AIGC;
function ensureMemoryData() {
  const d = state.data;
  if (!d.memories || typeof d.memories !== 'object') d.memories = {};
  if (!d.aiProfiles || typeof d.aiProfiles !== 'object') d.aiProfiles = {};
  if (!d.memoryMeta || typeof d.memoryMeta !== 'object') d.memoryMeta = {};
  if (!d.memoryCandidates || typeof d.memoryCandidates !== 'object') d.memoryCandidates = {};
  if (!d.memoryTombstones || typeof d.memoryTombstones !== 'object') d.memoryTombstones = {};
  if (!d.diaries || typeof d.diaries !== 'object') d.diaries = {};
  if (!d.impressions || typeof d.impressions !== 'object') d.impressions = {};
  if (window.ShelfKit) ShelfKit.ensure(d); // V1.2 第2步：分类书架 + 技能卡（存在聊天数据里，随「导出全部数据」走）
}

function getCandidates(aiId) {
  ensureMemoryData();
  if (!Array.isArray(state.data.memoryCandidates[aiId])) state.data.memoryCandidates[aiId] = [];
  return state.data.memoryCandidates[aiId];
}

function getImpressions(aiId) {
  ensureMemoryData();
  if (!Array.isArray(state.data.impressions[aiId])) state.data.impressions[aiId] = [];
  return state.data.impressions[aiId];
}

function getMemoryMeta(aiId) {
  ensureMemoryData();
  if (!state.data.memoryMeta[aiId] || typeof state.data.memoryMeta[aiId] !== 'object') state.data.memoryMeta[aiId] = {};
  return state.data.memoryMeta[aiId];
}

function handleRememberCommand(group, text, selectedIds, userMsg) {
  if (!window.MemoryKit || !group) return null;
  const members = (group.memberIds || []).map(getAi).filter(Boolean);
  const cmd = MemoryKit.parseRememberCommand(text, members, {
    kind: group.kind || 'group',
    selectedIds: selectedIds || []
  });
  if (!cmd || !cmd.targets.length) return null;
  const sourceRef = buildSourceRefFromUserMsg(group, userMsg);
  const names = [];
  const durability = MemoryKit.classifyDurability(cmd.text, { fromRememberCommand: true });
  const ephemeral = durability === 'ephemeral';
  const intent = MemoryKit.parseScopeIntent ? MemoryKit.parseScopeIntent(text) : {};
  const scope = MemoryKit.inferScope({
    kind: group.kind || 'group',
    conversationId: group.id,
    privateOnly: !!(userMsg && userMsg.privateOnly),
    sessionOnly: !!(intent && intent.sessionOnly),
    forceGlobal: !!(intent && intent.forceGlobal),
    ephemeral: ephemeral
  });
  cmd.targets.forEach((ai) => {
    const r = MemoryKit.addMemory(
      getMemories(ai.id),
      {
        text: cmd.text,
        source: 'user',
        type: ephemeral ? 'preference' : 'preference',
        scope,
        ...(window.ArchiveKit ? ArchiveKit.privacyFor(group,userMsg) : {}),
        conversationId: group.id,
        sourceRef,
        ephemeral: ephemeral || undefined,
        kind: ephemeral ? 'exception' : undefined
      },
      now(),
      {
        fromRememberCommand: true,
        allowRevive: true,
        forceEphemeral: ephemeral,
        tombstones: getTombstones(ai.id)
      }
    );
    if(r && r.rejected)return;
    names.push(ai.name);
    if (r && r.ephemeral) {
      /* keep for tip */
    }
  });
  if(userMsg?.privateOnly&&window.ArchiveKit)ArchiveKit.invalidatePrivateSummaries(state.data);
  if(!names.length)return cmd;
  const tip = ephemeral
    ? `已记入 ${names.join('、')} 的本次例外（今日有效）：${cmd.text}`
    : `已记入 ${names.join('、')} 的记忆本：${cmd.text}`;
  group.messages.push({
    id: uid(),
    role: 'system-note',
    content: tip,
    ts: now(),
    privateOnly:!!userMsg?.privateOnly,privateConversationId:userMsg?.privateConversationId,privateMessageIds:userMsg?.privateMessageIds,memoryNoticeSourceId:userMsg?.id
  });
  if (memoryBookState.aiId && cmd.targets.some((a) => a.id === memoryBookState.aiId)) renderMemoryBook();
  renderInboxBanner();
  return cmd;
}

function batchMemoryAction(action) {
  const ai=memoryBookState.aiId;if(!ai)return;
  const ids=[...document.querySelectorAll('#mbList .mb-select:checked')].map(x=>x.dataset.id);
  if(!ids.length){$('#mbAddStatus').textContent='先勾选需要处理的记忆。';return;}
  if(action==='delete'&&!confirm(`删除选中的${ids.length}条记忆？删除后不会自动记回来。原始聊天仍保留，但不会再靠这些来源回忆。`))return;
  const n=ArchiveKit.batchMemories(state.data,ai,ids,action,MemoryKit);if(action==='delete'&&window.ShelfKit&&state.data.shelf)ids.forEach(id=>ShelfKit.dropRef(state.data.shelf,'memory',id,ai));persist();renderMemoryBook();$('#mbAddStatus').textContent=`已处理${n}条。`;
}

function openMemoryBook(aiId) {
  const ai = getAi(aiId);
  const dlg = $('#memoryDialog');
  if (!ai || !dlg) return;
  memoryBookState.aiId = aiId;
  memoryBookState.editingId = null;
  memoryBookState.replacingId = null;
  memoryBookState.tab = 'session';
  memoryBookState.showSuperseded = false;
  archiveOnBookOpen(aiId);
  const intro = $('#mbIntro');
  if (intro) intro.value = getProfile(aiId).selfIntro || '';
  const st = $('#mbIntroStatus');
  if (st) st.textContent = '';
  const add = $('#mbAddText');
  if (add) add.value = '';
  renderMemoryBook();
  if (!dlg.open) dlg.showModal();
}

function closeMemoryBook() {
  const dlg = $('#memoryDialog');
  memoryBookState.aiId = null;
  memoryBookState.editingId = null;
  memoryBookState.replacingId = null;
  if (dlg && dlg.open) dlg.close();
}

function findCandidate(aiId, candId) {
  const box = getCandidates(aiId);
  return box.find((c) => c.id === candId) || null;
}

function removeCandidate(aiId, candId) {
  const box = getCandidates(aiId);
  const idx = box.findIndex((c) => c.id === candId);
  if (idx >= 0) box.splice(idx, 1);
}

function confirmCandidate(aiId, cand, textOverride) {
  if (!cand) return;
  const text = MemoryKit.cleanText(textOverride != null ? textOverride : cand.text);
  if (!text) return;
  // 平在收件箱点确认 = 明确授权；可破删除指纹
  MemoryKit.addMemory(
    getMemories(aiId),
    {
      text,
      source: cand.source==='material'?'material':'inferred',
      materialRef:cand.materialRef,
      type: cand.type || 'fact',
      key: cand.key || '',
      scope: cand.scope || 'unscoped',
      conversationId: cand.conversationId,
      sourceRef: cand.sourceRef,
      privateOnly:cand.privateOnly,privateConversationId:cand.privateConversationId,privateMessageIds:cand.privateMessageIds,privacyBase:cand.privacyBase,shareWithGroups:cand.shareWithGroups,privacyVersion:cand.privacyVersion,
      decision: cand.decision
    },
    now(),
    { allowRevive: true, tombstones: getTombstones(aiId) }
  );
  removeCandidate(aiId, cand.id);
}

function confirmAllCandidates(aiIds) {
  (aiIds || []).forEach((aiId) => {
    [...getCandidates(aiId)].forEach((c) => confirmCandidate(aiId, c));
  });
  persist();
  state.inboxOpen = false;
  renderInboxBanner();
  if (memoryBookState.aiId) renderMemoryBook();
}

function ignoreAllCandidates(aiIds) {
  (aiIds || []).forEach((aiId) => {
    state.data.memoryCandidates[aiId] = [];
  });
  persist();
  state.inboxOpen = false;
  renderInboxBanner();
  if (memoryBookState.aiId) renderMemoryBook();
}

async function addMemoryManually() {
  const aiId = memoryBookState.aiId;
  if (!aiId || !window.MemoryKit) return;
  const input = $('#mbAddText');
  if (memoryBookState.tab === 'diary' || memoryBookState.tab === 'impressions') {
    const raw = input ? input.value : '';
    const text = MemoryKit.cleanLongText
      ? MemoryKit.cleanLongText(raw, memoryBookState.tab === 'diary' ? MemoryKit.DIARY_MAX : MemoryKit.IMPRESSION_MAX)
      : MemoryKit.cleanText(raw);
    if (!text) return;
    const group = getGroup(state.data.activeGroupId);
    const isDm = group && group.kind === 'dm';
    const st = $('#mbAddStatus');
    if (memoryBookState.tab === 'diary') {
      const r = MemoryKit.addDiary(getDiaries(aiId), {
        text,
        conversationId: group ? group.id : '',
        scope: isDm ? 'self' : 'group'
      }, now());
      if (st) st.textContent = r.added ? '已写入日记。' : (r.rejected === 'duplicate' ? '跟已有日记很像，没有重复添加。' : '');
    } else {
      const source = ($('#mbAddSource') && $('#mbAddSource').value) || 'user';
      const r = MemoryKit.addImpression(getImpressions(aiId), {
        text,
        source,
        sources: [source],
        scope: isDm ? 'self' : 'group',
        conversationId: group ? group.id : ''
      }, now());
      if (st) st.textContent = r.added ? '已写入长期印象。' : (r.rejected === 'duplicate' ? '跟已有印象很像，没有重复添加。' : '');
    }
    if (input) input.value = '';
    persist();
    renderMemoryBook();
    return;
  }
  const text = MemoryKit.cleanText(input ? input.value : '');
  if (!text) return;
  const source = ($('#mbAddSource') && $('#mbAddSource').value) || 'user';
  const scope = ($('#mbAddScope') && $('#mbAddScope').value) || 'group';
  const type = ($('#mbAddType') && $('#mbAddType').value) || 'fact';
  const group = getGroup(state.data.activeGroupId);
  const payload = { text, source, scope, type };
  if (group && (scope === 'group' || scope === 'private' || scope === 'self')) {
    payload.conversationId = group.id;
  }
  // 决定类型可填简单 decision
  if (type === 'decision') {
    const df = window.AskUI ? await AskUI.form({ title: '记一个决定', hint: '点「取消」也会照常记下这条，只是不填决定细节。', fields: [{ key: 'chosen', label: '定了什么？', value: text }, { key: 'rejected', label: '放弃了什么？（可空，多个用顿号分隔）', value: '' }, { key: 'reason', label: '原因？（可空）', value: '', multiline: true, rows: 2 }] }) : null;
    const chosen = df && df.chosen;
    if (chosen) {
      const rejected = df.rejected;
      const reason = df.reason;
      payload.decision = {
        chosen: MemoryKit.cleanText(chosen),
        rejected: rejected ? rejected.split(/[、,，]/).map((x) => MemoryKit.cleanText(x)).filter(Boolean) : [],
        reason: reason ? MemoryKit.cleanText(reason) : ''
      };
    }
  }
  if(scope==='private')Object.assign(payload,{privateOnly:false,shareWithGroups:true,privacyVersion:1});
  if(scope==='self')Object.assign(payload,{privateOnly:false,shareWithGroups:false,privacyVersion:1});
  const r = MemoryKit.addMemory(getMemories(aiId), payload, now(), {
    allowRevive: true,
    tombstones: getTombstones(aiId)
  });
  const st = $('#mbAddStatus');
  if (st) {
    if (r.added) st.textContent = r.ephemeral ? '已记为本次例外。' : '';
    else if (r.rejected === 'tombstone') st.textContent = '这条以前删过；请用「记住……」再说一次才能重新记下。';
    else st.textContent = '已有相近的记忆，没有重复添加。';
  }
  if (input) input.value = '';
  const sel = $('#mbAddSource');
  if (sel) sel.value = 'user';
  persist();
  renderMemoryBook();
}
  A.features.memoryActions = { ensureMemoryData, getCandidates, getImpressions, getMemoryMeta, handleRememberCommand, batchMemoryAction, openMemoryBook, closeMemoryBook, findCandidate, removeCandidate, confirmCandidate, confirmAllCandidates, ignoreAllCandidates, addMemoryManually };
})();
