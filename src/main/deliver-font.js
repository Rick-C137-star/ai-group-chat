/* Resolve a system CJK font and extract a single SFNT face from TTC if needed.
   No vendor is hard-required: env override, then a candidate list. Fail closed if none. */
'use strict';
const fs = require('fs');
const path = require('path');

const ENV_FONT = 'DELIVER_CJK_FONT';

const CANDIDATES = [
  // Linux / this box
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  '/usr/share/fonts/opentype/source-han-sans/SourceHanSansSC-Regular.otf',
  '/usr/share/fonts/truetype/arphic/uming.ttc',
  // Windows
  'C:\\Windows\\Fonts\\msyh.ttc',
  'C:\\Windows\\Fonts\\msyh.ttf',
  'C:\\Windows\\Fonts\\msyhbd.ttc',
  'C:\\Windows\\Fonts\\SIMHEI.TTF',
  'C:\\Windows\\Fonts\\simhei.ttf',
  'C:\\Windows\\Fonts\\SIMSUN.TTC',
  'C:\\Windows\\Fonts\\simsun.ttc',
  'C:\\Windows\\Fonts\\SIMKAI.TTF',
  'C:\\Windows\\Fonts\\msjh.ttc',
  'C:\\Windows\\Fonts\\mingliu.ttc',
  'C:\\Windows\\Fonts\\NotoSansCJKsc-Regular.otf',
  'C:\\Windows\\Fonts\\NotoSansCJKsc-Regular.ttf',
  'C:\\Windows\\Fonts\\SourceHanSansSC-Regular.otf',
  // macOS
  '/System/Library/Fonts/STHeiti Light.ttc',
  '/System/Library/Fonts/PingFang.ttc',
  '/Library/Fonts/Arial Unicode.ttf',
  '/System/Library/Fonts/Supplemental/Songti.ttc'
];

const PREFERRED_NAME_RE = /CJK SC|SC Regular|Simplified|简体|YaHei|雅黑|SimHei|黑体|SimSun|宋体|PingFang SC|Songti SC|Source Han Sans SC|Noto Sans CJK SC|Microsoft JhengHei|Noto Sans CJK TC/i;

function be16(buf, off){ return buf.readUInt16BE(off); }
function be32(buf, off){ return buf.readUInt32BE(off); }

function fontNames(sfnt){
  const rec = tableRecord(sfnt, 'name');
  if(!rec) return [];
  const t = sfnt.subarray(rec.offset, rec.offset + rec.length);
  if(t.length < 6) return [];
  const count = be16(t, 2);
  const stringOffset = be16(t, 4);
  const names = [];
  for(let i=0;i<count;i++){
    const o = 6 + i*12;
    if(o+12>t.length) break;
    const platformID = be16(t, o);
    const encodingID = be16(t, o+2);
    const nameID = be16(t, o+6);
    const length = be16(t, o+8);
    const offset = be16(t, o+10);
    if(!(nameID===1 || nameID===4 || nameID===16)) continue;
    const sOff = stringOffset + offset;
    if(sOff+length>t.length) continue;
    const raw = t.subarray(sOff, sOff+length);
    let s = '';
    if(platformID===3 || platformID===0 || (platformID===1 && encodingID===0 && false)){
      try{ s = raw.toString('utf16be'); }catch(_){ s = ''; }
    }
    if(!s){
      try{ s = raw.toString('utf8'); }catch(_){ s=''; }
    }
    s = String(s||'').replace(/\u0000/g,'').trim();
    if(s) names.push(s);
  }
  return names;
}

function tableRecord(sfnt, tag){
  if(sfnt.length<12) return null;
  const numTables = be16(sfnt, 4);
  for(let i=0;i<numTables;i++){
    const o = 12 + i*16;
    if(o+16>sfnt.length) break;
    const t = sfnt.toString('ascii', o, o+4);
    if(t===tag) return { tag:t, checksum:be32(sfnt,o+4), offset:be32(sfnt,o+8), length:be32(sfnt,o+12) };
  }
  return null;
}

