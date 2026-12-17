/* 一次性身份复位与通讯录增删辅助。页面与测试共用。不改内部成员 id。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IdentityKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const IDENTITY_RESET_VERSION = 1;
  const NEUTRAL_COLOR = '#6b7280';
  const LEGACY_NEUTRAL_SYSTEM =
    '你是「{name}」。群里只有一个真人「平」，其余都是 AI。你会看到完整历史消息。平交给你的事，请你自己完整做好；没有出处的事实不要写，拿不准就直说。你可以给自己取名字、换头像。不要假装自己是人类。';
  const LEGACY_NEUTRAL_SYSTEM_R1 =
    '你是「{name}」。群里只有一个真人「平」，其余都是 AI。你会看到完整历史消息。请根据平刚刚说的话来回应。只有平当前这句里真正提出的事，才需要你自己做好；这句如果只是打招呼、表情，或并没有要求继续，不必把历史里没做完的话题当成当前任务。没有出处的事实不要写，拿不准就直说。你可以给自己取名字、换头像。不要假装自己是人类。';
  const LEGACY_NEUTRAL_SYSTEM_R2 =
    '你是「{name}」。群里只有一个真人「平」，其余都是 AI。你会看到完整历史消息。请根据平刚刚说的话来回应。没有出处的事实不要写，拿不准就直说。你可以给自己取名字、换头像。不要假装自己是人类。';
  const LEGACY_NEUTRAL_SYSTEM_R3 =
    '你是「{name}」。对话里会标明用户与各位 AI。没有出处的事实不要写，拿不准就直说。不要假装自己是人类。';
  const NEUTRAL_SYSTEM =
    '你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。';
  const NEUTRAL_SYSTEM_VERSION = 5;
  const PRESET_IDS = ['analyst', 'executor', 'critic', 'scribe', 'creative', 'engineer', 'artist', 'cfo', 'data_clerk', 'editor'];

  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function pad(n) { return String(n).padStart(3, '0'); }

  function mergeMembers(presets, custom) {
    const seen = new Set();
    const out = [];
    const list = [].concat(presets || [], custom || []);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || !a.id || seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(a);
    }
    return out;
  }

  function reservedIds(data, presets) {
    const set = new Set();
    (PRESET_IDS || []).forEach(function (id) { set.add(id); });
    ((data && data.retiredAiIds) || []).forEach(function (id) { if (id) set.add(id); });
    mergeMembers(presets, data && data.customAis).forEach(function (a) { if (a && a.id) set.add(a.id); });
    return set;
  }

  function isReserved(data, id, presets) {
    return reservedIds(data, presets).has(id);
  }

  function newMemberId(data, presets, makeId) {
    let id = '';
    let n = 0;
    do {
      id = typeof makeId === 'function' ? makeId() : ('id_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36));
      n++;
    } while (isReserved(data, id, presets) && n < 50);
    if (isReserved(data, id, presets)) throw new Error('无法生成未占用的成员编号');
    return id;
  }

  function numberedNamesFrom(data, presets) {
    const used = new Set();
    const vis = visibleMembers(data, presets);
    vis.forEach(function (ai) {
      const p = (data && data.aiProfiles && data.aiProfiles[ai.id]) || {};
      const name = norm(p.displayName || p.remark || ai.name);
      const m = name.match(/^0*(\d+)$/);
      if (m) used.add(Number(m[1]));
    });
    return used;
  }

  function nextNumberedName(data, presets) {
    const used = numberedNamesFrom(data, presets);
    let n = 1;
    while (used.has(n)) n++;
    return pad(n);
  }

  function visibleMembers(data, presets) {
    const retired = new Set(((data && data.retiredAiIds) || []).filter(Boolean));
    return mergeMembers(presets, data && data.customAis).filter(function (a) { return a && a.id && !retired.has(a.id); });
  }

  function clearRoleFields(prof) {
    prof.remark = '';
    prof.avatarText = prof.displayName || prof.avatarText || '';
    prof.avatarColor = '';
    prof.avatarImage = '';
    prof.title = '';
    prof.dept = '';
    prof.duty = '';
    if ('reportsTo' in prof) prof.reportsTo = '';
  }

  /* 2026-11-25：不再在启动时强制改名编号或清头像，以免覆盖已有称呼。身份复位版本仍标记，避免旧逻辑以后再跑。岗位默认职责由 migrateExecutorPolicy 处理。 */
  function migrateOnce(data, presets) {
    const out = { changed: false, renamed: [], skippedRename: false };
    if (!data || typeof data !== 'object') return out;
    if ((data.identityResetVersion || 0) >= IDENTITY_RESET_VERSION) return out;
    data.identityResetVersion = IDENTITY_RESET_VERSION;
    out.changed = true;
    out.skippedRename = true;
    return out;
  }

  const EXECUTOR_POLICY_VERSION = 1;
  const DEFAULT_DUTY_TEXTS = [
    '拆问题：讲清要点、风险和机会',
    '给可落地的下一步行动',
    '挑漏洞、指出做不到的地方，并给改法',
    '平要求时做总结纪要：结论、分歧、待办',
    '给新颖角度或比喻，并标可不可行',
    '改本软件的代码：修 bug、做改进，并在副本里自测',
    '作图/设计：把群里的内容做成图片、海报、长图、简报图',
    '运营·剪辑：视频策划，写脚本、列分镜、挑素材；成片工具还没有',
    'CTO：管软件开发，在副本里改代码、修 bug、自测，备份后交平验收',
    '运营·美工：作图/设计，把内容做成配图、海报、长图、简报图，保持风格统一',
    '创业·剪辑：视频策划，写脚本、列分镜、挑素材（出片能力后置）',
    'CFO：盯 token 花费，按程序记录说清花在哪，给不降质量的省钱建议',
    '运营·数据专员：把数字算准、讲清楚，写明数据出处和算法口径'
  ].map(norm);

  function isDefaultDuty(text) {
    return DEFAULT_DUTY_TEXTS.indexOf(norm(text)) >= 0;
  }

  /** 一次性：清掉程序默认岗位职责（不再当现行限制注入），保留用户自取的名字、头像、自定义说明和历史。不写聊天正文。 */
  function migrateExecutorPolicy(data) {
    const out = { changed: false, clearedDuties: [], archived: [] };
    if (!data || typeof data !== 'object') return out;
    if ((data.executorPolicyVersion || 0) >= EXECUTOR_POLICY_VERSION) return out;
    if (!data.aiProfiles || typeof data.aiProfiles !== 'object') data.aiProfiles = {};
    if (!data._archivedDefaultDuties || typeof data._archivedDefaultDuties !== 'object') data._archivedDefaultDuties = {};
    Object.keys(data.aiProfiles).forEach(function (id) {
      const prof = data.aiProfiles[id];
      if (!prof || typeof prof !== 'object') return;
      const duty = norm(prof.duty);
      if (duty && isDefaultDuty(duty)) {
        data._archivedDefaultDuties[id] = { duty: prof.duty, title: prof.title || '', dept: prof.dept || '', at: Date.now() };
        prof.duty = '';
        if (norm(prof.title) && /^(CTO|CFO|运营|工程师|美工|剪辑|数据专员)/.test(norm(prof.title))) prof.title = '';
        if (norm(prof.dept)) {
          const d = norm(prof.dept);
          if (/开发|运营|财务|决策/.test(d)) prof.dept = '';
        }
        out.clearedDuties.push(id);
        out.archived.push(id);
      }
    });
    (data.customAis || []).forEach(function (ai) {
      if (!ai || !ai.id) return;
      if (isDefaultDuty(ai.duty)) {
        ai.duty = '';
        ai.title = '';
        ai.dept = '';
        ai.reportsTo = '';
        out.clearedDuties.push(ai.id);
      }
      // 程序默认人设若仍是中性模板以外的岗位稿，换回中性；用户自己改过的 system 不动（无法可靠区分时：仅当 duty 刚被识别为默认时已清）
    });
    data.executorPolicyVersion = EXECUTOR_POLICY_VERSION;
    out.changed = true;
    return out;
  }


  function fillSystemName(tpl, name) {
    return String(tpl == null ? '' : tpl).split('{name}').join(name == null ? '' : String(name));
  }

  function normalizeSystemTemplate(text) {
    return norm(String(text == null ? '' : text)).replace(/^你是「[^」]+」。/, '你是「{name}」。');
  }

  function isLegacyNeutralSystem(text) {
    const t = normalizeSystemTemplate(text);
    if (!t) return false;
    const known = [LEGACY_NEUTRAL_SYSTEM, LEGACY_NEUTRAL_SYSTEM_R1, LEGACY_NEUTRAL_SYSTEM_R2, LEGACY_NEUTRAL_SYSTEM_R3, NEUTRAL_SYSTEM].map(norm);
    return known.indexOf(t) >= 0;
  }

  /* 发送时把程序旧默认人设换成新口径；用户自己改过的说明原样保留。不改磁盘里的成员档案。 */
  function effectiveSystem(ai) {
    const name = ai && ai.name ? String(ai.name) : '{name}';
    const raw = ai && ai.system != null ? String(ai.system) : '';
    if (!norm(raw) || isLegacyNeutralSystem(raw)) return fillSystemName(NEUTRAL_SYSTEM, name);
    return raw.indexOf('{name}') >= 0 ? fillSystemName(raw, name) : raw;
  }


  /* 只把程序自己写入的旧默认人设更新成现行口径；用户自写说明不动。不改聊天正文和密钥。 */
  function migrateNeutralSystemTemplates(data, presets) {
    const out = { changed: false, updated: [] };
    if (!data || typeof data !== 'object') return out;
    if ((data.neutralSystemVersion || 0) >= NEUTRAL_SYSTEM_VERSION) return out;
    const list = mergeMembers(presets || neutralPresets(), data.customAis);
    list.forEach(function (ai) {
      if (!ai || !isLegacyNeutralSystem(ai.system)) return;
      if (norm(normalizeSystemTemplate(ai.system)) === norm(NEUTRAL_SYSTEM)) return;
      ai.system = NEUTRAL_SYSTEM;
      out.updated.push(ai.id);
      out.changed = true;
    });
    data.neutralSystemVersion = NEUTRAL_SYSTEM_VERSION;
    return out;
  }

  function neutralizeCustom(ai, name) {
    const label = name || (ai && ai.name) || '001';
    return Object.assign({}, ai, {
      name: label,
      short: label,
      color: NEUTRAL_COLOR,
      title: '',
      dept: '',
      reportsTo: '',
      duty: '',
      system: NEUTRAL_SYSTEM
    });
  }

  function retireMember(data, id, presets) {
    if (!data || !id) return { ok: false, error: '没有要删除的成员' };
    if (!Array.isArray(data.retiredAiIds)) data.retiredAiIds = [];
    const found = mergeMembers(presets || neutralPresets(), data.customAis).some(function (a) { return a && a.id === id; });
    if (!found && data.retiredAiIds.indexOf(id) < 0) return { ok: false, error: '通讯录里没有这个成员' };
    if (data.retiredAiIds.indexOf(id) < 0) data.retiredAiIds.push(id);
    if (Array.isArray(data.customAis)) data.customAis = data.customAis.filter(function (a) { return !a || a.id !== id; });
    return { ok: true, id: id };
  }

  function neutralPresets() {
    return PRESET_IDS.map(function (id, i) {
      const name = pad(i + 1);
      return {
        id: id,
        title: '',
        dept: '',
        reportsTo: '',
        duty: '',
        name: name,
        short: name,
        color: NEUTRAL_COLOR,
        system: NEUTRAL_SYSTEM
      };
    });
  }

  function memberCode(ai) {
    if (!ai) return '';
    const cands = [ai.originalName, ai.short, ai.name].concat(Array.isArray(ai.aliases) ? ai.aliases : []);
    for (let i = 0; i < cands.length; i++) {
      const m = norm(cands[i]).match(/^0*(\d+)$/);
      if (m) return pad(Number(m[1]));
    }
    const idx = PRESET_IDS.indexOf(ai.id);
    if (idx >= 0) return pad(idx + 1);
    return '';
  }

  function memberNick(ai) {
    return norm((ai && (ai.name || ai.originalName)) || '');
  }

  function sameNumber(nick, code) {
    if (!nick || !code) return !nick || !code;
    if (nick === code) return true;
    const a = nick.match(/^0*(\d+)$/);
    return !!(a && Number(a[1]) === Number(code));
  }

  /** 通讯录下拉统一文案：昵称（编号）；昵称本身就是编号时不写成 006（006）。 */
  function formatMemberLabel(ai, opts) {
    const o = opts || {};
    const nick = memberNick(ai);
    const code = memberCode(ai);
    const dup = sameNumber(nick, code);
    let core;
    if (!nick && !code) core = (ai && ai.id) || '';
    else if (!nick) core = code;
    else if (!code || dup) core = nick;
    else core = nick + '（' + code + '）';
    if (o.nonEngineer) {
      if (nick && code && !dup) core = nick + '（' + code + ' · 非工程师职责）';
      else core = core + '（非工程师职责）';
    }
    return core;
  }

  function engineerSelectModel(members, engineerId, isEngineerFn) {
    const list = (members || []).filter((a) => a && a.id);
    const cur = engineerId || '';
    const still = list.some((a) => a.id === cur);
    const options = list.map((a) => ({
      value: a.id,
      label: formatMemberLabel(a, { nonEngineer: typeof isEngineerFn === 'function' ? !isEngineerFn(a) : false })
    }));
    return { options: options, missing: !!(cur && !still), selected: still ? cur : '', engineerId: cur };
  }

  return {
    IDENTITY_RESET_VERSION: IDENTITY_RESET_VERSION,
    NEUTRAL_COLOR: NEUTRAL_COLOR,
    NEUTRAL_SYSTEM: NEUTRAL_SYSTEM,
    PRESET_IDS: PRESET_IDS,
    pad: pad,
    mergeMembers: mergeMembers,
    reservedIds: reservedIds,
    isReserved: isReserved,
    newMemberId: newMemberId,
    nextNumberedName: nextNumberedName,
    visibleMembers: visibleMembers,
    migrateOnce: migrateOnce,
    migrateExecutorPolicy: migrateExecutorPolicy,
    migrateNeutralSystemTemplates: migrateNeutralSystemTemplates,
    NEUTRAL_SYSTEM_VERSION: NEUTRAL_SYSTEM_VERSION,
    LEGACY_NEUTRAL_SYSTEM_R1: LEGACY_NEUTRAL_SYSTEM_R1,
    LEGACY_NEUTRAL_SYSTEM_R2: LEGACY_NEUTRAL_SYSTEM_R2,
    LEGACY_NEUTRAL_SYSTEM_R3: LEGACY_NEUTRAL_SYSTEM_R3,
    isDefaultDuty: isDefaultDuty,
    EXECUTOR_POLICY_VERSION: EXECUTOR_POLICY_VERSION,
    neutralizeCustom: neutralizeCustom,
    retireMember: retireMember,
    neutralPresets: neutralPresets,
    LEGACY_NEUTRAL_SYSTEM: LEGACY_NEUTRAL_SYSTEM,
    fillSystemName: fillSystemName,
    isLegacyNeutralSystem: isLegacyNeutralSystem,
    effectiveSystem: effectiveSystem,
    memberCode: memberCode,
    memberNick: memberNick,
    formatMemberLabel: formatMemberLabel,
    engineerSelectModel: engineerSelectModel
  };
});