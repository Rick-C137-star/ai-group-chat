/* 模块13：每成员独立路由。密钥只留主进程本地config，不写聊天、不回显接口原文。 */
const Reply=require('./model-reply');
const Seed=require('../shared/member-seed-kit');
const ARK_BASE='https://ark.cn-beijing.volces.com/api/v3';
const OPENAI_BASE='https://api.openai.com';
const XAI_BASE=Seed.XAI_BASE;
const PROVIDERS=['deepseek','ark','openai','xai','custom'];
const normalizeProvider=Seed.normalizeProvider;
function endpoint(base){const u=new URL(String(base||'https://api.deepseek.com').trim());if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw Error('接口地址格式不对，请只填 http(s) Base URL');let p=u.pathname.replace(/\/+$/,'');if(!p.endsWith('/chat/completions'))p+=(p===''?'/v1':'')+'/chat/completions';u.pathname=p;return u.href;}
function defaultModelFor(provider,cfg){if(provider==='deepseek')return cfg.model||'deepseek-chat';if(provider==='openai')return cfg.openaiModel||'gpt-6.2-sol';if(provider==='xai')return cfg.xaiModel||Seed.XAI_CHAT_MODEL;return '';}
function keyFor(provider,cfg,row){if(row&&row.apiKey)return String(row.apiKey).trim();if(provider==='ark')return String((cfg&&cfg.arkApiKey)||'').trim();if(provider==='openai')return String((cfg&&cfg.openaiApiKey)||process.env.OPENAI_API_KEY||'').trim();if(provider==='xai')return String((cfg&&cfg.xaiApiKey)||process.env.XAI_API_KEY||process.env.GROK_API_KEY||'').trim();if(provider==='custom')return '';return String((cfg&&cfg.apiKey)||process.env.DEEPSEEK_API_KEY||'').trim();}
function resolve(cfg={},payload={}){
 const fallback=PROVIDERS.includes(normalizeProvider(cfg.defaultProvider))?normalizeProvider(cfg.defaultProvider):'deepseek';
 const selected=payload.aiId?(cfg.aiModels?.[payload.aiId]||{provider:fallback}):{provider:fallback};
 const c=payload.connection?{...selected,...payload.connection}:selected;const provider=normalizeProvider(c.provider||fallback);if(!PROVIDERS.includes(provider))throw Error('请选择模型提供方');
 const baseURL=provider==='ark'?ARK_BASE:provider==='openai'?(c.baseURL||OPENAI_BASE):provider==='xai'?(c.baseURL||XAI_BASE):provider==='custom'?c.baseURL:(c.baseURL||cfg.baseURL||'https://api.deepseek.com');
 const model=String(c.model||defaultModelFor(provider,cfg)).trim();
 const apiKey=String(c.apiKey||keyFor(provider,cfg,null)||'').trim();
 if(!model)throw Error(provider==='ark'?'还没填豆包模型 ID / 接入点 ID，请从方舟控制台复制':'还没填模型 ID');
 if(!apiKey)throw Error(provider==='ark'?'还没配置豆包 API Key，请在设置填全局豆包密钥或在个人主页单独填':'还没配置此模型的 API Key，请在个人主页或默认设置填写');
 return{provider,model,apiKey,url:endpoint(baseURL),baseURL};
}
function redactSecret(s){return String(s||'').replace(/xai-[A-Za-z0-9_-]+/g,'xai-REDACTED').replace(/sk-[A-Za-z0-9_-]+/g,'sk-REDACTED').replace(/Bearer\s+\S+/ig,'Bearer REDACTED');}
function apiErrorHint(status,body){const err=(body&&typeof body==='object'&&body.error&&typeof body.error==='object')?body.error:(body&&typeof body==='object'?body:{});const code=err.code!=null?String(err.code).slice(0,80):'';const param=err.param!=null?String(err.param).slice(0,80):'';const typ=err.type!=null?String(err.type).slice(0,80):'';const message=redactSecret(err.message||'').slice(0,240);const bits=['HTTP '+status];if(code)bits.push('code='+code);if(param)bits.push('param='+param);if(typ)bits.push('type='+typ);if(message)bits.push(message);return {hint:bits.join('，'),errorCode:code,errorParam:param,errorType:typ,apiMessage:message,httpStatus:status};}
function friendly(status,body,extra){const info=Reply.classify({status,body,provider:extra&&extra.provider});return info.message;}
function normalizeMarkers(t){return String(t||'').replace(/[\[［]\s*详情\s*[\]］]/g,'【详情】').replace(/[\[［【]\s*(立场|需要联网|需要新闻|需要热榜)\s*[:：]?\s*([^\]］】\n]*)[\]］】]/g,(_,name,fields)=>'【'+name+':'+String(fields||'').trim()+'】');}
// V1.2 第5步：用量统计与硬限额的钩子（main.js 装上 usage.js；单元测试里没装就什么都不做）
let usageHooks=null;function setUsageHooks(h){usageHooks=h||null;}
let diagHooks=null;function setDiagHooks(h){diagHooks=h||null;}
function emitDiag(row){if(!diagHooks||typeof diagHooks.write!=='function')return;try{diagHooks.write(row);}catch(_){}}
const inflightChats=new Map();
function inflightKey(d){return String((d&&d.requestId)||'');}
function listInflight(){return [...inflightChats.values()].map(x=>({requestId:x.requestId,conversationId:x.conversationId,turnToken:x.turnToken,sent:!!x.sent}));}
function registerInflight(payload,ctrl){
  const requestId=String((payload&&payload.requestId)||'');
  if(!requestId||!ctrl)return ()=>{};
  const rec={requestId,conversationId:String((payload&&payload.conversationId)||''),turnToken:String((payload&&payload.turnToken)||''),ctrl,sent:false};
  inflightChats.set(requestId,rec);
  return rec;
}
function dropInflight(requestId){if(requestId)inflightChats.delete(String(requestId));}
function markInflightSent(requestId){const rec=inflightChats.get(String(requestId||''));if(rec)rec.sent=true;}
const cancelledTurns=new Set();
function cancelStamp(d){
  const bits=[];
  if(d&&d.requestId)bits.push('r:'+d.requestId);
  if(d&&d.conversationId&&d.turnToken)bits.push('t:'+d.conversationId+'|'+d.turnToken);
  return bits;
}
function wasCancelled(d){
  return cancelStamp(d).some(k=>cancelledTurns.has(k));
}
function rememberCancelled(d){
  cancelStamp(d).forEach(k=>{cancelledTurns.add(k);});
  if(cancelledTurns.size>400){const first=cancelledTurns.values().next().value;cancelledTurns.delete(first);}
}
function cancelInFlight(d){
  const want=d||{};
  rememberCancelled(want);
  if(Array.isArray(want.requestIds))want.requestIds.forEach(id=>rememberCancelled({requestId:id,conversationId:want.conversationId,turnToken:want.turnToken}));
  const ids=new Set([].concat(want.requestId?[want.requestId]:[],Array.isArray(want.requestIds)?want.requestIds:[]).map(x=>String(x||'')).filter(Boolean));
  const conv=String(want.conversationId||'');
  const token=String(want.turnToken||'');
  let cancelled=0;
  for(const rec of [...inflightChats.values()]){
    let hit=false;
    if(ids.has(rec.requestId))hit=true;
    else if(conv&&rec.conversationId===conv&&(!token||rec.turnToken===token))hit=true;
    if(!hit)continue;
    try{rec.ctrl.abort();}catch(_){}
    rec.userCancel=true;
    cancelled++;
  }
  return {ok:true,cancelled};
}
function usageFromBody(body){
  if(!body||!body.usage||typeof body.usage!=='object')return undefined;
  const u=body.usage;
  const out={};
  let known=false;
  const prompt=u.prompt_tokens!=null&&u.prompt_tokens!==''?u.prompt_tokens:u.input_tokens;
  const completion=u.completion_tokens!=null&&u.completion_tokens!==''?u.completion_tokens:u.output_tokens;
  if(prompt!=null&&prompt!==''){out.prompt_tokens=Number(prompt)||0;known=true;}
  if(completion!=null&&completion!==''){out.completion_tokens=Number(completion)||0;known=true;}
  if(u.total_tokens!=null&&u.total_tokens!==''){out.total_tokens=Number(u.total_tokens)||0;known=true;}
  return known?out:undefined;
}

