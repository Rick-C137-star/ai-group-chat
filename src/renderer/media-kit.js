/* R9b：生图工具（渲染层）。只给美工；解析【生图:…】并调主进程；程序不审批、不替 AI 决定。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MediaKit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MEDIA_AI_IDS = ['artist'];
  const SIZE = '1024x1024';
  const MARK_RE = /【生图[:：]\s*([^】\n]+)】/;

  function availableFor(ai) {
    return !!ai && MEDIA_AI_IDS.indexOf(ai.id) >= 0;
  }

  function promptFor(ai) {
    if (!availableFor(ai)) return '';
    return '【生图工具】需要图片时，在回复里写【生图:画面描述】。程序会调用火山引擎把图生成给你并把结果交回；不需要用户批准，不替你决定。第一版只生成单张 ' + SIZE + '。\n【剪辑工具】需要剪本地素材时，在回复里原样写多行标记（程序只执行这些标记）：\n【剪:a.mp4 0 3】\n【剪:照片_01.jpg 0 3】\n【字幕:0 3 洛梵希汀 · 美容养生】\n【合成:orientation=vertical;fill=blur;output=9x16成片.mp4】\n【剪:文件名 开始秒 时长秒】按顺序拼接（视频/照片都行，照片时长缺省3秒）；【字幕:开始 结束 文本】最多20条；【合成】可写 orientation=vertical|horizontal、fill=blur|black、audio=keep|mute、transition=fade|none、transitionDuration=0.4、normalize=true|false、output 可选。注意：加转场后成片时长=Σ片段时长−(段数−1)×0.4；工具结果会给出每段 segments 起止，字幕请按它写。程序不替你选片、不替你写文案。';
  }

  function parse(text) {
    const raw = text == null ? '' : String(text);
    const m = raw.match(MARK_RE);
    if (!m) return null;
    const prompt = String(m[1] || '').trim();
    if (!prompt) return null;
    const clean = raw.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim();
    return { prompt, clean: clean || '（正在生图…）', raw };
  }

  function strip(text) {
    return String(text == null ? '' : text).replace(new RegExp(MARK_RE.source, 'g'), '').replace(/\n{3,}/g, '\n\n').trim();
  }

  async function generate(ai, d) {
    if (!availableFor(ai)) return { ok: false, error: '没有媒体权限' };
    try {
      return await window.api.mediaImage({ aiId: ai.id, prompt: (d && d.prompt) || '' });
    } catch (e) {
      return { ok: false, error: '生图调用失败：' + String((e && e.message) || e) };
    }
  }

  function sec(v) {
    const s = String(v == null ? '' : v).trim();
    if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
    const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(s);
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  }
  function parseEdit(text) {
    const raw = text == null ? '' : String(text);
    // 格式 A：JSON
    const m = raw.match(/【剪辑[:：]?\s*(\{[\s\S]*\})】/);
    if (m) {
      let plan = null;
      try { plan = JSON.parse(m[1]); } catch (e) { return { error: '剪辑 JSON 解析失败：' + String((e && e.message) || e).slice(0, 120), clean: raw.replace(m[0], '').trim() }; }
      return { plan, clean: raw.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim() || '（正在剪辑…）' };
    }
    // 格式 C：自然语言【剪辑:...】兜底（模型常这么写）：提取文件名+时间范围+输出名
    const nat = raw.match(/【剪辑[:：]\s*([\s\S]*?)】/);
    if (nat) {
      const body = nat[1];
      const outIdx = body.search(/输出|保存为|导出/);
      const head = outIdx >= 0 ? body.slice(0, outIdx) : body;
      const fileRe = /([^\s，,；;→>]+?\.(?:mp4|mov|mkv|avi|webm|m4v))/gi;
      const files = [];
      let fm;
      while ((fm = fileRe.exec(head))) files.push({ name: fm[1], index: fm.index });
      const clips = [];
      for (let i = 0; i < files.length; i++) {
        const startAt = files[i].index;
        const endAt = i + 1 < files.length ? files[i + 1].index : head.length;
        const seg = head.slice(startAt, endAt);
        const tm = /(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?)\s*[-~至到]\s*(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?)/.exec(seg);
        if (!tm) continue;
        const a = sec(tm[1]), b = sec(tm[2]);
        if (Number.isNaN(a) || Number.isNaN(b) || b <= a) continue;
        clips.push({ file: files[i].name, start: a, duration: Math.round((b - a) * 100) / 100 });
      }
      if (clips.length) {
        const om = /(?:输出|保存为|导出)[：:\s]*([^\s，,；;】]+\.mp4)/i.exec(body);
        const plan = { clips, audio: /静音|mute/i.test(body) && !/保留|原声/.test(body) ? 'mute' : 'keep' };
        if (om) plan.output = om[1];
        plan.orientation = /竖版|vertical|9:16|1080×1920|720×1280/i.test(body) ? 'vertical' : 'horizontal';
        const clean = raw.replace(nat[0], '').replace(/\n{3,}/g, '\n\n').trim();
        return { plan, clean: clean || '（正在剪辑…）' };
      }
    }
    // 格式 B：多行【剪:文件 开始 时长】+【合成:...】
    const cuts = [...raw.matchAll(/【剪[:：]\s*([^】]+)】/g)];
    if (!cuts.length) return null;
    const clips = [];
    for (const c of cuts) {
      const tokens = String(c[1] || '').trim().split(/\s+/);
      if (tokens.length < 3) return { error: '【剪】格式应为：文件名 开始秒 时长秒', clean: raw.replace(/【剪[:：][^】]*】/g, '').replace(/【合成[:：][^】]*】/g, '').trim() };
      const dur = sec(tokens[tokens.length - 1]);
      const start = sec(tokens[tokens.length - 2]);
      const file = tokens.slice(0, -2).join(' ');
      if (!file || !(dur > 0) || Number.isNaN(start)) return { error: '【剪】参数无效：' + c[1], clean: raw.replace(/【剪[:：][^】]*】/g, '').trim() };
      clips.push({ file, start, duration: dur });
    }
    const subMarkers = [...raw.matchAll(/【字幕[:：]\s*([^】]+)】/g)];
    const subtitles = [];
    for (const sm of subMarkers) {
      const t = String(sm[1] || '').trim();
      const mm = /^(\d+(?:\.\d+)?|\d+:\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?|\d+:\d+(?:\.\d+)?)\s+([\s\S]+)$/.exec(t);
      if (!mm) continue;
      const st = sec(mm[1]), en = sec(mm[2]);
      const text = mm[3].trim();
      if (!text || Number.isNaN(st) || Number.isNaN(en) || en <= st) continue;
      subtitles.push({ text, start: st, end: en });
    }
    const mix = [...raw.matchAll(/【合成[:：]\s*([^】]+)】/g)];
    const opts = {};
    for (const m2 of mix) {
      String(m2[1] || '').split(/[;；]/).forEach((kv) => {
        const i = kv.indexOf('=');
        if (i < 0) return;
        const k = kv.slice(0, i).trim();
        const v = kv.slice(i + 1).trim();
        if (k) opts[k] = v;
      });
    }
    const clean = raw.replace(/【剪[:：][^】]*】/g, '').replace(/【合成[:：][^】]*】/g, '').replace(/【字幕[:：][^】]*】/g, '').replace(/\n{3,}/g, '\n\n').trim();
    return { plan: Object.assign({ clips, subtitles }, opts), clean: clean || '（正在剪辑…）' };
  }
  async function materials() { try { return await window.api.mediaMaterials(); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  async function edit(ai, plan) { if (!availableFor(ai)) return { ok: false, error: '没有媒体权限' }; try { return await window.api.mediaEdit({ aiId: ai.id, plan }); } catch (e) { return { ok: false, error: '剪辑调用失败：' + String((e && e.message) || e) }; } }
  async function editCancel(ai) { try { return await window.api.mediaEditCancel({ aiId: (ai && ai.id) || '' }); } catch (_) { return { ok: false }; } }
  return { MEDIA_AI_IDS, SIZE, availableFor, promptFor, parse, parseEdit, strip, generate, materials, edit, editCancel };
});
