(function(){
  const isMac = /Mac/i.test(navigator.platform || '');
  document.documentElement.classList.toggle('is-mac', isMac);
  const bar = document.getElementById('winTitlebar');
  if (bar) {
    bar.addEventListener('dblclick', function(e){ if (e.target.closest('.tb-controls')) return; try { window.api.winControl.toggleMax(); } catch (_) {} });
  }
  document.querySelectorAll('[data-win]').forEach(function(btn){
    btn.addEventListener('click', function(){
      const act = btn.getAttribute('data-win');
      try {
        if (act === 'minimize') window.api.winControl.minimize();
        else if (act === 'max') window.api.winControl.toggleMax();
        else if (act === 'close') window.api.winControl.close();
      } catch (e) { console.error(e); }
    });
  });
  const moreBtn = document.getElementById('btnComposerMore');
  if (moreBtn) moreBtn.addEventListener('click', function(){
    const c = document.getElementById('composer'); if (c) c.classList.toggle('more-open');
  });
  const heroBtn = document.getElementById('heroContinue');
  if (heroBtn) heroBtn.addEventListener('click', function(
){
    const act = document.querySelector('.session-item.active') || document.querySelector('.session-item');
    if (act) act.click();
  });
  const heroClose = document.getElementById('heroClose');
  if (heroClose) heroClose.addEventListener('click', function(e){
    e.stopPropagation();
    try { localStorage.setItem('aigc.hero.dismissed', '1'); } catch (_) {}
    const hero = document.getElementById('sessionHero');
    if (hero) hero.hidden = true;
  });
  const openWin = document.getElementById('btnOpenWindow');
  if (openWin) openWin.addEventListener('click', function(){
    if (window.AIGC && AIGC.readOnly) return;
    const id = window.AIGC && AIGC.state && AIGC.state.data ? AIGC.state.data.activeGroupId : '';
    if (id) window.api.winOpenSession(id).catch(function(){ });
  });
  const langSel = document.getElementById('uiLangSelect');
  if (langSel) {
    try { langSel.value = localStorage.getItem('aigc.lang') || 'en'; } catch (_) {}
    langSel.addEventListener('change', function(){
      try { localStorage.setItem('aigc.lang', langSel.value); } catch (_) {}
      location.reload();
    });
  }
})();
