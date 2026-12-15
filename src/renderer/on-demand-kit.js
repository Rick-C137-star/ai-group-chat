/* 按需加载技能卡与操作说明书。
   程序只提供可调用的加载途径并执行模型提出的这一次加载，
   不按用户原话里的关键词自动决定加载哪一张技能或哪一份说明书。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.OnDemandKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const GUIDE_TOOL_NAMES = ['list_guides', 'load_guide'];
  const SKILL_TOOL_NAMES = ['list_skills', 'read_skill', 'load_skill'];
  const TOOL_NAMES = GUIDE_TOOL_NAMES.concat(SKILL_TOOL_NAMES);
  const LIST_MAX = 40;
  const LIST_CHARS = 4000;

  const HINT =
    '【技能与说明书】需要某张技能卡或某份操作说明书时，先用 list_skills / list_guides 查阅目录，再用 read_skill 或 load_guide 把全文加载进本轮。程序不会按原话里的关键词自动塞入长文。说明书包括：交付文件、工作说明书、互审、评审团。有一份工作说明书，需要时可以用 list_guides / load_guide 自己加载。';

  const COMPUTER_HINT_HOST =
    '【电脑工具（用户已打开总开关）】需要操作时，在回复里写【电脑:{"do":"shell","cmd":"Get-Date"}】。不能碰本软件的代码/数据目录和配置、密钥（会被拦截）。不要擅自在工作目录（房间）以外写文件或把命令工作目录设到房间以外；这类操作程序会先在对话里请示用户，同意后才做这一次。想改本软件请提【修复提议】。默认操作这台电脑。完整动作、限制和操作目标说明，请用 load_guide 加载「电脑操作」。若这句不需要操作电脑，请直接用自然语言回答。';

  const COMPUTER_HINT_ENGINEER =
    '【电脑工具（用户已打开总开关）】需要操作时，在回复里写【电脑:{"do":"shell","cmd":"Get-Date"}】。不能碰正式老版本、数据目录、配置和密钥。不要擅自在工作目录（房间）以外写文件或把命令工作目录设到房间以外；这类操作程序会先在对话里请示用户，同意后才做这一次。本测试副本里的普通源码可以用电脑工具修改，但改之前程序会在对话里请示；受保护的安全文件仍禁止。默认操作这台电脑。完整动作、限制和操作目标说明，请用 load_guide 加载「电脑操作」。若这句不需要操作电脑，请直接用自然语言回答。';

  const COMPUTER_HINT_OMARCHY_BIT = '当前设置已选「Omarchy 隔离桌面」，文件和命令走虚拟机。';

  function pick(name) {
    if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
    if (typeof window !== 'undefined' && window[name]) return window[name];
    return null;
  }

  function str(v) {
    return String(v == null ? '' : v).trim();
  }

  function norm(s) {
    return str(s).toLowerCase().replace(/\s+/g, '');
  }

  function openaiDef(name, description, properties, required) {
    return {
      type: 'function',
      function: {
        name: name,
        description: description,
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: properties || {},
          required: required || []
        }
      }
    };
  }

  const TOOL_DEFS = [
    openaiDef('list_guides', 'List the short catalog of operation manuals (guides). Returns titles and one-line summaries only, not the full text.', {
      keyword: { type: 'string', description: 'Optional filter; leave empty to list all guides.' }
    }, []),
    openaiDef('load_guide', 'Load the full text of one operation manual into this turn. Choose by id or exact title from list_guides. The program will not pick a manual from keywords in the user message.', {
      id: { type: 'string', description: 'Guide id, preferred (deliver, work, review, review-panel).' },
      title: { type: 'string', description: 'Or the exact title, such as 交付文件 / 改进本软件 / 图表格式 / 电脑操作 / 工作说明书.' }
    }, []),
    openaiDef('list_skills', 'List skill cards this assistant is allowed to see (title, id, when-to-use). Does not return full steps. Use read_skill to load one.', {
      keyword: { type: 'string', description: 'Optional filter; leave empty to list visible skills.' },
      category: { type: 'string', description: 'Optional category name or path.' },
      categoryId: { type: 'string', description: 'Optional category id.' }
    }, []),
    openaiDef('read_skill', 'Load the full text of one skill card into this turn. Choose by id or exact title from list_skills. The program will not auto-pick a skill from keywords in the user message.', {
      id: { type: 'string', description: 'Skill id, preferred.' },
      title: { type: 'string', description: 'Or the exact title. If several share the title, use id.' }
    }, []),
    openaiDef('load_skill', 'Same as read_skill: load one skill card into this turn by id or exact title.', {
      id: { type: 'string', description: 'Skill id, preferred.' },
      title: { type: 'string', description: 'Or the exact title.' }
    }, [])
  ];

  const BUTLER_TOOL_DEFS = [
    {
      name: 'list_guides',
      description: '列出程序提供的操作说明书目录（只有标题和一句说明，不是全文）。需要时再 load_guide。不是技能卡，也不能改这份清单。',
      parameters: { keyword: '可选，过滤' }
    },
    {
      name: 'load_guide',
      description: '把一份操作说明书的全文加载进本轮。请用 id 或精确标题，不要让程序按用户原话里的关键词自行挑选。',
      parameters: { id: '说明书 id，优先：deliver / work / review / review-panel', title: '或精确标题：交付文件 / 工作说明书 / 互审（提问代理） / 评审团' }
    }
  ];

  function isEngineerAi(ai) {
    const R = pick('RepairKit');
    return !!(R && typeof R.isEngineer === 'function' && R.isEngineer(ai));
  }

  function computerHint(opts) {
    const o = opts || {};
    const C = pick('ComputerUI');
    if (C && typeof C.promptHint === 'function') {
      const live = C.promptHint(o.ai);
      if (typeof live === 'string') return live;
    }
    if (o.enabled === false || o.computerOn === false) return '';
    const target = o.target || (C && typeof C.getTarget === 'function' && C.getTarget()) || 'host';
    let text = isEngineerAi(o.ai) || o.engineer ? COMPUTER_HINT_ENGINEER : COMPUTER_HINT_HOST;
    if (target === 'omarchy') {
      text = text.replace('默认操作这台电脑。', COMPUTER_HINT_OMARCHY_BIT);
    }
    return text;
  }

  function hint(opts) {
    const o = opts || {};
    const parts = [HINT];
    if (o.computer) {
      const c = computerHint(o);
      if (c) parts.push(c);
    }
    return parts.join('\n');
  }

  function guideCatalog(ctx) {
    const D = pick('DeliverKit');
    const A = pick('ArtKit');
    const R = pick('RepairKit');
    const C = pick('ComputerUI');
    const W = pick('WorkGuide');
    const ai = ctx && ctx.ai;
    let computerBody = '';
    if (C && typeof C.promptFor === 'function') computerBody = C.promptFor(ai) || '';
    else if (C && C.PROMPT) computerBody = C.PROMPT;
    const reviewBody = "# 互审：当用户的提问代理（不是主持人，不是裁判）\\n\\n用户平时自己做的事：把 A 的答案复制给 B，加一句「这是 A 写的，你觉得怎么样」，再把 B 的答案复制给 A。\\n你要替他做的是「转述 + 提问」，不是「转发原文」。只黏贴原文，两个 AI 各说各话，形不成对话。\\n\\n## 一次互审的流程\\n1. 用户给题目后，先确认：和谁审（A、B）、谁先出、几轮（默认 3）、用户最想被挑的是什么（可行性/逻辑/数据/替代方案）。\\n2. 先让 A 出方案：用 talk_to_members 发原题，要求 A 给「结论 + 理由 + 关键假设」。\\n3. 拿到 A 的回复后，写给 B 的提问必须包含三样：\\n   - 这是谁写的：「这是 A 刚给的方案」。\\n   - 要 B 做什么：「请挑刺，重点看……（用户关注点）」。\\n   - 用户的补充（如果有）：「用户认为……，请只回应这一点」。\\n   不要只把 A 原文贴给 B，也不要替 A 总结成你自己的观点。\\n4. B 回复后，用同样的方式写给 A：指出 B 的质疑点，请 A 回应、修正或说明不成立的理由。\\n5. 3 轮左右，或用户喊停、或双方不再有新论点时，停。\\n6. 收尾只给「分歧清单」，不替用户下结论。\\n\\n## 提问怎么写（模板）\\n【来自 <谁> 的方案】<只摘要害，标明来源，不加工成你的观点>\\n【请你 <挑刺 / 评估 / 给替代方案>】重点：<用户要的点>\\n【用户补充】<原话转述，没有就不写>\\n不要写「我认为」「所以应该」。\\n\\n## 用户插话时\\n- 用户的原话进下一次提问，标注「用户说：……」。\\n- 用户给了判断，就只问相关的问题，别把用户的判断说成你的。\\n- 用户问中间情况：只说做了几轮、双方各自最强/最弱的一点、还差什么。\\n\\n## 停止与失败\\n- 到轮数 / 用户喊停 / 双方连续两轮重复且没有新论点 → 停。\\n- 某成员失败或超时：如实说「这次没拿到 X 的回复」，不要把失败当观点转述。\\n- 不要自己接着扮演 A 或 B。\\n\\n## 收尾（只给分歧清单）\\n1. 谁主张什么（A/B 各不超过 3 条）\\n2. 争点：谁质疑了哪一点、对方是否回应\\n3. 未解决项\\n4. 一句「以上供你判断，最后方案你定」。";
    return [
      {
        id: 'deliver',
        title: '交付文件',
        aliases: ['交付', '附件', 'deliver'],
        summary: '要给用户可打开的附件时加载。',
        body: (D && D.INSTRUCTIONS) || ''
      },
      {
        id: 'work',
        title: '工作说明书',
        aliases: (W && W.aliases) || ['工作手册', '干活方法', '工作指南', 'work'],
        summary: (W && W.summary) || '需要按规范干活时加载：先看再改、做完验证、失败说清、危险先问。',
        body: (W && W.body) || ''
      },
      {
        id: 'review',
        title: '互审（提问代理）',
        aliases: ['互审', '互相挑刺', '提问代理', '双模型互审', 'review', 'debate'],
        summary: '用户要两个成员互相挑刺、你居中提问时加载：怎么包装问题、怎么带用户补充、几轮停、最后给分歧清单。',
        body: reviewBody
      },
      {
        id: 'review-panel',
        title: '评审团',
        aliases: ['评审团', '评审', 'review-panel', '过评审'],
        summary: '方案或代码改动前，先组织 2-3 名成员评审：怎么发提交物、怎么收结论、不通过怎么改、最多几轮、最终谁拍板。',
        body: '# 评审团（方案/代码改动前先评审）\n\n用户要求：所有方案、代码先给成员评审；不通过继续改；通过后也可再改再评审；最终决定权在管家，用户可随时覆盖。\n\n## 流程\n1. 准备提交物：方案全文，或代码（用 app_read 读、或给出 path + sha256）。\n2. 选 2-3 名评审员（用户指定优先；否则按分工；不要选提交物作者本人）。\n   本软件分工：A01=架构与方案；A02=反方/红队；A03=验收；001=逻辑与证据；工程师=技术与代码；002=业务与用户价值。管家是主 AI 智能体，不做评审投票，只负责组织与最终拍板。\n3. 用 talk_to_members 逐名发评审请求，要求按格式回复：\n   结论：通过 / 有条件通过 / 不通过\n   必须改（带位置）\n   建议改\n   验收方法\n4. 收齐原始回复：\n   - 有「不通过/有条件通过」→ 逐条改 → 重新提交（round+1，附上一轮必须改）。\n   - 全部「通过」→ 你决定放行；用户要求继续改时，改完必须重审。\n   - 乱格式/空/超时 → 不得当通过；重试一次或如实报告。\n5. 在对话里写明：第几轮、各评审员结论、改了哪些、最终决定与理由。\n6. 同一提交物最多 5 轮；超过 5 轮报告用户。\n\n## 禁止\n- 不许伪造评审结论、不许把「没回复」当通过。\n- 不许自己给自己评审。\n- 群聊里要评审时告诉用户「评审在私聊里做」，不要刷群。'
      }
    ];
  }

  function findGuide(input, ctx) {
    const catalog = guideCatalog(ctx);
    const id = norm(input && (input.id || input.guideId || input.name));
    const title = norm(input && (input.title || input.guide || input.manual));
    if (id) {
      const hit = catalog.filter(function (g) {
        return norm(g.id) === id || (g.aliases || []).some(function (a) { return norm(a) === id; });
      });
      if (hit.length === 1) return { ok: true, guide: hit[0] };
      if (hit.length > 1) return { ok: false, error: '有多份说明书符合这个 id，请用精确标题指定。', matches: hit.map(briefGuide) };
    }
    if (title) {
      const exact = catalog.filter(function (g) { return norm(g.title) === title; });
      if (exact.length === 1) return { ok: true, guide: exact[0] };
      const alias = catalog.filter(function (g) {
        return (g.aliases || []).some(function (a) { return norm(a) === title; });
      });
      if (alias.length === 1) return { ok: true, guide: alias[0] };
      if (exact.length + alias.length > 1) {
        return { ok: false, error: '有多份说明书同名，请用 id 指定。', matches: exact.concat(alias).map(briefGuide) };
      }
    }
    if (!id && !title) return { ok: false, error: '请提供说明书 id 或精确标题。可用 list_guides 查看目录。' };
    return { ok: false, error: '找不到这份说明书。可用 list_guides 查看目录后，再用 id 或精确标题加载。' };
  }

  function briefGuide(g) {
    return { id: g.id, title: g.title, summary: g.summary };
  }

  function listGuides(args, ctx) {
    const q = norm(args && (args.keyword || args.query || args.q));
    const rows = guideCatalog(ctx).filter(function (g) {
      if (!q) return true;
      const blob = norm([g.id, g.title, g.summary].concat(g.aliases || []).join(' '));
      return blob.indexOf(q) >= 0;
    }).map(briefGuide);
    if (!rows.length) return { ok: true, text: '没有符合条件的说明书。', guides: [] };
    const lines = rows.map(function (g) {
      return '- ' + g.title + '（id=' + g.id + '）：' + g.summary;
    });
    return {
      ok: true,
      tool: 'list_guides',
      text: '可加载的操作说明书（只有目录，不是全文。需要哪一份再用 load_guide 加载）：\n' + lines.join('\n'),
      guides: rows
    };
  }

  function loadGuide(args, ctx) {
    const found = findGuide(args || {}, ctx);
    if (!found.ok) return { ok: false, tool: 'load_guide', text: found.error, matches: found.matches || [] };
    const g = found.guide;
    const body = str(g.body);
    if (!body) return { ok: false, tool: 'load_guide', text: '「' + g.title + '」这份说明书此刻没有正文。' };
    return {
      ok: true,
      tool: 'load_guide',
      id: g.id,
      title: g.title,
      text: '【已加载说明书：' + g.title + '】\n' + body,
      guide: briefGuide(g)
    };
  }

  function skillContext(ctx) {
    const c = ctx || {};
    const ai = c.ai || {};
    const group = c.group || {};
    return {
      aiId: ai.id || c.aiId || (c.context && c.context.aiId) || '',
      kind: group.kind || (c.context && c.context.kind) || 'group',
      conversationId: group.id || (c.context && c.context.conversationId) || ''
    };
  }

  function listSkills(args, ctx) {
    const S = pick('ShelfKit');
    const shelf = (ctx && ctx.shelf) || (S && typeof S.ensure === 'function' && ctx && ctx.data && S.ensure(ctx.data) && ctx.data.shelf) || null;
    if (!S || !shelf) return { ok: false, tool: 'list_skills', text: '技能书架不可用。' };
    const listed = S.listSkillSummaries(shelf, {
      keyword: args && (args.keyword || args.query),
      category: args && args.category,
      categoryId: args && args.categoryId,
      includePending: false
    });
    if (!listed.ok) return { ok: false, tool: 'list_skills', text: listed.error || '列出技能失败。', matches: listed.matches };
    const vis = (listed.skills || []).filter(function (row) {
      const k = (shelf.skills || []).find(function (x) { return x && x.id === row.id; });
      return k && S.skillVisible(k, skillContext(ctx));
    });
    const rows = vis.slice(0, LIST_MAX);
    if (!rows.length) return { ok: true, tool: 'list_skills', text: '（当前没有可见的已收纳技能）', skills: [] };
    const lines = [];
    let used = 0;
    rows.forEach(function (row) {
      const line = '- 「' + row.title + '」（id=' + row.id + (row.path ? '，' + row.path : '') + (row.trigger ? '；什么时候用：' + row.trigger : '') + '）';
      if (used && used + line.length > LIST_CHARS) return;
      lines.push(line);
      used += line.length + 1;
    });
    const more = vis.length > rows.length || lines.length < vis.length ? '\n（还有未列出的技能，请缩小 keyword 或指定分类后再查。）' : '';
    return {
      ok: true,
      tool: 'list_skills',
      text: '可见技能目录（只有摘要，不是全文。需要哪一张再用 read_skill 或 load_skill 加载）：\n' + lines.join('\n') + more,
      skills: rows
    };
  }

  function readSkill(args, ctx) {
    const S = pick('ShelfKit');
    const shelf = (ctx && ctx.shelf) || null;
    if (!S || !shelf) return { ok: false, tool: 'read_skill', text: '技能书架不可用。' };
    const found = S.findSkillExact(shelf, args || {});
    if (!found.ok) return { ok: false, tool: 'read_skill', text: found.error || '找不到这张技能。', matches: found.matches || [] };
    const k = found.skill;
    if (!S.skillVisible(k, skillContext(ctx))) {
      return { ok: false, tool: 'read_skill', text: '这张技能当前不可见（可能是别人的私有技能、尚未收入，或只在对应私聊里使用）。' };
    }
    if (typeof S.markUsed === 'function') {
      try { S.markUsed(shelf, [k.id]); } catch (e) {}
    }
    if (ctx && ctx.msg) {
      const ids = Array.isArray(ctx.msg.skillIds) ? ctx.msg.skillIds.slice() : [];
      if (ids.indexOf(k.id) < 0) ids.push(k.id);
      ctx.msg.skillIds = ids;
    }
    return {
      ok: true,
      tool: 'read_skill',
      id: k.id,
      title: k.title,
      text: '【已加载技能卡】\n' + S.formatSkill(shelf, k) + '\nid=' + k.id,
      skill: k
    };
  }

  function executeCall(call, ctx) {
    const name = str(call && call.name);
    const args = (call && call.arguments) || {};
    let out;
    if (name === 'list_guides') out = listGuides(args, ctx);
    else if (name === 'load_guide') out = loadGuide(args, ctx);
    else if (name === 'list_skills') out = listSkills(args, ctx);
    else if (name === 'read_skill' || name === 'load_skill') out = readSkill(args, ctx);
    else out = { ok: false, tool: name, text: '未知的加载工具：' + name };
    if (call && call.id) out.id = call.id;
    out.tool = out.tool || name;
    return out;
  }

  function executeCalls(calls, ctx) {
    const results = [];
    const feedback = [];
    const skillIds = [];
    (calls || []).forEach(function (call) {
      const r = executeCall(call, ctx);
      results.push(r);
      feedback.push(r.text || '');
      if (r && r.ok && r.skill && r.skill.id) skillIds.push(r.skill.id);
    });
    return { results: results, feedback: feedback.filter(Boolean).join('\n\n'), skillIds: skillIds };
  }

  function parseJsonish(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    const s = str(raw);
    if (!s) return {};
    try { return JSON.parse(s); } catch (e) {}
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(s.slice(start, end + 1)); } catch (e2) {}
    }
    return { title: s, id: s, keyword: s };
  }

  function parseCalls(content, nativeCalls) {
    const out = [];
    const seen = new Set();
    function push(name, args, raw, id) {
      const n = str(name);
      if (TOOL_NAMES.indexOf(n) < 0) return;
      const a = args && typeof args === 'object' ? args : parseJsonish(args);
      const key = n + ':' + JSON.stringify(a || {}) + ':' + String(id || '');
      if (seen.has(key)) return;
      seen.add(key);
      const item = { name: n, arguments: a || {}, raw: raw || '' };
      if (id) item.id = id;
      out.push(item);
    }
    (nativeCalls || []).forEach(function (c, i) {
      if (!c) return;
      const name = (c.function && c.function.name) || c.name || '';
      const rawArgs = (c.function && c.function.arguments) || c.arguments || '{}';
      push(name, typeof rawArgs === 'string' ? parseJsonish(rawArgs) : rawArgs, rawArgs, c.id || ('load_call_' + Date.now() + '_' + i));
    });
    const tagRe = /<tool\s+name=["'](list_guides|load_guide|list_skills|read_skill|load_skill)["']\s*>([\s\S]*?)<\/tool>/gi;
    let m;
    const text = String(content || '');
    while ((m = tagRe.exec(text))) {
      push(m[1], parseJsonish(m[2]), m[0]);
    }
    return out;
  }

  function nativeCalls(nativeRaw) {
    const out = [];
    (nativeRaw || []).forEach(function (c, i) {
      if (!c) return;
      const name = (c.function && c.function.name) || c.name || '';
      if (TOOL_NAMES.indexOf(name) < 0) return;
      const rawArgs = (c.function && c.function.arguments) || c.arguments || '{}';
      out.push({
        id: c.id || ('load_call_' + Date.now() + '_' + i),
        name: name,
        arguments: typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs || {})
      });
    });
    return out;
  }

  function stripMarkup(content) {
    return String(content || '').replace(/<tool\s+name=["'](list_guides|load_guide|list_skills|read_skill|load_skill)["']\s*>[\s\S]*?<\/tool>/gi, '').trim();
  }

  function toolResultMessage(call, result) {
    const payload = {
      ok: !!(result && result.ok !== false),
      tool: (result && result.tool) || (call && call.name) || '',
      text: (result && result.text) || ''
    };
    if (result && result.id) payload.id = result.id;
    if (result && result.title) payload.title = result.title;
    let content;
    try { content = JSON.stringify(payload); } catch (e) { content = String(payload.text || ''); }
    return { role: 'tool', tool_call_id: call.id, content: content };
  }

  return {
    HINT: HINT,
    COMPUTER_HINT_HOST: COMPUTER_HINT_HOST,
    COMPUTER_HINT_ENGINEER: COMPUTER_HINT_ENGINEER,
    GUIDE_TOOL_NAMES: GUIDE_TOOL_NAMES,
    SKILL_TOOL_NAMES: SKILL_TOOL_NAMES,
    TOOL_NAMES: TOOL_NAMES,
    TOOL_DEFS: TOOL_DEFS,
    BUTLER_TOOL_DEFS: BUTLER_TOOL_DEFS,
    hint: hint,
    computerHint: computerHint,
    guideCatalog: guideCatalog,
    listGuides: listGuides,
    loadGuide: loadGuide,
    findGuide: findGuide,
    listSkills: listSkills,
    readSkill: readSkill,
    executeCall: executeCall,
    executeCalls: executeCalls,
    parseCalls: parseCalls,
    nativeCalls: nativeCalls,
    stripMarkup: stripMarkup,
    toolResultMessage: toolResultMessage
  };
});
