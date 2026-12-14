/* 模块39：界面改版的小脚本。只调整外观和布局：给工具按钮配图标与提示、把不常用的工具收进「更多」、
   把「本轮谁说」收成小胶囊+弹层、顶栏成员头像、AI 气泡第一句加粗（原文第一句，不改字、不新增内容）。
   不新增功能，不改任何按钮原来的点击处理（按钮只是移动位置，监听器跟着走）。 */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const LEAD_END = /[。！？!?\n]/;
  const INLINE = /^(SPAN|A|B|STRONG|EM|I|CODE|MARK|SMALL|SUB|SUP)$/;

  /** 第一句：从气泡正文开头到第一个句号/问号/叹号/换行。遇到块级内容就不处理。只包一层 span，文字不变。 */
  function markLead(textEl) {
    if (!textEl || textEl.dataset.skLead) return;
    textEl.dataset.skLead = '1';
    let seen = 0;
    for (const node of Array.from(textEl.childNodes)) {
      if (node.nodeType === 3) {
        const t = node.nodeValue;
        const i = t.search(LEAD_END);
        if (i >= 0) {
          if (seen + i < 2) return; // 第一句太短（比如开头就换行），不处理
          if (seen + i > 160) return; // 第一句太长，不强调
          const range = document.createRange();
          range.setStart(textEl, 0);
          range.setEnd(node, t[i] === '\n' ? i : i + 1);
          const span = document.createElement('span');
          span.className = 'sk-lead';
          span.appendChild(range.extractContents());
          textEl.insertBefore(span, textEl.firstChild);
          return;
        }
        seen += t.length;
      } else if (node.nodeType === 1) {
        if (!INLINE.test(node.tagName)) return;
        const t = node.textContent || '';
        if (LEAD_END.test(t)) return;
        seen += t.length;
      }
      if (seen > 160) return;
    }
  }
  function decorateMessages() {
    const box = $('#messageList'); if (!box) return;
    box.querySelectorAll('.msg-row.ai .bubble:not(.streaming) > .bubble-text:not([data-sk-lead])').forEach(markLead);
  }

  /* —— 工具栏：图标、提示、「更多」菜单 —— */
  const TIPS = { btnEmoji: '表情', btnAttach: '发送文件', btnCapture: '截图', btnMic: '语音输入（本机转文字）', btnLibrary: '资料库', btnShelf: '书架' };
  const MENU_TEXT = { btnRecord: '录屏', btnRecordings: '录像档案 / 日报', btnHistory: '查找聊天记录' };
  function setupToolbar() {
    const icons = $('.composer-toolbar .tool-icons'); const composer = $('#composer');
    if (!icons || !composer || $('#btnToolMore')) return;
    const order = ['btnEmoji', 'btnAttach', 'btnCapture', 'btnMic', '|', 'btnLibrary', 'btnShelf'];
    order.forEach((id) => {
      if (id === '|') { const s = document.createElement('span'); s.className = 'sk-tool-sep'; icons.appendChild(s); return; }
      const b = document.getElementById(id); if (!b) return;
      if (TIPS[id]) { b.dataset.tip = TIPS[id]; if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', b.title || TIPS[id]); b.removeAttribute('title'); }
      icons.appendChild(b);
    });
    const more = document.createElement('button');
    more.type = 'button'; more.id = 'btnToolMore'; more.className = 'tool-icon'; more.dataset.tip = '更多'; more.setAttribute('aria-label', '更多工具'); more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
    icons.appendChild(more);
    const menu = document.createElement('div');
    menu.id = 'toolMoreMenu'; menu.className = 'sk-more-menu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
    const label = (t) => { const d = document.createElement('div'); d.className = 'sk-menu-label'; d.textContent = t; return d; };
    const sep = () => { const d = document.createElement('div'); d.className = 'sk-menu-sep'; return d; };
    menu.appendChild(label('团队'));
    ['btnHr', 'btnHeartbeat'].forEach((id) => { const b = document.getElementById(id); if (b) { b.setAttribute('role', 'menuitem'); menu.appendChild(b); } });
    menu.appendChild(sep()); menu.appendChild(label('记录'));
    ['btnRecord', 'btnRecordings', 'btnHistory'].forEach((id) => { const b = document.getElementById(id); if (!b) return; b.setAttribute('role', 'menuitem'); if (MENU_TEXT[id]) b.textContent = MENU_TEXT[id]; menu.appendChild(b); });
    composer.appendChild(menu);
    const place = () => { const c = composer.getBoundingClientRect(), m = more.getBoundingClientRect(); menu.style.left = Math.max(8, m.left - c.left) + 'px'; };
    const close = () => { menu.hidden = true; more.classList.remove('sk-on'); more.setAttribute('aria-expanded', 'false'); };
    more.addEventListener('click', (e) => { e.stopPropagation(); if (menu.hidden) { place(); menu.hidden = false; more.classList.add('sk-on'); more.setAttribute('aria-expanded', 'true'); } else close(); });
    menu.addEventListener('click', (e) => { if (e.target.closest('.tool-icon')) setTimeout(close, 0); });
    document.addEventListener('click', (e) => { if (!menu.hidden && !e.composedPath().includes(menu) && !e.composedPath().includes(more)) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    // 话筒录音时，按钮文字会被换成「■」：图标跟着变成停止
    const mic = $('#btnMic');
    if (mic) { const sync = () => mic.classList.toggle('sk-rec', (mic.textContent || '').trim() === '■'); new MutationObserver(sync).observe(mic, { childList: true, characterData: true, subtree: true }); sync(); }
  }

  /* —— 「本轮谁说」：小胶囊 + 弹层；顶栏成员头像 —— */
  function setupSpeaker() {
    const bar = $('#speakerBar'), box = $('#speakerAvatars');
    if (!bar || !box || $('#speakerChip')) return;
    const chip = document.createElement('button');
    chip.type = 'button'; chip.id = 'speakerChip'; chip.className = 'sk-speaker-chip'; chip.setAttribute('aria-haspopup', 'dialog'); chip.title = '本轮谁说：点开勾选';
    bar.insertBefore(chip, bar.firstChild);
    const head = $('.chat-header-actions');
    const stack = document.createElement('button');
    stack.type = 'button'; stack.id = 'skHeadStack'; stack.className = 'sk-head-stack'; stack.title = '群成员（打开聊天信息）'; stack.hidden = true;
    if (head) head.insertBefore(stack, head.firstChild);
    stack.addEventListener('click', () => { const m = $('#btnMore'); if (m && !m.hidden) m.click(); });
    const faceHtml = (els) => els.map((f) => { const c = f.cloneNode(true); c.removeAttribute('data-open-ai'); return c.outerHTML; }).join('');
    const sync = () => {
      const avs = Array.from(box.querySelectorAll('.speaker-avatar'));
      const picked = avs.filter((a) => a.classList.contains('on'));
      const allOn = !!$('#speakerAll.on', box);
      const names = (list) => list.map((a) => ($('.speaker-avatar-name', a) || {}).textContent || '').filter(Boolean);
      const faces = (picked.length ? picked : avs).slice(0, 4).map((a) => $('.speaker-avatar-face', a)).filter(Boolean);
      let lbl = '本轮谁说', val = allOn ? '全员' : '按需接话';
      if (picked.length) { lbl = '只叫'; const n = names(picked); val = n.slice(0, 2).join('、') + (n.length > 2 ? ' 等 ' + n.length + ' 位' : ''); }
      chip.innerHTML = '<span class="sk-faces">' + faceHtml(faces) + '</span><span class="sk-lbl"></span><b></b>';
      chip.querySelector('.sk-lbl').textContent = lbl; chip.querySelector('b').textContent = val;
      const all = avs.map((a) => $('.speaker-avatar-face', a)).filter(Boolean);
      if (all.length && head) { stack.hidden = false; stack.innerHTML = faceHtml(all.slice(0, 5)) + (all.length > 5 ? '<span class="sk-more">+' + (all.length - 5) + '</span>' : ''); }
      else stack.hidden = true;
    };
    new MutationObserver(sync).observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    new MutationObserver(() => { if (bar.hidden) { bar.classList.remove('sk-open'); stack.hidden = true; } else sync(); }).observe(bar, { attributes: true, attributeFilter: ['hidden'] });
    sync();
    const close = () => bar.classList.remove('sk-open');
    chip.addEventListener('click', (e) => { e.stopPropagation(); bar.classList.toggle('sk-open'); });
    document.addEventListener('click', (e) => { if (bar.classList.contains('sk-open') && !e.composedPath().includes(bar)) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }

  function init() {
    try { setupToolbar(); } catch (e) { console.warn('ui-skin toolbar', e); }
    try { setupSpeaker(); } catch (e) { console.warn('ui-skin speaker', e); }
    const box = $('#messageList');
    if (box) {
      let queued = false;
      new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; try { decorateMessages(); } catch (_) {} }); }).observe(box, { childList: true, subtree: true });
      decorateMessages();
    }
  }
  window.UiSkin = { init, markLead, decorateMessages };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
