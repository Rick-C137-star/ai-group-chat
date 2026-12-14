/* 本地资料库：仅复制、解码/抽文字，绝不执行上传的程序、脚本或宏。 */
const fs=require('node:fs');const fsp=fs.promises;const path=require('node:path');const crypto=require('node:crypto');
const TEXT=new Set('.txt .md .markdown .csv .json .jsonl .xml .yaml .yml .js .jsx .ts .tsx .py .java .c .h .cpp .cs .go .rs .sql .html .css .vue .log .ini .toml .ps1 .bat .sh'.split(' '));
const IMAGE=new Set(['.png','.jpg','.jpeg','.bmp','.webp','.tif','.tiff','.gif']);const VIDEO=new Set(['.mp4','.webm','.mov','.mkv','.avi','.m4v']);
const DocText=require('./doc-text');
function kind(name){const ext=path.extname(name).toLowerCase();return IMAGE.has(ext)?'image':VIDEO.has(ext)?'video':TEXT.has(ext)?'text':['.xlsx','.docx','.pdf','.doc','.dot','.docm','.wps'].includes(ext)?'document':'binary';}
function decode(buffer){if(buffer[0]===255&&buffer[1]===254)return buffer.subarray(2).toString('utf16le');try{return new TextDecoder('utf-8',{fatal:true}).decode(buffer);}catch(_){return new TextDecoder('gb18030').decode(buffer);}}
function chunks(text){const out=[];for(let i=0;i<text.length&&out.length<2000;i+=900)out.push({n:out.length+1,text:text.slice(i,i+1100)});return out;}
function tokens(q){const s=String(q).toLowerCase();const out=s.match(/[a-z0-9_$]{2,}|[\u4e00-\u9fff]{2,}/g)||[];for(const x of [...out])if(/[\u4e00-\u9fff]/.test(x))for(let i=0;i<x.length-1;i++)out.push(x.slice(i,i+2));return [...new Set(out)].slice(0,100);}
function pick(rows,query,limit=3){const ts=tokens(query);return rows.map((c,i)=>({...c,score:ts.reduce((n,t)=>n+(c.text.toLowerCase().includes(t)?t.length:0),0)+(i===0?0.01:0)})).sort((a,b)=>b.score-a.score||a.n-b.n).slice(0,limit).sort((a,b)=>a.n-b.n);}
class Library{
 constructor(root,assets,thumbnail){this.root=root;this.assets=assets;this.thumbnail=thumbnail;this.indexPath=path.join(root,'index.json');fs.mkdirSync(root,{recursive:true});try{this.items=JSON.parse(fs.readFileSync(this.indexPath,'utf8'));}catch(_){this.items={};}this.queue=Promise.resolve();}
 save(){fs.writeFileSync(this.indexPath+'.tmp',JSON.stringify(this.items));fs.renameSync(this.indexPath+'.tmp',this.indexPath);}
  /** R9c：把已存在的生成文件（视频/大文件）不读整段 buffer，流式复制进资料库 */
  async adoptGeneratedFile(name, filePath, note){
    const src=path.resolve(String(filePath||''));
    if(!fs.existsSync(src)) throw Error('文件不存在');
    const st=fs.statSync(src); if(!st.isFile()) throw Error('不是文件');
    const base=path.basename(String(name||'成片.mp4')).replace(/[\x00-\x1f\\/:*?"<>|]/g,'_').slice(0,180)||'成片.mp4';
    const id='f_'+crypto.randomUUID().replaceAll('-','');
    const ext=path.extname(base).toLowerCase()||'.mp4';
    const file=path.join(this.root,id+ext);
    await fsp.copyFile(src,file);
    const e={id,name:base,ext,size:st.size,kind:kind(base)==='video'?'video':kind(base)==='text'?'text':'image',file:path.basename(file),createdAt:Date.now(),status:'已保存',note:note||'程序生成的成片',generated:true};
    this.items[id]=e; this.save(); return this.public(e);
  }
 public(e){return{id:e.id,name:e.name,size:e.size,kind:e.kind,ext:e.ext,status:e.status,note:e.note,ocr:e.ocr,vision:e.vision,visionModel:e.visionModel,visionText:e.visionText||'',frameTimes:e.frameTimes,duration:e.duration,thumbnail:e.thumbnail,url:'library://'+e.id+'/source',chunkCount:e.chunkCount||0};}
 async guardZip(file){const d=await require('unzipper').Open.file(file);if(d.files.length>10000||d.files.reduce((n,f)=>n+(f.uncompressedSize||0),0)>80*1024*1024)throw Error('文档解压后超80MB/文件项过多，已停止');}
 async ocr(file){const deadline=()=>new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('OCR超过60秒预算')),60000);t.unref?.();});let worker;try{if(!this.worker)this.worker=require('tesseract.js').createWorker(['chi_sim','eng'],1,{langPath:this.assets,cachePath:this.assets,cacheMethod:'readOnly',gzip:true,logger:()=>{},errorHandler:()=>{}});worker=await Promise.race([this.worker,deadline()]);const r=await Promise.race([worker.recognize(file),deadline()]);return r.data.text.replace(/([\u4e00-\u9fff])[ \t]+(?=[\u4e00-\u9fff])/g,'$1');}catch(e){if(worker)await worker.terminate().catch(()=>{});else this.worker?.then(w=>w.terminate()).catch(()=>{});this.worker=null;throw e;}}
 async extract(e,file,cfg={}){let text='';if(e.kind==='video'){e.note='仅保存本机，未分析时看不了画面；点发送/分析后才抽关键帧给视觉模型；音轨暂未转写';return'';}if(e.size>32*1024*1024){e.note='文件已保存，超过32MB抽取预算，未读取正文';return'';}
 if(e.kind==='image'){e.note='只看得到图片OCR文字；OCR可能识错，未识别非文字画面';try{if(this.thumbnail){const thumb=this.thumbnail(file);e.thumbnail=thumb.thumb;file=thumb.ocr||file;}text=await this.ocr(file);e.ocr=true;}catch(_){e.note='本地OCR未成功；不能声称已看懂图片';}return text;}
 const buf=await fsp.readFile(file);
 const sniffed=DocText.sniff(buf,e.name);
 if(e.kind==='text'&&sniffed.kind!=='document')return decode(buf).slice(0,1800000);
 if(e.kind==='binary'&&!DocText.shouldExtract(sniffed,e.name)){e.note='仅记录文件名/类型/大小；不会执行程序，也没读取程序行为';return'';}
 if(DocText.shouldExtract(sniffed,e.name)||e.kind==='document'){
  const r=await DocText.extract(buf,{name:e.name,path:file});
  if(r.format==='executable'){e.kind='binary';e.note=r.reason||'这是可执行文件，程序不会运行它，也没有当作文档读取正文';return'';}
  if(r.ok||(r.format&&r.format!=='unknown'&&r.format!=='empty'))e.kind='document';
  if(!r.ok){e.note=r.reason||'正文抽取未成功或格式受限；不代表已读取内容';return'';}
  if(r.note)e.note=r.note;
  return r.text||'';
 }
 if(e.kind==='binary'){e.note='仅记录文件名/类型/大小；不会执行程序，也没读取程序行为';return'';}
 return text;}
 async _import(src,name,bytes,cfg){const id='f_'+crypto.randomUUID().replaceAll('-','');name=path.basename(String(name||src)).replace(/[\x00-\x1f]/g,'_').slice(0,180);const ext=path.extname(name).toLowerCase();let size;if(src){const st=await fsp.lstat(src);if(!st.isFile()||st.isSymbolicLink())throw Error('只支持普通文件');size=st.size;}else size=bytes.byteLength;if(size>250*1024*1024)throw Error('单文件上限250MB');if(!src&&size>32*1024*1024)throw Error('粘贴文件上限32MB');const file=path.join(this.root,id+ext);if(src)await fsp.copyFile(src,file);else await fsp.writeFile(file,Buffer.from(bytes));const e={id,name,ext,size,kind:kind(name),file:path.basename(file),createdAt:Date.now(),status:'处理中'};this.items[id]=e;this.save();try{const text=await this.extract(e,file,cfg);e.chunkCount=chunks(text).length;await fsp.writeFile(path.join(this.root,id+'.txt'),text);if(e.kind==='document'&&!String(text||'').trim()){e.status='已保存，抽取未成功';e.note=e.note||'正文抽取未成功或格式受限；不代表已读取内容';}else e.status='已保存';}catch(_){e.status='已保存，抽取未成功';e.note=e.note||'正文抽取未成功或格式受限；不代表已读取内容';}this.save();return this.public(e);}
 async importGenerated(name,buffer,note,text){const id='f_'+crypto.randomUUID().replaceAll('-','');name=path.basename(String(name)).replace(/[\x00-\x1f\\/:*?"<>|]/g,'_').slice(0,180);const ext=path.extname(name).toLowerCase()||'.png';const file=path.join(this.root,id+ext);await fsp.writeFile(file,buffer);const e={id,name,ext,size:buffer.length,kind:kind(name)==='video'?'video':kind(name)==='text'?'text':'image',file:path.basename(file),createdAt:Date.now(),status:'已保存',note:note||'程序生成的图片',generated:true};try{if(this.thumbnail&&e.kind==='image')e.thumbnail=this.thumbnail(file).thumb;}catch(_){}await fsp.writeFile(path.join(this.root,id+'.txt'),String(text||''));e.chunkCount=chunks(String(text||'')).length;this.items[id]=e;this.save();return this.public(e);}
 importFile(src,cfg){const run=()=>this._import(src,path.basename(src),null,cfg);const r=this.queue.catch(()=>{}).then(run);this.queue=r;return r;}
 importBytes(name,bytes,cfg){const run=()=>this._import(null,name,bytes,cfg);const r=this.queue.catch(()=>{}).then(run);this.queue=r;return r;}
 async context(ids,query){let text='',sources=[];for(const id of [...new Set(ids||[])].slice(0,20)){const e=this.items[id];if(!e)continue;const head=`【文件资料：${e.name}】类型${e.kind}，${e.size}字节${e.duration?'，时长'+e.duration.toFixed(1)+'秒':''}。${e.note||''}\n`;let raw='',readErr='';try{raw=await fsp.readFile(path.join(this.root,id+'.txt'),'utf8');}catch(err){readErr=String((err&&err.message)||err);}const lines=readErr?('（未能读取该文件正文：'+readErr+'）'):pick(chunks(raw),query).map(c=>`片段${c.n}：${c.text}`).join('\n');const item=(head+lines).slice(0,3300);if(text.length+item.length>9500)continue;text+=item+'\n';sources.push({id,name:e.name,kind:e.kind,hasText:!!raw,ocr:!!e.ocr,vision:!!e.vision,readError:readErr||undefined});}return{text,sources};}
 async media(id,data){const e=this.items[id];if(!e||e.kind!=='video')return null;if(Number.isFinite(data.duration)&&data.duration>0&&data.duration<360000)e.duration=data.duration;if(data.frameText){const t=String(data.frameText).slice(0,5000);await fsp.writeFile(path.join(this.root,id+'.txt'),t);e.vision=true;e.note='仅分析抽取的少量帧，不代表看过完整视频或听过音频';e.chunkCount=chunks(t).length;}this.save();return this.public(e);}
 async setAnalysis(id,result){const e=this.items[id];if(!e)return null;let old='';try{old=await fsp.readFile(path.join(this.root,id+'.txt'),'utf8');}catch(_){}old=old.split('\n【视觉分析】')[0];await fsp.writeFile(path.join(this.root,id+'.txt'),old+'\n【视觉分析】\n'+result.text);e.vision=true;e.visionModel=result.model;e.visionText=String(result.text||'').replace(/\s+/g,' ').trim().slice(0,1200);e.frameTimes=result.frameTimes||[];e.note=result.note||'已发送后视觉读取；画面描述可能有误，非音频转写';e.chunkCount=chunks(result.text).length;this.save();return this.public(e);}
 async discard(id){const e=this.items[id];if(!e)return false;for(const f of [e.file,id+'.txt'])await fsp.rm(path.join(this.root,f),{force:true});delete this.items[id];this.save();return true;}
 async close(){if(this.worker){try{await(await this.worker).terminate();}catch(_){}}}
}
module.exports={Library,kind,decode,chunks,tokens,pick};
