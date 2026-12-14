/* Build real office/html bytes from structured markup and independently re-parse them. */
'use strict';
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
        HeadingLevel, WidthType, BorderStyle, VerticalAlign, AlignmentType } = require('docx');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const unzipper = require('unzipper');
const cheerio = require('cheerio');
const kit = require('../shared/deliver-kit');
const fonts = require('./deliver-font');

const OUTPUT_MAX_BYTES = 8 * 1024 * 1024;
const DOCX_FONT = process.env.DELIVER_DOCX_FONT || 'Microsoft YaHei';
const ALLOW_HTML_TAGS = new Set(['p','h1','h2','h3','table','thead','tbody','tr','td','th','ul','ol','li','strong','b','em','i','br','div','span','hr','pre','code']);
const VOID_HTML = new Set(['br','hr']);

function runFont(){
  return { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: DOCX_FONT };
}

function textRun(text, opts){
  return new TextRun(Object.assign({ text: String(text==null?'':text), font: runFont() }, opts||{}));
}

function paraProps(extra){
  const opts = Object.assign({
    alignment: AlignmentType.LEFT,
    spacing: { before: 0, after: 0 }
  }, extra||{});
  if(!extra || extra.alignment==null) opts.alignment = AlignmentType.LEFT;
  return opts;
}

// One OOXML paragraph, never emits w:br. Multi-line text must use paras().
function para(text, extra){
  return new Paragraph(Object.assign({ children: [textRun(String(text==null?'':text))] }, paraProps(extra)));
}

// Split literal newlines into real paragraphs (left-aligned). Avoids WPS/Word
// justifying the line before a soft break to full page width.
function paras(text, extra){
  const lines = String(text==null?'':text).split('\n');
  if(!lines.length) lines.push('');
  return lines.map((line)=>para(line, extra));
}

function heading(level, text){
  const map = { h1: HeadingLevel.HEADING_1, h2: HeadingLevel.HEADING_2, h3: HeadingLevel.HEADING_3 };
  return paras(text, { heading: map[level] || HeadingLevel.HEADING_1 });
}

function thinBorder(){
  return { style: BorderStyle.SINGLE, size: 4, color: 'CCCCCC' };
}

