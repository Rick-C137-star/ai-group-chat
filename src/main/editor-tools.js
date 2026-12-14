/* R9c v1.5.1：本地剪辑。9:16 模糊/黑底、照片、字幕、混合音轨、BGM、淡入淡出转场、两遍 loudnorm。
   只读素材目录、只写成品目录、调本机 ffmpeg；不联网、不审批、不自动重试。权限：只给 artist。 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const MEDIA_AI_IDS = ['artist'];
const MATERIALS = process.env.MEDIA_MATERIALS_DIR || 'C:\\Users\\高军\\Documents\\deepseek-harness\\default-workspace\\剪辑素材';
const OUT_DIR = path.join(MATERIALS, '剪辑成品');
const VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm', '.m4v']);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png']);
const DEFAULT_TIMEOUT = Number(process.env.MEDIA_EDIT_TIMEOUT_MS) || 600000;
const APP_ROOT = path.resolve(__dirname, '..', '..');
const FFMPEG = (() => {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'vendor', 'ffmpeg', 'ffmpeg.exe') : '',
    process.resourcesPath ? path.join(process.resourcesPath, 'vendor', 'ffmpeg', 'ffmpeg.exe') : '',
    path.join(APP_ROOT, 'vendor', 'ffmpeg', 'ffmpeg.exe'),
    path.join(APP_ROOT.replace(/app\.asar/i, 'app.asar.unpacked'), 'vendor', 'ffmpeg', 'ffmpeg.exe'),
  ].filter(Boolean);
  for (const c of candidates) { try { if (fs.existsSync(c)) return c; } catch (_) {} }
  return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
})();
const active = new Map(); // aiId -> { child, cancelled, timeout, stage }

function ensureOut() { fs.mkdirSync(OUT_DIR, { recursive: true }); }
function listFiles() {
  try {
    return fs.readdirSync(MATERIALS, { withFileTypes: true })
      .filter((d) => d.isFile() && (VIDEO_EXT.has(path.extname(d.name).toLowerCase()) || IMAGE_EXT.has(path.extname(d.name).toLowerCase())))
      .map((d) => d.name);
  } catch (_) { return []; }
}
function probe(file) {
  const ext = path.extname(file).toLowerCase();
  if (IMAGE_EXT.has(ext)) return Promise.resolve({ ok: true, kind: 'image', duration: 0, width: 0, height: 0, hasAudio: false });
  return new Promise((resolve) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-i', file], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (b) => { err += b.toString(); if (err.length > 20000) err = err.slice(-10000); });
    p.on('error', () => resolve({ ok: false, kind: 'video', error: 'ffmpeg 无法启动（可能未安装）' }));
    p.on('close', () => {
      const dm = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err);
      const vm = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(err);
      const duration = dm ? (Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3])) : 0;
      resolve({ ok: !!dm, kind: 'video', duration: Math.round(duration * 100) / 100, width: vm ? Number(vm[1]) : 0, height: vm ? Number(vm[2]) : 0, hasAudio: /Audio:\s/.test(err), error: dm ? '' : '无法读取视频信息' });
    });
  });
}
async function materials() {
  const files = [];
  for (const name of listFiles().sort()) {
    const full = path.join(MATERIALS, name);
    const st = fs.statSync(full);
    const info = await probe(full);
    files.push({ name, size: st.size, kind: info.kind, duration: info.duration || 0, width: info.width || 0, height: info.height || 0, hasAudio: !!info.hasAudio, ok: info.ok !== false });
  }
  return { ok: true, files, dir: MATERIALS, outDir: OUT_DIR };
}
function inside(base, p) { const rel = path.relative(base, p); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); }
function sanitizeName(s) { return String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120); }
function killTree(child) {
  try { if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); else child.kill('SIGKILL'); } catch (_) {}
}
function runFfmpeg(args, aiId, timeoutMs) {
  return new Promise((resolve) => {
    ensureOut();
    const job = active.get(aiId);
    if (job && job.cancelled) return resolve({ ok: false, cancelled: true, error: '已取消。' });
    const child = spawn(FFMPEG, args, { windowsHide: true });
    if (job) { job.child = child; }
    let err = '';
    child.stderr.on('data', (b) => { err += b.toString(); if (err.length > 60000) err = err.slice(-30000); });
    const timer = setTimeout(() => { if (job) job.timeout = true; killTree(child); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, error: 'ffmpeg 启动失败：' + String((e && e.message) || e).slice(0, 200) }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (job) job.child = null;
      const tail = err.replace(/\s+/g, ' ').slice(-400);
      if (job && job.timeout) resolve({ ok: false, timeout: true, error: '剪辑超时（' + Math.round(timeoutMs / 1000) + ' 秒），已终止。' });
      else if (job && job.cancelled) resolve({ ok: false, cancelled: true, error: '已取消。' });
      else if (code !== 0) resolve({ ok: false, error: '剪辑失败（ffmpeg ' + code + '）：' + tail });
      else resolve({ ok: true, stderr: err });
    });
  });
}
function escAssText(t) { return String(t == null ? '' : t).replace(/[\\{}]/g, '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120); }
function assTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60), cs = Math.round((s - Math.floor(s)) * 100);
  return h + ':' + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
}
function buildAss(subs, w, h, fontPx, marginV) {
  const head = '[Script Info]\nScriptType: v4.00+\nPlayResX: ' + w + '\nPlayResY: ' + h + '\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Microsoft YaHei,' + fontPx + ',&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,3,0,2,40,40,' + marginV + ',1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
  return head + subs.map((s) => 'Dialogue: 0,' + assTime(s.start) + ',' + assTime(s.end) + ',Default,,0,0,0,,' + escAssText(s.text)).join('\n') + '\n';
}

async function edit({ aiId, plan }) {
  const key = String(aiId || '');
  if (!MEDIA_AI_IDS.includes(key)) return { ok: false, error: '没有媒体权限' };
  if (active.has(key)) return { ok: false, error: '这个 AI 已有剪辑在进行' };
  const job = { child: null, cancelled: false, timeout: false, stage: 'probe' };
  active.set(key, job);
  const tempFiles = [];
  try {
    const p = plan || {};
    const vertical = String(p.orientation || '').toLowerCase() === 'vertical';
    const fill = String(p.fill || 'blur').toLowerCase() === 'black' ? 'black' : 'blur';
    const enhance = !!p.enhance;
    const bgm = String(p.bgm || '').toLowerCase();
    const normalize = p.normalize === true || p.normalize === 'true';
    const wantFade = String(p.transition || '').toLowerCase() === 'fade';
    const W = vertical ? 1080 : 1280, H = vertical ? 1920 : 720;
    const clips = Array.isArray(p.clips) ? p.clips.slice(0, 20) : [];
    if (!clips.length) return { ok: false, error: '剪辑计划里没有片段。' };
    const fileSet = new Set(listFiles());
    const inputs = [];
    for (const c of clips) {
      if (job.cancelled) return { ok: false, cancelled: true, error: '已取消。' };
      const base = path.basename(String((c && c.file) || ''));
      if (!base || !inside(MATERIALS, path.resolve(MATERIALS, base)) || !fileSet.has(base)) return { ok: false, error: '素材不在素材目录：' + base };
      const full = path.resolve(MATERIALS, base);
      const info = await probe(full);
      if (job.cancelled) return { ok: false, cancelled: true, error: '已取消。' };
      if (info.ok === false) return { ok: false, error: '读不了素材：' + base };
      const isImage = info.kind === 'image';
      let start = Number(c.start) || 0;
      let dur = Number(c.duration) || (isImage ? 3 : 0);
      if (!(dur > 0)) return { ok: false, error: '片段时长必须大于 0：' + base };
      if (!isImage && info.duration > 0) {
        start = Math.max(0, Math.min(start, info.duration - 0.1));
        dur = Math.max(0.5, Math.min(dur, info.duration - start));
      }
      inputs.push({ name: base, full, start, dur, isImage, hasAudio: !!info.hasAudio, rotate: Number(c.rotate) || 0 });
    }
    const sumD = inputs.reduce((n, x) => n + x.dur, 0);
    const fade = wantFade && inputs.length >= 2;
    const T = Math.max(0.2, Math.min(1.0, Number(p.transitionDuration) || 0.4));
    if (wantFade && inputs.length < 2) return { ok: false, error: '淡入淡出至少需要 2 段。' };
    if (fade) {
      for (const x of inputs) if (!(x.dur > T + 0.2)) return { ok: false, error: '片段「' + x.name + '」太短（≤' + (T + 0.2).toFixed(1) + 's），不能做淡入淡出。' };
    }
    const finalTotal = Math.round((fade ? sumD - (inputs.length - 1) * T : sumD) * 100) / 100;
    if (finalTotal > 600) return { ok: false, error: '成片总时长超过 10 分钟（上限）。' };
    if (job.cancelled) return { ok: false, cancelled: true, error: '已取消。' };

    // 成片时间轴（给 AI 写字幕）
    const segments = [];
    let acc = 0;
    inputs.forEach((x, i) => {
      const start = Math.round(acc * 100) / 100;
      segments.push({ i, file: x.name, start, end: Math.round((start + x.dur) * 100) / 100 });
      acc += x.dur - (fade && i < inputs.length - 1 ? T : 0);
    });
    const rawSubs = Array.isArray(p.subtitles) ? p.subtitles.slice(0, 20) : [];
    const subs = rawSubs.map((s) => ({ text: String((s && s.text) || '').slice(0, 120), start: Math.max(0, Number(s && s.start) || 0), end: Math.min(finalTotal, Number(s && s.end) || 0) })).filter((s) => s.text && s.end > s.start);
    const useAudio = String(p.audio || 'keep') !== 'mute';

    ensureOut();
    const baseName = sanitizeName(p.output) || ('成片_' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + (vertical ? '_竖版' : '') + '.mp4');
    let outName = baseName.toLowerCase().endsWith('.mp4') ? baseName : baseName + '.mp4';
    let finalPath = path.resolve(OUT_DIR, outName);
    if (!inside(OUT_DIR, finalPath)) return { ok: false, error: '输出文件名不合法。' };
    if (fs.existsSync(finalPath)) { outName = outName.replace(/\.mp4$/i, '') + '_' + Date.now().toString(36) + '.mp4'; finalPath = path.resolve(OUT_DIR, outName); }
    const tempPath = path.join(OUT_DIR, '.tmp_' + Date.now() + '.mp4');
    tempFiles.push(tempPath);
    let assPath = '';
    if (subs.length) { assPath = path.join(OUT_DIR, '.sub_' + Date.now() + '.ass'); tempFiles.push(assPath); fs.writeFileSync(assPath, buildAss(subs, W, H, vertical ? 54 : 34, vertical ? 260 : 40), 'utf8'); }

    // 所有输入（视频/照片 + 缺音轨 anullsrc + BGM），indices 固定
    const args = ['-nostdin', '-protocol_whitelist', 'file', '-hide_banner', '-y'];
    inputs.forEach((x) => { if (x.isImage) args.push('-loop', '1', '-t', String(x.dur), '-i', x.full); else args.push('-ss', String(x.start), '-t', String(x.dur), '-i', x.full); });
    const anullIdx = {};
    let nextIdx = inputs.length;
    inputs.forEach((x, i) => { if (!x.hasAudio) { anullIdx[i] = nextIdx++; args.push('-f', 'lavfi', '-t', String(x.dur), '-i', 'anullsrc=r=48000:cl=stereo'); } });
    let bgmTemp = '', bgmIdx = -1;
    if (bgm && bgm !== 'auto') {
      const bp = path.resolve(MATERIALS, bgm);
      if (!inside(MATERIALS, bp) || !fs.existsSync(bp) || !fs.statSync(bp).isFile()) return { ok: false, error: 'BGM 文件不在素材目录：' + bgm };
      bgmTemp = bp;
    } else if (bgm === 'auto') {
      bgmTemp = path.join(OUT_DIR, '.bgm_' + Date.now() + '.wav'); tempFiles.push(bgmTemp);
      const synth = ['-nostdin', '-hide_banner', '-y'];
      [196, 247, 294].forEach((f) => synth.push('-f', 'lavfi', '-t', String(finalTotal + 1), '-i', 'sine=frequency=' + f + ':duration=' + (finalTotal + 1)));
      synth.push('-filter_complex', '[0:a][1:a][2:a]amix=inputs=3:normalize=0,volume=0.06,lowpass=f=900,aecho=0.8:0.7:80:0.3,afade=t=in:st=0:d=1.5,afade=t=out:st=' + Math.max(0, finalTotal - 1.5) + ':d=1.5[a]', '-map', '[a]', '-ar', '48000', '-ac', '2', bgmTemp);
      const bg = await runFfmpeg(synth, key, Math.min(30000, DEFAULT_TIMEOUT));
      if (!bg.ok) { if (bg.cancelled) return bg; bgmTemp = ''; }
    }
    if (bgmTemp) { bgmIdx = nextIdx++; args.push('-stream_loop', '-1', '-i', bgmTemp); }

    // 视频滤镜
    const vf = [];
    inputs.forEach((x, i) => {
      let srcLab = i + ':v';
      if (x.rotate) { vf.push(`[${srcLab}]rotate=${x.rotate}*PI/180:ow=rotw(${x.rotate}*PI/180):oh=roth(${x.rotate}*PI/180):c=black,scale=iw*1.45:ih*1.45,crop=iw/1.45:ih/1.45[rot${i}]`); srcLab = 'rot' + i; }
      if (vertical) {
        if (fill === 'blur') {
          vf.push(`[${srcLab}]split=2[bg${i}][fg${i}]`);
          vf.push(`[bg${i}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=20,setsar=1,fps=30,format=yuv420p[bgv${i}]`);
          vf.push(`[fg${i}]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos` + (enhance ? ',unsharp=5:5:0.8:5:5:0,eq=contrast=1.05:saturation=1.05' : '') + `,setsar=1,fps=30,format=yuv420p[fgv${i}]`);
          vf.push(`[bgv${i}][fgv${i}]overlay=(W-w)/2:(H-h)/2:shortest=1,setsar=1,fps=30,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709[v${i}]`);
        } else {
          vf.push(`[${srcLab}]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos` + (enhance ? ',unsharp=5:5:0.8:5:5:0,eq=contrast=1.05:saturation=1.05' : '') + `,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709[v${i}]`);
        }
      } else {
        vf.push(`[${srcLab}]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos` + (enhance ? ',unsharp=5:5:0.8:5:5:0,eq=contrast=1.05:saturation=1.05' : '') + `,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709[v${i}]`);
      }
    });
    // 音频滤镜
    const af = [];
    inputs.forEach((x, i) => {
      const idx = x.hasAudio ? i : anullIdx[i];
      af.push(`[${idx}:a]aformat=sample_rates=48000:channel_layouts=stereo[a${i}]`);
    });
    // 视频/音频串联：xfade/acrossfade 或 concat
    let vOut, aOut;
    if (fade) {
      let off = 0;
      let prevV = 'v0', prevA = 'a0';
      for (let j = 1; j < inputs.length; j++) {
        off += inputs[j - 1].dur - T;
        const o = Math.round(off * 1000) / 1000;
        if (o < 0) return { ok: false, error: '转场 offset 非法（第 ' + j + ' 段）。' };
        vf.push(`[${prevV}][v${j}]xfade=transition=fade:duration=${T}:offset=${o}[xv${j}]`);
        af.push(`[${prevA}][a${j}]acrossfade=d=${T}:c1=tri:c2=tri[ax${j}]`);
        prevV = 'xv' + j; prevA = 'ax' + j;
      }
      vOut = prevV; aOut = prevA;
    } else {
      const labels = inputs.map((_, i) => `[v${i}][a${i}]`).join('');
      vf.push(`${labels}concat=n=${inputs.length}:v=1:a=1[outv][outa]`);
      vOut = 'outv'; aOut = 'outa';
    }
    if (subs.length && assPath) {
      const assEsc = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
      vf.push(`[${vOut}]ass='${assEsc}'[outv2]`);
      vOut = 'outv2';
    }
    // BGM 混音
    let audioFinal = aOut;
    if (bgmIdx >= 0) {
      const bgmVol = (bgm === 'auto') ? '' : ',atrim=0:' + finalTotal + ',volume=0.18,afade=t=in:st=0:d=1.5,afade=t=out:st=' + Math.max(0, finalTotal - 1.5) + ':d=1.5';
      af.push(`[${bgmIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo` + bgmVol + `[bgm]`);
      af.push(`[${aOut}][bgm]amix=inputs=2:duration=first:normalize=0[outa2]`);
      audioFinal = 'outa2';
    }
    // 两遍 loudnorm
    let normNote = normalize ? '' : 'off';
    if (normalize && useAudio) {
      // 分析遍：音频-only 图
      const aArgs = ['-nostdin', '-protocol_whitelist', 'file', '-hide_banner', '-y'];
      inputs.forEach((x) => { if (x.isImage) aArgs.push('-loop', '1', '-t', String(x.dur), '-i', x.full); else aArgs.push('-ss', String(x.start), '-t', String(x.dur), '-i', x.full); });
      inputs.forEach((x, i) => { if (!x.hasAudio) aArgs.push('-f', 'lavfi', '-t', String(x.dur), '-i', 'anullsrc=r=48000:cl=stereo'); });
      if (bgmTemp) aArgs.push('-stream_loop', '-1', '-i', bgmTemp);
      const aFilters = af.slice(0, af.length - (bgmIdx >= 0 ? 2 : 0)); // 不含 BGM 混音前的最终链？重新构建更稳
      // 重新构建音频链（保证不含视频标签）
      const aChain = [];
      inputs.forEach((x, i) => { const idx = x.hasAudio ? i : anullIdx[i]; aChain.push(`[${idx}:a]aformat=sample_rates=48000:channel_layouts=stereo[a${i}]`); });
      let aEx;
      if (fade) {
        let prevA = 'a0';
        for (let j = 1; j < inputs.length; j++) { aChain.push(`[${prevA}][a${j}]acrossfade=d=${T}:c1=tri:c2=tri[ax${j}]`); prevA = 'ax' + j; }
        aEx = prevA;
      } else {
        const labels = inputs.map((_, i) => `[a${i}]`).join('');
        aChain.push(`${labels}concat=n=${inputs.length}:v=0:a=1[ac]`);
        aEx = 'ac';
      }
      let aMixIn = aEx;
      if (bgmIdx >= 0) {
        const bgIdx = inputs.length + Object.keys(anullIdx).length;
        const bgmVol2 = (bgm === 'auto') ? '' : ',atrim=0:' + finalTotal + ',volume=0.18,afade=t=in:st=0:d=1.5,afade=t=out:st=' + Math.max(0, finalTotal - 1.5) + ':d=1.5';
        aChain.push(`[${bgIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo` + bgmVol2 + `[bgm]`);
        aChain.push(`[${aEx}][bgm]amix=inputs=2:duration=first:normalize=0[amix]`);
        aMixIn = 'amix';
      }
      aChain.push(`[${aMixIn}]loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json[aout]`);
      aArgs.push('-filter_complex', aChain.join(';'), '-map', '[aout]', '-f', 'null', '-');
      const ares = await runFfmpeg(aArgs, key, DEFAULT_TIMEOUT);
      if (!ares.ok) return ares;
      const m = String(ares.stderr || '').match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
      let meas = null;
      if (m) { try { meas = JSON.parse(m[0]); } catch (_) {} }
      if (!meas) return { ok: false, error: '音量分析失败：读不到 loudnorm JSON。' };
      const inI = parseFloat(meas.input_i);
      if (!isFinite(inI) || String(meas.input_i).includes('-inf')) { normNote = 'skipped(silent)'; }
      else {
        af.push(`[${audioFinal}]loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${meas.input_i}:measured_TP=${meas.input_tp}:measured_LRA=${meas.input_lra}:measured_thresh=${meas.input_thresh}:offset=${meas.target_offset}:linear=true[outa3]`);
        audioFinal = 'outa3';
        normNote = 'done';
      }
    }
    if (job.cancelled) return { ok: false, cancelled: true, error: '已取消。' };
    args.push('-filter_complex', vf.concat(af).join(';'), '-map', '[' + vOut + ']');
    if (useAudio) args.push('-map', '[' + audioFinal + ']', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2');
    else args.push('-an');
    args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p');
    if (vertical) args.push('-preset', 'medium', '-crf', '20');
    else args.push('-preset', 'veryfast', '-crf', '23');
    args.push('-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', tempPath);

    const r = await runFfmpeg(args, key, DEFAULT_TIMEOUT);
    if (!r.ok) return r;
    if (job.cancelled) return { ok: false, cancelled: true, error: '已取消。' };
    fs.renameSync(tempPath, finalPath);
    const info = await probe(finalPath);
    const actual = info.duration || 0;
    if (Math.abs(actual - finalTotal) > 0.25) return { ok: false, error: '成片时长异常（' + actual + 's，期望 ' + finalTotal + 's），已保留文件待查：' + finalPath };
    const entry = await libraryApi.adoptGeneratedFile(outName, finalPath, '美工本地剪辑的成片（' + inputs.length + ' 段，' + Math.round(finalTotal * 10) / 10 + ' 秒' + (subs.length ? '，' + subs.length + ' 条字幕' : '') + '）');
    return { ok: true, item: entry, output: finalPath, seconds: actual, expected: finalTotal, audio: useAudio, width: W, height: H, orientation: vertical ? 'vertical' : 'horizontal', subtitles: subs.length, fill, enhance, bgm, transition: fade ? 'fade' : 'none', transitionDuration: fade ? T : 0, normalize: normNote, segments };
  } catch (e) {
    return { ok: false, error: '剪辑异常：' + String((e && e.message) || e).slice(0, 200) };
  } finally {
    for (const f of tempFiles) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {} }
    active.delete(key);
  }
}

let libraryApi = null;
function install({ ipcMain, library }) {
  libraryApi = library;
  ipcMain.handle('media:materials', async () => { try { return await materials(); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } });
  ipcMain.handle('media:edit', async (_e, d) => { try { return await edit(d || {}); } catch (e) { return { ok: false, error: '剪辑异常：' + String((e && e.message) || e).slice(0, 200) }; } });
  ipcMain.handle('media:editCancel', (_e, d) => {
    const key = String((d && d.aiId) || '');
    const job = active.get(key);
    if (job) { job.cancelled = true; if (job.child) killTree(job.child); return { ok: true }; }
    return { ok: false, error: '没有正在进行的剪辑' };
  });
}
module.exports = { install, MEDIA_AI_IDS };
