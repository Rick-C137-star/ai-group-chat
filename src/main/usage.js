/* V1.2 第5步：用量统计 + 硬限额（CFO 看板的数据来源）。
   - 所有经 Models.chat 的模型调用都记一笔：按天、按 AI、按用途（聊天 / 心跳 / 定时任务…），记次数、大约字数、服务商返回的 token。
   - 心跳限额由程序硬管：每次心跳最多几次调用、每天最多几次、提示词最长多少字。超了直接拒绝，不调模型。
   - 普通对话只做提醒线（默认不限制，不因为一点资费影响对话质量）；只有平自己设了硬上限，才会拦。
   数据存在 userData/usage.json，不碰 config.json，不记密钥、不记对话内容。 */
const fs = require('fs'), path = require('path');
const DEFAULTS = Object.freeze({
  hbPerBeatCalls: 1,      // 每次心跳最多调用几次模型
  hbDailyCalls: 6,        // 每天心跳最多调用几次模型
  hbMaxPromptChars: 4000, // 心跳提示词最长多少字
  hbMaxOutTokens: 300,    // 心跳回复最长（token）
  remindCalls: 300,       // 提醒线：今天总调用次数到这里就在看板上提醒（不拦）
  hardCapCalls: 0         // 硬上限：0 = 不设；设了以后当天到数就不再调用（心跳、聊天都停）
});
const LIMITS = { hbPerBeatCalls: [0, 3], hbDailyCalls: [0, 50], hbMaxPromptChars: [500, 8000], hbMaxOutTokens: [128, 800], remindCalls: [0, 100000], hardCapCalls: [0, 100000] };
const KEEP_DAYS = 60;
function dayKey(ts) { const d = new Date(ts || Date.now()); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function chars(messages) { return (Array.isArray(messages) ? messages : []).reduce((n, m) => n + String((m && m.content) || '').length, 0); }
function cleanSettings(input, base) {
  const out = Object.assign({}, DEFAULTS, base || {});
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    if (input && input[k] !== undefined && input[k] !== '' && input[k] !== null) {
      const v = Math.round(Number(input[k]));
      if (Number.isFinite(v)) out[k] = Math.max(lo, Math.min(hi, v));
    }
  }
  return out;
}
class Usage {
  constructor(file, now) { this.file = file; this.now = now || (() => Date.now()); this.beats = new Map(); this.load(); }
  load() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) {}
    this.data = { version: 1, days: (d && d.days && typeof d.days === 'object') ? d.days : {}, settings: cleanSettings((d && d.settings) || {}) };
  }
  save() {
    const keys = Object.keys(this.data.days).sort();
    while (keys.length > KEEP_DAYS) delete this.data.days[keys.shift()];
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.data)); } catch (_) {}
  }
  day(ts) {
    const k = dayKey(ts || this.now());
    if (!this.data.days[k]) this.data.days[k] = { calls: 0, failed: 0, inChars: 0, outChars: 0, inTok: 0, outTok: 0, byAi: {}, byPurpose: {} };
    return this.data.days[k];
  }
  /** 调用前：返回拒绝原因（字符串）或空。程序硬管，不靠提示词 */
  gate(payload) {
    const p = payload || {};
    const s = this.data.settings;
    const today = this.day();
    if (s.hardCapCalls > 0 && today.calls >= s.hardCapCalls) return '今天的模型调用已到你设的硬上限（' + s.hardCapCalls + ' 次），明天再用，或在「心跳与用量」里调高。';
    if (p.purpose === 'heartbeat') {
      const hb = today.byPurpose.heartbeat || { calls: 0 };
      if (s.hbDailyCalls <= 0 || hb.calls >= s.hbDailyCalls) return '今天心跳的额度用完了（每天最多 ' + s.hbDailyCalls + ' 次），心跳休眠到明天。';
      const beat = String(p.beatId || '');
      if (!beat) return '心跳调用缺少编号，已拒绝。';
      if ((this.beats.get(beat) || 0) >= s.hbPerBeatCalls) return '这一次心跳的额度用完了（每次最多 ' + s.hbPerBeatCalls + ' 次）。';
      if (chars(p.messages) > s.hbMaxPromptChars) return '心跳提示词太长（超过 ' + s.hbMaxPromptChars + ' 字），已拒绝。';
    }
    return '';
  }
  /** 心跳的回复长度也由程序压住 */
  shape(payload) {
    if (!payload || payload.purpose !== 'heartbeat') return payload;
    const cap = this.data.settings.hbMaxOutTokens;
    return Object.assign({}, payload, { max_tokens: Math.min(Number(payload.max_tokens) || cap, cap) });
  }
  record(payload, result, usage) {
    const p = payload || {};
    const d = this.day();
    const inC = chars(p.messages), outC = String((result && result.content) || '').length;
    const usageKnown = !!(usage && (usage.prompt_tokens != null || usage.completion_tokens != null));
    const inT = usageKnown ? (Number(usage.prompt_tokens) || 0) : 0, outT = usageKnown ? (Number(usage.completion_tokens) || 0) : 0;
    const add = (o) => { o.calls = (o.calls || 0) + 1; o.chars = (o.chars || 0) + inC + outC; if (usageKnown) o.tok = (o.tok || 0) + inT + outT; if (result && result.cancelled) o.cancelled = (o.cancelled || 0) + 1; };
    d.calls++; if (!(result && result.ok)) d.failed++;
    if (result && result.cancelled) d.cancelled = (d.cancelled || 0) + 1;
    d.inChars += inC; d.outChars += outC;
    if (usageKnown) { d.inTok += inT; d.outTok += outT; }
    const ai = String(p.aiId || 'other').slice(0, 80), purpose = String(p.purpose || 'chat').slice(0, 20);
    add(d.byAi[ai] = d.byAi[ai] || {}); add(d.byPurpose[purpose] = d.byPurpose[purpose] || {});
    if (purpose === 'heartbeat' && p.beatId) {
      this.beats.set(String(p.beatId), (this.beats.get(String(p.beatId)) || 0) + 1);
      if (this.beats.size > 200) this.beats.delete(this.beats.keys().next().value);
    }
    this.save();
  }
  /** 视频：任务成功后服务商才返回 token，补记到当天（不再加次数） */
  addTokens(payload, outT, ts) {
    const p = payload || {}; const n = Number(outT) || 0; if (n <= 0) return;
    const d = this.day(ts); d.outTok += n;
    const ai = String(p.aiId || 'other').slice(0, 80), purpose = String(p.purpose || 'chat').slice(0, 20);
    (d.byAi[ai] = d.byAi[ai] || { calls: 0 }).tok = (d.byAi[ai].tok || 0) + n;
    (d.byPurpose[purpose] = d.byPurpose[purpose] || { calls: 0 }).tok = (d.byPurpose[purpose].tok || 0) + n;
    this.save();
  }
  summary() {
    const now = this.now();
    const days = [];
    for (let i = 6; i >= 0; i--) { const k = dayKey(now - i * 86400000); const d = this.data.days[k]; days.push({ date: k, calls: d ? d.calls : 0, chars: d ? d.inChars + d.outChars : 0, tok: d ? d.inTok + d.outTok : 0, heartbeat: d && d.byPurpose.heartbeat ? d.byPurpose.heartbeat.calls : 0 }); }
    const t = this.day();
    return { today: { date: dayKey(now), calls: t.calls, failed: t.failed, cancelled: t.cancelled || 0, chars: t.inChars + t.outChars, tok: t.inTok + t.outTok, usageKnownTok: (t.inTok || 0) + (t.outTok || 0), byAi: t.byAi, byPurpose: t.byPurpose, heartbeatCalls: (t.byPurpose.heartbeat || {}).calls || 0 }, week: days, settings: Object.assign({}, this.data.settings), defaults: Object.assign({}, DEFAULTS) };
  }
  setSettings(input) { this.data.settings = cleanSettings(input, this.data.settings); this.save(); return Object.assign({}, this.data.settings); }
}
function install({ app, ipcMain, Models }) {
  const u = new Usage(path.join(app.getPath('userData'), 'usage.json'));
  if (Models && Models.setUsageHooks) Models.setUsageHooks({ gate: (p) => u.gate(p), shape: (p) => u.shape(p), record: (p, r, us) => u.record(p, r, us) });
  ipcMain.handle('usage:summary', () => u.summary());
  ipcMain.handle('usage:settings', (_e, input) => ({ ok: true, settings: u.setSettings(input || {}) }));
  return u;
}
module.exports = { Usage, DEFAULTS, LIMITS, dayKey, cleanSettings, install };
