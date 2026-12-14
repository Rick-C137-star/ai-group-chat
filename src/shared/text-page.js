/* 文字分页：按字/按行续读，截断时明确告知尚未读完和下一页位置。主进程、页面与测试共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TextPage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  /** 一次读取的默认字数上限（可在调用时用 limit 覆盖，不是硬塞给 AI 的格式要求） */
  const DEFAULT_LIMIT = 20000;
  const MIN_LIMIT = 200;
  const MAX_LIMIT = 100000;

  function clampLimit(n) {
    const v = Math.round(Number(n));
    if (!Number.isFinite(v) || v <= 0) return DEFAULT_LIMIT;
    return Math.max(MIN_LIMIT, Math.min(MAX_LIMIT, v));
  }

  /** 与 String.split(/\r?\n/) 对齐的行首偏移（含空文件的 1 行） */
  function lineInfo(text) {
    const t = String(text || '');
    const lines = t.split(/\r?\n/);
    const starts = [0];
    for (let i = 0; i < t.length; i++) {
      if (t[i] === '\n') starts.push(i + 1);
      else if (t[i] === '\r') {
        if (t[i + 1] === '\n') {
          starts.push(i + 2);
          i++;
        } else starts.push(i + 1);
      }
    }
    return { text: t, lines, starts, totalLines: lines.length, totalChars: t.length };
  }

  function lineAt(info, index) {
    const starts = info.starts;
    if (info.totalChars === 0) return 1;
    const pos = Math.max(0, Math.min(info.totalChars, index));
    let lo = 0,
      hi = starts.length - 1,
      ans = 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= pos) {
        ans = mid + 1;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  }

  function offsetOfLine(info, line) {
    const n = Math.max(1, Math.round(Number(line) || 1));
    if (n <= 1) return 0;
    if (n > info.totalLines) return info.totalChars;
    return info.starts[n - 1];
  }

  function endOfLine(info, line) {
    const n = Math.max(1, Math.round(Number(line) || 1));
    if (n >= info.totalLines) return info.totalChars;
    return info.starts[n];
  }

  /**
   * @param {string} text
   * @param {{start?:number,offset?:number,fromChar?:number,startLine?:number,from?:number,line?:number,toLine?:number,to?:number,limit?:number}} opts
   */
  function pageText(text, opts) {
    const info = lineInfo(text);
    const o = opts || {};
    const limit = clampLimit(o.limit);
    const { totalChars, totalLines } = info;

    const explicitStart = o.start != null ? o.start : o.offset != null ? o.offset : o.fromChar;
    let start;
    if (explicitStart != null && Number.isFinite(Number(explicitStart))) {
      start = Math.max(0, Math.min(totalChars, Math.round(Number(explicitStart))));
    } else {
      const sl = o.startLine != null ? o.startLine : o.from != null ? o.from : o.line;
      start = sl != null ? offsetOfLine(info, sl) : 0;
    }

    const endLine = o.toLine != null ? o.toLine : o.to;
    let endCap = totalChars;
    if (endLine != null && Number(endLine) > 0) endCap = Math.min(totalChars, endOfLine(info, endLine));
    if (start > endCap) start = endCap;

    const end = Math.min(endCap, start + limit);
    const chunk = info.text.slice(start, end);
    const unfinished = end < totalChars;
    const fromLine =
      totalChars === 0 ? (totalLines ? 1 : 0) : lineAt(info, start === totalChars ? Math.max(0, start - 1) : start);
    const toLine = chunk === '' ? fromLine : lineAt(info, end - 1);
    const nextStart = unfinished ? end : null;
    const nextLine = unfinished ? lineAt(info, end === totalChars ? end - 1 : end) : null;
    const page = {
      text: chunk,
      totalChars,
      totalLines,
      start,
      end,
      fromLine,
      toLine,
      truncated: unfinished,
      nextStart,
      nextLine,
      limit,
    };
    page.notice = unfinished ? formatNotice(page) : '';
    page.output = chunk + (page.notice ? (chunk && !/\n$/.test(chunk) ? '\n' : '') + page.notice : '');
    return page;
  }

  function formatNotice(page) {
    const p = page || {};
    if (!p.truncated) return '';
    return (
      '（尚未读完：全文共 ' +
      p.totalChars +
      ' 字、' +
      p.totalLines +
      ' 行。本次读到第 ' +
      p.end +
      ' 字（约第 ' +
      p.fromLine +
      '–' +
      p.toLine +
      ' 行）。下一页从第 ' +
      ((p.nextStart || 0) + 1) +
      ' 字 / 第 ' +
      p.nextLine +
      ' 行继续。）'
    );
  }

  return { DEFAULT_LIMIT, MIN_LIMIT, MAX_LIMIT, clampLimit, lineInfo, pageText, formatNotice };
});
