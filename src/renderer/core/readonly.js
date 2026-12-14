(function(){
  const params = new URLSearchParams(location.search || '');
  const readonly = params.get('readonly') === '1';
  const sessionId = params.get('session') || '';
  window.AIGC = window.AIGC || { features: {} };
  AIGC.readOnly = readonly;
  AIGC.sessionId = sessionId;
  if (!readonly) return;
  document.documentElement.classList.add('readonly-mode');
  document.addEventListener('DOMContentLoaded', function(){
    const bar = document.getElementById('winTitlebar');
    if (bar && !document.getElementById('readonlyBadge')) {
      const b = document.createElement('div');
      b.id = 'readonlyBadge'; b.className = 'readonly-badge'; b.textContent = '只读窗口';
      bar.appendChild(b);
    }
    const apply = function(){
      const st = AIGC.state;
      if (!st || !st.data || !Array.isArray(st.data.groups)) return false;
      if (sessionId) {
        const g = st.data.groups.find(x => x.id === sessionId);
        if (g) st.data.activeGroupId = g.id;
      }
      if (window.render) { try { window.render(); } catch (_) {} }
      return true;
    };
    let tries = 0;
    const timer = setInterval(function(){ tries += 1; if (apply() || tries > 40) clearInterval(timer); }, 150);
    if (window.api && window.api.onChatsUpdated) {
      window.api.onChatsUpdated(async function(){
        try {
          const data = await window.api.loadChats();
          if (!data || !Array.isArray(data.groups)) return;
          AIGC.state.data = data;
          if (sessionId) { const g = data.groups.find(x => x.id === sessionId); if (g) data.activeGroupId = g.id; }
          if (window.render) { try { window.render(); } catch (_) {} }
        } catch (_) {}
      });
    }
  });
})();
