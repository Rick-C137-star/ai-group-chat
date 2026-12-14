/* 离线抽取文档正文：按文件魔数识别真实格式，不启动 Word/Office，不执行宏、脚本或文档内指令。 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const MAX_TEXT = 1800000;
const OLE_MAGIC = Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
const WORD_EXTS = new Set(['.doc', '.dot', '.docm', '.wps']);
const OFFICE_EXTS = new Set(['.doc', '.dot', '.docm', '.wps', '.docx', '.xlsx', '.pdf']);
const EXEC_EXTS = new Set(['.exe', '.dll', '.com', '.msi', '.scr', '.bat', '.cmd', '.pif', '.cpl', '.sys', '.vbs', '.wsf']);

function decode8(buf, codepage) {
  const enc = codepage === 936 || codepage === 54936 ? 'gb18030'
    : codepage === 950 ? 'big5'
    : codepage === 932 ? 'shift_jis'
    : codepage === 949 ? 'euc-kr'
    : codepage === 65001 || codepage === 65000 ? 'utf-8'
    : codepage === 1251 ? 'windows-1251'
    : codepage === 1250 ? 'windows-1250'
    : 'windows-1252';
  try { return new TextDecoder(enc).decode(buf); } catch (_) {}
  if (enc !== 'gb18030') {
    try { return new TextDecoder('gb18030').decode(buf); } catch (_) {}
  }
  try { return new TextDecoder('windows-1252').decode(buf); } catch (_) {}
  return buf.toString('latin1');
}

function skipBom(buf) {
  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) return buf.subarray(3);
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) return buf.subarray(2);
  if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) return buf.subarray(2);
  return buf;
}

function looksHtml(head) {
  const s = String(head || '').replace(/^\uFEFF/, '').trimStart();
  return /^(<!DOCTYPE\s+html\b|<!--|<html[\s>]|<HTML[\s>])/i.test(s);
}

function sniff(buf, name) {
  const ext = path.extname(String(name || '')).toLowerCase();
  if (!buf || !buf.length) return { format: 'empty', kind: 'empty' };
  if (buf[0] === 0x4D && buf[1] === 0x5A) return { format: 'executable', kind: 'binary' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(OLE_MAGIC)) return { format: 'ole', kind: 'document' };
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04) return { format: 'zip', kind: 'document' };
  const raw = skipBom(buf);
  const latin = raw.toString('latin1', 0, Math.min(64, raw.length)).replace(/^\s+/, '');
  if (latin.startsWith('{\\rtf')) return { format: 'rtf', kind: 'document' };
  if (latin.startsWith('%PDF')) return { format: 'pdf', kind: 'document' };
  let head;
  if (buf[0] === 0xFF && buf[1] === 0xFE) head = buf.subarray(2, Math.min(buf.length, 514)).toString('utf16le');
  else head = raw.toString('utf8', 0, Math.min(512, raw.length));
  if (looksHtml(head)) return { format: 'html', kind: 'document' };
  if (OFFICE_EXTS.has(ext)) return { format: 'unknown-office', kind: 'document' };
  return { format: 'unknown', kind: null };
}

function shouldExtract(sniffed, name) {
  const ext = path.extname(String(name || '')).toLowerCase();
  if (EXEC_EXTS.has(ext)) return false;
  if (!sniffed) return WORD_EXTS.has(ext);
  if (sniffed.format === 'executable') return false;
  if (sniffed.format === 'ole' || sniffed.format === 'rtf' || sniffed.format === 'html' || sniffed.format === 'zip' || sniffed.format === 'pdf' || sniffed.format === 'unknown-office') return true;
  return WORD_EXTS.has(ext);
}

function cleanWordText(s) {
  return String(s || '')
    .replace(/\r\n/g, '\n')
    .replace(/[\r\x0b\x0c]/g, '\n')
    .replace(/\x07/g, '\t')
    .replace(/[\x00-\x08\x0e-\x1f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function fail(reason, extra) {
  return Object.assign({ ok: false, text: '', reason, format: (extra && extra.format) || '' }, extra || {});
}
function ok(text, extra) {
  const t = String(text || '');
  const sliced = t.length > MAX_TEXT;
  const out = sliced ? t.slice(0, MAX_TEXT) : t;
  const note = sliced ? '正文已截到180万字，完整文件仍保留在本机；可用分页继续读。' : ((extra && extra.note) || '');
  if (!out.trim()) return fail((extra && extra.emptyReason) || '文件已打开，但没有可提取的正文（可能是空文档、只含图片或扫描件）。不代表已经读过内容。', extra);
  return Object.assign({ ok: true, text: out, reason: '', note }, extra || {});
}

/* —— CFB / OLE —— */
const END = 0xFFFFFFFE;
const FATSECT = 0xFFFFFFFD;
const FREE = 0xFFFFFFFF;

