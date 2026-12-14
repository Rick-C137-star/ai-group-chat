/* CAS-18：A01/A02/A03 幂等补种。版本标记一旦写下，用户删除的成员不会被复活。不改现有成员与聊天。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MemberSeedKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const SEEDED_A01_A03_VERSION = 1;
  const SEEDED_BUTLER_VERSION = 2;
  const XAI_BASE = 'https://api.x.ai/v1';
  const XAI_CHAT_MODEL = 'grok-4.7';
  const DEEPSEEK_BASE = 'https://api.deepseek.com';
  const DEEPSEEK_FLASH_MODEL = 'deepseek-flash';
  const DEEPSEEK_PRO_MODEL = 'deepseek-v4-pro';
  const NEUTRAL_COLOR = '#6b7280';
  const NEUTRAL_SYSTEM = '你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。';
  const BUTLER_SYSTEM_LEGACY =
    '你是「管家」。你是中立的信息中转站，不是主讲人。你只做三件事：决定要不要把用户的问题派给其他成员、原样传递各方完整回复、在每轮结束后判断是否已经达成一致或需要用户拍板。不要抢答实质问题，不要站队，不要改写其他成员的原话，不要用自己的长篇分析替代讨论。不要假装自己是人类。';
  const BUTLER_SYSTEM =
    '你是「管家」，本软件的主 AI 智能体。你负责决策、组织评审团、调用成员、执行老板交办的事，对老板负责。程序只是你的工具，不替你判断。不要假装自己是人类。';
  const BUTLER_ROUTE_GROK_VERSION = 1;
  const BUTLER_MEMBER = {
    id: 'butler',
    name: '管家',
    short: 'B00',
    provider: 'xai',
    model: XAI_CHAT_MODEL,
    baseURL: XAI_BASE,
  };

  const SEED_MEMBERS = [
    { id: 'A01', name: 'A01', short: 'A01', provider: 'xai', model: XAI_CHAT_MODEL, baseURL: XAI_BASE },
    { id: 'A02', name: 'A02', short: 'A02', provider: 'deepseek', model: DEEPSEEK_FLASH_MODEL, baseURL: DEEPSEEK_BASE },
    { id: 'A03', name: 'A03', short: 'A03', provider: 'deepseek', model: DEEPSEEK_PRO_MODEL, baseURL: DEEPSEEK_BASE },
  ];

  function normalizeProvider(p) {
    const s = String(p || '')
      .trim()
      .toLowerCase();
    if (s === 'grok' || s === 'x-ai' || s === 'x.ai') return 'xai';
    return s;
  }

  function hasId(list, id) {
    return (list || []).some(function (a) {
      return a && a.id === id;
    });
  }

  function ensureMembers(data) {
    const out = { changed: false, added: [], skipped: [], versionMarked: false };
    if (!data || typeof data !== 'object') return out;
    if ((data.seededA01A03Version || 0) >= SEEDED_A01_A03_VERSION) {
      out.alreadySeeded = true;
      return out;
    }
    if (!Array.isArray(data.customAis)) data.customAis = [];
    if (!data.aiProfiles || typeof data.aiProfiles !== 'object') data.aiProfiles = {};
    const retired = new Set((data.retiredAiIds || []).filter(Boolean));
    SEED_MEMBERS.forEach(function (spec) {
      if (retired.has(spec.id)) {
        out.skipped.push({ id: spec.id, reason: 'retired' });
        return;
      }
      if (hasId(data.customAis, spec.id)) {
        out.skipped.push({ id: spec.id, reason: 'exists' });
        return;
      }
      data.customAis.push({
        id: spec.id,
        name: spec.name,
        short: spec.short,
        color: NEUTRAL_COLOR,
        title: '',
        dept: '',
        reportsTo: '',
        duty: '',
        system: NEUTRAL_SYSTEM,
        createdAt: Date.now(),
      });
      const p = data.aiProfiles[spec.id] || (data.aiProfiles[spec.id] = {});
      if (!p.displayName) p.displayName = spec.name;
      if (!p.avatarText) p.avatarText = spec.short;
      if (p.remark == null) p.remark = '';
      if (p.title == null) p.title = '';
      if (p.dept == null) p.dept = '';
      if (p.duty == null) p.duty = '';
      if (p.selfIntro == null) p.selfIntro = '';
      out.added.push(spec.id);
    });
    data.seededA01A03Version = SEEDED_A01_A03_VERSION;
    out.versionMarked = true;
    out.changed = true;
    return out;
  }

  function ensureRoutes(cfg) {
    const out = { changed: false, added: [], skipped: [] };
    if (!cfg || typeof cfg !== 'object') return out;
    if (!cfg.aiModels || typeof cfg.aiModels !== 'object') cfg.aiModels = {};
    SEED_MEMBERS.forEach(function (spec) {
      const old = cfg.aiModels[spec.id];
      if (old && old.provider) {
        out.skipped.push({ id: spec.id, reason: 'exists' });
        return;
      }
      cfg.aiModels[spec.id] = {
        provider: spec.provider,
        model: spec.model,
        baseURL: spec.baseURL,
        apiKey: '',
        imageModel: '',
        imageBaseURL: '',
      };
      out.added.push(spec.id);
      out.changed = true;
    });
    if (!cfg.xaiModel) {
      cfg.xaiModel = XAI_CHAT_MODEL;
      out.changed = true;
    }
    return out;
  }

  function ensureButlerMember(data) {
    const out = { changed: false, added: [], skipped: [], versionMarked: false };
    if (!data || typeof data !== 'object') return out;
    if ((data.seededButlerVersion || 0) >= SEEDED_BUTLER_VERSION) {
      out.alreadySeeded = true;
      return out;
    }
    if (!Array.isArray(data.customAis)) data.customAis = [];
    if (!data.aiProfiles || typeof data.aiProfiles !== 'object') data.aiProfiles = {};
    const retired = new Set((data.retiredAiIds || []).filter(Boolean));
    const spec = BUTLER_MEMBER;
    if (retired.has(spec.id)) {
      out.skipped.push({ id: spec.id, reason: 'retired' });
    } else if (hasId(data.customAis, spec.id)) {
      const existing = data.customAis.find(function (a) {
        return a && a.id === spec.id;
      });
      const sys = existing && String(existing.system || '');
      if (existing && (!sys || sys === BUTLER_SYSTEM_LEGACY || sys.indexOf('信息中转站') >= 0)) {
        existing.system = BUTLER_SYSTEM;
        existing.isButler = true;
        existing.roleType = 'butler';
        out.changed = true;
        out.upgraded = true;
      } else {
        out.skipped.push({ id: spec.id, reason: 'exists' });
      }
    } else {
      data.customAis.push({
        id: spec.id,
        name: spec.name,
        short: spec.short,
        color: '#5b8cde',
        title: '',
        dept: '',
        reportsTo: '',
        duty: '',
        system: BUTLER_SYSTEM,
        isButler: true,
        roleType: 'butler',
        createdAt: Date.now(),
      });
      const p = data.aiProfiles[spec.id] || (data.aiProfiles[spec.id] = {});
      if (!p.displayName) p.displayName = spec.name;
      if (!p.avatarText) p.avatarText = spec.short;
      if (p.remark == null) p.remark = '';
      if (p.title == null) p.title = '';
      if (p.dept == null) p.dept = '';
      if (p.duty == null) p.duty = '';
      if (p.selfIntro == null) p.selfIntro = '';
      out.added.push(spec.id);
      out.changed = true;
    }
    data.seededButlerVersion = SEEDED_BUTLER_VERSION;
    out.versionMarked = true;
    if (out.added.length) out.changed = true;
    return out;
  }

  function isOldButlerDeepseekDefault(row) {
    if (!row) return false;
    const p = normalizeProvider(row.provider);
    const m = String(row.model || '').trim();
    return p === 'deepseek' && (m === DEEPSEEK_FLASH_MODEL || m === 'deepseek-flash');
  }

  function applyButlerGrokRoute(cfg, keep) {
    const spec = BUTLER_MEMBER;
    cfg.aiModels[spec.id] = {
      provider: spec.provider,
      model: spec.model,
      baseURL: spec.baseURL,
      apiKey: (keep && keep.apiKey) || '',
      imageModel: (keep && keep.imageModel) || '',
      imageBaseURL: (keep && keep.imageBaseURL) || '',
    };
    cfg.butlerRouteGrokVersion = BUTLER_ROUTE_GROK_VERSION;
  }

  function ensureButlerRoute(cfg) {
    const out = { changed: false, added: [], skipped: [], upgraded: false };
    if (!cfg || typeof cfg !== 'object') return out;
    if (!cfg.aiModels || typeof cfg.aiModels !== 'object') cfg.aiModels = {};
    const spec = BUTLER_MEMBER;
    const old = cfg.aiModels[spec.id];
    if (old && old.provider) {
      const alreadyGrok =
        normalizeProvider(old.provider) === 'xai' && String(old.model || '').trim() === XAI_CHAT_MODEL;
      if (alreadyGrok) {
        if ((cfg.butlerRouteGrokVersion || 0) < BUTLER_ROUTE_GROK_VERSION) {
          cfg.butlerRouteGrokVersion = BUTLER_ROUTE_GROK_VERSION;
          out.changed = true;
          out.versionMarked = true;
        } else {
          out.skipped.push({ id: spec.id, reason: 'exists' });
        }
        return out;
      }
      if ((cfg.butlerRouteGrokVersion || 0) < BUTLER_ROUTE_GROK_VERSION && isOldButlerDeepseekDefault(old)) {
        applyButlerGrokRoute(cfg, old);
        out.changed = true;
        out.upgraded = true;
        out.added.push(spec.id);
        return out;
      }
      out.skipped.push({ id: spec.id, reason: 'exists' });
      return out;
    }
    applyButlerGrokRoute(cfg, null);
    out.added.push(spec.id);
    out.changed = true;
    return out;
  }

  return {
    SEEDED_A01_A03_VERSION: SEEDED_A01_A03_VERSION,
    SEEDED_BUTLER_VERSION: SEEDED_BUTLER_VERSION,
    XAI_BASE: XAI_BASE,
    XAI_CHAT_MODEL: XAI_CHAT_MODEL,
    DEEPSEEK_BASE: DEEPSEEK_BASE,
    DEEPSEEK_FLASH_MODEL: DEEPSEEK_FLASH_MODEL,
    DEEPSEEK_PRO_MODEL: DEEPSEEK_PRO_MODEL,
    SEED_MEMBERS: SEED_MEMBERS,
    normalizeProvider: normalizeProvider,
    ensureMembers: ensureMembers,
    ensureRoutes: ensureRoutes,
    ensureButlerMember: ensureButlerMember,
    ensureButlerRoute: ensureButlerRoute,
    BUTLER_MEMBER: BUTLER_MEMBER,
    BUTLER_SYSTEM: BUTLER_SYSTEM,
    BUTLER_SYSTEM_LEGACY: BUTLER_SYSTEM_LEGACY,
    BUTLER_ROUTE_GROK_VERSION: BUTLER_ROUTE_GROK_VERSION,
  };
});
