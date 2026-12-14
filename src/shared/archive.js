/* 模块10：本地项目归档、隐私、删除后的上下文隔离。原文不删除，普通召回不读归档。 */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./privacy') : root.PrivacyKit);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ArchiveKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PrivacyKit) {
  const id = () => 'ar_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const norm = (t) =>
    String(t || '')
      .replace(/[\s，,。.!！?？；;：:「」“”]/g, '')
      .toLowerCase();
  const confidential = (t) =>
    /别在群里说|不要在群里说|别告诉群里|保密|这个私密|仅限私聊|只在私聊/.test(String(t || ''));
  function ensure(data) {
    if (!Array.isArray(data.projectArchives)) data.projectArchives = [];
  }
  function migratePrivacy(data) {
    let n = 0;
    Object.values(data.memories || {})
      .concat(Object.values(data.memoryCandidates || {}))
      .forEach((list) =>
        (list || []).forEach((m) => {
          if (m.scope === 'private' && !m.privacyVersion) {
            m.privateOnly = true;
            m.shareWithGroups = false;
            m.privacyVersion = 1;
            m.privacyMigrationNote = '旧私聊记忆默认保密，手动点允许带进群才共享';
            n++;
          }
        }),
      );
    return n;
  }
  function privacyFor(group, message) {
    return PrivacyKit.flags(group, message);
  }
  function activeMessages(data, group) {
    const all = Object.values(data.memories || {}).flat();
    const tombs = Object.values(data.memoryTombstones || {}).flat();
    const blocked = all.filter(
      (m) =>
        m.archived ||
        (group.kind !== 'dm' &&
          (m.privateOnly || m.privateMessageIds?.length || (m.scope === 'private' && !m.shareWithGroups))),
    );
    const ids = new Set(
      blocked
        .map((m) => m.id)
        .concat(tombs.map((t) => t.memoryId))
        .filter(Boolean),
    );
    const sources = new Set(
      blocked
        .map((m) => m.sourceRef?.messageId)
        .concat(tombs.filter((t) => !t.conversationId || t.conversationId === group.id).map((t) => t.messageId))
        .filter(Boolean),
    );
    const sourceTexts = tombs
      .filter((t) => !t.conversationId || t.conversationId === group.id)
      .map((t) => norm(t.text))
      .filter((t) => t.length >= 4);
    const messages = group.messages || [];
    const badTurns = new Set(
      messages
        .filter((m) => sources.has(m.id) || (m.recalledMemoryIds || []).some((x) => ids.has(x)))
        .map((m) => m.turnId || m.id),
    );
    return messages.filter(
      (m) =>
        PrivacyKit.visibleMessage(m, group) &&
        !m.archiveCommand &&
        !m.archiveId &&
        !sources.has(m.id) &&
        !badTurns.has(m.turnId || m.id) &&
        !(m.recalledMemoryIds || []).some((x) => ids.has(x)) &&
        !(group.kind !== 'dm' && m.privateOnly) &&
        !sourceTexts.some((t) => norm(m.content).includes(t)),
    );
  }
  function invalidateDigest(data) {
    (data.groups || []).forEach((g) => {
      g.contextDigest = null;
    });
  }
  function confidentialLast(data, group, text, currentMessage) {
    const result = PrivacyKit.confidentialLast(data, group, text, currentMessage);
    if (result) invalidatePrivateSummaries(data);
    return result;
  }
  function parseCommand(text) {
    const t = String(text || '').trim();
    let m = t.match(/^(?:请|帮我)?重启[：:\s]*(.{1,30}?)(?:项目)?[。！!]?$/);
    if (m) return { action: 'restart', name: m[1].trim() };
    m = t.match(/^(?:把|请把|帮我把)?(.{1,30}?)(?:项目)?(?:先|暂时|已)?(?:归档|搁置|封存)(?:了)?[。！!]?$/);
    if (m) return { action: 'archive', name: m[1].trim(), status: '已搁置' };
    m = t.match(/^(?:把|请把|帮我把)?(.{1,30}?)项目(?:先|暂时|已)?已完成(?:了)?[。！!]?$/);
    if (m) return { action: 'archive', name: m[1].trim(), status: '已完成' };
    m = t.match(/^(?:归档|搁置)[：:\s]*(.{1,30}?)(?:项目)?[。！!]?$/);
    return m ? { action: 'archive', name: m[1].trim(), status: '已搁置' } : null;
  }
  function archiveProject(data, group, input) {
    ensure(data);
    const eligible = (group.messages || []).filter((m) => !m.archiveId && !m.streaming && m.id !== input.commandId);
    const a = {
      id: id(),
      name: String(input.name || group.name).slice(0, 30),
      status: input.status === '已完成' ? '已完成' : '已搁置',
      summary: String(input.summary || '保留原文，重启时核对最后进展').slice(0, 400),
      restartEntry: String(input.restartEntry || '先查看历史与最后未完成项，再确认下一步').slice(0, 180),
      groupId: group.id,
      createdAt: Date.now(),
      messageIds: eligible.map((m) => m.id),
      memoryRefs: [],
      check: input.check || { ok: false, reason: '使用原文摘录' },
      active: false,
    };
    eligible.forEach((m) => {
      m.archiveId = a.id;
    });
    Object.entries(data.memories || {}).forEach(([ai, list]) =>
      (list || []).forEach((m) => {
        if (!m.archived && (m.conversationId === group.id || String(m.text || '').includes(a.name))) {
          m.archived = true;
          m.archiveId = a.id;
          a.memoryRefs.push({ ai, id: m.id });
        }
      }),
    );
    a.candidates = [];
    Object.entries(data.memoryCandidates || {}).forEach(([ai, list]) => {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].conversationId === group.id) {
          a.candidates.push({ ai, candidate: list[i] });
          list.splice(i, 1);
        }
      }
    });
    data.projectArchives.push(a);
    group.contextDigest = null;
    group.restartedArchiveId = null;
    return a;
  }
  function restartProject(data, group, name) {
    ensure(data);
    const a = [...data.projectArchives].reverse().find((a) => a.groupId === group.id && a.name === name);
    if (!a) return null;
    (group.messages || []).forEach((m) => {
      if (m.archiveId === a.id) delete m.archiveId;
    });
    Object.values(data.memories || {}).forEach((list) =>
      (list || []).forEach((m) => {
        if (m.archiveId === a.id) {
          m.archived = false;
          delete m.archiveId;
        }
      }),
    );
    (a.candidates || []).forEach(({ ai, candidate }) => {
      const deleted = (data.memoryTombstones?.[ai] || []).some((t) => norm(t.text) === norm(candidate.text));
      if (!deleted) {
        if (!data.memoryCandidates[ai]) data.memoryCandidates[ai] = [];
        if (!data.memoryCandidates[ai].some((c) => c.id === candidate.id)) data.memoryCandidates[ai].push(candidate);
      }
    });
    a.active = true;
    a.status = '已重启';
    a.restartedAt = Date.now();
    group.restartedArchiveId = a.id;
    group.contextDigest = null;
    return a;
  }
  function relatedArchive(data, group, text) {
    ensure(data);
    return [...data.projectArchives]
      .reverse()
      .find(
        (a) => a.groupId === group.id && (String(text || '').includes(a.name) || a.id === group.restartedArchiveId),
      );
  }
  function archiveContext(data, group, text) {
    const a = relatedArchive(data, group, text);
    if (!a) return '';
    const base = `【本地项目卡】${a.name}，${a.status}。摘要：${a.summary}。重启入口：${a.restartEntry}。${a.active ? '已重启，可以引用以下原文。' : '未重启，不展开旧细节，也不当作当前待办。'}`;
    if (!a.active) return base;
    const allowed = new Set(activeMessages(data, group).map((m) => m.id));
    const history = (group.messages || []).filter(
      (m) => a.messageIds.includes(m.id) && allowed.has(m.id) && !m.error && m.role !== 'system-note',
    );
    const terms = String(text || '').match(/[\u4e00-\u9fff]{2,}|[a-zA-Z0-9]+/g) || [];
    const keywords = ['预算', '成本', '镜头', '剧本', '角色', '验收', '负责人', '时间', '素材', '配音'].filter((k) =>
      String(text || '').includes(k),
    );
    const relevant = history.filter((m) => keywords.some((k) => String(m.content).includes(k)));
    const picks = [...history.slice(0, 8), ...relevant.slice(-12), ...history.slice(-12)];
    const seen = new Set();
    let out = '';
    for (const m of picks) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      const line = `${m.name || (m.role === 'user' ? '用户' : 'AI')}：${String(m.content || '').slice(0, 450)}\n`;
      if (out.length + line.length > 6500) continue;
      out += line;
    }
    return base + '\n【按原文恢复的细节（有字数预算，其余可在归档本查）】\n' + out;
  }
  function historyForModel(data, group) {
    const visible = activeMessages(data, group).filter((m) => !m.streaming && !m.error);
    return visible.slice(-40);
  }
  function digestSource(data, group) {
    const visible = activeMessages(data, group).filter((m) => !m.streaming && !m.error && m.role !== 'system-note');
    if (visible.length < 80) return [];
    const older = visible.slice(0, -32);
    const through = group.contextDigest?.throughId;
    if (through) {
      const ix = older.findIndex((m) => m.id === through);
      if (ix >= 0) {
        const delta = older.slice(ix + 1);
        return delta.length >= 16 ? delta : [];
      }
    }
    return older;
  }
  function groundedFallback(messages) {
    const rows = (messages || []).filter((m) => m.role !== 'system-note');
    return (
      rows
        .slice(-4)
        .map((m) => `${m.role === 'user' ? '用户' : m.name || 'AI'}原话：${String(m.content || '').slice(0, 70)}`)
        .join('；')
        .slice(0, 400) || '暂无可用原文摘要'
    );
  }
  function sampleMessages(messages) {
    const rows = (messages || []).filter((m) => m.role !== 'system-note' && !m.streaming);
    const sampled = [
      ...rows.slice(0, 3),
      ...rows.filter((m, i) => i % Math.max(1, Math.ceil(rows.length / 15)) === 0),
      ...rows.slice(-12),
    ];
    return sampled
      .filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i)
      .sort((a, b) => rows.indexOf(a) - rows.indexOf(b))
      .slice(-30)
      .map((m) => ({ id: m.id, role: m.role, name: m.name, content: String(m.content || '').slice(0, 900) }));
  }
  function invalidateDerived(data, ids, sourceIds, reason) {
    (data.projectArchives || []).forEach((a) => {
      const g = (data.groups || []).find((g) => g.id === a.groupId);
      const sourceHit = (g?.messages || []).some(
        (m) =>
          a.messageIds.includes(m.id) && (sourceIds.has(m.id) || (m.recalledMemoryIds || []).some((id) => ids.has(id))),
      );
      if ((a.memoryRefs || []).some((r) => ids.has(r.id)) || sourceHit) {
        a.summary = reason + '，仅保留项目状态；详细历史仍本地保存';
        a.restartEntry = '先查看允许使用的历史，再重新确认项目目标和下一步';
        a.summaryInvalidated = true;
      }
    });
    invalidateDigest(data);
  }
  function invalidateDeletedSummaries(data) {
    const tombs = Object.values(data.memoryTombstones || {}).flat();
    invalidateDerived(
      data,
      new Set(tombs.map((t) => t.memoryId)),
      new Set(tombs.map((t) => t.messageId)),
      '关联记忆已删除',
    );
  }
  function invalidatePrivateSummaries(data) {
    const privateRows = Object.values(data.memories || {})
      .flat()
      .filter((m) => m.privateOnly);
    invalidateDerived(
      data,
      new Set(privateRows.map((m) => m.id)),
      new Set(
        privateRows
          .map((m) => m.sourceRef?.messageId)
          .concat((data.groups || []).flatMap((g) => (g.messages || []).filter((m) => m.privateOnly).map((m) => m.id))),
      ),
      '关联记忆已标私密',
    );
  }
  function batchMemories(data, ai, ids, action, MemoryKit) {
    const list = data.memories?.[ai] || [];
    let n = 0;
    for (const mid of [...ids]) {
      const m = list.find((x) => x.id === mid);
      if (!m) continue;
      if (action === 'delete') {
        if (!data.memoryTombstones) data.memoryTombstones = {};
        if (!data.memoryTombstones[ai]) data.memoryTombstones[ai] = [];
        MemoryKit.deleteMemory(list, mid, data.memoryTombstones[ai], data.memoryCandidates?.[ai] || []);
      } else if (action === 'archive') m.archived = true;
      else if (action === 'restore') {
        m.archived = false;
        delete m.archiveId;
      } else if (action === 'private') {
        m.privateOnly = true;
        m.shareWithGroups = false;
        m.privacyVersion = 1;
      } else if (action === 'share') {
        if (m.privateMessageIds?.length) continue;
        m.privateOnly = false;
        m.shareWithGroups = m.scope === 'private';
        m.privacyVersion = 1;
      }
      n++;
    }
    if (action === 'delete') invalidateDeletedSummaries(data);
    else if (action === 'private') invalidatePrivateSummaries(data);
    else invalidateDigest(data);
    return n;
  }
  return {
    ensure,
    confidential,
    migratePrivacy,
    privacyFor,
    activeMessages,
    confidentialLast,
    parseCommand,
    archiveProject,
    restartProject,
    archiveContext,
    historyForModel,
    digestSource,
    groundedFallback,
    sampleMessages,
    batchMemories,
    invalidateDigest,
    invalidateDeletedSummaries,
    invalidatePrivateSummaries,
  };
});
