/* 模块40：设置页交互。
   - 六个分区的二级导航
   - 密钥只显示「已配置 / 未配置」，点「更换」才出现空输入框；页面里永远不放密钥内容
   - 「清除」先弹确认，确认后还要点底部「保存」才真正清除
   - 底部保存条：统计还没保存的修改，「撤销修改」恢复成已保存的值
   读写配置仍走 app.js 里原来的 loadSettingsForm / saveSettings（同一套配置项和接口）。 */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const MASK = 'sk-••••••••••••••••';
  const KEYS = {
    api: { input: 'cfgApiKey', clear: 'cfgApiKeyClear', empty: '未配置，点「填写」粘贴密钥',
      confirmTitle: '清除默认 API Key？',
      confirmBody: '预设角色、以及没单独填密钥的自定义角色会停下回复，直到你重新填写。确认后在底部点「保存」才真正清除。' },
    ark: { input: 'cfgArkKey', clear: 'cfgArkClear', empty: '未配置，填自己的火山方舟 API Key',
      confirmTitle: '清除全局豆包密钥？',
      confirmBody: '没填专属密钥、靠全局豆包的功能（画图、出片、AI 换头像、用豆包聊天的成员）会停下，直到你重新填写。确认后在底部点「保存」才真正清除。' },
    search: { input: 'cfgSearchKey', clear: 'cfgSearchKeyClear', empty: '可不填（用 Tavily / 博查时才需要）',
      confirmTitle: '清除搜索 API 密钥？',
      confirmBody: '用 Tavily / 博查搜索会失败；自动、搜狗、DuckDuckGo 不受影响。确认后在底部点「保存」才真正清除。' },
    vision: { input: 'cfgVisionKey', clear: null, empty: '可不填，自动复用执行官豆包' },
    xai: { input: 'cfgXaiKey', clear: 'cfgXaiClear', empty: '未配置，填自己的 xAI / Grok API Key',
      confirmTitle: '清除全局 Grok（xAI）密钥？',
      confirmBody: '用全局 xAI 密钥聊天的成员（或把管家切到 Grok 时）会停下，直到你重新填写。确认后在底部点「保存」才真正清除。' }
  };
  // 点「保存」才生效的项（其余开关沿用原来的立即生效）
  const TRACK = ['cfgBaseURL', 'cfgModel', 'cfgNetworkEnabled', 'cfgSearchProvider', 'cfgVisionEnabled', 'cfgVisionBase', 'cfgVisionModel', 'cfgCloseToTray', 'cfgAutoStart', 'cfgButlerProvider', 'cfgButlerModel'];
  let has = { api: false, ark: false, search: false, vision: false, xai: false };
  let base = null, confirmFor = null, flashMsg = '', flashOk = true;

  function val(id) { const el = document.getElementById(id); if (!el) return null; return el.type === 'checkbox' ? el.checked : el.value.trim(); }
  function snapshot() {
    const o = {};
    TRACK.forEach((id) => { o[id] = val(id); });
    Object.keys(KEYS).forEach((k) => {
      const c = KEYS[k];
      o['new:' + k] = !!val(c.input);
      if (c.clear) o['clear:' + k] = !!val(c.clear);
    });
    return o;
  }
  function dirtyCount() {
    if (!base) return 0;
    const now = snapshot();
    return Object.keys(now).filter((k) => now[k] !== base[k]).length;
  }
  function updateBar() {
    const n = dirtyCount();
    const bar = $('#setSaveBar'), txt = $('#setDirtyText');
    if (!bar || !txt) return;
    bar.classList.toggle('dirty', n > 0);
    if (n > 0) { txt.textContent = '有 ' + n + ' 项修改还没保存'; flashMsg = ''; }
    else txt.textContent = flashMsg || '没有未保存的修改';
    bar.classList.toggle('flash-err', !!flashMsg && !flashOk);
    const save = $('#btnSaveCfg'), rev = $('#btnRevertCfg');
    if (save) save.disabled = n === 0;
    if (rev) rev.disabled = n === 0;
  }
  function renderKey(k) {
    const box = $('.st-key[data-key="' + k + '"]');
    if (!box) return;
    const c = KEYS[k];
    const clearing = c.clear && val(c.clear);
    const editing = !$('.st-key-input', box).hidden;
    const text = $('[data-key-text]', box), pill = $('[data-key-pill]', box);
    const edit = $('[data-key-edit]', box), clr = $('[data-key-clear]', box);
    // 注意：这里只用固定的遮罩字符，绝不读取或显示真实密钥
    text.textContent = clearing ? '保存后清除' : (has[k] ? MASK : c.empty);
    text.classList.toggle('ph', clearing || !has[k]);
    pill.className = 'st-pill ' + (clearing ? 'warn' : has[k] ? 'ok' : 'off');
    pill.textContent = clearing ? '待清除' : has[k] ? '已配置' : '未配置';
    edit.textContent = has[k] ? '更换' : '填写';
    if (clr) clr.hidden = !has[k] || clearing || editing;
  }
  function renderKeys() { Object.keys(KEYS).forEach(renderKey); }
  function setEditing(k, on) {
    const box = $('.st-key[data-key="' + k + '"]');
    if (!box) return;
    const c = KEYS[k], input = document.getElementById(c.input);
    $('.st-key-view', box).hidden = on;
    $('.st-key-input', box).hidden = !on;
    if (on) { if (c.clear) document.getElementById(c.clear).checked = false; setTimeout(() => input && input.focus(), 0); }
    else if (input) input.value = '';
    renderKey(k); updateBar();
  }
  function closeConfirm() { const p = $('#setConfirm'); if (p) p.hidden = true; confirmFor = null; }
  function openConfirm(k, btn) {
    const p = $('#setConfirm'), main = $('.st-main');
    if (!p || !main) return;
    confirmFor = k;
    $('#setConfirmTitle').textContent = KEYS[k].confirmTitle;
    $('#setConfirmBody').textContent = KEYS[k].confirmBody;
    p.hidden = false;
    const mr = main.getBoundingClientRect(), br = btn.getBoundingClientRect();
    const left = Math.max(12, Math.min(br.right - mr.left - p.offsetWidth, mr.width - p.offsetWidth - 12));
    let top = br.bottom - mr.top + 8;
    if (top + p.offsetHeight > mr.height - 8) top = Math.max(8, br.top - mr.top - p.offsetHeight - 8);
    p.style.left = left + 'px'; p.style.top = top + 'px';
    const cancel = $('#setConfirmCancel'); if (cancel) cancel.focus();
  }
  function show(sec) {
    if (!$('.st-sec[data-set-sec="' + sec + '"]')) sec = 'keys';
    $$('.st-nav-list [data-set-sec]').forEach((b) => b.classList.toggle('on', b.dataset.setSec === sec));
    $$('.st-sec').forEach((s) => { s.hidden = s.dataset.setSec !== sec; });
    closeConfirm();
    const sc = $('#settingsScroll'); if (sc) sc.scrollTop = 0;
  }
  function permDot() { const d = $('#setPermDot'), c = $('#cfgComputer'); if (d && c) d.hidden = !c.checked; }
  function afterLoad(cfg) {
    cfg = cfg || {};
    has = { api: !!cfg.hasKey, ark: !!cfg.hasArkKey, search: !!String(cfg.searchApiKey || '').trim(), vision: !!cfg.hasVisionKey, xai: !!cfg.hasXaiKey };
    const tray = $('#cfgCloseToTray'), auto = $('#cfgAutoStart');
    if (tray) tray.checked = cfg.closeToTray !== false;
    if (auto) auto.checked = !!cfg.autoStart;
    Object.keys(KEYS).forEach((k) => {
      const box = $('.st-key[data-key="' + k + '"]'); if (!box) return;
      $('.st-key-view', box).hidden = false; $('.st-key-input', box).hidden = true;
      const i = document.getElementById(KEYS[k].input); if (i) i.value = '';
      if (KEYS[k].clear) { const c = document.getElementById(KEYS[k].clear); if (c) c.checked = false; }
    });
    closeConfirm();
    renderKeys();
    base = snapshot();
    updateBar();
    permDot(); setTimeout(permDot, 600);
  }
  function flash(msg, ok) { flashMsg = msg || ''; flashOk = ok !== false; updateBar(); }
  async function revert() {
    flashMsg = '';
    if (typeof window.loadSettingsForm === 'function') await window.loadSettingsForm();
    flash('已撤销，恢复成上次保存的设置', true);
  }

  function bind() {
    const pane = $('#settingsPane');
    if (!pane || pane.dataset.stBound) return;
    pane.dataset.stBound = '1';
    pane.addEventListener('click', (ev) => {
      const nav = ev.target.closest('.st-nav-list [data-set-sec]');
      if (nav) { show(nav.dataset.setSec); return; }
      const box = ev.target.closest('.st-key');
      if (box) {
        const k = box.dataset.key;
        if (ev.target.closest('[data-key-edit]')) { closeConfirm(); setEditing(k, true); return; }
        if (ev.target.closest('[data-key-cancel]')) { setEditing(k, false); return; }
        const clr = ev.target.closest('[data-key-clear]');
        if (clr) { openConfirm(k, clr); return; }
      }
      const p = $('#setConfirm');
      if (p && !p.hidden && !ev.target.closest('#setConfirm')) closeConfirm();
    });
    const ok = $('#setConfirmOk'), cancel = $('#setConfirmCancel');
    if (ok) ok.addEventListener('click', () => {
      const k = confirmFor; closeConfirm();
      if (!k || !KEYS[k].clear) return;
      document.getElementById(KEYS[k].clear).checked = true;
      flashMsg = ''; renderKey(k); updateBar();
    });
    if (cancel) cancel.addEventListener('click', closeConfirm);
    pane.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && confirmFor) { ev.stopPropagation(); closeConfirm(); } });
    pane.addEventListener('input', updateBar);
    pane.addEventListener('change', (ev) => { if (ev.target && ev.target.id === 'cfgComputer') setTimeout(permDot, 50); updateBar(); });
    const rev = $('#btnRevertCfg'); if (rev) rev.addEventListener('click', revert);
    // 定时任务窗口里的「到设置修改」
    const go = $('#taskOpenBgSettings');
    if (go) go.addEventListener('click', () => {
      const d = $('#tasksDialog'); if (d && d.open) d.close();
      const navBtn = $('.nav-btn[data-panel="settings"]');
      if (navBtn) navBtn.click();
      show('bg');
    });
    renderKeys(); updateBar();
  }

  window.SettingsUI = { afterLoad, show, flash, dirtyCount, editKey: (k) => setEditing(k, true) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