function readCfb(buf) {
  if (!buf || buf.length < 512 || !buf.subarray(0, 8).equals(OLE_MAGIC)) throw Error('不是 OLE 复合文档');
  const shift = buf.readUInt16LE(0x1E);
  const sectorSize = 1 << shift;
  if (sectorSize !== 512 && sectorSize !== 4096) throw Error('不支持的 OLE 扇区大小');
  const miniShift = buf.readUInt16LE(0x20);
  const miniSize = 1 << miniShift;
  const cutoff = buf.readUInt32LE(0x38) || 4096;
  const dirStart = buf.readUInt32LE(0x30);
  const fatCount = buf.readUInt32LE(0x2C);
  if (fatCount > 4096 || buf.length > 80 * 1024 * 1024) throw Error('OLE 文档过大或结构异常，已停止读取');
  const fat = [];
  const addFatSector = (sec) => {
    if (sec >= 0xFFFFFFFA) return;
    const off = 512 + sec * sectorSize;
    if (off + sectorSize > buf.length) return;
    for (let i = 0; i < sectorSize; i += 4) fat.push(buf.readUInt32LE(off + i));
  };
  for (let i = 0; i < 109; i++) addFatSector(buf.readUInt32LE(0x4C + i * 4));
  let difat = buf.readUInt32LE(0x44);
  let guard = 0;
  while (difat < 0xFFFFFFFA && guard++ < 128) {
    const off = 512 + difat * sectorSize;
    if (off + sectorSize > buf.length) break;
    for (let i = 0; i < sectorSize - 4; i += 4) addFatSector(buf.readUInt32LE(off + i));
    difat = buf.readUInt32LE(off + sectorSize - 4);
  }
  const readChain = (start, maxBytes) => {
    const chunks = [];
    let sec = start, n = 0, total = 0;
    const seen = new Set();
    while (sec < 0xFFFFFFFA && n++ < fat.length + 2) {
      if (seen.has(sec)) throw Error('OLE 扇区链循环，文件可能已损坏');
      seen.add(sec);
      const off = 512 + sec * sectorSize;
      if (off + sectorSize > buf.length) break;
      const take = Math.min(sectorSize, maxBytes - total);
      chunks.push(buf.subarray(off, off + take));
      total += take;
      if (total >= maxBytes) break;
      sec = fat[sec] >>> 0;
    }
    return Buffer.concat(chunks, total);
  };
  const dirBuf = readChain(dirStart, 8 * 1024 * 1024);
  const entries = [];
  for (let i = 0; i + 128 <= dirBuf.length; i += 128) {
    const nameLen = dirBuf.readUInt16LE(i + 64);
    const type = dirBuf[i + 66];
    if (!type) continue;
    const nameBytes = Math.max(0, Math.min(64, nameLen - 2));
    const name = dirBuf.subarray(i, i + Math.max(0, nameBytes)).toString('utf16le').replace(/\0+$/, '');
    entries.push({
      name,
      type,
      start: dirBuf.readUInt32LE(i + 116),
      size: dirBuf.readUInt32LE(i + 120)
    });
  }
  const root = entries.find((e) => e.type === 5) || entries[0];
  const miniFatStart = buf.readUInt32LE(0x3C);
  let miniFat = [];
  if (miniFatStart < 0xFFFFFFFA) {
    const mb = readChain(miniFatStart, 2 * 1024 * 1024);
    for (let i = 0; i + 4 <= mb.length; i += 4) miniFat.push(mb.readUInt32LE(i));
  }
  const miniContainer = root && root.size ? readChain(root.start, Math.min(root.size, 32 * 1024 * 1024)) : Buffer.alloc(0);
  const streams = {};
  const readStream = (e) => {
    if (!e || e.size <= 0) return Buffer.alloc(0);
    const max = Math.min(e.size, 32 * 1024 * 1024);
    if (e.size < cutoff && miniContainer.length) {
      const chunks = [];
      let sec = e.start, total = 0, n = 0;
      const seen = new Set();
      while (sec < 0xFFFFFFFA && n++ < miniFat.length + 2 && total < max) {
        if (seen.has(sec)) break;
        seen.add(sec);
        const off = sec * miniSize;
        if (off >= miniContainer.length) break;
        const take = Math.min(miniSize, max - total, miniContainer.length - off);
        chunks.push(miniContainer.subarray(off, off + take));
        total += take;
        sec = (miniFat[sec] != null ? miniFat[sec] : END) >>> 0;
      }
      return Buffer.concat(chunks, Math.min(total, max)).subarray(0, max);
    }
    return readChain(e.start, max).subarray(0, max);
  };
  for (const e of entries) {
    if (e.type === 2 && e.name) streams[e.name] = e;
  }
  return { entries, streams, readStream };
}

