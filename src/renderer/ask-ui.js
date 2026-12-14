/* 应用内输入框：Electron 不支持浏览器自带的 prompt()（一调用就报错、按钮没反应），
   所有「请平填一句话」的地方都用这里。返回 Promise：点「确定」给填的内容，点「取消」/Esc 给 null。
   AskUI.text({ title, hint, value, placeholder, multiline })          → 字符串 | null
   AskUI.form({ title, hint, fields: [{ key, label, value, placeholder, multiline }] }) → { key: 值 } | null */
(function () {
  let pending = null;
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function ensureDialog() {
    let dlg = document.getElementById('askDialog');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'askDialog';
    dlg.className = 'memory-dialog ask-dialog';
    dlg.innerHTML = '<form method="dialog" class="mb-body ask-body"><div class="ask-title" id="askTitle"></div><div class="hint ask-hint" id="askHint"></div>' +
      '<div id="askFields" class="ask-fields"></div><div class="mb-row ask-actions"><span class="mb-spacer"></span>' +
      '<button type="button" class="ghost-btn" id="askCancel">取消</button><button type="submit" class="primary-btn" id="askOk">确定</button></div></form>';
    document.body.appendChild(dlg);
    dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); finish(true); });
    dlg.querySelector('#askCancel').addEventListener('click', () => finish(false));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    return dlg;
  }
  function finish(ok) {
    const dlg = document.getElementById('askDialog');
    if (!pending || !dlg) return;
    const p = pending; pending = null;
    let out = null;
    if (ok) { out = {}; p.fields.forEach((f, i) => { const el = dlg.querySelector('[data-ask-i="' + i + '"]'); out[f.key] = el ? el.value : ''; }); }
    try { dlg.close(); } catch (_) { dlg.removeAttribute('open'); }
    p.resolve(out);
  }
  function form(opts) {
    const o = opts || {};
    const fields = (o.fields || []).map((f, i) => Object.assign({ key: 'f' + i }, f));
    if (pending) finish(false); // 上一个没答完的当取消
    const dlg = ensureDialog();
    dlg.querySelector('#askTitle').textContent = o.title || '';
    const hint = dlg.querySelector('#askHint'); hint.textContent = o.hint || ''; hint.hidden = !o.hint;
    dlg.querySelector('#askFields').innerHTML = fields.map((f, i) =>
      '<label class="ask-field">' + (f.label ? '<span class="ask-label">' + esc(f.label) + '</span>' : '') +
      (f.multiline ? '<textarea class="ask-input" rows="' + (f.rows || 3) + '" data-ask-i="' + i + '" placeholder="' + esc(f.placeholder || '') + '">' + esc(f.value || '') + '</textarea>'
        : '<input type="text" class="ask-input" data-ask-i="' + i + '" value="' + esc(f.value || '') + '" placeholder="' + esc(f.placeholder || '') + '" />') + '</label>').join('');
    dlg.querySelector('#askOk').textContent = o.okText || '确定';
    return new Promise((resolve) => {
      pending = { resolve, fields };
      try { if (!dlg.open) dlg.showModal(); } catch (_) { dlg.setAttribute('open', ''); }
      const first = dlg.querySelector('.ask-input');
      if (first) { first.focus(); if (first.select) first.select(); }
    });
  }
  async function text(opts) {
    const o = typeof opts === 'string' ? { title: opts } : (opts || {});
    const r = await form({ title: o.title, hint: o.hint, okText: o.okText, fields: [{ key: 'v', value: o.value, placeholder: o.placeholder, multiline: o.multiline, rows: o.rows }] });
    return r ? r.v : null;
  }
  let noticePending = null;
  function ensureNotice() {
    let dlg = document.getElementById('askNoticeDialog');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'askNoticeDialog';
    dlg.className = 'memory-dialog ask-dialog ask-notice-dialog';
    dlg.setAttribute('role', 'alertdialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'askNoticeTitle');
    dlg.setAttribute('aria-describedby', 'askNoticeHint');
    dlg.innerHTML = '<div class="mb-body ask-body"><div class="ask-title" id="askNoticeTitle"></div>' +
      '<div class="hint ask-hint" id="askNoticeHint"></div>' +
      '<div class="mb-row ask-actions ask-notice-actions"><span class="mb-spacer"></span>' +
      '<button type="button" class="primary-btn" id="askNoticeOk">知道了</button></div></div>';
    document.body.appendChild(dlg);
    dlg.querySelector('#askNoticeOk').addEventListener('click', () => finishNotice());
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finishNotice(); });
    return dlg;
  }
  function finishNotice() {
    const dlg = document.getElementById('askNoticeDialog');
    const p = noticePending;
    noticePending = null;
    if (dlg) { try { dlg.close(); } catch (_) { dlg.removeAttribute('open'); } }
    if (p && p.resolve) p.resolve();
  }
  function notice(opts) {
    const o = opts || {};
    const dlg = ensureNotice();
    dlg.querySelector('#askNoticeTitle').textContent = o.title || '';
    const hint = dlg.querySelector('#askNoticeHint');
    hint.textContent = o.hint || '';
    hint.hidden = !o.hint;
    dlg.querySelector('#askNoticeOk').textContent = o.okText || '知道了';
    if (noticePending) { const prev = noticePending; noticePending = null; prev.resolve(); }
    return new Promise((resolve) => {
      noticePending = { resolve };
      try { if (!dlg.open) dlg.showModal(); } catch (_) { dlg.setAttribute('open', ''); }
      const btn = dlg.querySelector('#askNoticeOk');
      if (btn) btn.focus();
    });
  }

  window.AskUI = { text, form, notice, _finish: finish, isOpen: () => !!pending };
})();
