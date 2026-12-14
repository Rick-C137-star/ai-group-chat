/* AI 群聊 · 类似 LINE/微信，成员是 AI */














const state = {
  data: defaultState(),
  config: { hasKey: false },
  sending: false,
  panelOpen: false,
  pickMode: null, // 'add' | 'remove'
  unsubChunk: null,
  unsubEnd: null,
  /** 未发送的引用草稿，按群 id 分开，不写入 chats */
  pendingQuoteByGroup: {},
  /** 输入区点头像指定的本轮发言人，按群 id，发送后清空 */
  speakerPickByGroup: {},
  /** 本轮快捷栏隐藏的成员（只影响快捷栏显示，绝不影响群成员） */
  speakerHiddenByGroup: {},
  /** 记忆溯源高亮的消息 id */
  highlightMsgId: null,
  /** 收件箱展开 */
  inboxOpen: false
};

if (window.AIGC) AIGC.state = state;

const $ = (sel) => document.querySelector(sel);



/** V1.2 第2步修复：书架打分前要去掉的成员名字 */







/* —— 模块8：规则 —— */


/** 给任意一次调用的 messages 最前面补上规则块 */


/** 管家专用：程序硬保护改成「管家版」——管家可以直接改规则/代码/程序。 */


/* —— 模块7 / 7B：专属记忆 —— */
















/** 启动时把第一轮记忆升到第二轮结构（不丢数据） */




/** 平说「记住……」：直接写进对应 AI 的记忆本，来源=平说的 */


/** 其他 AI 记忆本里「全局」的有效卡：所有 AI 都能想起（只读引用，去重） */


/** AI 回复后，按节流整理；平亲口直接入库，推断进收件箱 */




/** 会话最近活跃时间：用于排序与列表时间显示 */






/** 按最近活跃降序；同活跃时新建靠前 */






/* —— 模块24d：@平 提醒 —— */




/** 未读 @ 的消息真的出现在屏幕上（窗口在前台）就算看过 */
let atObserver = null;


/** 点「N条@你」：跳到最早一条未看的并高亮，记为已看；再点跳下一条 */










let quoteHighlightClear = null;
























/* —— 模块22：@点名高亮、头像图片、AI 自己改名/换头像 —— */







/* @ 选人：输入 @ 弹出本群成员，选中插入「@名字 」；输入框上方显示将被点名的人 */


/* —— 模块22C：美工自己设计出图（不套模板） —— */
/** 新闻简报图片气泡：点图看大图，按钮另存 */

/** AI 气泡：默认只显示短正文；有详情时底部「展开详情」 */




/** 模块8：AI 提议改规则的卡片 */










/** 顶栏「规则」按钮上的待定提议数 */


/* —— 模块8：规则页（平自己增删改） —— */
const rulesState = { open: false, editingId: null };







/** 输入框旁的字数提示：超过上限变红 */


/** 规则页里列出所有会话中等你决定的 AI 提议 */




const rulesDrag = { id: null };






























let contextMeterTimer=0;





/* —— 模块12：程序本地标私密，不让模型代为声称完成 —— */


















if (window.api && window.api.onWebProgress && !window.__cas17WebProgress) {
  window.__cas17WebProgress = true;
  window.api.onWebProgress((info) => {
    state.webProgress = info || null;
    try { syncTypingHint(); } catch (_) {}
  });
}


/* V1.2 第3步：HR 按实际交付打分（程序算，不调模型；只给平看，不进任何提示词） */

/* V1.2 第3步：平发下一句时，判定上一轮调出的技能卡成没成（不调模型）：
   明确说方法/步骤/做法不对 → 失败；只说结果错了 → 技能保持待定（HR 完成度照扣）；没指出错 → 成功；只是喊停 → 不判；插话不算接受 */






/* —— 模块9：持续安静 / 讨论收尾 —— */
/* —— 模块11：聊天内联网资料、附件与识图 —— */














/* —— 模块10：项目归档、自动压缩与批量记忆维护 —— */


















/** 平说「其他人先别说话 / 只让X说」→ 持续安静；说「解禁 / 大家说说」→ 恢复。由程序判断。 */







/** 模块21：把纪要官整合的条目画成图片简报；条目必须能在本轮抓取资料里按链接找到 */
















































































let deleteSessionId=null;





/* —— 记忆本弹窗 / 收件箱 / 溯源跳转 —— */
const memoryBookState = { aiId: null, editingId: null, replacingId: null, tab: 'session', showSuperseded: false };





















































async function boot() {
  bindEvents();
  state.sending = false;
  // 若上次发送卡死，每 2 秒强制解锁一次发送按钮
  setInterval(() => {
    if (state.sending && !state.discussing && !state.maintenance && Date.now() - (state.sendingSince || 0) > 50000) {
      state.sending = false;
      const tip = $('#typingHint');
      if (tip) tip.textContent = '';
      syncSendButton();
    }
  }, 2000);
  await loadPersisted();
  if (window.RepairUI && RepairUI.bindSettings) RepairUI.bindSettings();
  if (window.Orchestrate && Orchestrate.migrateDiscussionSettings(state.data)) persist();
  if ($('#cfgDiscussRounds')) $('#cfgDiscussRounds').value = String(discussMaxRounds());
  const cfg = await window.api.getConfig();
  state.config = cfg;
  render();
  syncSendButton();
  // 首页只进聊天；API 在「设置」或「AI 角色」里配
  showChats();
}

boot();