function streamByName(cfb, names) {
  for (const n of names) {
    const key = Object.keys(cfb.streams).find((k) => k.toLowerCase() === String(n).toLowerCase());
    if (key) return { name: key, entry: cfb.streams[key] };
  }
  return null;
}

function extractOleWord(buf) {
  let cfb;
  try { cfb = readCfb(buf); } catch (e) { return fail('Word 复合文档结构损坏或无法识别：' + String(e.message || e) + ' 不代表已经读过内容。', { format: 'ole' }); }
  if (streamByName(cfb, ['EncryptedPackage', 'EncryptionInfo'])) {
    return fail('这是加密文档，没有密码，无法读取正文。', { format: 'ole-encrypted' });
  }
  const word = streamByName(cfb, ['WordDocument']);
  if (!word) {
    return fail('这是 OLE 复合文档，但不是可提取的 Word 文档（未找到 WordDocument 流）。不代表已经读过内容。', { format: 'ole-other' });
  }
  const wd = cfb.readStream(word.entry);
  if (wd.length < 32) return fail('Word 文件头过短，文件可能已损坏。', { format: 'ole-word' });
  const ident = wd.readUInt16LE(0);
  if (ident !== 0xA5EC && ident !== 0xA5DC && ident !== 0xA5C0) {
    return fail('Word 文件标识无法识别（不是常见的 Word 97–2003 文档）。', { format: 'ole-word' });
  }
  const nFib = wd.readUInt16LE(2);
  const flags = wd.readUInt16LE(0x0A);
  const encrypted = !!(flags & 0x0100) || !!(flags & 0x8000);
  if (encrypted) return fail('这是加密或不支持的混淆 Word 文档，没有密码，无法读取正文。', { format: 'ole-encrypted' });
  if (nFib && nFib < 0x00C1) {
    return fail('这是更早的 Word 版本（早于 Word 97），当前离线方案无法提取正文。本机未安装 Word 或 LibreOffice。', { format: 'ole-old' });
  }
  if (wd.length < 0x01A8) return fail('Word 文件信息块不完整，文件可能已损坏。', { format: 'ole-word' });
  const tableName = (flags & 0x0200) ? '1Table' : '0Table';
  const ccpText = wd.readInt32LE(0x4C);
  const fcClx = wd.readInt32LE(0x1A2);
  const lcbClx = wd.readInt32LE(0x1A6);
  const farEast = !!(flags & 0x4000);
  const lid = wd.readUInt16LE(6);
  const codepage = (farEast || lid === 0x0804 || lid === 0x0404 || lid === 0x0C04) ? 936 : 1252;
  const tableEnt = streamByName(cfb, [tableName]);
  const table = tableEnt ? cfb.readStream(tableEnt.entry) : Buffer.alloc(0);
  let text = '';
  if (lcbClx > 0 && fcClx >= 0 && table.length >= fcClx + lcbClx) {
    try { text = readClx(wd, table.subarray(fcClx, fcClx + lcbClx), ccpText, codepage); } catch (_) { text = ''; }
  }
  if (!cleanWordText(text) && ccpText > 0) {
    text = fallbackWordText(wd, ccpText, codepage);
  }
  const cleaned = cleanWordText(text);
  return ok(cleaned, { format: 'ole-word', emptyReason: '这份 Word 文档没有可提取的正文（可能是空文档、只含图片或扫描件）。不代表已经读过内容。' });
}

