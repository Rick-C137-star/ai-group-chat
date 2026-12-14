(function(){
  const A = window.AIGC;
async function prepareSentMedia(group,user,text,ctl){const jobs=[];const queue=(msg,i,item)=>{if(!msg||!item||!['image','video'].includes(item.kind))return;jobs.push({msg,i,item,question:String(msg.content||text||'')});};for(let i=0;i<(user.attachments||[]).length;i++)queue(user,i,user.attachments[i]);const active=window.ArchiveKit?ArchiveKit.activeMessages(state.data,group):(group.messages||[]);if(window.EvidenceKit&&EvidenceKit.pendingBurstMessages){for(const m of EvidenceKit.pendingBurstMessages(active,user)){if(!EvidenceKit.burstCarry(active,user,m))continue;for(let i=0;i<(m.attachments||[]).length;i++){const item=m.attachments[i];if(item&&(item.vision||(item.visionText&&String(item.visionText).trim())||/已读图/.test(item.note||'')))continue;queue(m,i,item);}}}if(!jobs.length)return;for(const job of jobs){const item=job.item;if(ctl?.aborted){if(!item.vision&&!/已读图/.test(item.note||''))job.msg.attachments[job.i]={...item,note:window.EvidenceKit&&EvidenceKit.visionStatusNote?EvidenceKit.visionStatusNote({aborted:true,ok:false}):'识图已中止，尚未读图'};continue;}try{let frames;let transcript='';if(item.kind==='video'){const sampled=await CaptureKit.frames(item.url,item.duration);frames=sampled.frames;await window.api.mediaMeta({id:item.id,duration:sampled.duration});if(window.SpeechKit){const voice=await SpeechKit.url(item.url);if(voice.ok&&!voice.silence)transcript=voice.text;}}if(ctl?.aborted){if(!item.vision&&!/已读图/.test(item.note||''))job.msg.attachments[job.i]={...item,note:window.EvidenceKit&&EvidenceKit.visionStatusNote?EvidenceKit.visionStatusNote({aborted:true,ok:false}):'识图已中止，尚未读图'};break;}const result=await window.api.analyzeMedia({id:item.id,frames,transcript,question:job.question,context:{conversationId:group.id,messageId:job.msg.id}});const ok=!!(result&&result.ok&&String(result.text||(result.item&&result.item.visionText)||'').trim());if(ok){const next=Object.assign({},result.item||item);if(result.text&&!next.visionText)next.visionText=String(result.text).slice(0,1200);job.msg.attachments[job.i]=next;}else{const errNote=window.EvidenceKit&&EvidenceKit.visionStatusNote?EvidenceKit.visionStatusNote({ok:false,error:result&&result.error,aborted:!!(ctl&&ctl.aborted)}):('视觉未成功：'+(result&&result.error||'未读到结果'));job.msg.attachments[job.i]={...item,note:(/已读图/.test(item.note||'')?item.note:errNote)};}}catch(_){job.msg.attachments[job.i]={...item,note:(item.note||'')+(item.kind==='video'?'；未抽到视频画面，不代表已看过':'；视觉未成功：未读到结果')};}persist();}render();}

async function receiveFiles(loader,groupId){if(state.uploadBusy)return;state.uploadBusy=true;syncSendButton();$('#typingHint').textContent='正在复制资料并抽取文字（程序不会执行）…';try{const items=await loader();for(let f of items){if(f.error){getGroup(groupId)?.messages.push({id:uid(),role:'system-note',content:f.name+'：'+f.error,ts:now()});continue;}f=await decorateVideo(f);if(getGroup(groupId))pendingFiles(groupId).push(f);}persist();render();renderPendingFiles();}catch(_){$('#typingHint').textContent='资料导入未成功，请重试。';}finally{state.uploadBusy=false;$('#typingHint').textContent='';syncSendButton();}}

async function receiveBrowserFiles(files){const g=getGroup(state.data.activeGroupId);if(!g)return;await receiveFiles(async()=>{const out=[];for(const f of [...files].slice(0,10)){let p='';try{p=window.api.filePath(f);}catch(_){}if(p)out.push(...await window.api.importPaths([p]));else if(f.size<=32*1024*1024)out.push(await window.api.importFileBytes({name:f.name||'粘贴图片.png',bytes:new Uint8Array(await f.arrayBuffer())}));else out.push({name:f.name,error:'粘贴文件超过32MB，请用文件夹按钮'});}return out;},g.id);}

function attachChatAbort(payload, ctl, group) {
  const p = Object.assign({}, payload || {});
  if (group && group.id) p.conversationId = group.id;
  else if (ctl && ctl.groupId) p.conversationId = ctl.groupId;
  if (ctl) {
    p.requestId = p.requestId || ('chat_' + uid());
    p.turnToken = ctl.turnToken;
    ctl.trackRequest(p.requestId);
  }
  return p;
}

async function decorateVideo(item){if(item.kind!=='video')return item;const v=document.createElement('video');v.preload='metadata';const loaded=new Promise((resolve,reject)=>{v.onloadedmetadata=resolve;v.onerror=reject;});v.src=item.url;try{await Promise.race([loaded,new Promise((_,r)=>setTimeout(()=>r(Error('视频元信息超时')),8000))]);if(Number.isFinite(v.duration)){const updated=await window.api.mediaMeta({id:item.id,duration:v.duration});if(updated)item=updated;}}catch(_){item.note=(item.note||'')+'；本地未读到时长，未发送视觉模型';}finally{v.removeAttribute('src');v.load();}return item;}

function pendingFiles(groupId){if(!state.pendingFiles)state.pendingFiles={};return state.pendingFiles[groupId]||(state.pendingFiles[groupId]=[]);}
  A.features.media = { prepareSentMedia, receiveFiles, receiveBrowserFiles, attachChatAbort, decorateVideo, pendingFiles };
})();
