(function(){
  const A = window.AIGC;
function saveSelfIntro() {
  const aiId = memoryBookState.aiId;
  if (!aiId) return;
  getProfile(aiId).selfIntro = String(($('#mbIntro') && $('#mbIntro').value) || '').trim().slice(0, 300);
  persist();
  const st = $('#mbIntroStatus');
  if (st) st.textContent = '已保存';
}
  A.features.rest2 = { saveSelfIntro };
  Object.assign(window, { saveSelfIntro });
})();