function readClx(wd, clx, ccpText, codepage) {
  let i = 0;
  let pieces = null;
  while (i < clx.length) {
    const typ = clx[i];
    if (typ === 0x01) {
      if (i + 3 > clx.length) break;
      const cb = clx.readUInt16LE(i + 1);
      i += 3 + cb;
    } else if (typ === 0x02) {
      if (i + 5 > clx.length) break;
      const lcb = clx.readUInt32LE(i + 1);
      const plc = clx.subarray(i + 5, i + 5 + lcb);
      pieces = parsePlcPcd(plc);
      break;
    } else {
      break;
    }
  }
  if (!pieces || !pieces.length) throw Error('无文本块表');
  const limit = ccpText > 0 ? Math.min(ccpText, MAX_TEXT) : MAX_TEXT;
  let cp = 0;
  let out = '';
  for (const p of pieces) {
    const count = p.ccp;
    if (cp >= limit) break;
    const take = Math.min(count, limit - cp);
    out += readPiece(wd, p, take, codepage);
    cp += count;
  }
  return out;
}

function parsePlcPcd(plc) {
  // n pieces: (n+1)*4 + n*8 = plc.length => n = (len-4)/12
  if (plc.length < 16) return [];
  const n = Math.floor((plc.length - 4) / 12);
  if (n <= 0 || n > 20000) return [];
  const cps = [];
  for (let i = 0; i <= n; i++) cps.push(plc.readInt32LE(i * 4));
  const pcdOff = (n + 1) * 4;
  const pieces = [];
  for (let i = 0; i < n; i++) {
    const off = pcdOff + i * 8;
    if (off + 8 > plc.length) break;
    const fcRaw = plc.readUInt32LE(off + 2);
    const compressed = !!(fcRaw & 0x40000000);
    const fc = compressed ? (fcRaw & 0x3FFFFFFF) / 2 : (fcRaw & 0x3FFFFFFF);
    pieces.push({ ccp: Math.max(0, cps[i + 1] - cps[i]), fc, compressed });
  }
  return pieces;
}

function readPiece(wd, piece, take, codepage) {
  if (take <= 0) return '';
  const fc = piece.fc | 0;
  if (fc < 0 || fc >= wd.length) return '';
  if (piece.compressed) {
    const end = Math.min(wd.length, fc + take);
    return decode8(wd.subarray(fc, end), codepage);
  }
  const end = Math.min(wd.length, fc + take * 2);
  return wd.subarray(fc, end).toString('utf16le');
}

function fallbackWordText(wd, ccpText, codepage) {
  const start = 0x0800;
  if (start >= wd.length || ccpText <= 0) return '';
  const n = Math.min(ccpText, MAX_TEXT);
  if (start + n * 2 <= wd.length) {
    const t = wd.subarray(start, start + n * 2).toString('utf16le');
    const printable = [...t.slice(0, 200)].filter((c) => c >= ' ' || c === '\n' || c === '\t' || c === '\r').length;
    if (printable >= Math.min(20, t.length) * 0.5) return t;
  }
  if (start + n <= wd.length) return decode8(wd.subarray(start, start + n), codepage);
  return '';
}