function extractSfnt(collection, offset){
  if(offset+12>collection.length) throw new Error('字体集合内偏移无效');
  const numTables = be16(collection, offset+4);
  const headSize = 12 + numTables*16;
  const records = [];
  for(let i=0;i<numTables;i++){
    const o = offset + 12 + i*16;
    records.push({
      tag: collection.toString('ascii', o, o+4),
      checksum: be32(collection, o+4),
      offset: be32(collection, o+8),
      length: be32(collection, o+12)
    });
  }
  // layout new font: header + records + padded tables
  const tables = records.map(r=>{
    const start = r.offset;
    const end = r.offset + r.length;
    if(end>collection.length) throw new Error('字体表越界 '+r.tag);
    const data = collection.subarray(start, end);
    const pad = (4 - (data.length % 4)) % 4;
    return { tag:r.tag, checksum:r.checksum, data, pad };
  });
  let cursor = headSize;
  const outRecords = tables.map(t=>{
    const rec = { tag:t.tag, checksum:t.checksum, offset:cursor, length:t.data.length };
    cursor += t.data.length + t.pad;
    return rec;
  });
  const out = Buffer.alloc(cursor);
  collection.copy(out, 0, offset, offset+12);
  for(let i=0;i<tables.length;i++){
    const o = 12 + i*16;
    const r = outRecords[i];
    out.write(r.tag, o, 4, 'ascii');
    out.writeUInt32BE(r.checksum >>> 0, o+4);
    out.writeUInt32BE(r.offset >>> 0, o+8);
    out.writeUInt32BE(r.length >>> 0, o+12);
  }
  for(let i=0;i<tables.length;i++){
    tables[i].data.copy(out, outRecords[i].offset);
  }
  // recompute head.checkSumAdjustment
  const head = tableRecord(out, 'head');
  if(head && head.length>=12){
    out.writeUInt32BE(0, head.offset + 8);
    let sum = 0;
    for(let i=0;i+3<out.length;i+=4) sum = (sum + out.readUInt32BE(i)) >>> 0;
    const adj = (0xB1B0AFBA - sum) >>> 0;
    out.writeUInt32BE(adj, head.offset + 8);
  }
  return out;
}

function facesFrom(buf){
  if(buf.length<12) return [];
  const tag = buf.toString('ascii', 0, 4);
  if(tag==='ttcf'){
    const count = be32(buf, 8);
    const faces = [];
    for(let i=0;i<count;i++){
      const off = be32(buf, 12 + i*4);
      try{
        const sfnt = extractSfnt(buf, off);
        faces.push({ names: fontNames(sfnt), buffer: sfnt });
      }catch(_){ /* skip damaged face */ }
    }
    return faces;
  }
  if(tag==='\x00\x01\x00\x00' || tag==='OTTO' || tag==='true' || tag==='typ1'){
    return [{ names: fontNames(buf), buffer: buf }];
  }
  // some CFF/OTF still start with OTTO; otherwise try as single sfnt
  try{ return [{ names: fontNames(buf), buffer: buf }]; }catch(_){ return []; }
}

function scoreFace(face){
  const n = (face.names||[]).join(' | ');
  let s = 1;
  if(PREFERRED_NAME_RE.test(n)) s = 120;
  else if(/CJK|Noto|Source Han|Hei|Song|YaHei|Gothic|PingFang|Songti|黑体|宋体|雅黑/i.test(n)) s = 50;
  if(/Mono|Courier|Emoji|Nerd Font/i.test(n)) s -= 90;
  if(/Sans/i.test(n) && !/Mono/i.test(n)) s += 15;
  if(/CJK SC|Simplified|简体|YaHei|微软雅黑|SimHei|黑体/i.test(n)) s += 20;
  return s;
}

function pickFace(faces){
  if(!faces.length) return null;
  return faces.slice().sort((a,b)=>scoreFace(b)-scoreFace(a))[0];
}

function listSearchPaths(){
  const out = [];
  const env = process.env[ENV_FONT];
  if(env && String(env).trim()) out.push(path.resolve(String(env).trim()));
  for(const p of CANDIDATES) out.push(p);
  return out;
}

function resolveCjkFont(){
  const tried = [];
  for(const p of listSearchPaths()){
    tried.push(p);
    try{
      if(!fs.existsSync(p)) continue;
      const st = fs.statSync(p);
      if(!st.isFile() || st.size<100) continue;
      const buf = fs.readFileSync(p);
      const faces = facesFrom(buf);
      const face = pickFace(faces);
      if(!face || !face.buffer || face.buffer.length<100) continue;
      const display = (face.names&&face.names[0]) || path.basename(p);
      return { ok:true, path:p, name:display, names:face.names||[], buffer:face.buffer };
    }catch(err){
      continue;
    }
  }
  return {
    ok:false,
    error:'未找到可用中文字体，拒绝生成会变成方块的 PDF。请安装 Noto Sans CJK / 微软雅黑 / 黑体 / 宋体，或设置环境变量 '+ENV_FONT+' 指向 TTC/TTF/OTF。',
    tried
  };
}

function fontHasChars(fontBuf, text){
  // Light cmap check via name-less parse is hard; callers use fontkit when available.
  // Fallback: assume a resolved CJK face covers BMP CJK if we picked a known family.
  const s = String(text||'');
  const cjk = [];
  for(const ch of s){
    const cp = ch.codePointAt(0);
    if(cp>=0x3400 && cp<=0x9FFF || cp>=0xF900 && cp<=0xFAFF || cp>=0x20000) cjk.push(cp);
  }
  return { chars:cjk.length, sample:cjk.slice(0,8) };
}

module.exports = { resolveCjkFont, listSearchPaths, fontHasChars, ENV_FONT, CANDIDATES };