function tableBlock(rows){
  const data = (rows||[]).map(r=>Array.isArray(r)?r:[r]);
  if(!data.length) return para('');
  const colCount = Math.max(...data.map(r=>r.length), 1);
  const width = Math.floor(9000 / colCount);
  const allBorder = { top:thinBorder(), bottom:thinBorder(), left:thinBorder(), right:thinBorder() };
  return new Table({
    width: { size: 9000, type: WidthType.DXA },
    rows: data.map((r,ri)=> new TableRow({
      children: Array.from({ length: colCount }, (_,ci)=> new TableCell({
        borders: allBorder,
        width: { size: width, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        children: paras(r[ci]==null?'':r[ci], { alignment: AlignmentType.LEFT })
      }))
    }))
  });
}

function listBlock(items, ordered){
  return (items||[]).flatMap((it,i)=> paras((ordered?(i+1)+'. ':'• ')+String(it==null?'':it)));
}

function blocksToDocxChildren(blocks){
  const children = [];
  for(const b of blocks||[]){
    if(!b) continue;
    if(b.type==='h1'||b.type==='h2'||b.type==='h3') children.push(...heading(b.type, b.text||''));
    else if(b.type==='table') children.push(tableBlock(b.rows||[]));
    else if(b.type==='ul') children.push(...listBlock(b.items||[], false));
    else if(b.type==='ol') children.push(...listBlock(b.items||[], true));
    else if(b.type==='pre') children.push(...paras(b.text||''));
    else children.push(...paras(b.text||''));
  }
  if(!children.length) children.push(para(''));
  return children;
}

async function buildDocx(source){
  const parsed = kit.parseBlocks(source);
  if(!parsed.ok) return parsed;
  const children = [];
  if(parsed.title && !(parsed.blocks||[]).some(b=>b.type==='h1' && String(b.text||'')===parsed.title)){
    children.push(...heading('h1', parsed.title));
  }
  children.push(...blocksToDocxChildren(parsed.blocks));
  const doc = new Document({
    creator: 'AI群聊 受控交付',
    styles: {
      default: {
        document: {
          run: { font: runFont() },
          paragraph: { alignment: AlignmentType.LEFT, spacing: { before: 0, after: 0 } }
        }
      },
      paragraphStyles: [
        {
          id: 'Normal',
          name: 'Normal',
          quickFormat: true,
          run: { font: runFont() },
          paragraph: { alignment: AlignmentType.LEFT, spacing: { before: 0, after: 0 } }
        }
      ]
    },
    sections: [{ properties: {}, children }]
  });
  const buffer = await Packer.toBuffer(doc);
  return { ok:true, buffer, snippets: kit.expectedSnippets(source, '.docx'), parsed };
}

function coerceCell(v){
  if(v==null || v==='') return '';
  if(typeof v==='number') return Number.isFinite(v)?v:String(v);
  if(typeof v==='boolean') return v;
  if(typeof v==='string'){
    const t=v.trim();
    if(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(t) && t.length<=16){
      const n=Number(t);
      if(Number.isFinite(n)) return n;
    }
    return v;
  }
  return String(v);
}

async function buildXlsx(source){
  const parsed = kit.parseWorkbook(source);
  if(!parsed.ok) return parsed;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AI群聊 受控交付';
  for(const sh of parsed.sheets){
    const name = String(sh.name||'工作表1').replace(/[\\/*?:\[\]]/g,'').slice(0,31) || '工作表1';
    const ws = wb.addWorksheet(name);
    for(const row of sh.rows||[]){
      const values = (Array.isArray(row)?row:[row]).map(coerceCell);
      const r = ws.addRow(values);
      r.eachCell({ includeEmpty:false }, cell=>{
        const val = cell.value;
        if(typeof val==='string' && val.includes('\n')){
          cell.alignment = { wrapText:true, vertical:'top' };
        }
        // keep numeric cells numeric — do not force numFmt '@'
        if(typeof val==='number'){
          if(!Number.isInteger(val)) cell.numFmt = '0.00';
        }
      });
    }
    // modest column widths
    const colCount = Math.max(1, ...(sh.rows||[]).map(r=>Array.isArray(r)?r.length:1));
    for(let i=1;i<=colCount;i++){
      let max = 8;
      (sh.rows||[]).forEach(r=>{
        const c = Array.isArray(r)?r[i-1]: (i===1?r:'');
        const s = c==null?'':String(c);
        max = Math.min(40, Math.max(max, [...s].length + 2));
      });
      ws.getColumn(i).width = max;
    }
  }
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return { ok:true, buffer, snippets: kit.expectedSnippets(source, '.xlsx'), parsed };
}

function pageWidth(doc){
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function drawPdfTable(doc, rows, fontName){
  const data = (rows||[]).map(r=>Array.isArray(r)?r.map(v=>v==null?'':String(v)):[String(r==null?'':r)]);
  if(!data.length) return;
  const cols = Math.max(...data.map(r=>r.length), 1);
  const width = pageWidth(doc);
  const colW = width / cols;
  const left = doc.page.margins.left;
  doc.font(fontName).fontSize(10);
  for(const row of data){
    const texts = Array.from({ length:cols }, (_,i)=>row[i]||'');
    const heights = texts.map(t=>doc.heightOfString(t, { width: colW-8, align:'left' }));
    const h = Math.max(18, ...heights)+8;
    if(doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    for(let i=0;i<cols;i++){
      const x = left + i*colW;
      doc.rect(x, y, colW, h).strokeColor('#cccccc').lineWidth(0.5).stroke();
      doc.fillColor('#111111').text(texts[i], x+4, y+4, { width: colW-8, align:'left' });
    }
    doc.x = left;
    doc.y = y + h;
  }
  doc.moveDown(0.4);
}

async function buildPdf(source){
  const parsed = kit.parseBlocks(source);
  if(!parsed.ok) return parsed;
  const font = fonts.resolveCjkFont();
  if(!font.ok) return font;
  const snippets = kit.expectedSnippets(source, '.pdf');
  const allText = snippets.join('\n');
  const buffer = await new Promise((resolve, reject)=>{
    const doc = new PDFDocument({ size:'A4', margins:{ top:56, bottom:56, left:56, right:56 }, info:{ Title: parsed.title||'', Author:'AI群聊 受控交付', Creator:'CAS-5 deliver' } });
    const chunks = [];
    doc.on('data', c=>chunks.push(c));
    doc.on('error', reject);
    doc.on('end', ()=>resolve(Buffer.concat(chunks)));
    try{
      doc.registerFont('CJK', font.buffer);
      const W = pageWidth(doc);
      const blocks = parsed.blocks||[];
      if(parsed.title && !blocks.some(b=>b.type==='h1' && String(b.text||'')===parsed.title)){
        doc.font('CJK').fontSize(18).fillColor('#111111').text(parsed.title, { width:W });
        doc.moveDown(0.6);
      }
      for(const b of blocks){
        if(!b) continue;
        if(b.type==='h1'){ doc.font('CJK').fontSize(18).fillColor('#111111').text(String(b.text||''), { width:W }); doc.moveDown(0.4); }
        else if(b.type==='h2'){ doc.font('CJK').fontSize(14).fillColor('#111111').text(String(b.text||''), { width:W }); doc.moveDown(0.3); }
        else if(b.type==='h3'){ doc.font('CJK').fontSize(12).fillColor('#111111').text(String(b.text||''), { width:W }); doc.moveDown(0.2); }
        else if(b.type==='table'){ drawPdfTable(doc, b.rows||[], 'CJK'); }
        else if(b.type==='ul' || b.type==='ol'){
          const items = b.items||[];
          items.forEach((it,i)=>{
            const prefix = b.type==='ol'?(i+1)+'. ':'• ';
            doc.font('CJK').fontSize(12).fillColor('#111111').text(prefix+String(it==null?'':it), { width:W });
          });
          doc.moveDown(0.3);
        }
        else {
          doc.font('CJK').fontSize(12).fillColor('#111111').text(String(b.text||''), { width:W });
          doc.moveDown(0.4);
        }
      }
      if(!blocks.length){
        doc.font('CJK').fontSize(12).text(String(source||''), { width:W });
      }
      doc.end();
    }catch(err){ reject(err); }
  });
  return { ok:true, buffer, snippets, parsed, fontPath: font.path, fontName: font.name, probeText: allText };
}

function escapeHtml(s){
  return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function serializeSafe(node){
  if(!node) return '';
  if(node.type==='text') return escapeHtml(node.data||'');
  if(node.type==='cdata') return escapeHtml(node.data||'');
  if(node.type!=='tag' && node.type!=='script' && node.type!=='style') return '';
  const tag = String(node.name||'').toLowerCase();
  if(tag==='script' || tag==='style' || tag==='iframe' || tag==='object' || tag==='embed' || tag==='link' || tag==='base' || tag==='form' || tag==='meta' || tag==='img' || tag==='video' || tag==='audio' || tag==='source' || tag==='svg'){
    return '';
  }
  if(!ALLOW_HTML_TAGS.has(tag)){
    return (node.children||[]).map(serializeSafe).join('');
  }
  if(VOID_HTML.has(tag)) return '<'+tag+'>';
  return '<'+tag+'>'+(node.children||[]).map(serializeSafe).join('')+'</'+tag+'>';
}

function blocksToHtml(blocks, title){
  const parts = [];
  if(title && !(blocks||[]).some(b=>b.type==='h1' && String(b.text||'')===title)){
    parts.push('<h1>'+escapeHtml(title)+'</h1>');
  }
  for(const b of blocks||[]){
    if(!b) continue;
    if(b.type==='h1'||b.type==='h2'||b.type==='h3') parts.push('<'+b.type+'>'+escapeHtml(b.text||'')+'</'+b.type+'>');
    else if(b.type==='table'){
      const rows = b.rows||[];
      parts.push('<table>'+rows.map((r,ri)=>{
        const cells = Array.isArray(r)?r:[r];
        const tag = ri===0?'th':'td';
        return '<tr>'+cells.map(c=>'<'+tag+'>'+escapeHtml(c==null?'':c).replace(/\n/g,'<br>')+'</'+tag+'>').join('')+'</tr>';
      }).join('')+'</table>');
    }else if(b.type==='ul'||b.type==='ol'){
      parts.push('<'+b.type+'>'+(b.items||[]).map(it=>'<li>'+escapeHtml(it)+'</li>').join('')+'</'+b.type+'>');
    }else if(b.type==='pre'){
      parts.push('<pre>'+escapeHtml(b.text||'')+'</pre>');
    }else{
      parts.push('<p>'+escapeHtml(b.text||'').replace(/\n/g,'<br>')+'</p>');
    }
  }
  return parts.join('\n');
}

function wrapHtmlDocument(bodyInner, title){
  const t = escapeHtml(title||'交付文件');
  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src \'none\'; font-src \'none\'; script-src \'none\'; connect-src \'none\'; object-src \'none\'; frame-src \'none\'; base-uri \'none\'; form-action \'none\'">',
    '<meta name="referrer" content="no-referrer">',
    '<title>'+t+'</title>',
    '<style>body{font-family:system-ui,"Noto Sans CJK SC","Microsoft YaHei","PingFang SC",sans-serif;line-height:1.6;max-width:800px;margin:24px auto;padding:0 16px;color:#111}table{border-collapse:collapse;margin:12px 0}td,th{border:1px solid #ccc;padding:6px 10px;text-align:left}pre{white-space:pre-wrap;background:#f6f6f6;padding:8px}</style>',
    '</head>',
    '<body>',
    bodyInner,
    '</body>',
    '</html>',
    ''
  ].join('\n');
}

function looksLikeHtml(s){
  return /<\s*(html|body|p|div|h[1-3]|table|ul|ol)\b/i.test(String(s||''));
}

function sanitizeHtmlSource(source){
  const $ = cheerio.load(String(source||''), { scriptingEnabled:false });
  $('script,style,iframe,object,embed,link,base,form,img,video,audio,source,svg,math').remove();
  const body = $('body').length ? $('body')[0] : $.root()[0];
  const inner = (body.children||[]).map(serializeSafe).join('');
  const title = ($('title').first().text()||'').trim();
  return { inner, title };
}

function buildHtml(source){
  const raw = String(source||'');
  let inner = '';
  let title = '';
  let parsed = null;
  if(looksLikeHtml(raw)){
    const s = sanitizeHtmlSource(raw);
    inner = s.inner;
    title = s.title;
    if(!inner.trim()){
      // after sanitizing nothing left — still try document parse as fallback
      parsed = kit.parseBlocks(raw.replace(/<[^>]+>/g,' '));
    }
  }else{
    parsed = kit.parseBlocks(raw);
  }
  if(parsed && parsed.ok){
    title = title || parsed.title || '';
    inner = blocksToHtml(parsed.blocks, parsed.title);
  }else if(parsed && !parsed.ok && !inner.trim()){
    return parsed;
  }
  if(!inner.trim()){
    inner = '<p>'+escapeHtml(raw)+'</p>';
  }
  const html = wrapHtmlDocument(inner, title);
  let snippets = [];
  if (title) snippets.push(title);
  if (parsed && parsed.ok) {
    snippets = snippets.concat(kit.expectedSnippets(source, '.html'));
    snippets = snippets.concat(kit.collectStrings(parsed.blocks || []));
  } else {
    inner.replace(/<[^>]+>/g, '\n').split(/\n/).forEach((s) => {
      const t = String(s || '').replace(/\s+/g, ' ').trim();
      if (t.length >= 2) snippets.push(t);
    });
  }
  const seen = new Set();
  snippets = snippets.filter((s) => {
    const k = String(s || '').trim();
    if (k.length < 2 || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { ok:true, buffer: Buffer.from(html, 'utf8'), snippets, parsed, html };
}

async function verifyDocx(buffer, snippets){
  if(!buffer || buffer.length<4 || buffer.toString('ascii',0,2)!=='PK'){
    return { ok:false, error:'docx 不是真实的 ZIP/OOXML 文件' };
  }
  let dir;
  try{ dir = await unzipper.Open.buffer(buffer); }
  catch(err){ return { ok:false, error:'docx 无法作为 ZIP 打开：'+(err&&err.message||err) }; }
  const names = dir.files.map(f=>f.path.replace(/\\/g,'/'));
  if(!names.includes('[Content_Types].xml')) return { ok:false, error:'docx 缺少 [Content_Types].xml' };
  const docFile = dir.files.find(f=>f.path.replace(/\\/g,'/')==='word/document.xml');
  if(!docFile) return { ok:false, error:'docx 缺少 word/document.xml' };
  const types = (await dir.files.find(f=>f.path.replace(/\\/g,'/')==='[Content_Types].xml').buffer()).toString('utf8');
  if(!/wordprocessingml/i.test(types) && !/officeDocument/i.test(types)){
    return { ok:false, error:'docx Content_Types 未声明 WordprocessingML' };
  }
  const xml = (await docFile.buffer()).toString('utf8');
  let extracted = xml.replace(/<w:tab[^/]*\/>/g,'\t').replace(/<w:br[^/]*\/>/g,'\n').replace(/<w:p[^>]*>/g,'\n').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n)));
  try{
    const mammoth = require('mammoth');
    const r = await mammoth.extractRawText({ buffer });
    if(r && r.value) extracted = r.value;
  }catch(_){ /* unzip xml fallback is enough */ }
  const missing = (snippets||[]).filter(s=>s && s.length>=2 && !extracted.includes(s) && !extracted.replace(/\s+/g,'').includes(String(s).replace(/\s+/g,'')));
  if(missing.length && missing.length===snippets.length){
    return { ok:false, error:'docx 回读未找到正文（例如：'+missing.slice(0,3).join('、')+'）', extracted };
  }
  // require at least the majority of distinctive snippets
  const need = Math.max(1, Math.ceil((snippets||[]).filter(s=>/[\u3400-\u9FFF]/.test(s) || s.length>=2).length * 0.6));
  const hit = (snippets||[]).filter(s=>extracted.includes(s) || extracted.replace(/\s+/g,'').includes(String(s).replace(/\s+/g,''))).length;
  if(hit<need) return { ok:false, error:'docx 回读校验不足（命中 '+hit+'/'+need+'）', extracted };
  return { ok:true, extracted, names };
}

async function verifyXlsx(buffer, parsed){
  if(!buffer || buffer.length<4 || buffer.toString('ascii',0,2)!=='PK'){
    return { ok:false, error:'xlsx 不是真实的 ZIP/OOXML 文件' };
  }
  let dir;
  try{ dir = await unzipper.Open.buffer(buffer); }
  catch(err){ return { ok:false, error:'xlsx 无法作为 ZIP 打开：'+(err&&err.message||err) }; }
  const names = dir.files.map(f=>f.path.replace(/\\/g,'/'));
  if(!names.some(n=>n==='[Content_Types].xml')) return { ok:false, error:'xlsx 缺少 [Content_Types].xml' };
  if(!names.some(n=>n==='xl/workbook.xml')) return { ok:false, error:'xlsx 缺少 xl/workbook.xml' };
  const types = (await dir.files.find(f=>f.path.replace(/\\/g,'/')==='[Content_Types].xml').buffer()).toString('utf8');
  if(!/spreadsheetml/i.test(types)) return { ok:false, error:'xlsx Content_Types 未声明 SpreadsheetML' };
  const wb = new ExcelJS.Workbook();
  try{ await wb.xlsx.load(buffer); }
  catch(err){ return { ok:false, error:'xlsx 独立解析失败：'+(err&&err.message||err) }; }
  const issues = [];
  const sheets = (parsed && parsed.sheets) || [];
  if(wb.worksheets.length!==sheets.length && sheets.length){
    issues.push('工作表数量不一致');
  }
  sheets.forEach((sh,i)=>{
    const ws = wb.worksheets[i] || wb.getWorksheet(sh.name);
    if(!ws){ issues.push('缺少工作表 '+sh.name); return; }
    (sh.rows||[]).forEach((row,ri)=>{
      const values = (Array.isArray(row)?row:[row]).map(coerceCell);
      values.forEach((expect,ci)=>{
        const cell = ws.getRow(ri+1).getCell(ci+1);
        const got = cell.value;
        if(typeof expect==='number'){
          const n = (got && typeof got==='object' && got.actualValue!=null)?got.actualValue:got;
          if(typeof n!=='number' || !Number.isFinite(n) || Math.abs(n-expect)>1e-9){
            issues.push('单元格 '+(ri+1)+','+(ci+1)+' 应为数值 '+expect+'，实际是 '+JSON.stringify(got));
          }
        }else if(typeof expect==='string' && expect.includes('\n')){
          if(typeof got!=='string' || got!==expect){
            issues.push('单元格 '+(ri+1)+','+(ci+1)+' 多行中文不一致');
          }
          const wrap = cell.alignment && cell.alignment.wrapText;
          if(!wrap) issues.push('单元格 '+(ri+1)+','+(ci+1)+' 未设置自动换行');
        }else if(expect!=='' && expect!=null){
          const text = got==null?'': (typeof got==='object' && got.text)?got.text:String(got);
          if(text!==String(expect) && text!==String(coerceCell(expect))){
            // allow excel date or rich text only if string match fails hard
            if(!text.includes(String(expect))) issues.push('单元格 '+(ri+1)+','+(ci+1)+' 期望 '+JSON.stringify(expect)+' 实际 '+JSON.stringify(got));
          }
        }
      });
    });
  });
  if(issues.length) return { ok:false, error:'xlsx 回读校验失败：'+issues.slice(0,6).join('；'), issues };
  return { ok:true, sheetCount: wb.worksheets.length, names };
}

async function extractPdfText(buffer){
  let text = '';
  try{
    const pdfParse = require('pdf-parse');
    if(typeof pdfParse==='function'){
      const r = await pdfParse(buffer);
      text = (r && r.text) || '';
    }else if(pdfParse && typeof pdfParse.PDFParse==='function'){
      const parser = new pdfParse.PDFParse({ data: buffer });
      const r = await parser.getText();
      text = (r && (r.text || (Array.isArray(r.pages)&&r.pages.map(p=>p.text).join('\n')))) || '';
      if(typeof parser.destroy==='function') try{ await parser.destroy(); }catch(_){}
    }else if(pdfParse && typeof pdfParse.default==='function'){
      const r = await pdfParse.default(buffer);
      text = (r && r.text) || '';
    }
  }catch(err){
    // fall through to stream scrape
  }
  if(!text.trim()){
    const raw = buffer.toString('latin1');
    const chunks = [];
    const re = /\((?:\\.|[^\\)])*\)\s*Tj|\[(?:\s*\((?:\\.|[^\\)])*\)\s*)+\]\s*TJ/g;
    let m;
    while((m = re.exec(raw))){
      const piece = m[0];
      const inner = [];
      const ir = /\((?:\\.|[^\\)])*\)/g;
      let im;
      while((im = ir.exec(piece))){
        inner.push(im[0].slice(1,-1).replace(/\\n/g,'\n').replace(/\\r/g,'\r').replace(/\\t/g,'\t').replace(/\\([()\\])/g,'$1'));
      }
      chunks.push(inner.join(''));
    }
    text = chunks.join('');
    // PDFKit + UTF-16BE often uses hex strings <...> or ToUnicode; latin1 scrape may be empty.
  }
  return text;
}