/* —— RTF —— */
function extractRtf(buf) {
  const raw = skipBom(buf);
  const src = raw[0] === 0xFF && raw[1] === 0xFE ? raw.toString('utf16le') : raw.toString('latin1');
  if (!src.replace(/^\s+/, '').startsWith('{\\rtf')) return fail('扩展名像 Word，但不是可识别的 RTF。', { format: 'rtf' });
  const skipDest = /^(fonttbl|filetbl|colortbl|stylesheet|listtable|listoverridetable|revtbl|rsidtbl|generator|info|pict|object|objdata|objclass|objw|objh|themedata|colorschememapping|latentstyles|datastore|xmlnstbl|mmathPr|pnseclvl|headerl|headerr|headerf|footerl|footerr|footerf|header|footer|footnote|ftnsep|aftnsep|aftncn|xmm)$/i;
  let i = 0;
  let depth = 0;
  let skipUntil = -1;
  let uc = 1;
  let cpg = 1252;
  let out = '';
  const byteBuf = [];
  const flushBytes = () => {
    if (!byteBuf.length) return;
    out += decode8(Buffer.from(byteBuf), cpg);
    byteBuf.length = 0;
  };
  const skipGroupFrom = (startDepth) => { skipUntil = startDepth; };
  while (i < src.length) {
    const ch = src[i];
    if (skipUntil >= 0 && depth <= skipUntil && ch === '}') {
      // handled below
    }
    if (ch === '{') {
      depth++;
      i++;
      continue;
    }
    if (ch === '}') {
      if (skipUntil >= 0 && depth - 1 <= skipUntil) skipUntil = -1;
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (skipUntil >= 0 && depth > skipUntil) { i++; continue; }
    if (ch === '\\') {
      if (src[i + 1] === '\\') { flushBytes(); out += '\\'; i += 2; continue; }
      if (src[i + 1] === '{') { flushBytes(); out += '{'; i += 2; continue; }
      if (src[i + 1] === '}') { flushBytes(); out += '}'; i += 2; continue; }
      if (src[i + 1] === "'") {
        const hex = src.slice(i + 2, i + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          byteBuf.push(parseInt(hex, 16));
          i += 4;
          continue;
        }
      }
      if (src[i + 1] === '*') {
        // skipped destination
        flushBytes();
        skipGroupFrom(depth - 1);
        i += 2;
        continue;
      }
      i++;
      let word = '';
      while (i < src.length && /[a-zA-Z]/.test(src[i])) { word += src[i]; i++; }
      let num = null;
      let neg = false;
      if (src[i] === '-') { neg = true; i++; }
      if (i < src.length && /[0-9]/.test(src[i])) {
        let d = '';
        while (i < src.length && /[0-9]/.test(src[i])) { d += src[i]; i++; }
        num = parseInt(d, 10);
        if (neg) num = -num;
      }
      if (src[i] === ' ') i++;
      flushBytes();
      if (skipDest.test(word)) { skipGroupFrom(depth - 1); continue; }
      if (word === 'bin' && num > 0) { i += Math.min(num, src.length - i); continue; }
      if (word === 'ansicpg' && num != null) { cpg = num; continue; }
      if (word === 'uc' && num != null) { uc = Math.max(0, num); continue; }
      if (word === 'u' && num != null) {
        let cp = num;
        if (cp < 0) cp += 65536;
        out += String.fromCharCode(cp);
        i += Math.min(uc, Math.max(0, src.length - i));
        continue;
      }
      if (word === 'par' || word === 'line' || word === 'page' || word === 'sect') { out += '\n'; continue; }
      if (word === 'tab') { out += '\t'; continue; }
      if (word === 'emdash') { out += '—'; continue; }
      if (word === 'endash') { out += '–'; continue; }
      if (word === 'lquote' || word === 'rquote') { out += "'"; continue; }
      if (word === 'ldblquote' || word === 'rdblquote') { out += '"'; continue; }
      continue;
    }
    if (ch === '\r' || ch === '\n') { i++; continue; }
    flushBytes();
    out += ch;
    i++;
  }
  flushBytes();
  return ok(cleanWordText(out), { format: 'rtf', emptyReason: '这份 RTF 文档没有可提取的正文。不代表已经读过内容。' });
}

/* —— HTML —— */
function extractHtml(buf) {
  const raw = skipBom(buf);
  let html;
  if (buf[0] === 0xFF && buf[1] === 0xFE) html = buf.subarray(2).toString('utf16le');
  else {
    try { html = new TextDecoder('utf-8', { fatal: false }).decode(raw); } catch (_) { html = decode8(raw, 936); }
  }
  if (!looksHtml(html.slice(0, 512))) return fail('扩展名像 Word，但不是可识别的 HTML。', { format: 'html' });
  let text = '';
  try {
    const cheerio = require('cheerio');
    const $ = cheerio.load(html, { scriptingEnabled: false });
    $('script,style,noscript').remove();
    text = $('body').length ? $('body').text() : $.root().text();
  } catch (_) {
    text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
  }
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/[ \t]{2,}/g, ' ');
  return ok(cleanWordText(text), { format: 'html', emptyReason: '这份 HTML 文档没有可提取的正文。不代表已经读过内容。' });
}