function isToolsUnsupported(status,body){
  const err=body&&body.error&&typeof body.error==='object'?body.error:(body||{});
  const msg=String(err.message||err.msg||err.code||body&&body.message||'');
  const param=String(err.param||err.property||'');
  return /tools|tool_calls|tool[_ ]choice/i.test(msg+' '+param) && /not support|unsupported|unexpected|unknown|invalid|unrecognized|does not have|not a valid/i.test(msg);
}
async function chat(cfg,payload={},fetcher=fetch){const blocked=usageHooks&&usageHooks.gate?usageHooks.gate(payload):'';if(blocked)return{ok:false,blocked:true,error:blocked};if(usageHooks&&usageHooks.shape)payload=usageHooks.shape(payload)||payload;const r=await chatRaw(cfg,payload,fetcher);if(usageHooks&&usageHooks.record&&!r.notSent){try{usageHooks.record(payload,r,r.usage);}catch(_){}}return r;}
async function chatRaw(cfg,payload={},fetcher=fetch){let c;try{c=resolve(cfg,payload);}catch(e){return{ok:false,notSent:true,error:e.message};}
 const started=Date.now();
 if(wasCancelled(payload))return{ok:false,aborted:true,cancelled:true,notSent:true,error:'已取消，没有发出请求'};
 const userSignal=payload&&payload.signal;
 if(userSignal&&userSignal.aborted)return{ok:false,aborted:true,cancelled:true,notSent:true,error:'已取消，没有发出请求'};
 const ctrl=new AbortController();
 const timeoutMs=Math.max(40000,Math.min(180000,Number(payload.timeoutMs)||40000));
 const timer=setTimeout(()=>ctrl.abort(),timeoutMs);
 const rec=registerInflight(payload,ctrl);
 let userCancel=()=>!!(rec&&rec.userCancel)||!!(userSignal&&userSignal.aborted)||wasCancelled(payload);
 if(userSignal&&typeof userSignal.addEventListener==='function'){userSignal.addEventListener('abort',()=>{try{ctrl.abort();}catch(_){}}, {once:true});}
 let sent=false;
 try{
 const maxTok=Math.max(128,Math.min(16384,Number(payload.max_completion_tokens||payload.max_tokens)||8192));const bodyObj={model:c.model,messages:payload.messages||[],stream:false};if(c.provider==='openai'){bodyObj.max_completion_tokens=maxTok;}else{bodyObj.max_tokens=maxTok;bodyObj.temperature=payload.temperature??0.7;}if(c.provider==='ark')bodyObj.thinking={type:'disabled'};if(Array.isArray(payload.tools)&&payload.tools.length){bodyObj.tools=payload.tools;bodyObj.tool_choice=payload.tool_choice||'auto';}const request={method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.apiKey},body:JSON.stringify(bodyObj),signal:ctrl.signal};
 let res,attempts=0;
 for(let i=0;i<2;i++){
  if(ctrl.signal.aborted||userCancel())throw Object.assign(Error(userCancel()?'cancelled':'timeout'),{name:'AbortError',userCancel:userCancel()});
  attempts++;
  sent=true;if(rec)rec.sent=true;
  res=await fetcher(c.url,request);
  if(res.status<500||res.status>599||i===1)break;
  try{await res.body?.cancel();}catch(_){}
  if(ctrl.signal.aborted||userCancel())throw Object.assign(Error(userCancel()?'cancelled':'timeout'),{name:'AbortError',userCancel:userCancel()});
  await new Promise(r=>setTimeout(r,600));
  if(ctrl.signal.aborted||userCancel())throw Object.assign(Error(userCancel()?'cancelled':'timeout'),{name:'AbortError',userCancel:userCancel()});
 }
 if(ctrl.signal.aborted||userCancel())throw Object.assign(Error(userCancel()?'cancelled':'timeout'),{name:'AbortError',userCancel:userCancel()});
 let body;try{body=await res.json();}catch(_){const info=Reply.classify({status:res.status,invalidJson:true,provider:c.provider});return Object.assign({ok:false,attempts,error:info.message,provider:c.provider,model:c.model},Reply.publicMeta(info));}
 if(!res.ok){const info=Reply.classify({status:res.status,body,provider:c.provider});const raw=apiErrorHint(res.status,body);const toolsUnsupported=isToolsUnsupported(res.status,body);return Object.assign({ok:false,attempts,error:info.message+(raw.hint?'（'+raw.hint+'）':'')+(attempts>1?'（已自动重试1次）':''),finishReason:info.finishReason,httpStatus:raw.httpStatus,errorCode:raw.errorCode,errorParam:raw.errorParam,apiMessage:raw.apiMessage,provider:c.provider,model:c.model,toolsUnsupported},Reply.publicMeta(info));}
 // reasoning_content / encrypted_content 是服务商内部字段，不展示、不存聊天、不送回下一轮。
 const choice=body?.choices?.[0];const raw=choice?.message?.content;const finishReason=String(choice?.finish_reason||choice?.finishReason||'');
 const content=typeof raw==='string'?raw:Array.isArray(raw)?raw.map(x=>x.text||'').join(''):'';
 const toolCalls=Array.isArray(choice?.message?.tool_calls)?choice.message.tool_calls:[];
 const info=Reply.classify({status:res.status,body,choice,provider:c.provider,content});
 if(info.kind==='moderation')return Object.assign({ok:false,attempts,error:info.message,finishReason:info.finishReason||finishReason,provider:c.provider,model:c.model},Reply.publicMeta(info));
 if(!content.trim()&&!toolCalls.length)return Object.assign({ok:false,attempts,error:info.message||'模型没有返回正文，请确认模型支持文本聊天（非仅推理/音频）。',finishReason,provider:c.provider,model:c.model},Reply.publicMeta(info));
 const text=Reply.appendLengthNotice(normalizeMarkers(content),info);
 return Object.assign({ok:true,content:text,tool_calls:toolCalls.length?toolCalls:undefined,provider:c.provider,model:c.model,attempts,finishReason,usage:usageFromBody(body)},Reply.publicMeta(info));
 }catch(e){
  const cancelled=!!(e&&(e.userCancel||userCancel()));
  const elapsedMs=Date.now()-started;
  const info=Reply.classify({networkError:e,cancelled,provider:c&&c.provider});
  const diag=Reply.buildDiag({err:e,requestId:payload&&payload.requestId,sent,cancelled,elapsedMs,url:c&&c.url,kind:info.kind});
  emitDiag(diag);
  const footer=Reply.diagFooter(diag);
  const withFooter=(msg)=>footer&&String(msg||'').indexOf('（排错:')<0?(String(msg||'')+'\n'+footer):msg;
  if(cancelled)return{ok:false,aborted:true,cancelled:true,kind:'cancelled',notSent:!sent,error:withFooter(sent?'已取消。请求可能已发出，不保证服务商不计费。已产生的用量按实记录，不会编成 0。':'已取消，没有发出请求'),provider:c&&c.provider,model:c&&c.model,diag};
  return Object.assign({ok:false,error:withFooter(info.message),provider:c&&c.provider,model:c&&c.model,diag},Reply.publicMeta(info));
 }finally{clearTimeout(timer);dropInflight(payload&&payload.requestId);}}
