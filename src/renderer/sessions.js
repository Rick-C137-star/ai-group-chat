/* 模块14：删除会话只影响该会话；已确认长期记忆保留并标记来源已删除。 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SessionKit=api;})(typeof window!=='undefined'?window:globalThis,()=>{
 function deleteSession(data,id,at=Date.now()){
  const group=(data.groups||[]).find(g=>g.id===id);if(!group)return false;
  group.deletedAt=at;
  for(const list of Object.values(data.memories||{}))for(const m of list||[]){if(m.conversationId===id||m.sourceRef?.conversationId===id){m.sourceDeleted=true;m.sourceDeletedAt=at;m.sourceDeletedName=group.kind==='dm'?'来源私聊已删除':'来源群已删除';if(m.sourceRef){delete m.sourceRef.quote;delete m.sourceRef.messageId;} }}
  for(const [ai,list]of Object.entries(data.memoryCandidates||{}))data.memoryCandidates[ai]=(list||[]).filter(m=>m.conversationId!==id&&m.sourceRef?.conversationId!==id);
  data.projectArchives=(data.projectArchives||[]).filter(a=>a.groupId!==id);
  data.groups=data.groups.filter(g=>g.id!==id);
  for(const g of data.groups)for(const m of g.messages||[]){if(m.quote?.conversationId===id){m.quote.text='原会话已删除';delete m.quote.messageId;}}
  // 清掉内存里的原文、摘要、联网缓存，迟到回调也不能再次提取。
  group.messages=[];delete group.contextDigest;delete group.evidence;
  data.privacyEpoch=(data.privacyEpoch||0)+1;
  if(data.activeGroupId===id)data.activeGroupId=data.groups[0]?.id||null;
  return true;
 }
 return{deleteSession};
});