/* —— ZIP / docx / xlsx / encrypted OOXML —— */
async function listZipNames(file, buf) {
  const unzipper = require('unzipper');
  const directory = file ? await unzipper.Open.file(file) : await unzipper.Open.buffer(buf);
  if (directory.files.length > 10000 || directory.files.reduce((n, f) => n + (f.uncompressedSize || 0), 0) > 80 * 1024 * 1024) {
    throw Error('文档解压后超80MB/文件项过多，已停止');
  }
  return directory;
}

async function extractZip(file, buf, name) {
  let directory;
  try { directory = await listZipNames(file, buf); } catch (e) { return fail('压缩包文档无法打开或超出安全限制：' + String(e.message || e), { format: 'zip' }); }
  const names = directory.files.map((f) => String(f.path || f.pathName || '').replace(/\\/g, '/'));
  const has = (p) => names.some((n) => n.toLowerCase() === p.toLowerCase() || n.toLowerCase().endsWith('/' + p.toLowerCase()));
  if (has('EncryptedPackage') || has('EncryptionInfo')) {
    return fail('这是加密的 Office 文档，没有密码，无法读取正文。', { format: 'ooxml-encrypted' });
  }
  if (has('word/document.xml') || has('word/document2.xml')) {
    try {
      const source = file ? { path: file } : { buffer: buf };
      const value = (await require('mammoth').extractRawText(source)).value;
      return ok(value, { format: 'docx', note: '', emptyReason: '这份 Word 文档（docx 结构）没有可提取的正文。不代表已经读过内容。' });
    } catch (e) {
      return fail('docx 正文抽取失败：' + String(e.message || e) + ' 不代表已经读过内容。', { format: 'docx' });
    }
  }
  if (has('xl/workbook.xml') || has('xl/workbook.bin')) {
    try {
      const ExcelJS = require('exceljs');
      const wb = new ExcelJS.Workbook();
      if (file) await wb.xlsx.readFile(file);
      else await wb.xlsx.load(buf);
      let text = '', n = 0;
      for (const sheet of wb.worksheets) {
        text += '\n工作表：' + sheet.name + '\n';
        sheet.eachRow((row, ri) => {
          if (++n > 30000 || text.length > MAX_TEXT) return;
          text += '行' + ri + '：' + row.values.slice(1).map((v) => typeof v === 'object' && v !== null ? (v.text || v.result || JSON.stringify(v)) : String(v ?? '')).join('\t') + '\n';
        });
      }
      return ok(text, { format: 'xlsx', note: 'Excel最多抽取前3万行/180万字；不执行宏、公式或外部链接，完整文件本地保留' });
    } catch (e) {
      return fail('Excel 正文抽取失败：' + String(e.message || e) + ' 不代表已经读过内容。', { format: 'xlsx' });
    }
  }
  return fail('这是 ZIP 压缩包，但不是可识别的 Word/Excel 文档。不代表已经读过内容。', { format: 'zip' });
}

async function extractPdf(file, buf) {
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: buf || await fsp.readFile(file), isEvalSupported: false });
  try {
    const text = (await parser.getText({ first: 120 })).text;
    return ok(text, { format: 'pdf', note: 'PDF仅抽取首120页文字；扫描页需另转图片OCR，完整文件本地保留', emptyReason: '这份 PDF 没有可提取的文字（可能是扫描件）。不代表已经读过内容。' });
  } catch (e) {
    return fail('PDF 正文抽取失败：' + String(e.message || e) + ' 不代表已经读过内容。', { format: 'pdf' });
  } finally {
    await parser.destroy();
  }
}

