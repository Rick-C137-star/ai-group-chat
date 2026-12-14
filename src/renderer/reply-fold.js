/* 短回复与详情折叠：解析【详情】标记，超长兜底截断。供页面与测试共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ReplyFold = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DETAIL_MARKER = '【详情】';
  /** 模型未遵守标记时，超过该字数才兜底拆开 */
  const FALLBACK_LONG = 120;
  /** 期望正文大约上限（提示词用） */
  const SHORT_TARGET = 60;

  /**
   * 追加到所有角色 system 的通用说话规则（不改人设正文）。
   */
  /** 模块24c：好读——只此一句，放在平原话旁边（不进其他提示词，不限字数、不规定格式） */
  /** 不再向模型注入程序写的说话/好读模板（避免锁死口吻和格式）；界面折叠【详情】仍可用。 */
  const READABLE_RULE = '';

  const SPEAK_RULE = '';

  const DISCUSS_SPEAK_RULE = '';

  /** 要整条展开显示的消息（如纪要官的任务总结）：去掉【详情】标记，不折叠 */
  function unfold(raw) {
    const full = String(raw == null ? '' : raw);
    const text = full.replace(/\n?\s*【详情】\s*\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { short: text, detail: '', raw: full, folded: false };
  }

  /** 即使模型漏写详情，也把已有进展字段放进详情，不编造理由。 */
  function ensureDiscussionDetails(content, progress) {
    const text=String(content || '').trim();
    const p=progress || {};
    if (p.added === undefined && p.missing === undefined && p.unverified === undefined) return text; // 模型没写进展字段就不硬塞“未说明”
    const fields=`本轮新增：${p.added === undefined ? '未说明' : p.added || '无'}\n还缺：${p.missing === undefined ? '未说明' : p.missing || '无'}\n未验证：${p.unverified === undefined ? '本轮主张未核实' : p.unverified || '无'}`;
    const parsed=parseReply(text);
    if(parsed.detail) return text+'\n\n'+fields;
    return text+'\n【详情】\n'+fields;
  }

  function takeLeadSentences(text) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const parts = [];
    const re = /[^。！？!?\n]+[。！？!?\n]?/g;
    let m;
    while ((m = re.exec(raw)) && parts.length < 2) {
      const s = m[0].trim();
      if (s) parts.push(s);
    }
    if (!parts.length) {
      if (raw.length <= SHORT_TARGET) return raw;
      return raw.slice(0, SHORT_TARGET);
    }
    if (parts.length === 1 || parts[0].length >= 40) return parts[0];
    const two = parts[0] + parts[1];
    if (two.length <= FALLBACK_LONG) return two;
    return parts[0];
  }

  /**
   * 把完整回复拆成短正文 + 详情。
   * 存消息时仍保留完整原文；展示与上下文可分别取 short / detail。
   * @returns {{ short: string, detail: string, raw: string, folded: boolean }}
   */
  function parseReply(raw) {
    const full = String(raw == null ? '' : raw);
    const trimmed = full.trim();
    if (!trimmed) {
      return { short: '', detail: '', raw: full, folded: false };
    }

    const idx = trimmed.indexOf(DETAIL_MARKER);
    if (idx >= 0) {
      let short = trimmed.slice(0, idx).replace(/\s+$/u, '').trim();
      let detail = trimmed.slice(idx + DETAIL_MARKER.length).replace(/^\s+/u, '').trim();
      if (!short && detail) {
        const lead = takeLeadSentences(detail);
        if (lead && detail.startsWith(lead) && detail.length > lead.length) {
          short = lead;
          detail = detail.slice(lead.length).replace(/^\s+/u, '').trim();
        } else {
          // 详情本身很短或只有一句：整段当短正文，无需折叠
          short = detail;
          detail = '';
        }
      }
      const folded = !!(detail && (short || detail));
      return {
        short: short || detail || trimmed,
        detail: folded ? detail : '',
        raw: full,
        folded: !!(folded && detail)
      };
    }

    if (trimmed.length > FALLBACK_LONG) {
      const short = takeLeadSentences(trimmed);
      let detail = '';
      let cut = -1;
      if (short && trimmed.startsWith(short)) {
        cut = short.length;
      } else if (short) {
        const norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };
        const want = norm(short);
        let acc = '';
        for (let i = 0; i < trimmed.length; i++) {
          acc += trimmed[i];
          if (norm(acc) === want) { cut = i + 1; break; }
        }
      }
      if (cut > 0) {
        detail = trimmed.slice(cut).replace(/^\s+/u, '').trim();
      } else if (short) {
        // 找不到对应位置就不要胡乱截，整段展开
        return { short: trimmed, detail: '', raw: full, folded: false };
      }
      if (detail && detail !== short) {
        const lead = trimmed.slice(0, cut).replace(/\s+$/u, '').trim();
        return { short: lead || short, detail, raw: full, folded: true };
      }
    }

    return { short: trimmed, detail: '', raw: full, folded: false };
  }

  /** 给其他 AI 看的上下文行：优先短正文，避免互相越说越长 */
  function contextText(raw) {
    const p = parseReply(raw);
    return p.short || String(raw || '').trim();
  }

  return {
    DETAIL_MARKER,
    FALLBACK_LONG,
    SHORT_TARGET,
    READABLE_RULE,
    SPEAK_RULE,
    DISCUSS_SPEAK_RULE,
    unfold,
    ensureDiscussionDetails,
    takeLeadSentences,
    parseReply,
    contextText
  };
});