function hasProviderKey(cfg,provider,row){
  provider=normalizeProvider(provider);
  if(row&&row.apiKey)return true;
  if(provider==='ark')return!!(cfg&&cfg.arkApiKey);
  if(provider==='openai')return!!((cfg&&cfg.openaiApiKey)||process.env.OPENAI_API_KEY);
  if(provider==='xai')return!!((cfg&&cfg.xaiApiKey)||process.env.XAI_API_KEY||process.env.GROK_API_KEY);
  if(provider==='custom')return!!(row&&row.apiKey);
  return!!((cfg&&cfg.apiKey)||process.env.DEEPSEEK_API_KEY);
}
function routeMeta(cfg={},aiId){
  const fallback=PROVIDERS.includes(normalizeProvider(cfg.defaultProvider))?normalizeProvider(cfg.defaultProvider):'deepseek';
  const row=(aiId&&cfg.aiModels&&cfg.aiModels[aiId])||null;
  const inherited=!row;
  const provider=PROVIDERS.includes(normalizeProvider(row&&row.provider))?normalizeProvider(row.provider):fallback;
  const model=String((row&&row.model)||defaultModelFor(provider,cfg)).trim();
  return{provider,model,inherited,hasOwnKey:!!(row&&row.apiKey),hasKey:hasProviderKey(cfg,provider,row),imageModel:(row&&row.imageModel)||'',configured:!!row};
}
function publicDefaultRoute(cfg){const m=routeMeta(cfg||{},'');return{provider:m.provider,model:m.model,inherited:true};}
function publicModels(cfg){const out={};for(const [id,c]of Object.entries((cfg&&cfg.aiModels)||{})){const meta=routeMeta(cfg,id);out[id]={provider:meta.provider,model:meta.model||'',baseURL:c.baseURL||'',hasOwnKey:!!c.apiKey,imageModel:c.imageModel||'',imageBaseURL:c.imageBaseURL||'',hasKey:meta.hasKey,inherited:meta.inherited||!c.provider};}return out;}
function saveModel(cfg,input){const provider=PROVIDERS.includes(normalizeProvider(input.provider))?normalizeProvider(input.provider):'deepseek',id=String(input.aiId||'');if(!id||id.length>100)throw Error('成员编号不对');const old=cfg.aiModels?.[id]||{};const same=normalizeProvider(old.provider)===provider;const row={provider,model:String(input.model||'').trim().slice(0,200),baseURL:provider==='ark'?ARK_BASE:provider==='openai'?(String(input.baseURL||'').trim()||OPENAI_BASE):provider==='xai'?(String(input.baseURL||'').trim()||XAI_BASE):String(input.baseURL||'').trim(),apiKey:input.clearKey?'':String(input.apiKey||'').trim()||(same?old.apiKey||'':''),imageModel:String(input.imageModel??old.imageModel??'').trim().slice(0,200),imageBaseURL:String(input.imageBaseURL??old.imageBaseURL??'').trim().slice(0,300)};if(row.baseURL)endpoint(row.baseURL);if(row.imageBaseURL){const u=new URL(row.imageBaseURL);if(u.protocol!=='https:'||u.username||u.password)throw Error('画图接口地址需为 https');}return{...cfg,aiModels:{...(cfg.aiModels||{}),[id]:row}};}
function migrate(data,cfg){let changed=false;for(const ai of data?.customAis||[]){if(ai.apiKey||ai.baseURL||ai.model){if(!cfg.aiModels)cfg.aiModels={};if(!cfg.aiModels[ai.id])cfg.aiModels[ai.id]={provider:ai.baseURL&&!/api\.deepseek\.com/.test(ai.baseURL)?'custom':'deepseek',apiKey:ai.apiKey||'',baseURL:ai.baseURL||'',model:ai.model||''};delete ai.apiKey;delete ai.baseURL;delete ai.model;changed=true;}}return changed;}
function ensureSeededRoutes(cfg){const a=Seed.ensureRoutes(cfg||{});const b=Seed.ensureButlerRoute?Seed.ensureButlerRoute(cfg||{}):{changed:false};return{changed:!!(a.changed||b.changed),added:[].concat(a.added||[],b.added||[]),skipped:[].concat(a.skipped||[],b.skipped||[])};}
module.exports={normalizeMarkers,ARK_BASE,OPENAI_BASE,XAI_BASE,PROVIDERS,normalizeProvider,endpoint,resolve,routeMeta,publicDefaultRoute,chat,chatRaw,isToolsUnsupported,setUsageHooks,setDiagHooks,friendly,publicModels,saveModel,migrate,ensureSeededRoutes,Seed,classifyReply:Reply.classify,Reply,cancelInFlight,listInflight,registerInflight,dropInflight,wasCancelled,rememberCancelled};