function pdfHasEmbeddedFont(buffer){
  const s = buffer.toString('latin1');
  return /\/FontFile2|\/FontFile3|\/ToUnicode|\/CIDFontType/i.test(s);
}

async function verifyPdf(buffer, snippets, probe){
  if(!buffer || buffer.length<8 || buffer.toString('ascii',0,5)!=='%PDF-'){
    return { ok:false, error:'不是真实的 PDF（缺少 %PDF- 头）' };
  }
  if(!pdfHasEmbeddedFont(buffer)){
    return { ok:false, error:'PDF 未嵌入字体，中文可能显示为方块' };
  }
  const text = await extractPdfText(buffer);
  const targets = (snippets||[]).filter(s=>s && s.length>=2);
  let hit = 0;
  const missing = [];
  for(const s of targets){
    const ok = text.includes(s) || text.replace(/\s+/g,'').includes(String(s).replace(/\s+/g,''));
    if(ok) hit++; else missing.push(s);
  }
  // If text extraction is weak but font is embedded, check font glyph coverage with fontkit if present.
  if(hit < Math.max(1, Math.ceil(targets.length*0.5))){
    let glyphOk = false;
    try{
      const fontkit = require('fontkit');
      const font = fonts.resolveCjkFont();
      if(font.ok){
        const fk = fontkit.create(font.buffer);
        const sample = String((snippets||[]).join('')+(probe||''));
        glyphOk = true;
        for(const ch of sample){
          const cp = ch.codePointAt(0);
          if(cp<=0x20) continue;
          if(typeof fk.hasGlyphForCodePoint==='function' && !fk.hasGlyphForCodePoint(cp)){
            glyphOk = false;
            break;
          }
        }
      }
      if(glyphOk && pdfHasEmbeddedFont(buffer)){
        return { ok:true, extracted:text, note:'文本抽取有限，已确认嵌入字体且字形覆盖校验通过', missing };
      }
    }catch(_){}
    return { ok:false, error:'PDF 回读未找到足够中文/正文（可能生成失败）', extracted:text, missing: missing.slice(0,6) };
  }
  return { ok:true, extracted:text };
}

