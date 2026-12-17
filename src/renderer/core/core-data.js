(function(){
  const A = window.AIGC;
const PRESET_AIS = (window.IdentityKit && IdentityKit.neutralPresets()) || [
  { id: "analyst", title: '', dept: '', reportsTo: '', duty: '', name: "001", short: "001", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "executor", title: '', dept: '', reportsTo: '', duty: '', name: "002", short: "002", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "critic", title: '', dept: '', reportsTo: '', duty: '', name: "003", short: "003", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "scribe", title: '', dept: '', reportsTo: '', duty: '', name: "004", short: "004", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "creative", title: '', dept: '', reportsTo: '', duty: '', name: "005", short: "005", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "engineer", title: '', dept: '', reportsTo: '', duty: '', name: "006", short: "006", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "artist", title: '', dept: '', reportsTo: '', duty: '', name: "007", short: "007", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "cfo", title: '', dept: '', reportsTo: '', duty: '', name: "008", short: "008", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "data_clerk", title: '', dept: '', reportsTo: '', duty: '', name: "009", short: "009", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" },
  { id: "editor", title: '', dept: '', reportsTo: '', duty: '', name: "010", short: "010", color: '#6b7280', system: "你是「{name}」。对话里会标明用户与各位 AI。不要假装自己是人类。\n【用户规则】「最小闭环」的方法，使用前必须经过用户同意；未经同意，不要自行用最小闭环/最小可用/先跑通闭环来缩小范围或替代方案。" }
];

const HUMAN = { id: 'human', name: '平', short: '平', color: '#07c160', title: '董事长', dept: '决策层', isHuman: true };

const GROUP_COLORS = ['#07c160', '#10aeff', '#f5a623', '#9b59b6', '#fa5151', '#00b894'];
function uid() {
  return 'id_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function now() {
  return Date.now();
}

function formatTime(ts) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function defaultState() {
  const g1Members = ['analyst', 'executor', 'critic'];
  const g2Members = ['analyst', 'creative', 'scribe'];
  return {
    groups: [
      {
        id: 'g_daily',
        name: '日常协作',
        color: GROUP_COLORS[0],
        memberIds: g1Members,
        kind: 'group',
        createdAt: now(),
        updatedAt: now(),
        messages: [
          {
            id: uid(),
            role: 'system-note',
            content: '群已创建。成员会按你点名或当前接任务的人完整处理；需要时再请其他人协助。你可以开始提问。',
            ts: now()
          }
        ]
      },
      {
        id: 'g_chat',
        name: '随便聊聊',
        color: GROUP_COLORS[1],
        memberIds: g2Members,
        kind: 'group',
        createdAt: now(),
        updatedAt: now(),
        messages: [
          {
            id: uid(),
            role: 'system-note',
            content: '轻松讨论区。未点名时由当前接任务的人回答。',
            ts: now()
          }
        ]
      }
    ],
    activeGroupId: 'g_daily',
    customAis: [],
    /** 模块7：每个 AI 的记忆本 { [aiId]: Memory[] } */
    memories: {},
    /** 模块7：身份卡里可编辑的部分 { [aiId]: { selfIntro } } */
    aiProfiles: {},
    /** 模块7：自动整理节流 { [aiId]: { repliesSinceExtract } } */
    memoryMeta: {},
    /** 模块7B：推断候选收件箱 { [aiId]: Candidate[] } */
    memoryCandidates: {},
    /** 模块7C：删除指纹 { [aiId]: Tombstone[] } */
    memoryTombstones: {},
    /** 模块8：全局规则（≤10 条），只有平能改 */
    rules: window.RulesKit ? RulesKit.defaultRules() : [],
    /** 公司岗位：2026-11-12 平确认董事长由本人担任 */
    orgVersion: window.OrgKit ? OrgKit.ORG_VERSION : 1,
    org: { chairman: 'human', confirmedAt: '2026-11-12' }
  };
}
  Object.assign(A, { PRESET_AIS, HUMAN, GROUP_COLORS, uid, now, formatTime, defaultState });
  Object.assign(window, { PRESET_AIS, HUMAN, GROUP_COLORS, uid, now, formatTime, defaultState });
})();
