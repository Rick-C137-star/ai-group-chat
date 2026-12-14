/* 模块12：消息私密标记与可撤销的来源传播。只本地处理，不调用模型。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PrivacyKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const howTo = (t) =>
    /如何|怎么|怎样|在哪|哪里|有没有.{0,8}(功能|标记|私密)|是否.{0,8}(功能|私密)/.test(String(t || ''));
  function command(t) {
    t = String(t || '').trim();
    if (howTo(t)) return null;
    return /^(?:(?:请|麻烦|帮我|请帮我|能不能)[，,\s]*)?(?:把|将)?(?:这句(?:话)?|刚才(?:那句(?:话)?|的话)|上一句|前一句|这条(?:消息)?|这个)?(?:给我)?(?:标(?:记)?(?:为|成)?私密|设(?:置)?为私密|保密|别在群里说|不要在群里说|别告诉群里|仅限私聊|只在私聊)(?:一下|吧|了)?(?:[，,\s]*(?:保密|别在群里说|不要在群里说))*[。！!?？]*$/.test(
      t,
    )
      ? { action: 'private', target: 'previous' }
      : null;
  }
  function inline(t) {
    return (
      !howTo(t) &&
      /别在群里说|不要在群里说|别告诉群里|保密(?:一下|吧|了)?(?:[，,。！!；;？?]|$)|这个私密|仅限私聊|只在私聊/.test(
        String(t || ''),
      )
    );
  }
  const CAPABILITIES =
    '【如何标私密】悬停或右键点“标私密”；也可说“把刚才那句标为私密”。私密只在原私聊中使用，不进群聊或其他会话。群里已看见的内容无法撤回。AI只能以程序回执为已完成证据。';
  function conversation(group, aiName) {
    return group?.kind === 'dm'
      ? `【当前会话类型：私聊】这是用户与${aiName || '该AI'}的一对一私聊，不是群聊。未标私密的记忆默认允许同一AI带进群；标私密后只在此私聊用。不要说“这句已发在群里”。`
      : `【当前会话类型：群聊】用户与本群AI可见。群里标私密不能撤回已见内容，只限制之后使用。`;
  }
  function prompt(group, aiName) {
    return (
      (group ? conversation(group, aiName) : '【当前任务】软件辅助任务，未指定聊天类型，不要猜测。') +
      '\n' +
      CAPABILITIES
    );
  }
  function records(data) {
    return Object.values(data.memories || {})
      .flat()
      .concat(
        Object.values(data.memoryCandidates || {}).flat(),
        (data.projectArchives || []).flatMap((a) => (a.candidates || []).map((x) => x.candidate)),
      );
  }
  function apply(row, root, cid, on) {
    const roots = new Set(row.privateMessageIds || []);
    if (on) {
      if (!roots.size)
        row.privacyBase = {
          privateOnly: !!row.privateOnly,
          shareWithGroups: !!row.shareWithGroups,
          privateConversationId: row.privateConversationId,
        };
      roots.add(root);
      row.privateOnly = true;
      row.shareWithGroups = false;
      row.privateConversationId = cid;
      row.privacyVersion = 1;
      row.privateMessageIds = [...roots];
    } else if (roots.delete(root)) {
      row.privateMessageIds = [...roots];
      if (!roots.size) {
        Object.assign(row, row.privacyBase || { privateOnly: false, shareWithGroups: false });
        delete row.privacyBase;
        if (!row.privateOnly) delete row.privateConversationId;
      }
    }
  }
  function mark(data, group, messageId, on) {
    const target = (group.messages || []).find((m) => m.id === messageId);
    if (!target) return false;
    const root = target.id,
      cid = group.id,
      all = (data.groups || []).flatMap((g) => g.messages || []),
      rows = records(data);
    if (on) {
      const affected = new Set([root]);
      const mi = (group.messages || []).indexOf(target);
      // 后续旧AI回复曾看过此原文，保守隔离，避免从旧回复再抽出秘密。
      (group.messages || [])
        .slice(mi + 1)
        .filter((m) => m.role === 'assistant' || (m.role === 'system-note' && m.memoryNoticeSourceId === root))
        .forEach((m) => affected.add(m.id));
      const memIds = new Set();
      let changed = true;
      while (changed) {
        changed = false;
        for (const m of all) {
          if (affected.has(m.id)) continue;
          if (
            affected.has(m.turnId) ||
            affected.has(m.quote?.messageId) ||
            (m.recalledMemoryIds || []).some((id) => memIds.has(id))
          ) {
            affected.add(m.id);
            changed = true;
          }
        }
        for (const m of rows) {
          if (memIds.has(m.id)) continue;
          const ref = m.sourceRef;
          if (affected.has(ref?.messageId) || (m.conversationId === cid && !ref?.messageId)) {
            memIds.add(m.id);
            apply(m, root, cid, true);
            changed = true;
          }
        }
      }
      for (const m of all) if (affected.has(m.id)) apply(m, root, cid, true);
    } else {
      for (const row of all.concat(rows)) apply(row, root, cid, false);
      // 兼容旧版直接打的消息标记：只取消此消息，不猜测解除其他手工私密记忆。
      if (!target.privateMessageIds?.length) {
        target.privateOnly = false;
        delete target.privateConversationId;
      }
    }
    data.privacyEpoch = (data.privacyEpoch || 0) + 1;
    for (const g of data.groups || []) {
      g.contextDigest = null;
      g.evidence = null;
    }
    return true;
  }
  function confidentialLast(data, group, text, current) {
    if (!inline(text)) return false;
    if (command(text)) {
      const previous = [...(group.messages || [])]
        .reverse()
        .find((m) => m.role === 'user' && m.id !== current.id && !m.privacyCommand);
      if (previous) mark(data, group, previous.id, true);
    }
    mark(data, group, current.id, true);
    return true;
  }
  function flags(group, message) {
    const m = message || {};
    if (m.privateOnly)
      return {
        privateOnly: true,
        shareWithGroups: false,
        privacyVersion: 1,
        privateConversationId: m.privateConversationId || group.id,
        privateMessageIds: m.privateMessageIds || [m.id].filter(Boolean),
        privacyBase: { privateOnly: false, shareWithGroups: group.kind === 'dm' },
      };
    return group.kind === 'dm' ? { privateOnly: false, shareWithGroups: true, privacyVersion: 1 } : {};
  }
  function quotedMessage(group, user) {
    const qid = user && user.quote && user.quote.messageId;
    if (!qid) return null;
    return ((group && group.messages) || []).find((m) => m && m.id === qid) || null;
  }
  function turnPrivate(group, user) {
    if (!user) return false;
    if (user.privateOnly) return true;
    const q = quotedMessage(group, user);
    return !!(q && q.privateOnly);
  }

  function visibleMessage(m, group) {
    if (m.privacyCommand) return false;
    if (!m.privateOnly) return true;
    return group.kind === 'dm' && (m.privateConversationId || group.id) === group.id;
  }
  function confirmation(group, on) {
    return on
      ? group.kind === 'dm'
        ? '已标为私密，只在这个私聊里用'
        : '群里成员已经看到，但以后不再带进其他群和记忆；不会撤回已见内容。'
      : '已取消这条消息的私密标记；单独标私密的记忆仍保密。';
  }
  return {
    howTo,
    command,
    inline,
    CAPABILITIES,
    conversation,
    prompt,
    mark,
    flags,
    confidentialLast,
    visibleMessage,
    confirmation,
    quotedMessage,
    turnPrivate,
  };
});
