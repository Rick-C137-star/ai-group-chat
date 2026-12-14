/* V1.2 第2步：分类书架 + 技能卡（纯函数，页面、主进程、测试共用）。
   书架只存「索引卡」（标题 + 一句话），全文仍在资料库 / 记忆本 / 技能卡里。
   一条东西有一个主位置，可以再挂多个标签指向别的类；别名做口语映射。
   查找：先判断大类 → 一层层下钻 → 取相邻条目；同时支持标签和关键词搜索。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ShelfKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const VERSION = 1;
  // 召回预算：和资料库一样「少而准」，不是对 AI 发言的限制
  const RECALL_MAX = 3;
  const RECALL_CHARS = 2400;
  const LIFECYCLE = ['proposed', 'trial', 'verified', 'solid', 'corrected', 'retired']; // 第3步：提议 → 试用 → 已验证 → 固化；改做法 → 已矫正（重新验证）；平可废弃
  const LIFECYCLE_LABELS = {
    proposed: '提议',
    trial: '试用',
    verified: '已验证',
    solid: '固化',
    corrected: '已矫正',
    retired: '废弃',
  };
  const SCOPE_LABELS = { company: '全公司共用', ai: '某个 AI 自己的' };

  // 预置四大类（以后可加）。别名用于口语映射和判断大类。
  const DEFAULT_TREE = [
    {
      id: 'cat_math',
      name: '数学',
      aliases: ['数学题', '算数', '计算'],
      children: [
        {
          id: 'cat_math_arith',
          name: '算术',
          aliases: [
            '乘法',
            '除法',
            '加法',
            '减法',
            '乘以',
            '除以',
            '加上',
            '减去',
            '乘法口诀/九九表/小九九',
            '等于多少',
            '算一下',
            '四则运算',
          ],
        },
        { id: 'cat_math_geo', name: '几何', aliases: ['面积', '周长', '体积', '三角形', '角度', '圆形'] },
        {
          id: 'cat_math_stat',
          name: '统计',
          aliases: ['平均数', '百分比', '比例', '增长率', '同比', '环比', '数据分析', '报表'],
        },
      ],
    },
    {
      id: 'cat_chinese',
      name: '语文',
      aliases: ['作文', '写作', '文章'],
      children: [
        {
          id: 'cat_chinese_genre',
          name: '文体',
          aliases: ['记叙文/叙事文', '议论文/论说文', '说明文', '散文', '诗歌/诗', '应用文'],
        },
        { id: 'cat_chinese_rhet', name: '修辞', aliases: ['比喻', '拟人', '排比', '夸张'] },
      ],
    },
    {
      id: 'cat_philo',
      name: '哲学',
      aliases: ['哲理'],
      children: [
        { id: 'cat_philo_lang', name: '语言哲学', aliases: ['维特根斯坦', '语言游戏'] },
        { id: 'cat_philo_ethic', name: '伦理学', aliases: ['道德', '善恶'] },
      ],
    },
    {
      id: 'cat_work',
      name: '工作',
      aliases: ['上班', '公司', '业务'],
      children: [
        { id: 'cat_work_store', name: '门店数据', aliases: ['门店', '营业额', '客流', '坪效', '客单价'] },
        { id: 'cat_work_drama', name: 'AI漫剧', aliases: ['漫剧', '分镜', '剧本'] },
        { id: 'cat_work_design', name: '设计', aliases: ['logo', '标志', '海报', '配色', '品牌'] },
      ],
    },
  ];

  const str = (v) => String(v == null ? '' : v);
  const clean = (v, n) =>
    str(v)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n || 200);
  const low = (v) => str(v).toLowerCase();
  const uid = (p) => p + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  const list = (v, n) =>
    (Array.isArray(v) ? v : str(v).split(/[，,、；;\n]/))
      .map((x) => clean(x, 40))
      .filter(Boolean)
      .filter((x, i, a) => a.indexOf(x) === i)
      .slice(0, n || 20);

  function tokens(q) {
    const s = low(q);
    const out = s.match(/[a-z0-9_]{2,}|[\u4e00-\u9fff]{2,}/g) || [];
    for (const x of [...out])
      if (/[\u4e00-\u9fff]/.test(x)) for (let i = 0; i < x.length - 1; i++) out.push(x.slice(i, i + 2));
    return [...new Set(out)].slice(0, 120);
  }
  function scoreBlob(text, query) {
    const t = low(text);
    if (!t) return 0;
    return tokens(query).reduce((n, k) => n + (t.includes(k) ? k.length : 0), 0);
  }
  // 词条（类名 / 别名 / 标签）是否出现在这句话里：整词命中，按词长计分
  function termHits(terms, query) {
    const q = low(query);
    let n = 0;
    for (const t of terms || []) {
      const k = low(t);
      if (k && k.length >= 2 && q.includes(k)) n += k.length;
    }
    return n;
  }

  /* —— 结构 —— */
  function flattenTree(tree, parentId, out) {
    (tree || []).forEach((c) => {
      out.push({ id: c.id, name: c.name, parentId: parentId || '', aliases: (c.aliases || []).slice(), preset: true });
      flattenTree(c.children, c.id, out);
    });
    return out;
  }
  function emptyShelf() {
    return { version: VERSION, categories: flattenTree(DEFAULT_TREE, '', []), cards: [], skills: [] };
  }
  /** 补齐数据结构（不删已有内容）；预置类缺了就补回 */
  function ensure(data) {
    if (!data || typeof data !== 'object') return emptyShelf();
    const s = data.shelf && typeof data.shelf === 'object' ? data.shelf : (data.shelf = emptyShelf());
    if (!Array.isArray(s.categories)) s.categories = [];
    if (!Array.isArray(s.cards)) s.cards = [];
    if (!Array.isArray(s.skills)) s.skills = [];
    const have = new Set(s.categories.map((c) => c && c.id));
    flattenTree(DEFAULT_TREE, '', []).forEach((c) => {
      if (!have.has(c.id) && !(s.removedPresets || []).includes(c.id)) s.categories.push(c);
    });
    s.version = VERSION;
    return s;
  }
  const catById = (shelf, id) => ((shelf && shelf.categories) || []).find((c) => c && c.id === id) || null;
  const childrenOf = (shelf, id) =>
    ((shelf && shelf.categories) || []).filter((c) => c && (c.parentId || '') === (id || ''));
  function pathOf(shelf, id) {
    const out = [];
    let c = catById(shelf, id);
    const seen = new Set();
    while (c && !seen.has(c.id)) {
      seen.add(c.id);
      out.unshift(c);
      c = catById(shelf, c.parentId);
    }
    return out;
  }
  const pathText = (shelf, id) =>
    pathOf(shelf, id)
      .map((c) => c.name)
      .join(' → ');
  function subtreeIds(shelf, id) {
    const out = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      (shelf.categories || []).forEach((c) => {
        if (c && out.has(c.parentId) && !out.has(c.id)) {
          out.add(c.id);
          grew = true;
        }
      });
    }
    return out;
  }
  // 别名里写成「A/B」的是一组同义词（口语映射），比如 记叙文/叙事文
  function splitAlias(a) {
    return str(a)
      .split(/[\/／]/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  function catTerms(c) {
    return [c.name].concat((c.aliases || []).flatMap(splitAlias));
  }
  function addCategory(shelf, input) {
    const name = clean(input && input.name, 30);
    if (!name) return { ok: false, error: '类名不能为空' };
    const parentId = (input && input.parentId) || '';
    if (parentId && !catById(shelf, parentId)) return { ok: false, error: '上一级分类不存在' };
    const dup = childrenOf(shelf, parentId).find((c) => c.name === name);
    if (dup) return { ok: false, error: '这一层已经有「' + name + '」', category: dup };
    const c = { id: uid('cat'), name, parentId, aliases: list(input && input.aliases, 20), createdAt: Date.now() };
    shelf.categories.push(c);
    return { ok: true, category: c };
  }
  function updateCategory(shelf, id, patch) {
    const c = catById(shelf, id);
    if (!c) return null;
    if (patch && patch.name) c.name = clean(patch.name, 30);
    if (patch && patch.aliases != null) c.aliases = list(patch.aliases, 20);
    return c;
  }

  const PRESET_IDS = new Set(flattenTree(DEFAULT_TREE, '', []).map((c) => c.id));
  /** 删分类：只能删自己加的、下面没有子类也没有条目的分类（预设四大类不删） */
  function removeCategory(shelf, id) {
    const c = catById(shelf, id);
    if (!c) return { ok: false, error: '分类不存在' };
    if (PRESET_IDS.has(id)) return { ok: false, error: '预设分类不删，可以改名或加别名' };
    if (childrenOf(shelf, id).length) return { ok: false, error: '下面还有小类，先删小类' };
    if (itemsOf(shelf, { includePending: true }).some((it) => it.categoryId === id))
      return { ok: false, error: '这一类下面还有条目，先挪走' };
    shelf.categories = shelf.categories.filter((x) => x.id !== id);
    return { ok: true };
  }

  /* —— 书架上的条目：技能卡本身 + 指向资料库 / 记忆本的索引卡 —— */
  function itemsOf(shelf, opts) {
    const o = opts || {};
    const skills = (shelf.skills || [])
      .filter((k) => k && k.status !== 'deleted' && (o.includePending || k.proposalStatus === 'accepted'))
      .map((k) => ({
        kind: 'skill',
        id: k.id,
        refId: k.id,
        title: k.title,
        summary: k.trigger || k.expected || '',
        categoryId: k.categoryId,
        tags: k.tags || [],
        aliases: k.aliases || [],
        privateOnly: !!k.privateOnly,
        conversationId: k.conversationId || '',
        ownerAiId: k.scope === 'ai' ? k.ownerAiId : '',
        ref: k,
      }));
    const cards = (shelf.cards || []).filter((c) => c && c.status !== 'deleted').map((c) => Object.assign({}, c));
    return skills.concat(cards);
  }
  /** 把资料库条目 / 记忆放上书架（同一条只放一张索引卡；再放就是改位置和标签） */
  function placeCard(shelf, input) {
    const kind = input && input.kind;
    // 第4步：看法（信念）也能放上书架，但书架上只是索引卡，看法本身仍存在看法里（不变成「事实」）
    if (!['library', 'memory', 'belief'].includes(kind))
      return { ok: false, error: '只能把资料库条目、记忆或看法放上书架' };
    if (!input.refId) return { ok: false, error: '缺少条目' };
    const categoryId = input.categoryId && catById(shelf, input.categoryId) ? input.categoryId : '';
    if (!categoryId) return { ok: false, error: '请选一个分类' };
    let card = (shelf.cards || []).find(
      (c) =>
        c &&
        c.status !== 'deleted' &&
        c.kind === kind &&
        c.refId === input.refId &&
        (c.aiId || '') === (input.aiId || ''),
    );
    const fields = {
      title: clean(input.title, 80) || '未命名',
      summary: clean(input.summary, 120),
      categoryId,
      tags: list(input.tags, 20),
      aliases: list(input.aliases, 20),
      privateOnly: !!input.privateOnly,
      conversationId: str(input.conversationId || ''),
      updatedAt: Date.now(),
    };
    if (card) Object.assign(card, fields);
    else {
      card = Object.assign(
        {
          id: uid('card'),
          kind,
          refId: str(input.refId),
          aiId: str(input.aiId || ''),
          createdAt: Date.now(),
          status: 'active',
        },
        fields,
      );
      shelf.cards.push(card);
    }
    return { ok: true, card };
  }
  function removeCard(shelf, id) {
    const c = (shelf.cards || []).find((x) => x && x.id === id);
    if (!c) return false;
    c.status = 'deleted';
    c.deletedAt = Date.now();
    return true;
  }
  function cardFor(shelf, kind, refId, aiId) {
    return (
      (shelf.cards || []).find(
        (c) =>
          c && c.status !== 'deleted' && c.kind === kind && c.refId === refId && (!aiId || (c.aiId || '') === aiId),
      ) || null
    );
  }

  /* —— 技能卡 —— */
  function normalizeSources(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    list.forEach((s) => {
      if (!s) return;
      const url = str(s.url || '').slice(0, 500);
      if (!/^https?:\/\//i.test(url) || seen.has(url)) return;
      seen.add(url);
      out.push({ title: clean(s.title || '', 80), url, fetchedAt: Number(s.fetchedAt) || 0, kind: 'page' });
    });
    return out.slice(0, 8);
  }
  function makeSkill(input, ts) {
    const t = ts || Date.now();
    const i = input || {};
    const steps = list(Array.isArray(i.steps) ? i.steps : str(i.steps).split(/\n|；|;|(?:^|\s)\d+[.、)）]\s*/), 30).map(
      (x) => x.slice(0, 200),
    );
    const scope = i.scope === 'ai' ? 'ai' : 'company';
    const pending = i.proposalStatus === 'pending';
    const row = {
      id: i.id || uid('skill'),
      title: clean(i.title, 60) || '未命名技能',
      categoryId: i.categoryId || '',
      tags: list(i.tags, 20),
      aliases: list(i.aliases, 20),
      scope,
      ownerAiId: scope === 'ai' ? str(i.ownerAiId || '') : '',
      privateOnly: !!i.privateOnly,
      conversationId: str(i.conversationId || ''),
      trigger: clean(i.trigger, 200), // 什么时候用
      notFor: clean(i.notFor, 200), // 什么情况下不要用
      steps, // 怎么做
      expected: clean(i.expected, 200), // 预期结果
      check: clean(i.check, 200), // 怎么判断这次成功还是失败
      successCount: Number(i.successCount) || 0,
      failCount: Number(i.failCount) || 0,
      useCount: Number(i.useCount) || 0, // 被召回给 AI 的次数（不是成功次数）
      lastUsedAt: i.lastUsedAt || 0,
      version: Number(i.version) || 1,
      versions: Array.isArray(i.versions) ? i.versions : [],
      corrections: Array.isArray(i.corrections) ? i.corrections : [],
      lifecycle: LIFECYCLE.includes(i.lifecycle) ? i.lifecycle : pending ? 'proposed' : 'trial',
      shareRequest: i.shareRequest || null, // 第3步：申请提交为全公司共用
      proposalStatus: pending ? 'pending' : i.proposalStatus === 'ignored' ? 'ignored' : 'accepted',
      proposedBy: str(i.proposedBy || ''),
      createdBy: str(i.createdBy || (pending ? 'ai' : 'user')),
      createdAt: i.createdAt || t,
      updatedAt: t,
      status: i.status === 'deleted' ? 'deleted' : 'active',
    };
    if (Array.isArray(i.sources) || i.learnedDay || i.verificationStatus) {
      row.sources = normalizeSources(i.sources);
      row.learnedDay = str(i.learnedDay || '');
      row.verificationStatus = str(i.verificationStatus || '');
    }
    return row;
  }
  function addSkill(shelf, input) {
    const k = makeSkill(input);
    if (k.categoryId && !catById(shelf, k.categoryId)) k.categoryId = '';
    if (!k.steps.length) return { ok: false, error: '技能卡至少要写一步怎么做' };
    shelf.skills.push(k);
    return { ok: true, skill: k };
  }
  const skillById = (shelf, id) => (shelf.skills || []).find((k) => k && k.id === id) || null;
  const BODY_KEYS = ['trigger', 'notFor', 'steps', 'expected', 'check'];
  /** 改技能卡：改了做法（步骤/触发条件/预期/适用/验证）就升一版，旧版留着，记一条矫正记录 */
  function updateSkill(shelf, id, patch, by, note) {
    const k = skillById(shelf, id);
    if (!k || k.status === 'deleted') return null;
    const next = makeSkill(
      Object.assign({}, k, patch || {}, { id: k.id, proposalStatus: k.proposalStatus, lifecycle: k.lifecycle }),
    );
    if (!next.steps.length) next.steps = k.steps.slice(); // 步骤不能被清空
    const changed = BODY_KEYS.filter((key) => JSON.stringify(next[key]) !== JSON.stringify(k[key]));
    if (changed.length) {
      k.versions = (k.versions || []).concat([
        {
          version: k.version,
          trigger: k.trigger,
          notFor: k.notFor,
          steps: k.steps.slice(),
          expected: k.expected,
          check: k.check,
          sources: Array.isArray(k.sources) ? k.sources.slice() : undefined,
          at: k.updatedAt,
        },
      ]);
      k.corrections = (k.corrections || []).concat([
        {
          at: Date.now(),
          by: str(by || '平'),
          fromVersion: k.version,
          toVersion: k.version + 1,
          changed,
          note: clean(note, 200),
        },
      ]);
      // 第3步：技能被矫正 → 这一版还没定结果的使用记为失败；新版重新计数、重新验证
      if (k.lifecycle !== 'proposed')
        (k.uses || []).forEach((u) => {
          if (u.outcome === 'pending' && u.version === k.version) setOutcome(k, u, 'fail', '程序', '技能被矫正');
        });
      k.version += 1;
      BODY_KEYS.forEach((key) => {
        k[key] = next[key];
      });
      if (k.lifecycle !== 'proposed') {
        k.verSuccess = 0;
        k.verFail = 0;
        k.needsReview = null;
        if (k.lifecycle !== 'retired')
          stage(k, 'corrected', '改了做法，升到第 ' + k.version + ' 版，要重新验证', by || '平');
      }
    }
    ['title', 'tags', 'aliases', 'scope', 'ownerAiId', 'privateOnly', 'conversationId'].forEach((key) => {
      k[key] = next[key];
    });
    if (patch && patch.categoryId != null)
      k.categoryId = catById(shelf, patch.categoryId) ? patch.categoryId : k.categoryId;
    k.updatedAt = Date.now();
    return k;
  }
  /** 退回上一版（旧版本保留） */
  function revertSkill(shelf, id, by) {
    const k = skillById(shelf, id);
    if (!k || !(k.versions || []).length) return null;
    const prev = k.versions[k.versions.length - 1];
    return updateSkill(
      shelf,
      id,
      { trigger: prev.trigger, notFor: prev.notFor, steps: prev.steps, expected: prev.expected, check: prev.check },
      by,
      '退回到第 ' + prev.version + ' 版的做法',
    );
  }
  function decideSkill(shelf, id, status, patch) {
    const k = skillById(shelf, id);
    if (!k) return null;
    if (status === 'accepted') {
      if (patch) {
        // 收入前改一改：还没正式用过，不算新版本
        const next = makeSkill(
          Object.assign({}, k, patch, { id: k.id, proposalStatus: 'pending', lifecycle: k.lifecycle }),
        );
        BODY_KEYS.concat(['title', 'tags', 'aliases', 'scope', 'ownerAiId', 'privateOnly', 'conversationId']).forEach(
          (key) => {
            if (key !== 'steps' || next.steps.length) k[key] = next[key];
          },
        );
        if (patch.categoryId != null && (patch.categoryId === '' || catById(shelf, patch.categoryId)))
          k.categoryId = patch.categoryId;
      }
      k.proposalStatus = 'accepted';
      if (k.lifecycle === 'proposed') stage(k, 'trial', '平收入了，开始试用', '平');
    } else if (status === 'ignored') k.proposalStatus = 'ignored';
    k.updatedAt = Date.now();
    return k;
  }
  function deleteSkill(shelf, id) {
    const k = skillById(shelf, id);
    if (!k) return false;
    k.status = 'deleted';
    k.deletedAt = Date.now();
    return true;
  }

  /* —— 查找：先判大类 → 下钻 → 相邻；再加标签和关键词 —— */
  function catScore(shelf, c, query, items) {
    const ids = subtreeIds(shelf, c.id);
    let n = termHits(catTerms(c), query) * 2;
    (shelf.categories || []).forEach((d) => {
      if (d && d.id !== c.id && ids.has(d.id)) n += termHits(catTerms(d), query) * 1.5;
    });
    (items || []).forEach((it) => {
      if (ids.has(it.categoryId)) n += termHits([it.title].concat(it.aliases || []), query);
    });
    return n;
  }
  /** 判断这句话属于哪一类，一层层往下找；返回从大类到最细一层的路径（找不到返回空） */
  function locate(shelf, query, items) {
    const its = items || itemsOf(shelf);
    const path = [];
    let level = childrenOf(shelf, '');
    while (level.length) {
      const scored = level
        .map((c) => ({ c, s: catScore(shelf, c, query, its) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s);
      if (!scored.length) break;
      path.push(scored[0].c);
      level = childrenOf(shelf, scored[0].c.id);
    }
    return path;
  }
  function tagMatch(it, query, located) {
    const tags = it.tags || [];
    if (!tags.length) return 0;
    let n = termHits(tags, query) * 2;
    (located || []).forEach((c) => {
      if (tags.some((t) => catTerms(c).includes(t))) n += 2;
    });
    return n;
  }
  /** 搜书架：返回带「为什么找到」的条目；visible 用来过滤谁能看 */
  function search(shelf, query, opts) {
    const o = opts || {};
    const items = (o.items || itemsOf(shelf, o)).filter((it) => (o.visible ? o.visible(it) : true));
    const q = str(query).trim();
    if (!q) return { located: [], results: [] };
    const located = locate(shelf, q, items);
    const leaf = located[located.length - 1];
    const inLeaf = leaf ? subtreeIds(shelf, leaf.id) : new Set();
    const parent = located.length >= 2 ? located[located.length - 2] : null;
    const near = parent ? subtreeIds(shelf, parent.id) : leaf ? subtreeIds(shelf, leaf.id) : new Set();
    const rows = items
      .map((it) => {
        let s = 0;
        const why = [];
        if (inLeaf.has(it.categoryId)) {
          s += 4;
          why.push('分类');
        } else if (near.has(it.categoryId)) {
          s += 1.5;
          why.push('相邻');
        }
        const tg = tagMatch(it, q, located);
        if (tg) {
          s += tg;
          why.push('标签');
        }
        const trig =
          it.kind === 'skill' && it.ref
            ? str(it.ref.trigger)
                .split(/[，,、；;。\s/／]|或者|或/)
                .filter((x) => x.length >= 2)
            : [];
        const kw =
          termHits([it.title].concat(it.aliases || [], trig), q) * 1.5 +
          scoreBlob(it.title + ' ' + (it.summary || '') + ' ' + (it.tags || []).join(' '), q) * 0.5;
        if (kw) {
          s += kw;
          why.push('搜索');
        }
        return { item: it, score: s, why };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);
    return { located, results: rows };
  }
  /** 浏览某一类：子类 + 主位置在这里的条目 + 用标签挂到这里的条目 */
  function listNode(shelf, catId, opts) {
    const items = (opts && opts.items) || itemsOf(shelf, opts);
    const node = catId ? catById(shelf, catId) : null;
    const ids = node ? subtreeIds(shelf, node.id) : null;
    const terms = node ? new Set(catTerms(node)) : null;
    return {
      node,
      path: node ? pathOf(shelf, node.id) : [],
      children: childrenOf(shelf, node ? node.id : ''),
      primary: node
        ? items.filter((it) => it.categoryId === node.id)
        : items.filter((it) => !it.categoryId || !catById(shelf, it.categoryId)),
      below: node ? items.filter((it) => it.categoryId !== node.id && ids.has(it.categoryId)) : [],
      tagged: node ? items.filter((it) => !ids.has(it.categoryId) && (it.tags || []).some((t) => terms.has(t))) : [],
    };
  }
  function byTag(shelf, tag, opts) {
    const t = clean(tag, 40);
    return ((opts && opts.items) || itemsOf(shelf, opts)).filter((it) => (it.tags || []).includes(t));
  }
  function allTags(shelf, opts) {
    const m = {};
    ((opts && opts.items) || itemsOf(shelf, opts)).forEach((it) =>
      (it.tags || []).forEach((t) => {
        m[t] = (m[t] || 0) + 1;
      }),
    );
    return Object.keys(m)
      .sort((a, b) => m[b] - m[a] || a.localeCompare(b))
      .map((t) => ({ tag: t, count: m[t] }));
  }
  /** 口语别名映射：句子里出现别名，就把同组的正式名和其他别名补进查询（如 叙事文 → 记叙文） */
  function expandQuery(shelf, query) {
    const q = str(query);
    if (!shelf) return q;
    const groups = [];
    (shelf.categories || []).forEach((c) => {
      if (c)
        (c.aliases || []).forEach((a) => {
          const g = splitAlias(a);
          if (g.length > 1) groups.push(g);
        });
    });
    itemsOf(shelf).forEach((it) => {
      if ((it.aliases || []).length) groups.push([it.title].concat((it.aliases || []).flatMap(splitAlias)));
    });
    const add = [];
    const ql = low(q);
    groups.forEach((g) => {
      if (g.some((x) => x.length >= 2 && ql.includes(low(x))))
        g.forEach((x) => {
          if (!ql.includes(low(x)) && !add.includes(x)) add.push(x);
        });
    });
    return add.length ? q + '（也叫：' + add.slice(0, 12).join('、') + '）' : q;
  }

  /* —— 召回技能卡给对的 AI —— */
  function skillVisible(k, ctx) {
    if (!k || k.status === 'deleted' || k.proposalStatus !== 'accepted' || k.lifecycle === 'retired') return false;
    const c = ctx || {};
    if (k.scope === 'ai' && str(k.ownerAiId) !== str(c.aiId)) return false;
    if (k.privateOnly) {
      if (c.kind !== 'dm') return false;
      return !k.conversationId || k.conversationId === str(c.conversationId);
    }
    return true;
  }
  function formatSkill(shelf, k) {
    const where = k.categoryId ? pathText(shelf, k.categoryId) : '未分类';
    const lines = [
      '【技能卡：' +
        k.title +
        '】' +
        where +
        '｜' +
        (SCOPE_LABELS[k.scope] || '') +
        '｜第' +
        k.version +
        '版｜' +
        (LIFECYCLE_LABELS[k.lifecycle] || '') +
        (k.successCount ? '｜成功' + k.successCount + '次' : ''),
    ];
    if (k.trigger) lines.push('什么时候用：' + k.trigger);
    if (k.notFor) lines.push('不要用在：' + k.notFor);
    lines.push('步骤：' + k.steps.map((s, i) => i + 1 + '. ' + s).join(' '));
    if (k.expected) lines.push('预期结果：' + k.expected);
    if (k.check) lines.push('怎么判断成没成：' + k.check);
    if (k.verificationStatus) lines.push('验证状态：' + k.verificationStatus);
    if (Array.isArray(k.sources) && k.sources.length)
      lines.push(
        '来源：' +
          k.sources
            .slice(0, 4)
            .map((s) => s.url || s.title)
            .join('；'),
      );
    return lines.join('\n');
  }
  /** 相关才召回；某个 AI 自己的技能只给它；私密的只在对应私聊 */
  function recallSkills(shelf, query, ctx, opts) {
    const o = opts || {};
    const q = o.names ? stripNames(query, o.names) : str(query);
    if (!shelf || !q.trim()) return { text: '', ids: [], located: [] };
    const visible = (it) => it.kind === 'skill' && skillVisible(it.ref, ctx);
    const r = search(shelf, q, { visible });
    const minScore = o.minScore != null ? o.minScore : 3;
    const max = o.max != null ? o.max : RECALL_MAX;
    const chars = o.maxChars != null ? o.maxChars : RECALL_CHARS;
    let text = '';
    const ids = [];
    for (const row of r.results) {
      if (row.score < minScore || ids.length >= max) break;
      const block = formatSkill(shelf, row.item.ref);
      if (text && text.length + block.length > chars) continue;
      text += (text ? '\n' : '') + block;
      ids.push(row.item.id);
    }
    return { text, ids, located: r.located.map((c) => c.name) };
  }
  function markUsed(shelf, ids) {
    (ids || []).forEach((id) => {
      const k = skillById(shelf, id);
      if (k) {
        k.useCount = (k.useCount || 0) + 1;
        k.lastUsedAt = Date.now();
      }
    });
  }

  /* —— 和资料库、记忆本衔接：书架判出的分类 / 标签，给它们召回时加一点分 —— */
  function relatedRefs(shelf, query, kind, aiId) {
    if (!shelf || !str(query).trim()) return [];
    const visible = (it) => it.kind === kind && (!aiId || !it.aiId || it.aiId === aiId);
    const r = search(shelf, query, { visible });
    return r.results
      .filter((x) => x.score >= 3)
      .map((x) => ({ refId: x.item.refId, aiId: x.item.aiId || '', score: x.score }));
  }
  function libraryBoost(shelf, query, names) {
    const out = {};
    relatedRefs(shelf, names ? stripNames(query, names) : query, 'library').forEach((x) => {
      out[x.refId] = Math.min(12, x.score);
    });
    return out;
  }
  function memoryHints(shelf, query, aiId, names) {
    return relatedRefs(shelf, names ? stripNames(query, names) : query, 'memory', aiId).map((x) => x.refId);
  }

  /* —— AI 建议收入技能：只进待审，平确认才保存 —— */
  const PROPOSAL_RE = /【建议收入技能[：:]([^】]{1,800})】/g;
  // 去掉 AI 顺手写进内容里的格式字样（什么时候用：/ 预期结果：/ 步骤3：/ 1. …）
  const LABEL_RE =
    /^(?:技能名称?|标题|名字|什么时候用|适用场景|适用情况|触发条件|使用场景|预期结果|预期效果|预期|结果|怎么判断成没成|判断标准|步骤\s*[0-9一二三四五六七八九十]*)\s*[：:、.．]?\s*/;
  function stripLabel(v) {
    let t = str(v).trim();
    for (let i = 0; i < 3; i++) {
      const n = t.replace(LABEL_RE, '').trim();
      if (n === t) break;
      t = n;
    }
    return t;
  }
  function cleanSteps(raw) {
    const numberedLines =
      !Array.isArray(raw) &&
      (str(raw).match(/(?:^|\n)\s*(?:[（(]?\d+[)）.．、]|步骤\s*\d+\s*[：:、.．])/g) || []).length >= 2 &&
      /\n/.test(str(raw));
    // 一行一步写的（1. … 换行 2. …），步骤里面的分号不拆
    const parts = Array.isArray(raw) ? raw : str(raw).split(numberedLines ? /\n/ : /；|;|\n/);
    return list(
      parts
        .map((x) =>
          stripLabel(str(x).replace(/^\s*(?:[（(]?\d+[)）.．、]|[-*•·])\s*/, '')).replace(
            /^\s*(?:[（(]?\d+[)）.．、])\s*/,
            '',
          ),
        )
        .filter((x) => x && !/^步骤\s*[0-9一二三四五六七八九十]*$/.test(x)),
      30,
    ).map((x) => x.slice(0, 200));
  }
  function parseSkillProposals(content) {
    const out = [];
    const re = new RegExp(PROPOSAL_RE.source, 'g');
    let m;
    while ((m = re.exec(str(content)))) {
      const parts = str(m[1])
        .split(/[｜|]/)
        .map((x) => x.trim());
      const title = clean(stripLabel(parts[0]), 60);
      const steps = cleanSteps(parts[2]);
      if (!title || !steps.length) continue;
      out.push({
        title,
        trigger: clean(stripLabel(parts[1]), 200),
        steps,
        expected: clean(stripLabel(parts[3]), 200),
        raw: m[0],
      });
    }
    // AI 没按规定格式、自己写成 【技能名】…【什么时候用】…【步骤】…【预期结果】… 的块，也认
    const block = parseSkillBlock(content);
    if (block && !out.some((x) => x.title === block.title)) out.push(block);
    return out;
  }
  const BLOCK_KEYS = {
    title: /^(?:技能名称?|技能标题|技能)$/,
    trigger: /^(?:什么时候用|适用场景|适用情况|触发条件|使用场景)$/,
    steps: /^(?:步骤|做法|怎么做)$/,
    expected: /^(?:预期结果|预期效果|预期)$/,
    check: /^(?:怎么判断成没成|判断标准|怎么判断)$/,
    notFor: /^(?:什么时候不用|不要用在|不适用)$/,
  };
  /** 自写块：至少要有【技能名】和【步骤】才算 */
  function parseSkillBlock(content) {
    const text = str(content);
    const re = /【([^】\n]{1,8})】/g;
    const marks = [];
    let m;
    while ((m = re.exec(text))) {
      const key = Object.keys(BLOCK_KEYS).find((k) => BLOCK_KEYS[k].test(m[1].trim()));
      marks.push({ key: key || '', start: m.index, end: m.index + m[0].length });
    }
    const got = {};
    marks.forEach((mk, i) => {
      if (!mk.key || got[mk.key] != null) return;
      const stop = i + 1 < marks.length ? marks[i + 1].start : text.length;
      let body = text.slice(mk.end, stop);
      if (mk.key !== 'steps') body = body.split(/\n\s*\n/)[0];
      got[mk.key] = body.trim();
    });
    if (!got.title || !got.steps) return null;
    const title = clean(stripLabel(got.title.split('\n')[0]), 60);
    const steps = cleanSteps(got.steps.split(/\n\s*\n/)[0]);
    if (!title || !steps.length) return null;
    return {
      title,
      trigger: clean(stripLabel(got.trigger), 200),
      steps,
      expected: clean(stripLabel(got.expected), 200),
      check: clean(stripLabel(got.check), 200),
      notFor: clean(stripLabel(got.notFor), 200),
      raw: '',
      fromBlock: true,
    };
  }
  function stripSkillProposals(content) {
    return str(content)
      .replace(new RegExp(PROPOSAL_RE.source, 'g'), '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  const normTitle = (t) => low(t).replace(/[\s，。、；：！？“”"'‘’（）()【】\[\]·\-—_]/g, '');
  /** 同一个人建议过的同名技能（已收入 / 已忽略 / 还在待确认）不再进待收入 */
  function duplicateOf(shelf, title, ownerAiId) {
    const n = normTitle(title);
    if (!n) return null;
    return (
      (shelf.skills || []).find(
        (k) =>
          k &&
          k.status !== 'deleted' &&
          normTitle(k.title) === n &&
          (k.scope === 'company' || str(k.ownerAiId) === str(ownerAiId)),
      ) || null
    );
  }
  /** AI 的建议进待收入（不自动保存）；返回 {added, skipped} */
  function addProposals(shelf, proposals, who) {
    const w = who || {};
    const added = [];
    const skipped = [];
    (proposals || []).forEach((p) => {
      const dup = duplicateOf(shelf, p.title, w.ownerAiId);
      if (dup) {
        skipped.push({ title: p.title, existing: dup.proposalStatus });
        return;
      }
      const loc = locate(shelf, p.title + ' ' + (p.trigger || ''));
      const r = addSkill(shelf, {
        title: p.title,
        trigger: p.trigger,
        notFor: p.notFor,
        steps: p.steps,
        expected: p.expected,
        check: p.check,
        categoryId: loc.length ? loc[loc.length - 1].id : '',
        scope: 'ai',
        ownerAiId: w.ownerAiId,
        privateOnly: !!w.privateOnly,
        conversationId: w.privateOnly ? str(w.conversationId) : '',
        proposalStatus: 'pending',
        proposedBy: w.proposedBy || '',
      });
      if (r.ok) added.push(r.skill);
    });
    return { added, skipped };
  }
  // 平明确提到技能 / 收入 / 总结做法
  const ASK_SKILL_RE =
    /技能|收入|总结[^。？?\n]{0,8}(?:做法|方法|经验|套路|流程|步骤)|(?:做法|方法|经验|套路)[^。？?\n]{0,6}总结/;
  const asksSkill = (t) => ASK_SKILL_RE.test(str(t));
  /** 要不要在提示里放「建议收入技能」那一行：只在真正的任务里隐藏；平明确提到技能/收入/总结做法时一定放 */
  function offerProposeLine(o) {
    const x = o || {};
    if (x.lookupOnly) return false;
    return true;
  }
  /** 打分前去掉成员名字（「分析师」里的「分析」不该算话题） */
  function stripNames(query, names) {
    let q = str(query);
    (names || [])
      .filter((n) => str(n).length >= 2)
      .sort((a, b) => str(b).length - str(a).length)
      .forEach((n) => {
        q = q.split(str(n)).join(' ');
      });
    return q.replace(/[@＠]\s*/g, ' ');
  }
  /** 书架上的索引卡，原资料 / 原记忆是否已经不在了 */
  function cardMissing(card, refs) {
    const r = refs || {};
    if (!card) return false;
    if (card.kind === 'library') return r.libIds ? !r.libIds.has(card.refId) : false;
    if (card.kind === 'memory') {
      const mem = r.memoryIds ? r.memoryIds(card.aiId) : null;
      return mem ? !mem.has(card.refId) : false;
    }
    if (card.kind === 'belief') return r.beliefChains ? !r.beliefChains.has(card.refId) : false;
    return false;
  }
  /** 原条目被删时，把指向它的索引卡一并下架 */
  function dropRef(shelf, kind, refId, aiId) {
    let n = 0;
    ((shelf && shelf.cards) || []).forEach((c) => {
      if (
        c &&
        c.status !== 'deleted' &&
        c.kind === kind &&
        c.refId === refId &&
        (!aiId || !c.aiId || c.aiId === aiId)
      ) {
        c.status = 'deleted';
        c.deletedAt = Date.now();
        c.deletedReason = 'source-deleted';
        n++;
      }
    });
    return n;
  }

  /* —— V1.2 第3步：生命周期、使用记录、成功/失败、申请交给全公司 —— */
  // 文档没给具体数字，这里是默认值：试用中这一版成功 3 次、失败不超过 1 次 → 已验证；已验证后这一版成功满 8 次、失败不超过两成 → 固化。
  // 失败多了不自动废弃，只标出来让平决定（改做法或废弃）。
  const RULES = { verifyMinSuccess: 3, verifyMaxFail: 1, solidMinSuccess: 8, solidMaxFailRate: 0.2, flagMinFail: 2 };
  const USES_KEEP = 40;
  function stage(k, to, why, by) {
    if (!k || !LIFECYCLE.includes(to) || k.lifecycle === to) return false;
    k.stageLog = (k.stageLog || [])
      .concat([{ at: Date.now(), from: k.lifecycle, to, why: clean(why, 120), by: str(by || '程序') }])
      .slice(-30);
    k.lifecycle = to;
    k.updatedAt = Date.now();
    return true;
  }
  function evaluateSkill(k) {
    if (
      !k ||
      k.status === 'deleted' ||
      k.proposalStatus !== 'accepted' ||
      k.lifecycle === 'retired' ||
      k.lifecycle === 'proposed'
    )
      return k;
    const s = Number(k.verSuccess) || 0;
    const f = Number(k.verFail) || 0;
    if (
      (k.lifecycle === 'trial' || k.lifecycle === 'corrected') &&
      s >= RULES.verifyMinSuccess &&
      f <= RULES.verifyMaxFail
    ) {
      stage(k, 'verified', '第 ' + k.version + ' 版成功 ' + s + ' 次、失败 ' + f + ' 次');
    }
    if (k.lifecycle === 'verified' && s >= RULES.solidMinSuccess && f <= Math.floor(s * RULES.solidMaxFailRate)) {
      stage(k, 'solid', '第 ' + k.version + ' 版成功 ' + s + ' 次、失败 ' + f + ' 次，用得稳');
    }
    if (f >= RULES.flagMinFail && f >= s && !k.needsReview) {
      k.needsReview = {
        at: Date.now(),
        why:
          '第 ' +
          k.version +
          ' 版失败 ' +
          f +
          ' 次、成功 ' +
          s +
          ' 次。请你看看：改做法，还是废弃？（程序不会自动废弃）',
      };
    }
    return k;
  }
  function bump(k, outcome, use, delta) {
    if (outcome === 'success') {
      k.successCount = Math.max(0, (k.successCount || 0) + delta);
      if (use.version === k.version) k.verSuccess = Math.max(0, (k.verSuccess || 0) + delta);
    }
    if (outcome === 'fail') {
      k.failCount = Math.max(0, (k.failCount || 0) + delta);
      if (use.version === k.version) k.verFail = Math.max(0, (k.verFail || 0) + delta);
    }
  }
  /** 改一次使用的结果；平手动定的，程序不再覆盖 */
  function setOutcome(k, use, outcome, by, note) {
    if (!k || !use || !['success', 'fail', 'pending'].includes(outcome)) return false;
    const who = str(by || '程序');
    if (use.by === '平' && who !== '平') return false;
    if (use.outcome === outcome && (use.by === who || who !== '平')) return false;
    bump(k, use.outcome, use, -1);
    bump(k, outcome, use, +1);
    use.outcome = outcome;
    use.by = outcome === 'pending' ? '' : who;
    use.note = clean(note, 120);
    use.decidedAt = Date.now();
    k.updatedAt = Date.now();
    evaluateSkill(k);
    return true;
  }
  /** 技能卡被调出、AI 按卡交了回复后：记一次使用（结果先待定） */
  function recordUse(shelf, ids, info) {
    const i = info || {};
    const out = [];
    (ids || []).forEach((id) => {
      const k = skillById(shelf, id);
      if (!k || k.status === 'deleted' || k.lifecycle === 'retired' || k.proposalStatus !== 'accepted') return;
      k.uses = Array.isArray(k.uses) ? k.uses : [];
      if (i.msgId && k.uses.some((u) => u.msgId === i.msgId)) return;
      const u = {
        id: uid('use'),
        msgId: str(i.msgId),
        groupId: str(i.groupId),
        turnId: str(i.turnId),
        aiId: str(i.aiId),
        aiName: str(i.aiName),
        version: k.version,
        at: Date.now(),
        outcome: 'pending',
        by: '',
        note: '',
      };
      k.uses.push(u);
      if (k.uses.length > USES_KEEP)
        k.uses = k.uses.filter((x, n) => x.outcome === 'pending' || n >= k.uses.length - USES_KEEP).slice(-USES_KEEP);
      out.push({ skillId: k.id, useId: u.id });
    });
    return out;
  }
  function setUseOutcome(shelf, skillId, useId, outcome, by, note) {
    const k = skillById(shelf, skillId);
    const u = k && (k.uses || []).find((x) => x.id === useId);
    return u ? setOutcome(k, u, outcome, by, note) : false;
  }
  function usesForMessage(shelf, msgId) {
    const out = [];
    ((shelf && shelf.skills) || []).forEach((k) =>
      ((k && k.uses) || []).forEach((u) => {
        if (u.msgId === msgId) out.push({ skill: k, use: u });
      }),
    );
    return out;
  }
  // 平随后的话里明确说错了 → 失败；没指出错 → 成功（交付被接受）
  const NEG_RE =
    /(?<!对)不对|(?<![不没])错了|做错|算错|写错|搞错|弄错|答错|不是这样|不是这么|重做|重新做|重来一遍|(?<!没)有问题|不准确|不正确|跑题|没按(?:要求|技能|步骤|卡)|(?:方法|做法|步骤)不对/;
  function isNegativeFeedback(text) {
    return NEG_RE.test(str(text));
  }
  // 第3步修复：只有平明确说「方法/步骤/做法/技能」不对，才算技能失败；只说结果错了（写错了、不对、重做）不怪技能卡
  const METHOD_NEG_RE =
    /(?:方法|做法|步骤|思路|流程|路子|套路|技能卡?|这套)[^。！？!?\n]{0,6}?(?:(?<!对)不对|(?<![不没])错了|错的|(?<!没)有问题|不行|不适用|不成立|行不通)|(?:没按|不按|别按)(?:技能|步骤|卡|做法|方法)|用错了?(?:方法|技能|做法)/;
  function isMethodNegative(text) {
    return METHOD_NEG_RE.test(str(text));
  }
  /** 平发下一句时，判定这个对话里还没定结果的使用。interrupted：平是在别人还没说完时插话的，插话本身不算接受。
      平只说结果错了：保持「待定」（标记 held，之后不会被自动记成功）；明确说方法不对：记失败。 */
  function judgeUserFeedback(shelf, o) {
    const opt = o || {};
    const neg = opt.negative != null ? !!opt.negative : isNegativeFeedback(opt.text);
    const method = opt.methodNegative != null ? !!opt.methodNegative : isMethodNegative(opt.text);
    const res = { success: 0, fail: 0, held: 0 };
    ((shelf && shelf.skills) || []).forEach((k) =>
      ((k && k.uses) || []).forEach((u) => {
        if (u.outcome !== 'pending' || u.groupId !== str(opt.groupId)) return;
        if (method) {
          if (setOutcome(k, u, 'fail', '程序', '平指出这套做法不对')) res.fail++;
        } else if (neg) {
          if (!u.held) {
            u.held = true;
            u.note = '平说结果有错，没说方法不对，先不算技能成败';
            res.held++;
          }
        } else if (!opt.interrupted && !u.held) {
          if (setOutcome(k, u, 'success', '程序', '平没有指出做错')) res.success++;
        }
      }),
    );
    return res;
  }
  // 审校明确说这套做法错了 → 失败
  const REVIEW_NEG_RE =
    /(?:这套|这个|技能卡?|步骤|做法|方法|思路)[^。！？\n]{0,8}(?:(?<!对)不对|(?<![不没])错了|(?<!没)有问题|不适用|不成立|行不通)/;
  function judgeReview(shelf, o) {
    const opt = o || {};
    if (!REVIEW_NEG_RE.test(str(opt.text))) return 0;
    let n = 0;
    ((shelf && shelf.skills) || []).forEach((k) =>
      ((k && k.uses) || []).forEach((u) => {
        if (
          u.outcome !== 'pending' ||
          u.groupId !== str(opt.groupId) ||
          u.turnId !== str(opt.turnId) ||
          u.aiId === str(opt.aiId)
        )
          return;
        if (setOutcome(k, u, 'fail', '程序', (opt.aiName ? opt.aiName + '审校' : '审校') + '指出这套做法有问题')) n++;
      }),
    );
    return n;
  }
  function retireSkill(shelf, id, by, why) {
    const k = skillById(shelf, id);
    if (!k || k.status === 'deleted' || k.lifecycle === 'retired') return null;
    k.retiredFrom = k.lifecycle;
    stage(k, 'retired', why || '平决定废弃，不再调出', by || '平');
    k.needsReview = null;
    return k;
  }
  function restoreSkill(shelf, id, by) {
    const k = skillById(shelf, id);
    if (!k || k.lifecycle !== 'retired') return null;
    k.verSuccess = 0;
    k.verFail = 0;
    stage(k, 'trial', '恢复使用，重新试用验证', by || '平');
    return k;
  }
  function dismissReview(shelf, id) {
    const k = skillById(shelf, id);
    if (!k) return null;
    k.needsReview = null;
    k.reviewDismissedAt = Date.now();
    return k;
  }
  function canShare(k) {
    if (!k || k.status === 'deleted' || k.proposalStatus !== 'accepted')
      return { ok: false, error: '这张技能卡还没收入' };
    if (k.scope !== 'ai') return { ok: false, error: '已经是全公司共用' };
    if (k.privateOnly) return { ok: false, error: '私密技能只在对应私聊里用，不能交给全公司' };
    if (k.lifecycle !== 'verified' && k.lifecycle !== 'solid') {
      return {
        ok: false,
        unverified: true,
        error:
          '「' +
          k.title +
          '」现在是「' +
          (LIFECYCLE_LABELS[k.lifecycle] || k.lifecycle) +
          '」，第 ' +
          k.version +
          ' 版成功 ' +
          (k.verSuccess || 0) +
          ' 次，还没验证，验证后才能申请交给全公司',
      };
    }
    const r = k.shareRequest;
    if (r && r.status === 'pending') return { ok: false, error: '已经在等平同意' };
    if (r && r.status === 'rejected' && r.version === k.version)
      return { ok: false, error: '平没同意过这一版；改了做法再申请' };
    return { ok: true };
  }
  /** AI 申请把自己验证过的技能交给全公司：先进待确认，平同意后才生效 */
  function requestShare(shelf, id, by, note) {
    const k = skillById(shelf, id);
    const c = canShare(k);
    if (!c.ok) return c;
    k.shareRequest = {
      status: 'pending',
      by: str(by || ''),
      at: Date.now(),
      version: k.version,
      note: clean(note, 120),
    };
    k.updatedAt = Date.now();
    return { ok: true, skill: k };
  }
  function decideShare(shelf, id, approve, by) {
    const k = skillById(shelf, id);
    if (!k || !k.shareRequest || k.shareRequest.status !== 'pending') return null;
    k.shareRequest.status = approve ? 'approved' : 'rejected';
    k.shareRequest.decidedAt = Date.now();
    k.shareRequest.decidedBy = str(by || '平');
    if (approve) {
      k.originAiId = k.ownerAiId;
      k.scope = 'company';
      k.ownerAiId = '';
      k.stageLog = (k.stageLog || [])
        .concat([
          { at: Date.now(), from: k.lifecycle, to: k.lifecycle, why: '平同意交给全公司共用', by: str(by || '平') },
        ])
        .slice(-30);
    }
    k.updatedAt = Date.now();
    return k;
  }
  function findCompanySkill(shelf, title) {
    const t = normTitle(title);
    if (!t) return null;
    return (
      ((shelf && shelf.skills) || []).find(
        (k) =>
          k &&
          k.status !== 'deleted' &&
          k.proposalStatus === 'accepted' &&
          k.scope === 'company' &&
          normTitle(k.title) === t,
      ) || null
    );
  }
  function skillPreview(k) {
    if (!k) return null;
    return {
      id: k.id,
      title: k.title,
      scope: k.scope,
      ownerAiId: k.ownerAiId || '',
      originAiId: k.originAiId || '',
      version: k.version,
      lifecycle: k.lifecycle,
      trigger: k.trigger,
      notFor: k.notFor,
      steps: (k.steps || []).slice(),
      expected: k.expected,
      check: k.check,
      sources: Array.isArray(k.sources) ? k.sources.slice() : [],
      learnedDay: k.learnedDay || '',
      verificationStatus: k.verificationStatus || '',
      createdBy: k.createdBy || '',
    };
  }
  /** 平主动提升前的预览：不含自动执行。仅供界面展示。 */
  function promotePreview(shelf, id) {
    const k = skillById(shelf, id);
    if (!k || k.status === 'deleted' || k.proposalStatus !== 'accepted')
      return { ok: false, error: '找不到这张已收入的技能卡' };
    if (k.scope !== 'ai') return { ok: false, error: '已经是全公司共用' };
    if (k.privateOnly) return { ok: false, error: '私密技能只在对应私聊里用，不能交给全公司' };
    const conflict = findCompanySkill(shelf, k.title);
    return { ok: true, skill: skillPreview(k), conflict: conflict ? skillPreview(conflict) : null };
  }
  /** 只有调用方传入 by=「平」才会提升。网页或 AI 正文即使要求共用，也不应调用本函数。 */
  function promoteByUser(shelf, id, by, opts) {
    if (str(by) !== '平') return { ok: false, error: '只有平能把私有技能提升为全公司共用' };
    const prev = promotePreview(shelf, id);
    if (!prev.ok) return prev;
    const k = skillById(shelf, id);
    if (prev.conflict && !(opts && opts.overwrite)) {
      return {
        ok: false,
        conflict: true,
        existing: prev.conflict,
        error: '已有同名共用技能「' + prev.conflict.title + '」，不会静默覆盖。预览后可选择升版覆盖或取消。',
      };
    }
    if (prev.conflict && opts && opts.overwrite) {
      const existing = skillById(shelf, prev.conflict.id);
      if (!existing) return { ok: false, error: '找不到已有的同名共用技能' };
      const patched = updateSkill(
        shelf,
        existing.id,
        {
          trigger: k.trigger,
          notFor: k.notFor,
          steps: k.steps,
          expected: k.expected,
          check: k.check,
          sources: k.sources,
          verificationStatus: k.verificationStatus,
        },
        '平',
        '平把私有技能提升为共用并升版，旧版保留',
      );
      if (patched) {
        if (!patched.originAiId) patched.originAiId = k.ownerAiId;
        patched.promotedFromSkillId = k.id;
        patched.updatedAt = Date.now();
        if (Array.isArray(k.sources)) patched.sources = normalizeSources(k.sources);
        if (k.verificationStatus) patched.verificationStatus = k.verificationStatus;
      }
      return { ok: true, skill: patched, overwrote: true, privateKept: k };
    }
    k.originAiId = k.ownerAiId;
    k.scope = 'company';
    k.ownerAiId = '';
    k.promotedBy = '平';
    k.promotedAt = Date.now();
    k.stageLog = (k.stageLog || [])
      .concat([
        { at: Date.now(), from: k.lifecycle, to: k.lifecycle, why: '平主动提升为全公司共用（预览后确认）', by: '平' },
      ])
      .slice(-30);
    k.updatedAt = Date.now();
    return { ok: true, skill: k };
  }
  function pendingShares(shelf) {
    return ((shelf && shelf.skills) || []).filter(
      (k) => k && k.status !== 'deleted' && k.shareRequest && k.shareRequest.status === 'pending',
    );
  }
  function needsReviewList(shelf) {
    return ((shelf && shelf.skills) || []).filter(
      (k) => k && k.status !== 'deleted' && k.lifecycle !== 'retired' && k.needsReview,
    );
  }
  function findOwnSkill(shelf, title, aiId) {
    const t = normTitle(title);
    return (
      ((shelf && shelf.skills) || []).find(
        (k) =>
          k &&
          k.status !== 'deleted' &&
          k.proposalStatus === 'accepted' &&
          k.scope === 'ai' &&
          str(k.ownerAiId) === str(aiId) &&
          normTitle(k.title) === t,
      ) || null
    );
  }
  const SHARE_RE = /【\s*申请技能共用\s*[:：]\s*([^】\n]{1,60})】/g;
  function parseShareRequests(content) {
    const out = [];
    String(content || '').replace(SHARE_RE, (_, t) => {
      const x = clean(stripLabel(t), 60);
      if (x && !out.includes(x)) out.push(x);
      return '';
    });
    return out;
  }
  function stripShareRequests(content) {
    return String(content || '')
      .replace(SHARE_RE, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  /** 这次调出的技能里，有这个 AI 自己的、已验证、还能申请的 → 给一句提示；没有就不给 */
  function shareHint(shelf, ids, aiId) {
    const ks = (ids || [])
      .map((id) => skillById(shelf, id))
      .filter((k) => k && k.scope === 'ai' && str(k.ownerAiId) === str(aiId) && canShare(k).ok);
    if (!ks.length) return '';
    return (
      '【技能共用】你自己的技能「' +
      ks.map((k) => k.title).join('」「') +
      '」已经验证过。如果你觉得别的同事也用得上，可以在回复末尾写【申请技能共用：技能名】，用户同意后才会变成全公司共用。不需要就别写。'
    );
  }

  /* CAS-23：管家收纳技能用的查阅/增改删，不走 locate() 自动分类，不静默覆盖同名卡。 */
  function resolveCategory(shelf, input, opts) {
    const o = opts || {};
    const i = input || {};
    if (i.categoryId != null && String(i.categoryId).trim() !== '') {
      const c = catById(shelf, String(i.categoryId).trim());
      if (!c) return { ok: false, error: '分类不存在：' + String(i.categoryId).trim() };
      return { ok: true, category: c };
    }
    const pathRaw = str(i.categoryPath || i.category || i.categoryName || '').trim();
    if (!pathRaw) {
      if (o.optional) return { ok: true, category: null };
      if (o.allowEmpty) return { ok: true, category: null, uncategorized: true };
      return {
        ok: false,
        error: '请指定分类（categoryId 或分类名称/路径）。若要新建，请先 add_category，或在本命令里提供 newCategory。',
      };
    }
    const parts = pathRaw
      .split(/\s*(?:→|->|／|\/|>)\s*/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!parts.length) return { ok: false, error: '分类名称不能为空' };
    let parentId = '';
    let found = null;
    for (let n = 0; n < parts.length; n++) {
      const name = parts[n];
      const hits = childrenOf(shelf, parentId).filter((c) => c && c.name === name);
      if (hits.length === 1) {
        found = hits[0];
        parentId = found.id;
        continue;
      }
      if (hits.length > 1)
        return {
          ok: false,
          error: '这一层有多个「' + name + '」，请用完整路径或 categoryId',
          matches: hits.map((c) => ({ id: c.id, path: pathText(shelf, c.id) })),
        };
      const anywhere = (shelf.categories || []).filter((c) => c && c.name === name);
      if (anywhere.length === 1 && parts.length === 1) {
        found = anywhere[0];
        break;
      }
      if (anywhere.length > 1)
        return {
          ok: false,
          error: '有多个「' + name + '」分类，请用完整路径或 categoryId',
          matches: anywhere.map((c) => ({ id: c.id, path: pathText(shelf, c.id) })),
        };
      return { ok: false, error: '分类不存在：' + pathRaw + '。请先创建分类，或检查名称。' };
    }
    if (!found) return { ok: false, error: '分类不存在：' + pathRaw };
    return { ok: true, category: found };
  }
  function findSkillsByExactTitle(shelf, title) {
    const n = normTitle(title);
    if (!n) return [];
    return (shelf.skills || []).filter((k) => k && k.status !== 'deleted' && normTitle(k.title) === n);
  }
  function findSkillExact(shelf, input) {
    const i = input || {};
    const id = str(i.id || i.skillId || '').trim();
    if (id) {
      const k = skillById(shelf, id);
      if (!k || k.status === 'deleted') return { ok: false, error: '找不到这个 id 的技能' };
      return { ok: true, skill: k };
    }
    const title = clean(i.title || i.name || i.target || '', 60);
    if (!title) return { ok: false, error: '请提供技能 id 或精确标题' };
    const hits = findSkillsByExactTitle(shelf, title);
    if (!hits.length) return { ok: false, error: '找不到标题为「' + title + '」的技能' };
    if (hits.length > 1)
      return { ok: false, error: '有多张同名技能，请用 id 指定', matches: hits.map((k) => skillBrief(shelf, k)) };
    return { ok: true, skill: hits[0] };
  }
  function skillBrief(shelf, k) {
    if (!k) return null;
    const where = k.categoryId ? pathText(shelf, k.categoryId) : '未分类';
    const status =
      k.proposalStatus === 'pending'
        ? '待评估'
        : k.proposalStatus === 'ignored'
          ? '已忽略'
          : LIFECYCLE_LABELS[k.lifecycle] || '';
    return {
      id: k.id,
      title: k.title,
      path: where,
      categoryId: k.categoryId || '',
      scope: k.scope,
      lifecycle: k.lifecycle,
      proposalStatus: k.proposalStatus,
      status: status,
      trigger: k.trigger || '',
      stepCount: (k.steps || []).length,
      expected: k.expected || '',
      createdBy: k.createdBy || '',
      proposedBy: k.proposedBy || '',
    };
  }
  function listCategoryTree(shelf) {
    function walk(parentId) {
      return childrenOf(shelf, parentId).map((c) => ({
        id: c.id,
        name: c.name,
        path: pathText(shelf, c.id),
        aliases: c.aliases || [],
        children: walk(c.id),
      }));
    }
    const tree = walk('');
    const flat = (shelf.categories || [])
      .filter((c) => c && c.id)
      .map((c) => ({
        id: c.id,
        name: c.name,
        path: pathText(shelf, c.id),
        parentId: c.parentId || '',
        aliases: c.aliases || [],
      }));
    return { tree, flat };
  }
  function listSkillSummaries(shelf, input) {
    const i = input || {};
    let cat = null;
    if (i.categoryId || i.category || i.categoryName || i.categoryPath) {
      const resolved = resolveCategory(shelf, i);
      if (!resolved.ok) return resolved;
      cat = resolved.category;
    }
    const includePending = i.includePending !== false;
    const q = low(str(i.keyword || i.query || i.q || '').trim());
    const ids = cat ? subtreeIds(shelf, cat.id) : null;
    const rows = (shelf.skills || [])
      .filter((k) => {
        if (!k || k.status === 'deleted') return false;
        if (!includePending && k.proposalStatus !== 'accepted') return false;
        if (ids && !ids.has(k.categoryId)) return false;
        if (!q) return true;
        const blob = low(
          [
            k.title,
            k.trigger,
            k.expected,
            k.notFor,
            (k.steps || []).join(' '),
            (k.tags || []).join(' '),
            (k.aliases || []).join(' '),
          ].join(' '),
        );
        return blob.indexOf(q) >= 0;
      })
      .map((k) => skillBrief(shelf, k));
    return { ok: true, category: cat ? { id: cat.id, path: pathText(shelf, cat.id) } : null, skills: rows };
  }
  function isClearAllSkillRequest(input) {
    const i = input || {};
    if (i.all === true || i.clearAll === true || i.deleteAll === true || i.clear === true) return true;
    const t = str(i.title || i.id || i.skillId || i.target || i.name || '').trim();
    if (!t) return false;
    return /^(全部|所有|清空|所有技能|全部技能|clear\s*all|delete\s*all|\*|everything)$/i.test(t);
  }
  function acceptIfPending(k, by, why) {
    if (!k || k.proposalStatus === 'accepted') return false;
    k.proposalStatus = 'accepted';
    if (k.lifecycle === 'proposed') stage(k, 'trial', why || '管家决定保留，开始试用', by || '管家');
    k.updatedAt = Date.now();
    return true;
  }
  function maybeCreateCategory(shelf, input) {
    const i = input || {};
    const spec = i.newCategory && typeof i.newCategory === 'object' ? i.newCategory : null;
    const nameFromString =
      typeof i.newCategory === 'string' ? i.newCategory : typeof i.createCategory === 'string' ? i.createCategory : '';
    if (!spec && !i.createCategory && !nameFromString) return null;
    const name = clean((spec && (spec.name || spec.title)) || i.categoryName || nameFromString || '', 30);
    if (!name) return { ok: false, error: '新建分类需要提供名称' };
    let parentId = str((spec && spec.parentId) || i.parentId || '').trim();
    if (!parentId && spec && typeof spec.parent === 'string' && catById(shelf, spec.parent)) parentId = spec.parent;
    const parentRaw = str(
      (spec && (spec.parentName || spec.parentPath)) ||
        i.parentName ||
        i.parentPath ||
        (spec && typeof spec.parent === 'string' && !parentId ? spec.parent : '') ||
        '',
    ).trim();
    if (!parentId && parentRaw) {
      const pr = resolveCategory(shelf, { category: parentRaw });
      if (!pr.ok) return { ok: false, error: '上一级分类不存在：' + parentRaw };
      parentId = pr.category.id;
    }
    if (parentId && !catById(shelf, parentId)) return { ok: false, error: '上一级分类不存在' };
    return addCategory(shelf, { name, parentId, aliases: (spec && spec.aliases) || i.aliases });
  }
  function butlerAddSkill(shelf, input) {
    const i = input || {};
    const title = clean(i.title || i.name, 60);
    if (!title) return { ok: false, error: '请填写技能标题' };
    const created = maybeCreateCategory(shelf, i);
    if (created && !created.ok) return created;
    let categoryId = '';
    if (created && created.ok) categoryId = created.category.id;
    else {
      const allowEmpty = i.categoryId === '' && !i.category && !i.categoryName && !i.categoryPath && !i.newCategory;
      const resolved = resolveCategory(shelf, i, { allowEmpty: allowEmpty });
      if (!resolved.ok) return resolved;
      categoryId = resolved.category ? resolved.category.id : '';
    }
    const dups = findSkillsByExactTitle(shelf, title);
    if (dups.length) {
      return {
        ok: false,
        code: 'duplicate',
        error: '已有同名技能「' + title + '」，没有覆盖。请改名后新增，或用 update_skill 按 id 修改已有卡。',
        existing: dups.map((k) => skillBrief(shelf, k)),
      };
    }
    const r = addSkill(shelf, {
      title,
      trigger: i.trigger || i.when || '',
      notFor: i.notFor || i.notApplicable || '',
      steps: i.steps,
      expected: i.expected || i.result || '',
      check: i.check || i.criterion || i.criteria || '',
      categoryId,
      tags: i.tags,
      aliases: i.aliases,
      scope: 'company',
      ownerAiId: '',
      privateOnly: false,
      conversationId: '',
      proposalStatus: 'accepted',
      lifecycle: 'trial',
      createdBy: 'butler',
      proposedBy: str(i.proposedBy || '管家'),
    });
    if (!r.ok) return r;
    if (categoryId && r.skill.categoryId !== categoryId) {
      return { ok: false, error: '分类未能写入，未使用关键词自动分类。请确认分类存在。' };
    }
    return {
      ok: true,
      skill: r.skill,
      brief: skillBrief(shelf, r.skill),
      createdCategory: created && created.ok ? created.category : null,
    };
  }
  function butlerIgnoreSkill(shelf, input) {
    const found = findSkillExact(shelf, input);
    if (!found.ok) return found;
    const k = found.skill;
    if (k.proposalStatus === 'ignored') return { ok: true, already: true, skill: k, brief: skillBrief(shelf, k) };
    k.proposalStatus = 'ignored';
    k.updatedAt = Date.now();
    return { ok: true, ignored: true, skill: k, brief: skillBrief(shelf, k) };
  }
  function butlerUpdateSkill(shelf, input) {
    const i = input || {};
    const found = findSkillExact(shelf, i);
    if (!found.ok) return found;
    const k = found.skill;
    if (i.ignore === true || i.keep === false || i.action === 'ignore') return butlerIgnoreSkill(shelf, i);
    const created = maybeCreateCategory(shelf, i);
    if (created && !created.ok) return created;
    const patch = {};
    if (created && created.ok) patch.categoryId = created.category.id;
    ['title', 'trigger', 'notFor', 'steps', 'expected', 'check', 'tags', 'aliases'].forEach((key) => {
      const alt =
        key === 'trigger'
          ? i.when
          : key === 'notFor'
            ? i.notApplicable != null
              ? i.notApplicable
              : i.notFor
            : key === 'expected'
              ? i.result != null
                ? i.result
                : i.expected
              : key === 'check'
                ? i.criterion != null
                  ? i.criterion
                  : i.criteria != null
                    ? i.criteria
                    : i.check
                : i[key];
      if (alt != null) patch[key] = alt;
    });
    if (i.categoryId != null || i.category || i.categoryName || i.categoryPath) {
      const resolved = resolveCategory(shelf, i, {
        allowEmpty: i.categoryId === '' && !i.category && !i.categoryName && !i.categoryPath,
      });
      if (!resolved.ok) return resolved;
      patch.categoryId = resolved.category ? resolved.category.id : '';
    }
    if (i.title && normTitle(i.title) !== normTitle(k.title)) {
      const dups = findSkillsByExactTitle(shelf, i.title).filter((x) => x.id !== k.id);
      if (dups.length)
        return {
          ok: false,
          code: 'duplicate',
          error: '已有同名技能「' + clean(i.title, 60) + '」，没有改名覆盖。',
          existing: dups.map((x) => skillBrief(shelf, x)),
        };
    }
    const updated = updateSkill(shelf, k.id, patch, '管家', clean(i.note, 200));
    if (!updated) return { ok: false, error: '修改失败' };
    updated.scope = 'company';
    updated.ownerAiId = '';
    updated.privateOnly = false;
    const kept = acceptIfPending(updated, '管家', '管家决定保留');
    return {
      ok: true,
      skill: updated,
      brief: skillBrief(shelf, updated),
      kept: !!kept,
      createdCategory: created && created.ok ? created.category : null,
    };
  }
  function butlerDeleteSkill(shelf, input) {
    const i = input || {};
    if (isClearAllSkillRequest(i))
      return { ok: false, error: '不能一次删除全部技能，请指定一张技能的 id 或精确标题。' };
    const id = str(i.id || i.skillId || '').trim();
    const title = str(i.title || i.name || i.target || '').trim();
    if (!id && !title) return { ok: false, error: '请指定要删除的技能 id 或精确标题。' };
    const found = findSkillExact(shelf, i);
    if (!found.ok) return found;
    const brief = skillBrief(shelf, found.skill);
    const okDel = deleteSkill(shelf, found.skill.id);
    if (!okDel) return { ok: false, error: '删除失败' };
    return { ok: true, deleted: brief };
  }
  function butlerMoveSkill(shelf, input) {
    const i = input || {};
    const found = findSkillExact(shelf, i);
    if (!found.ok) return found;
    const resolved = resolveCategory(shelf, i);
    if (!resolved.ok) return resolved;
    const updated = updateSkill(shelf, found.skill.id, { categoryId: resolved.category.id }, '管家', '移动分类');
    if (!updated) return { ok: false, error: '移动失败' };
    updated.scope = 'company';
    updated.ownerAiId = '';
    updated.privateOnly = false;
    acceptIfPending(updated, '管家', '管家决定保留并归类');
    return { ok: true, skill: updated, brief: skillBrief(shelf, updated) };
  }
  function butlerAddCategory(shelf, input) {
    const i = input || {};
    const name = clean(i.name || i.title || i.categoryName, 30);
    if (!name) return { ok: false, error: '类名不能为空' };
    let parentId = str(i.parentId || '').trim();
    if (!parentId && (i.parent || i.parentName || i.parentPath)) {
      const pr = resolveCategory(shelf, {
        category: i.parent || i.parentName || i.parentPath,
        categoryId: typeof i.parent === 'string' && catById(shelf, i.parent) ? i.parent : '',
      });
      if (!pr.ok) return { ok: false, error: '上一级分类不存在' };
      parentId = pr.category ? pr.category.id : '';
    }
    if (parentId && !catById(shelf, parentId)) return { ok: false, error: '上一级分类不存在' };
    return addCategory(shelf, { name, parentId, aliases: i.aliases });
  }

  const PROPOSE_LINE =
    '【技能】你从一件事里总结出可以反复用的做法时，可以在回复末尾写【建议收入技能：标题｜什么时候用｜步骤1；步骤2；步骤3｜预期结果】（只写内容，不用再写「步骤1」「什么时候用」这些字），用户确认后才会保存。';

  return {
    VERSION,
    RECALL_MAX,
    RECALL_CHARS,
    LIFECYCLE,
    LIFECYCLE_LABELS,
    SCOPE_LABELS,
    DEFAULT_TREE,
    PROPOSE_LINE,
    tokens,
    scoreBlob,
    termHits,
    emptyShelf,
    ensure,
    catById,
    childrenOf,
    pathOf,
    pathText,
    subtreeIds,
    addCategory,
    updateCategory,
    removeCategory,
    splitAlias,
    itemsOf,
    placeCard,
    removeCard,
    cardFor,
    makeSkill,
    addSkill,
    skillById,
    updateSkill,
    revertSkill,
    decideSkill,
    deleteSkill,
    locate,
    search,
    listNode,
    byTag,
    allTags,
    expandQuery,
    skillVisible,
    formatSkill,
    recallSkills,
    markUsed,
    libraryBoost,
    memoryHints,
    parseSkillProposals,
    parseSkillBlock,
    stripSkillProposals,
    stripLabel,
    cleanSteps,
    duplicateOf,
    addProposals,
    asksSkill,
    offerProposeLine,
    stripNames,
    cardMissing,
    dropRef,
    RULES,
    stage,
    evaluateSkill,
    recordUse,
    setUseOutcome,
    usesForMessage,
    isNegativeFeedback,
    isMethodNegative,
    judgeUserFeedback,
    judgeReview,
    retireSkill,
    restoreSkill,
    dismissReview,
    canShare,
    requestShare,
    decideShare,
    pendingShares,
    needsReviewList,
    findOwnSkill,
    findCompanySkill,
    promotePreview,
    promoteByUser,
    normalizeSources,
    parseShareRequests,
    stripShareRequests,
    shareHint,
    resolveCategory,
    findSkillExact,
    findSkillsByExactTitle,
    skillBrief,
    listCategoryTree,
    listSkillSummaries,
    isClearAllSkillRequest,
    butlerAddSkill,
    butlerUpdateSkill,
    butlerIgnoreSkill,
    butlerDeleteSkill,
    butlerMoveSkill,
    butlerAddCategory,
    acceptIfPending,
  };
});
