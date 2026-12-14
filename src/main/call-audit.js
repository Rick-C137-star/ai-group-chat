/* 本机发言编排审计：白名单元数据，不存正文/提示词/网址/API错误或Key。 */
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const phases=new Set(['plan','called','result','summary','stop']),statuses=new Set(['answered','skipped','error','aborted','no-evidence','called']),modes=new Set(['voluntary','all','discuss','named','avatar','bound','dm','lookup','silence','quiet','safety','summary','other-opinions']);
const KINDS=new Set(['ok','length','moderation','auth','forbidden','billing','rate_limit','not_found','unavailable','bad_request','empty','invalid_json','timeout','network','program','cancelled','server','unknown']);
function id(x){return typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)&&!/^sk-|Bearer/i.test(x)?x:'';}
function clip(v,n){if(v==null||v==='')return '';const s=String(v).replace(/[\r\n\t]/g,' ').trim();if(/https?:|\/\/|Bearer\s|Authorization|api[_-]?key|=sk-|sk-[A-Za-z0-9_-]{8,}/i.test(s)||/[/?#@]/.test(s))return '';return s.slice(0,n||80);}
function sanitizeDiag(d){
  if(!d||typeof d!=='object')return null;
  const row={
    requestId:id(d.requestId),
    sent:!!d.sent,
    cancelled:!!d.cancelled,
    elapsedMs:Math.max(0,Math.min(3600000,Math.round(Number(d.elapsedMs)||0))),
    name:clip(d.name,80),
    code:clip(d.code,80),
    causeCode:clip(d.causeCode||d['cause.code'],80),
    kind:KINDS.has(String(d.kind||''))?String(d.kind):'',
    host:(/^[A-Za-z0-9.-]{1,80}$/.test(String(d.host||''))||/^\d{1,3}(\.\d{1,3}){3}$/.test(String(d.host||'')))?String(d.host):''
  };
  if(d.causeName)row.causeName=clip(d.causeName,80);
  return row;
}
function sanitize(x){if(!phases.has(x?.phase))return null;const row={at:Date.now(),phase:x.phase,conversation:crypto.createHash('sha256').update(String(x.conversationId||'')).digest('hex').slice(0,12),turn:id(x.turnId),aiId:id(x.aiId),candidates:(x.candidates||[]).slice(0,100).map(id).filter(Boolean),round:Math.max(0,Math.min(50,Number(x.round)||0)),mode:modes.has(x.mode)?x.mode:'',status:statuses.has(x.status)?x.status:'',reason:['no-new-content','model-error','interrupted','research-no-match','reply','summary'].includes(x.reason)?x.reason:''};const diag=sanitizeDiag(x.diag);if(diag)row.diag=diag;return row;}
function writeLine(file,row){try{const dir=path.dirname(file);if(fs.existsSync(dir)){if(!fs.statSync(dir).isDirectory())throw new Error('目标路径不是目录：'+dir)}else{fs.mkdirSync(dir,{recursive:true})}if(fs.existsSync(file)&&fs.statSync(file).size>1024*1024){fs.rmSync(file+'.previous',{force:true});fs.renameSync(file,file+'.previous')}fs.appendFileSync(file,JSON.stringify(row)+'\n');return true}catch(err){console.error('日志未落盘：'+((err&&err.message)||String(err))+'——不影响本次调用');return false}}
function append(file,event){const row=sanitize(event);if(!row)return true;return writeLine(file,row);}
function appendDiag(file,diag){const safe=sanitizeDiag(diag);if(!safe)return true;return writeLine(file,Object.assign({at:Date.now(),type:'model-diag'},safe));}
function install({app,ipcMain}){const file=path.join(app.getPath('userData'),'call-audit.jsonl');const diagFile=path.join(app.getPath('userData'),'model-diag.jsonl');ipcMain.handle('audit:turn',(_e,event)=>{try{return{ok:append(file,event)}}catch(_){return{ok:false}}});return{file,diagFile,appendDiag:(row)=>appendDiag(diagFile,row)};}
module.exports={sanitize,sanitizeDiag,append,appendDiag,install};