function verifyHtml(buffer, snippets){
  const html = Buffer.isBuffer(buffer)?buffer.toString('utf8'):String(buffer||'');
  if(!/^\s*<!DOCTYPE html>/i.test(html) && !/<\s*html/i.test(html)){
    return { ok:false, error:'html 缺少文档结构' };
  }
  const lowered = html.toLowerCase();
  if(/<script[\s>]/i.test(html) || /javascript:/i.test(html) || /\son[a-z]+\s*=/i.test(html)){
    return { ok:false, error:'html 仍含脚本或事件处理，已拒绝' };
  }
  if(/src\s*=\s*["']\s*https?:/i.test(html) || /href\s*=\s*["']\s*https?:/i.test(html) || /url\(\s*https?:/i.test(html)){
    return { ok:false, error:'html 仍含外网资源引用，已拒绝' };
  }
  if(!/Content-Security-Policy/i.test(html)){
    return { ok:false, error:'html 缺少 CSP 约束' };
  }
  const text = html.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ');
  const targets = (snippets||[]).filter(s=>s && s.length>=2 && !/^工作表\d+$/.test(s));
  const hit = targets.filter(s=>text.includes(s) || html.includes(escapeHtml(s))).length;
  if(targets.length && hit<Math.max(1, Math.ceil(targets.length*0.5))){
    return { ok:false, error:'html 回读未找到足够正文', extracted:text.slice(0,400) };
  }
  return { ok:true, extracted:text };
}

async function build(ext, source){
  const e = String(ext||'').toLowerCase();
  let built;
  if(e==='.docx') built = await buildDocx(source);
  else if(e==='.xlsx') built = await buildXlsx(source);
  else if(e==='.pdf') built = await buildPdf(source);
  else if(e==='.html') built = buildHtml(source);
  else return { ok:false, error:'内部错误：未知办公扩展名 '+e };
  if(!built || !built.ok) return built || { ok:false, error:'生成失败' };
  if(!built.buffer || !built.buffer.length) return { ok:false, error:'生成结果为空' };
  if(built.buffer.length > OUTPUT_MAX_BYTES) return { ok:false, error:'生成文件超过 8MB 上限（未写入）' };
  let verified;
  if(e==='.docx') verified = await verifyDocx(built.buffer, built.snippets);
  else if(e==='.xlsx') verified = await verifyXlsx(built.buffer, built.parsed);
  else if(e==='.pdf') verified = await verifyPdf(built.buffer, built.snippets, built.probeText);
  else if(e==='.html') verified = verifyHtml(built.buffer, built.snippets);
  if(!verified || !verified.ok){
    return { ok:false, error:(verified&&verified.error)||'回读校验失败', verify:verified };
  }
  return { ok:true, buffer: built.buffer, snippets: built.snippets, verify:verified, fontPath: built.fontPath, fontName: built.fontName };
}

module.exports = {
  OUTPUT_MAX_BYTES, build, buildDocx, buildXlsx, buildPdf, buildHtml,
  verifyDocx, verifyXlsx, verifyPdf, verifyHtml, coerceCell, paras, para
};