async function extract(buf, opts) {
  const name = (opts && (opts.name || opts.path)) || '';
  const sniffed = sniff(buf, name);
  if (sniffed.format === 'empty') return fail('文件是空的，没有可读取的正文。', { format: 'empty' });
  if (sniffed.format === 'executable') return fail('这是可执行文件，程序不会运行它，也没有当作文档读取正文。', { format: 'executable' });
  if (sniffed.format === 'ole') return extractOleWord(buf);
  if (sniffed.format === 'rtf') return extractRtf(buf);
  if (sniffed.format === 'html') return extractHtml(buf);
  if (sniffed.format === 'pdf') return extractPdf(opts && opts.path, buf);
  if (sniffed.format === 'zip') return extractZip(opts && opts.path, buf, name);
  if (WORD_EXTS.has(path.extname(name).toLowerCase()) || sniffed.format === 'unknown-office') {
    return fail('无法识别这份 .doc 的真实格式（不是常见的 Word 97–2003、RTF、HTML 或改后缀的 docx）。不代表已经读过内容。本机未安装 Word 或 LibreOffice，不能改用办公软件转换。', { format: sniffed.format || 'unknown' });
  }
  return fail('不是可识别的文档格式，未读取正文。', { format: sniffed.format || 'unknown' });
}

async function extractFromFile(file, opts) {
  const buf = await fsp.readFile(file);
  return extract(buf, Object.assign({ path: file }, opts || {}));
}

/* 测试用：写一个足够大的无 mini-stream 的简易 CFB，便于合成无隐私的 .doc 样本。 */
function buildCfb(streams) {
  const sectorSize = 512;
  const names = Object.keys(streams);
  const padded = {};
  for (const n of names) {
    const b = Buffer.isBuffer(streams[n]) ? streams[n] : Buffer.from(streams[n]);
    const size = Math.max(sectorSize, Math.ceil(Math.max(b.length, 4096) / sectorSize) * sectorSize);
    const out = Buffer.alloc(size);
    b.copy(out);
    // size 至少 4096，避免被当成 mini-stream（本测试写入器不写 MiniFAT）
    padded[n] = { data: out, size: size };
  }
  // layout: header, FAT, directory, then each stream
  const dirCount = names.length + 1; // + root
  const dirSectors = Math.ceil((dirCount * 128) / sectorSize) || 1;
  const streamSectors = names.map((n) => padded[n].data.length / sectorSize);
  const totalStreamSectors = streamSectors.reduce((a, b) => a + b, 0);
  // sectors after header: we'll place FAT first (maybe more than 1), then dir, then streams
  // Conservative: 1 FAT sector can hold 128 entries; we need 1+dir+streams entries
  const needed = 2 + dirSectors + totalStreamSectors + 4;
  const fatSectors = Math.max(1, Math.ceil(needed / (sectorSize / 4)));
  const fatStart = 0; // first sector after header
  const dirStart = fatSectors;
  let next = fatSectors + dirSectors;
  const starts = {};
  const fat = new Uint32Array(fatSectors * (sectorSize / 4));
  fat.fill(FREE);
  const chain = (start, count, isFat) => {
    for (let i = 0; i < count; i++) {
      const sec = start + i;
      fat[sec] = i === count - 1 ? (isFat ? FATSECT : END) : (start + i + 1);
    }
  };
  for (let i = 0; i < fatSectors; i++) fat[i] = FATSECT;
  chain(dirStart, dirSectors, false);
  for (const n of names) {
    const count = padded[n].data.length / sectorSize;
    starts[n] = next;
    chain(next, count, false);
    next += count;
  }
  const header = Buffer.alloc(512);
  OLE_MAGIC.copy(header, 0);
  header.writeUInt16LE(0x003E, 0x18);
  header.writeUInt16LE(0x0003, 0x1A);
  header.writeUInt16LE(0xFFFE, 0x1C);
  header.writeUInt16LE(9, 0x1E);
  header.writeUInt16LE(6, 0x20);
  header.writeUInt32LE(fatSectors, 0x2C);
  header.writeUInt32LE(dirStart, 0x30);
  header.writeUInt32LE(4096, 0x38);
  header.writeUInt32LE(END, 0x3C);
  header.writeUInt32LE(0, 0x40);
  header.writeUInt32LE(END, 0x44);
  header.writeUInt32LE(0, 0x48);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(i < fatSectors ? i : FREE, 0x4C + i * 4);
  const dir = Buffer.alloc(dirSectors * sectorSize);
  const writeEnt = (idx, name, type, start, size, child, left, right) => {
    const o = idx * 128;
    const nb = Buffer.from(name, 'utf16le');
    nb.copy(dir, o);
    dir.writeUInt16LE(nb.length + 2, o + 64);
    dir[o + 66] = type;
    dir.writeInt32LE(left != null ? left : -1, o + 68);
    dir.writeInt32LE(right != null ? right : -1, o + 72);
    dir.writeInt32LE(child != null ? child : -1, o + 76);
    dir.writeUInt32LE(start || 0, o + 116);
    dir.writeUInt32LE(size || 0, o + 120);
  };
  // root at 0, streams 1..n as a simple chain of siblings (red-black left/right). Use a flat list as right-links; child of root is 1.
  writeEnt(0, 'Root Entry', 5, 0, 0, names.length ? 1 : -1, -1, -1);
  names.forEach((n, i) => {
    writeEnt(i + 1, n, 2, starts[n], padded[n].size, -1, -1, i + 2 <= names.length ? i + 2 : -1);
  });
  const parts = [header];
  for (let i = 0; i < fatSectors; i++) {
    const sec = Buffer.alloc(sectorSize);
    Buffer.from(fat.buffer, fat.byteOffset + i * sectorSize, sectorSize).copy(sec);
    parts.push(sec);
  }
  parts.push(dir);
  for (const n of names) parts.push(padded[n].data);
  return Buffer.concat(parts);
}

