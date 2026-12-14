/* 模块19：程序时钟。统一时区、相对时间换算、可被调用的时间查询。纯函数，主进程与页面共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.Clock = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DAY = 86400000;
  const OFFSET = 8 * 3600000; // Asia/Shanghai，中国无夏令时
  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const CN_DIGIT = { 零: 0, '〇': 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const WEEKDAY_CHAR = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

  function cnToNum(s) {
    const t = String(s == null ? '' : s)
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .trim();
    if (!t) return NaN;
    if (/^\d+$/.test(t)) return Number(t);
    if (t === '十') return 10;
    if (/^十/.test(t)) return 10 + (CN_DIGIT[t[1]] == null ? 0 : CN_DIGIT[t[1]]);
    const i = t.indexOf('十');
    if (i >= 0) {
      const a = i === 0 ? 1 : CN_DIGIT[t.slice(0, i)];
      const b = CN_DIGIT[t.slice(i + 1)] == null ? 0 : CN_DIGIT[t.slice(i + 1)];
      return (a == null ? NaN : a) * 10 + b;
    }
    return CN_DIGIT[t] == null ? NaN : CN_DIGIT[t];
  }

  function base(ts) {
    const n = Number(ts);
    return Number.isFinite(n) ? n : Date.now();
  }

  /** 把毫秒时间戳拆成北京时间的年月日时分秒 */
  function parts(ts) {
    const d = new Date(base(ts) + OFFSET);
    return {
      y: d.getUTCFullYear(),
      m: d.getUTCMonth() + 1,
      d: d.getUTCDate(),
      h: d.getUTCHours(),
      mi: d.getUTCMinutes(),
      s: d.getUTCSeconds(),
      dow: d.getUTCDay()
    };
  }
  const pad = (n) => String(n).padStart(2, '0');
  function dateKey(ts) {
    const p = parts(ts);
    return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  }
  function timeKey(ts) {
    const p = parts(ts);
    return `${pad(p.h)}:${pad(p.mi)}`;
  }
  function weekday(ts) {
    return WEEKDAYS[parts(ts).dow];
  }
  function format(ts) {
    const p = parts(ts);
    return `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}（${WEEKDAYS[p.dow]}）`;
  }
  /** 北京时间当天 0 点 */
  function dayStart(ts) {
    return Math.floor((base(ts) + OFFSET) / DAY) * DAY - OFFSET;
  }
  function addDays(ts, n) {
    return dayStart(ts) + Number(n || 0) * DAY;
  }
  /** 北京时间某年某月某日 0 点 */
  function fromYMD(y, m, d) {
    return Date.UTC(y, m - 1, d) - OFFSET;
  }
  function daysInMonth(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  /**
   * 解析一句话里的相对/绝对时间，换算成北京时间具体日期。
   * 返回 [{phrase,date,weekday}] 或 [{phrase,range:[起,止]}]，按出现顺序、去重。
   */
  function resolve(text, ts) {
    const raw = String(text == null ? '' : text);
    const nowTs = base(ts);
    const out = [];
    const seen = new Set();
    const push = (phrase, dts) => {
      const key = dateKey(dts);
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ phrase, date: key, weekday: WEEKDAYS[parts(dts).dow] });
    };
    const pushRange = (phrase, from, to) => {
      out.push({ phrase, range: [dateKey(from), dateKey(to)] });
    };
    let m;

    // 1) 绝对日期：2026-11-07 / 2026/11/7 / 2026年11月7日
    const absRe = /(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*[日号]?/g;
    while ((m = absRe.exec(raw))) {
      const y = +m[1], mo = +m[2], d = +m[3];
      if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) continue;
      push(m[0], fromYMD(y, mo, d));
    }
    // 2) 月日：11月7日 / 11月7号（比今天晚半年以上，视为去年）
    const mdRe = /(?<![\d年])(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g;
    while ((m = mdRe.exec(raw))) {
      const mo = +m[1], d = +m[2];
      if (mo < 1 || mo > 12) continue;
      const p = parts(nowTs);
      if (d < 1 || d > daysInMonth(p.y, mo)) continue;
      let dts = fromYMD(p.y, mo, d);
      if (dts > nowTs + 180 * DAY) dts = fromYMD(p.y - 1, mo, d);
      push(m[0], dts);
    }
    // 3) 相对词（长词优先，避免“大前天”被“前天”重复匹配）
    const relRe = /(大前天|大后天|前一天|后一天|前天|后天|昨天|昨日|昨儿|今天|今日|本日|明天|明日)/g;
    const relMap = {
      大前天: -3, 大后天: 3, 前一天: -1, 后一天: 1, 前天: -2, 后天: 2,
      昨天: -1, 昨日: -1, 昨儿: -1,
      今天: 0, 今日: 0, 本日: 0,
      明天: 1, 明日: 1
    };
    while ((m = relRe.exec(raw))) push(m[0], addDays(nowTs, relMap[m[0]]));

    // 4) N天前 / N天后 / 前N天
    const nRe = /(\d{1,3}|[零〇一二两三四五六七八九十]{1,3})\s*天\s*(前|后)|前\s*(\d{1,3}|[零〇一二两三四五六七八九十]{1,3})\s*天/g;
    while ((m = nRe.exec(raw))) {
      const n = cnToNum(m[1] || m[3]);
      if (!Number.isFinite(n) || n > 365) continue;
      push(m[0], addDays(nowTs, m[2] === '后' ? n : -n));
    }

    // 5) 上周X / 本周X / 下周X
    const wdRe = /(上|本|这|下)\s*(?:个)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天])/g;
    while ((m = wdRe.exec(raw))) {
      const target = WEEKDAY_CHAR[m[2]];
      if (target === undefined) continue;
      const p = parts(nowTs);
      const mondayOffset = p.dow === 0 ? -6 : 1 - p.dow;
      const shift = m[1] === '上' ? -7 : m[1] === '下' ? 7 : 0;
      const monday = addDays(nowTs, mondayOffset + shift);
      push(m[0], addDays(monday, target === 0 ? 6 : target - 1));
    }
    // 6) 上周 / 本周 / 下周（整周范围）
    const wRe = /(上|本|这|下)\s*(?:个)?\s*(?:周|星期|礼拜)(?![一二三四五六日天])/g;
    while ((m = wRe.exec(raw))) {
      const p = parts(nowTs);
      const mondayOffset = p.dow === 0 ? -6 : 1 - p.dow;
      const shift = m[1] === '上' ? -7 : m[1] === '下' ? 7 : 0;
      const monday = addDays(nowTs, mondayOffset + shift);
      pushRange(m[0], monday, addDays(monday, 6));
    }
    // 7) 上个月 / 本月 / 下个月
    const moRe = /(上|本|这|下)\s*(?:个)?\s*月(?!\s*\d)/g;
    while ((m = moRe.exec(raw))) {
      const p = parts(nowTs);
      const shift = m[1] === '上' ? -1 : m[1] === '下' ? 1 : 0;
      const total = p.y * 12 + (p.m - 1) + shift;
      const y = Math.floor(total / 12);
      const mo = ((total % 12) + 12) % 12 + 1;
      const first = fromYMD(y, mo, 1);
      pushRange(m[0], first, addDays(fromYMD(y, mo + 1, 1), -1));
    }
    return out;
  }

  /** 一句话对应的目标日期：优先第一个具体日期，其次区间末日（不超过今天），否则今天 */
  function targetDate(text, ts) {
    const nowTs = base(ts);
    const today = dateKey(nowTs);
    const items = resolve(text, nowTs);
    for (const it of items) if (it.date) return it.date;
    for (const it of items) {
      if (it.range) return it.range[1] < today ? it.range[1] : today;
    }
    return today;
  }

  /** 每轮对话都注入：当前时间 + 使用规则 */
  function block(ts) {
    const p = parts(ts);
    return (
      '【程序时钟】现在是 ' +
      `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)} ${WEEKDAYS[p.dow]}` +
      '（Asia/Shanghai，北京时间）。相对时间按此时钟换算。'
    );
  }

  /** 把用户这句话里的相对时间直接换算好，告诉模型“别再自己算” */
  function relativeBlock(text, ts) {
    const items = resolve(text, ts);
    if (!items.length) return '';
    const lines = items.map((it) =>
      it.range
        ? `“${it.phrase}” = ${it.range[0]} ~ ${it.range[1]}`
        : `“${it.phrase}” = ${it.date}（${it.weekday}）`
    );
    return (
      '【时间解析（程序已换算，直接采用）】' +
      lines.join('；') +
      '。回答时用这些日期，不要再自己推算。'
    );
  }

  /** 模型主动询问时间：【需要时间:昨天是几号】 */
  function parseNeed(text) {
    const raw = String(text == null ? '' : text);
    const m = raw.match(/【需要时间[：:]\s*([^】]{1,120})】/);
    return {
      query: m ? m[1].trim() : '',
      clean: raw.replace(/【需要时间[：:][^】]*】/g, '').trim()
    };
  }

  /**
   * 程序已回答【需要时间】之后的续写收口。
   * 续写成功则用新回复；用户中止则 aborted。
   * 续写失败时：若首轮去掉标记后还有实质内容，keepFirst（保留首轮并去掉标记）；
   * 若首轮只剩标记、去掉后是空的，则标成程序失败，不能当成正常回复。
   */
  function continueResult(retry, caught, firstClean) {
    if (retry && retry.aborted) return { ok: false, aborted: true };
    if (caught) {
      const clean = String(firstClean == null ? '' : firstClean).trim();
      if (clean) return { keepFirst: true };
      const err = (caught && (caught.message || caught.error)) ? String(caught.message || caught.error) : '调用异常';
      return { ok: false, error: '这次失败了。程序回答时间之后，没能继续写完回复：' + err, clockContinueFailed: true };
    }
    if (retry && retry.ok) return retry;
    const clean = String(firstClean == null ? '' : firstClean).trim();
    if (clean) return { keepFirst: true };
    const err = (retry && (retry.error || retry.message)) ? String(retry.error || retry.message) : '续写超时或没有返回结果';
    return { ok: false, error: '这次失败了。程序回答时间之后，没能继续写完回复：' + err, clockContinueFailed: true };
  }

  /** 回答模型的时间询问：本地时钟，不联网、不请求接口 */
  function answer(query, ts) {
    const nowTs = base(ts);
    const q = String(query == null ? '' : query).trim();
    const items = resolve(q, nowTs);
    if (items.length) {
      return items
        .map((it) =>
          it.range
            ? `“${it.phrase}”是 ${it.range[0]} ~ ${it.range[1]}`
            : `“${it.phrase}”是 ${it.date}（${it.weekday}）`
        )
        .join('；');
    }
    return `现在是 ${format(nowTs)}（北京时间）。`;
  }

  /** 检索前把“昨天”这类词换成具体日期，避免把整句口语丢给搜索引擎 */
  function normalizeQuery(question, target, ts) {
    let q = String(question == null ? '' : question).trim();
    if (target) {
      q = q.replace(/大前天|前天|昨天|昨日|今天|今日|明天|后天/g, target);
      if (q.indexOf(target) < 0) q += ' ' + target;
    } else {
      q = q + ' ' + dateKey(ts);
    }
    return q.slice(0, 350);
  }

  return {
    DAY, OFFSET, WEEKDAYS,
    cnToNum, parts, dateKey, timeKey, weekday, format,
    dayStart, addDays, fromYMD, daysInMonth,
    resolve, targetDate, block, relativeBlock, parseNeed, continueResult, answer, normalizeQuery
  };
});
