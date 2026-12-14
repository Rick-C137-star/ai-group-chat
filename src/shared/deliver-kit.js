/**
 * 受控文件交付：解析模型标记、校验文件名与格式。
 * CAS-5：在原有文本格式上增加真实 .docx/.xlsx/.pdf/.html 结构化生成入口。
 * 不伪造后缀；旧版 .doc/.xls 宏格式仍拒绝。可在渲染进程与 Node 测试中共用。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.DeliverKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ALLOWED_EXT = {
    '.txt': { mime: 'text/plain', label: '纯文本', kind: 'text' },
    '.md': { mime: 'text/markdown', label: 'Markdown', kind: 'text' },
    '.markdown': { mime: 'text/markdown', label: 'Markdown', kind: 'text' },
    '.csv': { mime: 'text/csv', label: 'CSV', kind: 'text' },
    '.tsv': { mime: 'text/tab-separated-values', label: 'TSV', kind: 'text' },
    '.json': { mime: 'application/json', label: 'JSON', kind: 'text' },
    '.docx': {
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      label: 'Word',
      kind: 'docx',
      structured: true,
    },
    '.xlsx': {
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      label: 'Excel',
      kind: 'xlsx',
      structured: true,
    },
    '.pdf': { mime: 'application/pdf', label: 'PDF', kind: 'pdf', structured: true },
    '.html': { mime: 'text/html', label: 'HTML', kind: 'html', structured: true },
  };
  const OFFICE_EXT = { '.docx': 1, '.xlsx': 1, '.pdf': 1, '.html': 1 };
  const UNSUPPORTED_DOC = new Set([
    '.doc',
    '.docm',
    '.xls',
    '.xlsm',
    '.xlsb',
    '.ppt',
    '.pptx',
    '.pptm',
    '.odt',
    '.ods',
    '.odp',
    '.rtf',
    '.dot',
    '.dotx',
    '.xlt',
    '.xltx',
  ]);
  const MAX_BYTES = 512 * 1024;
  const FORBIDDEN_NAME = /^(config\.json|chats\.json|\.env|id_rsa|id_dsa|id_ecdsa|id_ed25519)$/i;
  const FORBIDDEN_EXT = new Set(['.pem', '.key', '.p12', '.pfx', '.crt', '.cer', '.kdbx']);
  const FORBIDDEN_STEM = /(api[_-]?key|secret|credential|password|private[_-]?key)/i;
  const BLOCK_RE = /【交付文件[:：]\s*([^】]+)\s*】([\s\S]*?)【\/交付文件】/g;
  const UNSAFE_ATTACH_RE = /【附件[:：]\s*([^】]+)】/g;

  const INSTRUCTIONS = [
    '【交付文件】要给用户可打开的附件时写：',
    '【交付文件:文件名.md】',
    '正文内容',
    '【/交付文件】',
    '支持 .txt .md .csv .tsv .json，以及程序生成的真实 .docx .xlsx .pdf .html（不要只改后缀假装）。文件名只能是普通短名，禁止路径穿越和密钥/配置等敏感文件名。空内容或写入失败时不要声称已交付。',
  ].join('\n');

  function extOf(name) {
    const s = String(name || '');
    const i = s.lastIndexOf('.');
    if (i <= 0 || i === s.length - 1) return '';
    return s.slice(i).toLowerCase();
  }

  function utf8Bytes(text) {
    if (typeof Buffer !== 'undefined') return Buffer.byteLength(String(text), 'utf8');
    return new TextEncoder().encode(String(text)).length;
  }

  function sanitizeName(name) {
    return String(name || '')
      .trim()
      .replace(/[<>:"|?*\u0000-\u001f]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120);
  }

  function hasUnsafePath(name) {
    const s = String(name || '').trim();
    if (!s) return true;
    if (s.includes('..')) return true;
    if (/[\\/]/.test(s)) return true;
    if (/^[a-zA-Z]:/.test(s)) return true;
    if (s.startsWith('\\\\') || s.startsWith('//')) return true;
    if (s.startsWith('~')) return true;
    return false;
  }

  function kindOf(ext) {
    const meta = ALLOWED_EXT[String(ext || '').toLowerCase()];
    return (meta && meta.kind) || 'text';
  }

  function mimeOf(ext) {
    const meta = ALLOWED_EXT[String(ext || '').toLowerCase()];
    return (meta && meta.mime) || 'application/octet-stream';
  }

  function isOfficeExt(ext) {
    return !!OFFICE_EXT[String(ext || '').toLowerCase()];
  }

  function validateName(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { ok: false, error: '缺少文件名，未写入文件' };
    if (hasUnsafePath(trimmed)) {
      return { ok: false, error: '拒绝绝对路径或路径穿越，只能使用普通文件名，未写入文件' };
    }
    if (trimmed.length > 120) return { ok: false, error: '文件名过长，未写入文件' };
    const filename = sanitizeName(trimmed);
    if (!filename || filename === '.' || hasUnsafePath(filename)) {
      return { ok: false, error: '文件名不合法，未写入文件' };
    }
    const ext = extOf(filename);
    if (FORBIDDEN_NAME.test(filename) || FORBIDDEN_EXT.has(ext) || FORBIDDEN_STEM.test(filename)) {
      return { ok: false, error: '拒绝密钥或敏感文件名，未写入文件' };
    }
    if (!ALLOWED_EXT[ext]) {
      if (UNSUPPORTED_DOC.has(ext)) {
        return {
          ok: false,
          error:
            '不支持生成 ' +
            ext +
            '（不会伪造该后缀）。当前可交付：txt / Markdown / CSV / TSV / JSON / Word(.docx) / Excel(.xlsx) / PDF / HTML。未写入文件',
        };
      }
      return {
        ok: false,
        error:
          '不支持的格式 ' +
          (ext || '（无后缀）') +
          '。当前可交付：txt / Markdown / CSV / TSV / JSON / Word(.docx) / Excel(.xlsx) / PDF / HTML。未写入文件',
      };
    }
    return { ok: true, filename, ext };
  }

  function validateContent(content) {
    if (content == null) return { ok: false, error: '空输出，未写入文件' };
    const text = String(content);
    if (!text.trim()) return { ok: false, error: '空输出，未写入文件' };
    const bytes = utf8Bytes(text);
    if (bytes > MAX_BYTES) {
      return { ok: false, error: '超过大小上限 ' + MAX_BYTES + ' 字节，未写入文件' };
    }
    return { ok: true, text, bytes };
  }

  function parse(text) {
    const src = String(text || '');
    const blocks = [];
    const rejected = [];
    const used = [];
    let m;
    const re = new RegExp(BLOCK_RE.source, 'g');
    while ((m = re.exec(src))) {
      used.push({ start: m.index, end: m.index + m[0].length });
      const nameCheck = validateName(m[1]);
      const bodyCheck = nameCheck.ok ? validateContent(m[2]) : null;
      if (!nameCheck.ok) {
        rejected.push({ filename: String(m[1] || '').trim(), error: nameCheck.error, raw: m[0] });
      } else if (!bodyCheck.ok) {
        rejected.push({ filename: nameCheck.filename, error: bodyCheck.error, raw: m[0] });
      } else {
        blocks.push({
          filename: nameCheck.filename,
          ext: nameCheck.ext,
          content: bodyCheck.text,
          bytes: bodyCheck.bytes,
          kind: kindOf(nameCheck.ext),
        });
      }
    }
    const unsafe = new RegExp(UNSAFE_ATTACH_RE.source, 'g');
    while ((m = unsafe.exec(src))) {
      rejected.push({
        filename: String(m[1] || '').trim(),
        error: '已拒绝不安全的【附件:…】路径触发，程序不会按绝对路径读盘或交付。未写入文件',
        raw: m[0],
        unsafeAttach: true,
      });
      used.push({ start: m.index, end: m.index + m[0].length });
    }
    used.sort((a, b) => a.start - b.start);
    let clean = '';
    let pos = 0;
    for (const u of used) {
      clean += src.slice(pos, u.start);
      pos = u.end;
    }
    clean += src.slice(pos);
    clean = clean.replace(/\n{3,}/g, '\n\n').trim();
    return { blocks, rejected, clean, hadMarkup: used.length > 0 };
  }

  function cardActions(f, esc) {
    if (!f || !f.generated || !f.id) return '';
    const id = esc(f.id);
    return (
      '<div class="file-actions"><button type="button" class="ghost-btn" data-deliver-open="' +
      id +
      '">打开</button><button type="button" class="ghost-btn" data-deliver-save="' +
      id +
      '">另存为</button></div>'
    );
  }

  function splitMdRow(line) {
    let s = String(line || '').trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map(function (c) {
      return c.trim();
    });
  }

  function isMdSepRow(line) {
    const s = String(line || '').trim();
    if (!s.startsWith('|') && !/^\s*[-:| ]+$/.test(s)) return false;
    const cells = splitMdRow(s);
    return (
      cells.length > 0 &&
      cells.every(function (c) {
        return /^:?-+:?$/.test(c) || c === '';
      }) &&
      cells.some(function (c) {
        return /-/.test(c);
      })
    );
  }

  function looksJson(s) {
    const t = String(s || '').trim();
    return t.startsWith('{') || t.startsWith('[');
  }

  function asText(v) {
    if (v == null) return '';
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    return String(v);
  }

  function collectStrings(blocks) {
    const out = [];
    (blocks || []).forEach(function (b) {
      if (b && b.text) out.push(String(b.text));
      if (b && Array.isArray(b.items))
        b.items.forEach(function (it) {
          out.push(asText(it));
        });
      if (b && Array.isArray(b.rows)) {
        b.rows.forEach(function (r) {
          if (Array.isArray(r))
            r.forEach(function (c) {
              out.push(asText(c));
            });
        });
      }
    });
    return out.filter(function (x) {
      return String(x).trim();
    });
  }

  function parseMarkdownLite(text) {
    const lines = String(text || '')
      .replace(/\r\n/g, '\n')
      .split('\n');
    const blocks = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!String(line).trim()) {
        i++;
        continue;
      }
      if (/^```/.test(line)) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        blocks.push({ type: 'pre', text: buf.join('\n') });
        continue;
      }
      const h = line.match(/^(#{1,3})\s+(.+)$/);
      if (h) {
        blocks.push({ type: 'h' + h[1].length, text: h[2].trim() });
        i++;
        continue;
      }
      if (/^\|/.test(line) && i + 1 < lines.length && isMdSepRow(lines[i + 1])) {
        const rows = [];
        while (i < lines.length && /^\|/.test(lines[i])) {
          if (!isMdSepRow(lines[i])) rows.push(splitMdRow(lines[i]));
          i++;
        }
        if (rows.length) blocks.push({ type: 'table', rows: rows });
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i++;
        }
        blocks.push({ type: 'ul', items: items });
        continue;
      }
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
          i++;
        }
        blocks.push({ type: 'ol', items: items });
        continue;
      }
      const parts = [];
      while (
        i < lines.length &&
        String(lines[i]).trim() &&
        !/^(#{1,3})\s+/.test(lines[i]) &&
        !(/^\|/.test(lines[i]) && i + 1 < lines.length && isMdSepRow(lines[i + 1])) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !/^```/.test(lines[i])
      ) {
        parts.push(lines[i].trim());
        i++;
      }
      blocks.push({ type: 'p', text: parts.join('\n') });
    }
    return blocks;
  }

  function parseBlocks(text) {
    const raw = String(text || '').replace(/\r\n/g, '\n');
    const trimmed = raw.trim();
    if (looksJson(trimmed)) {
      try {
        const j = JSON.parse(trimmed);
        if (j && Array.isArray(j.sheets)) {
          const blocks = [];
          if (j.title) blocks.push({ type: 'h1', text: String(j.title) });
          j.sheets.forEach(function (sh) {
            if (sh && sh.name) blocks.push({ type: 'h2', text: String(sh.name) });
            if (sh && Array.isArray(sh.rows) && sh.rows.length) {
              blocks.push({
                type: 'table',
                rows: sh.rows.map(function (r) {
                  return Array.isArray(r) ? r.slice() : [r];
                }),
              });
            }
          });
          return { ok: true, format: 'json-workbook', title: j.title ? String(j.title) : '', blocks: blocks };
        }
        if (j && (Array.isArray(j.blocks) || j.title != null)) {
          const blocks = Array.isArray(j.blocks) ? j.blocks.filter(Boolean) : [];
          const title =
            j.title != null
              ? String(j.title)
              : (
                  blocks.find(function (b) {
                    return b.type === 'h1';
                  }) || {}
                ).text || '';
          return { ok: true, format: 'json-document', title: title, blocks: blocks };
        }
      } catch (err) {
        return { ok: false, error: '结构化 JSON 无法解析：' + ((err && err.message) || err) };
      }
    }
    const blocks = parseMarkdownLite(raw);
    const title =
      (
        blocks.find(function (b) {
          return b.type === 'h1';
        }) || {}
      ).text || '';
    return { ok: true, format: 'markdown', title: title, blocks: blocks };
  }

  function splitDelim(line, delim) {
    if (delim === '\t') return String(line).split('\t');
    const out = [];
    let cur = '';
    let q = false;
    const s = String(line);
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"') {
        if (q && s[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = !q;
      } else if (ch === delim && !q) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out;
  }

  function parseWorkbook(text) {
    const raw = String(text || '').replace(/\r\n/g, '\n');
    const trimmed = raw.trim();
    if (looksJson(trimmed)) {
      try {
        const j = JSON.parse(trimmed);
        if (j && Array.isArray(j.sheets)) {
          const sheets = j.sheets
            .filter(function (s) {
              return s && Array.isArray(s.rows);
            })
            .map(function (s, i) {
              return {
                name: String(s.name || '工作表' + (i + 1)).slice(0, 31) || '工作表' + (i + 1),
                rows: s.rows.map(function (r) {
                  return Array.isArray(r) ? r.slice() : [r];
                }),
              };
            });
          if (!sheets.length) return { ok: false, error: 'xlsx 的 sheets 没有可用行' };
          return { ok: true, format: 'json-workbook', sheets: sheets };
        }
        if (j && Array.isArray(j.rows)) {
          return {
            ok: true,
            format: 'json-workbook',
            sheets: [
              {
                name: '工作表1',
                rows: j.rows.map(function (r) {
                  return Array.isArray(r) ? r.slice() : [r];
                }),
              },
            ],
          };
        }
        if (j && Array.isArray(j.blocks)) {
          const tables = j.blocks.filter(function (b) {
            return b && b.type === 'table' && Array.isArray(b.rows);
          });
          if (!tables.length) return { ok: false, error: 'xlsx 的 JSON 缺少 sheets/rows/table' };
          return {
            ok: true,
            format: 'json-document',
            sheets: tables.map(function (t, i) {
              return { name: String(t.name || '工作表' + (i + 1)).slice(0, 31), rows: t.rows };
            }),
          };
        }
        if (j && typeof j === 'object') {
          return { ok: false, error: 'xlsx 的 JSON 缺少 sheets/rows/table，未写入文件' };
        }
      } catch (err) {
        return { ok: false, error: 'xlsx JSON 无法解析：' + ((err && err.message) || err) };
      }
    }
    const parsed = parseBlocks(raw);
    if (!parsed.ok) return parsed;
    const tables = (parsed.blocks || []).filter(function (b) {
      return b.type === 'table' && Array.isArray(b.rows) && b.rows.length;
    });
    if (tables.length) {
      return {
        ok: true,
        format: parsed.format,
        sheets: tables.map(function (t, i) {
          return { name: String(t.name || '工作表' + (i + 1)).slice(0, 31), rows: t.rows };
        }),
      };
    }
    const lines = trimmed.split('\n');
    const comma = lines[0].includes(',');
    const tab = lines[0].includes('\t');
    let delim = null;
    if (tab && (!comma || trimmed.split('\t').length >= trimmed.split(',').length)) delim = '\t';
    else if (comma) delim = ',';
    const rows = lines.map(function (line) {
      return delim ? splitDelim(line, delim) : [line];
    });
    if (
      !rows.length ||
      rows.every(function (r) {
        return r.every(function (c) {
          return !String(c || '').trim();
        });
      })
    ) {
      return { ok: false, error: 'xlsx 正文没有可用表格或行列' };
    }
    return {
      ok: true,
      format: delim === '\t' ? 'tsv' : delim === ',' ? 'csv' : 'lines',
      sheets: [{ name: '工作表1', rows: rows }],
    };
  }

  function expectedSnippets(source, ext) {
    const e = String(ext || '').toLowerCase();
    let strings = [];
    if (e === '.xlsx') {
      const wb = parseWorkbook(source);
      if (wb.ok) {
        wb.sheets.forEach(function (sh) {
          strings.push(sh.name);
          (sh.rows || []).forEach(function (r) {
            (r || []).forEach(function (c) {
              strings.push(asText(c));
            });
          });
        });
      }
    } else if (e === '.docx' || e === '.pdf' || e === '.html') {
      const doc = parseBlocks(source);
      if (doc.ok) {
        if (doc.title) strings.push(doc.title);
        strings = strings.concat(collectStrings(doc.blocks));
      }
    } else {
      strings = [String(source || '')];
    }
    const uniq = [];
    const seen = {};
    strings.forEach(function (s) {
      const t = String(s || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (t.length < 2) return;
      if (seen[t]) return;
      seen[t] = 1;
      uniq.push(t);
    });
    return uniq.slice(0, 24);
  }

  return {
    INSTRUCTIONS,
    ALLOWED_EXT,
    UNSUPPORTED_DOC,
    MAX_BYTES,
    extOf,
    utf8Bytes,
    validateName,
    validateContent,
    hasUnsafePath,
    parse,
    cardActions,
    kindOf,
    mimeOf,
    isOfficeExt,
    parseBlocks,
    parseWorkbook,
    parseMarkdownLite,
    expectedSnippets,
    collectStrings,
  };
});