function buildOleWord(opts) {
  const text = String((opts && opts.text) || '');
  const unicode = !opts || opts.unicode !== false;
  const encrypted = !!(opts && opts.encrypted);
  const empty = !!(opts && opts.empty);
  const units = unicode ? Buffer.from(text, 'utf16le').length / 2 : [...(opts && opts.raw8 ? [] : text)].length;
  const raw8 = opts && opts.raw8 ? Buffer.from(opts.raw8) : (!unicode ? Buffer.from(text, 'gb18030') : null);
  const eightLen = raw8 ? raw8.length : 0;
  const textOff = 0x800;
  const wdSize = Math.max(0x800 + (unicode ? units * 2 : eightLen) + 16, 0xA00);
  const wd = Buffer.alloc(wdSize);
  wd.writeUInt16LE(0xA5EC, 0);
  wd.writeUInt16LE(0x00C1, 2);
  wd.writeUInt16LE(0x0804, 6);
  let flags = 0x0200 | 0x1000 | 0x4000; // 1Table, fExtChar, fFarEast
  if (encrypted) flags |= 0x0100;
  wd.writeUInt16LE(flags, 0x0A);
  const ccp = empty ? 0 : (unicode ? units : (opts && opts.ccp != null ? opts.ccp : eightLen));
  wd.writeInt32LE(ccp, 0x4C);
  if (!empty && unicode) Buffer.from(text, 'utf16le').copy(wd, textOff);
  if (!empty && raw8) raw8.copy(wd, textOff);
  const table = Buffer.alloc(21);
  table[0] = 0x02;
  table.writeUInt32LE(16, 1);
  table.writeInt32LE(0, 5);
  table.writeInt32LE(Math.max(ccp, 0), 9);
  table.writeUInt16LE(0, 13);
  const fcVal = unicode ? textOff : ((textOff * 2) | 0x40000000);
  table.writeUInt32LE(fcVal >>> 0, 15);
  table.writeUInt16LE(0, 19);
  wd.writeInt32LE(0, 0x1A2);
  wd.writeInt32LE(table.length, 0x1A6);
  return buildCfb({ WordDocument: wd, '1Table': table });
}

module.exports = {
  MAX_TEXT,
  sniff,
  shouldExtract,
  extract,
  extractFromFile,
  extractOleWord,
  extractRtf,
  extractHtml,
  cleanWordText,
  buildCfb,
  buildOleWord,
  WORD_EXTS,
  OFFICE_EXTS
};
