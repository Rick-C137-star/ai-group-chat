(function(){
  const A = window.AIGC;
const BUTLER_MODELS = {
  deepseek: ['deepseek-v4-pro', 'deepseek-chat', 'deepseek-flash'],
  xai: ['grok-4.7', 'grok-4.7-latest']
};
const L = (zh, en) => (window.AIGC_LANG === 'en' ? en : zh);
let butlerUiBound = false;
function fillButlerModelOptions(provider, selected) {
  const sel = $('#cfgButlerModel');
  if (!sel) return;
  const list = (BUTLER_MODELS[provider] || []).slice();
  const cur = selected || '';
  if (cur && !list.includes(cur)) list.unshift(cur);
  sel.innerHTML = '';
  const ph = document.createElement('option');
  ph.value = '';
  ph.textContent = L('请选择模型', 'Select a model');
  sel.appendChild(ph);
  list.forEach((m) => { const o = document.createElement('option'); o.value = m; o.textContent = m; sel.appendChild(o); });
  sel.value = cur;
}
function butlerKeyAvailable(provider, cfg) {
  const row = cfg && cfg.aiModels && cfg.aiModels.butler;
  if (row && row.provider === provider && (row.hasOwnKey || row.hasKey)) return true;
  if (provider === 'deepseek') return !!(cfg && cfg.hasKey);
  if (provider === 'xai') return !!(cfg && cfg.hasXaiKey);
  if (provider === 'ark') return !!(cfg && cfg.hasArkKey);
  return false;
}
function updateButlerModelStatus(cfg, customMsg) {
  const el = $('#cfgButlerStatus');
  if (!el) return;
  if (customMsg) { el.textContent = customMsg; el.style.color = ''; return; }
  const p = ($('#cfgButlerProvider') && $('#cfgButlerProvider').value) || '';
  const m = ($('#cfgButlerModel') && $('#cfgButlerModel').value) || '';
  const row = cfg && cfg.aiModels && cfg.aiModels.butler;
  if (!p || !m) {
    el.textContent = L('⚠ 请选择服务商和模型并保存；未配置时群聊会暂停并提示。', '⚠ Select a provider and model, then Save; group chat pauses with a prompt until configured.');
    el.style.color = '#ffb37a';
    return;
  }
  if (!butlerKeyAvailable(p, cfg)) {
    const label = p === 'xai' ? 'Grok（xAI）' : p === 'deepseek' ? 'DeepSeek' : p;
    el.textContent = L('⚠ 缺少 ' + label + ' 的 API Key：请在对应密钥卡片填写并保存；否则群聊无法主持。', '⚠ Missing ' + label + ' API key: enter it in the matching key card and Save; otherwise group chat cannot be hosted.');
    el.style.color = '#ffb37a';
    return;
  }
  if (row && row.provider === p && row.model === m) {
    el.textContent = L('✓ 当前：' + p + ' / ' + m + '（Key 已配置）', '✓ Current: ' + p + ' / ' + m + ' (key configured)');
    el.style.color = '#7bd88f';
  } else {
    el.textContent = L('已选择 ' + p + ' / ' + m + '；点底部「保存」后生效。', 'Selected ' + p + ' / ' + m + '; click Save at the bottom to apply.');
    el.style.color = '';
  }
}
async function testButlerModel() {
  const p = ($('#cfgButlerProvider') && $('#cfgButlerProvider').value) || '';
  const m = ($('#cfgButlerModel') && $('#cfgButlerModel').value) || '';
  const st = $('#cfgButlerStatus'), btn = $('#btnTestButlerModel');
  if (!p || !m) { updateButlerModelStatus(state.config, L('请先选择服务商和模型', 'Select a provider and model first')); return; }
  const label = p === 'xai' ? 'Grok（xAI）' : p === 'deepseek' ? 'DeepSeek' : p;
  if (st) { st.textContent = L('正在测试 ' + label + ' / ' + m + '…', 'Testing ' + label + ' / ' + m + '…'); st.style.color = ''; }
  if (btn) btn.disabled = true;
  try {
    const input = { aiId: 'butler', provider: p, model: m, baseURL: p === 'deepseek' ? ((state.config && state.config.baseURL) || 'https://api.deepseek.com') : '' };
    const r = await window.api.testAiModel(input);
    if (st) {
      st.textContent = r && r.ok
        ? L('✓ 连接成功：' + label + ' / ' + m, '✓ Connection OK: ' + label + ' / ' + m)
        : L('✗ 测试失败：' + ((r && r.error) || '未知错误') + '（检查 Key / 模型名 / 额度）', '✗ Test failed: ' + ((r && r.error) || 'unknown') + ' (check key / model / quota)');
      st.style.color = r && r.ok ? '#7bd88f' : '#ff8a8f';
    }
  } catch (e) {
    if (st) { st.textContent = L('✗ 测试失败：' + (e && e.message || e), '✗ Test failed: ' + (e && e.message || e)); st.style.color = '#ff8a8f'; }
  } finally {
    if (btn) btn.disabled = false;
  }
}
function bindButlerModelUi() {
  if (butlerUiBound) return;
  butlerUiBound = true;
  const p = $('#cfgButlerProvider');
  if (p) p.addEventListener('change', () => { fillButlerModelOptions(p.value, ''); updateButlerModelStatus(state.config); });
  const m = $('#cfgButlerModel');
  if (m) m.addEventListener('change', () => updateButlerModelStatus(state.config));
  const btn = $('#btnTestButlerModel');
  if (btn) btn.addEventListener('click', testButlerModel);
}
function selfEditSettings(){const d=state.data;if(!d.aiSelfEdit||typeof d.aiSelfEdit!=='object')d.aiSelfEdit={enabled:true,imageGen:true};return d.aiSelfEdit;}

function loadEvidenceSettings(cfg){const se=selfEditSettings();if($('#cfgAiSelfEdit'))$('#cfgAiSelfEdit').checked=se.enabled!==false;if($('#cfgAiAvatarGen'))$('#cfgAiAvatarGen').checked=se.imageGen!==false;$('#cfgNetworkEnabled').checked=cfg.networkEnabled!==false;$('#cfgSearchProvider').value=cfg.searchProvider||'auto';$('#cfgSearchKey').value='';$('#cfgVisionEnabled').checked=!!cfg.visionEnabled;$('#cfgVisionKey').value='';$('#cfgVisionBase').value=cfg.visionBaseURL||'https://ark.cn-beijing.volces.com/api/v3';$('#cfgVisionModel').value=cfg.visionModel||'doubao-seed-evolving';}

function evidenceSettings(){return{networkEnabled:$('#cfgNetworkEnabled').checked,searchProvider:$('#cfgSearchProvider').value,searchApiKey:$('#cfgSearchKey').value.trim(),visionEnabled:$('#cfgVisionEnabled').checked,visionKey:$('#cfgVisionKey').value.trim(),visionBaseURL:$('#cfgVisionBase').value.trim(),visionModel:$('#cfgVisionModel').value.trim()};}

function showSettings(force) {
  setNav('settings');
  loadSettingsForm().then(() => {
    if (force && window.SettingsUI) { window.SettingsUI.show('keys'); window.SettingsUI.editKey('api'); }
  });
}

async function loadSettingsForm() {
  const cfg = await window.api.getConfig();
  state.config = cfg;
  loadEvidenceSettings(cfg);
  // 模块40：密钥永远不放进页面（输入框留空，只显示「已配置 / 未配置」）；填了新的才会保存
  $('#cfgApiKey').value = '';
  if ($('#cfgApiKeyClear')) $('#cfgApiKeyClear').checked = false;
  if ($('#cfgSearchKeyClear')) $('#cfgSearchKeyClear').checked = false;
  $('#cfgArkClear').checked=false;$('#cfgArkKey').value='';
  if ($('#cfgXaiClear')) $('#cfgXaiClear').checked=false; if ($('#cfgXaiKey')) $('#cfgXaiKey').value='';
  $('#cfgBaseURL').value = cfg.baseURL || 'https://api.deepseek.com';
  $('#cfgModel').value = cfg.model || 'deepseek-chat';
  bindButlerModelUi();
  const brow = (cfg.aiModels && cfg.aiModels.butler) || null;
  const bp = brow && brow.provider ? brow.provider : '';
  const bm = brow && brow.model ? brow.model : '';
  const bps = $('#cfgButlerProvider');
  if (bps) {
    if (bp && !Array.from(bps.options).some((o) => o.value === bp)) {
      const o = document.createElement('option'); o.value = bp; o.textContent = bp; bps.appendChild(o);
    }
    bps.value = bp;
    fillButlerModelOptions(bp, bm);
  }
  updateButlerModelStatus(cfg);
if ($('#cfgImageModel')) $('#cfgImageModel').value = (cfg.imageModel||'doubao-seedream-5-5-261028');
  $('#cfgPathHint').textContent = cfg.configPath
    ? `配置保存在：${cfg.configPath}`
    : '';
  if (!cfg.hasKey) {
    $('#cfgStatus').className = 'status st-status err';
    $('#cfgStatus').textContent = '尚未配置默认密钥。也可在成员个人主页里给某个角色单独填 API。';
  } else {
    $('#cfgStatus').className = 'status st-status ok';
    $('#cfgStatus').textContent = '';
  }
  if (window.SettingsUI) window.SettingsUI.afterLoad(cfg);
  if (window.RepairUI && RepairUI.bindSettings) RepairUI.bindSettings();
}

async function saveSettings() {
  const typedKey = $('#cfgApiKey').value.trim();
  const clearKey = !typedKey && !!($('#cfgApiKeyClear') && $('#cfgApiKeyClear').checked);
  const baseURL = $('#cfgBaseURL').value.trim() || 'https://api.deepseek.com';
  const model = $('#cfgModel').value.trim() || 'deepseek-chat';
  const butlerProvider = ($('#cfgButlerProvider') && $('#cfgButlerProvider').value) || '';
  const butlerModel = ($('#cfgButlerModel') && $('#cfgButlerModel').value) || '';
  if (!butlerProvider || !butlerModel) {
    updateButlerModelStatus(state.config, L('请先选择管家服务商和模型，再保存。', 'Select a Butler provider and model before saving.'));
    if (window.SettingsUI) window.SettingsUI.flash(L('请先选择管家服务商和模型', 'Select a Butler provider and model first'), false);
    return;
  }
  const ark = $('#cfgArkKey').value.trim();
  const ev = evidenceSettings();
  // 搜索密钥：没填新的、也没确认清除，就不动原来的
  if (!ev.searchApiKey && !($('#cfgSearchKeyClear') && $('#cfgSearchKeyClear').checked)) delete ev.searchApiKey;
const imageModel = ($('#cfgImageModel') && $('#cfgImageModel').value.trim()) || 'doubao-seedream-5-5-261028';
  const xai = ($('#cfgXaiKey') && $('#cfgXaiKey').value.trim()) || '';
  const payload = { baseURL, model, arkApiKey: ark, clearArkKey: !ark && $('#cfgArkClear').checked, xaiApiKey: xai, clearXaiKey: !xai && !!($('#cfgXaiClear') && $('#cfgXaiClear').checked), imageModel, ...ev };
  if (typedKey) payload.apiKey = typedKey; else if (clearKey) payload.apiKey = '';
  const was = state.config || {};
  const res = await window.api.setConfig(payload);
  if (!res || !res.ok) {
    $('#cfgStatus').className = 'status st-status err';
    $('#cfgStatus').textContent = '保存失败：' + ((res && res.error) || '未知原因');
    if (window.SettingsUI) window.SettingsUI.flash('保存失败，请再试一次', false);
    return;
  }
  let butlerErr = '';
  try {
    const curRow = (was.aiModels && was.aiModels.butler) || {};
    const rowBase = butlerProvider === (curRow.provider || '') ? (curRow.baseURL || '') : '';
    const bBase = butlerProvider === 'deepseek' ? baseURL : (butlerProvider === 'xai' ? '' : rowBase);
    const mr = await window.api.saveAiModel({ aiId: 'butler', provider: butlerProvider, model: butlerModel, baseURL: bBase });
    if (mr && mr.ok === false) butlerErr = mr.error || '管家模型保存失败';
  } catch (e) { butlerErr = String((e && e.message) || e); }
  // 后台与窗口：沿用原来定时任务里的同一个保存接口（会同时处理开机自启）
  let prefsErr = '';
  const tray = $('#cfgCloseToTray'), auto = $('#cfgAutoStart');
  if (tray && auto && window.api.taskPrefs && (tray.checked !== (was.closeToTray !== false) || auto.checked !== !!was.autoStart)) {
    const r = await window.api.taskPrefs({ closeToTray: tray.checked, autoStart: auto.checked });
    if (!r || !r.ok) prefsErr = (r && r.error) || '后台设置没保存成功';
  }
  await loadSettingsForm();
  const afterIssue = (window.ButlerKit && ButlerKit.butlerConfigIssue) ? ButlerKit.butlerConfigIssue(state.config) : '';
  let msg = prefsErr ? '接口设置已保存；' + prefsErr
    : (state.config.hasKey ? '已保存。点左侧「聊天」即可继续。' : '已保存，但默认密钥为空；请给角色填专属 API，或稍后再填默认密钥。');
  if (butlerErr) msg = '管家模型保存失败：' + butlerErr + '。其他设置已保存。';
  else if (afterIssue) msg = '已保存，但管家模型还未就绪：' + afterIssue;
  if (window.SettingsUI) window.SettingsUI.flash(msg, !prefsErr && !butlerErr && !afterIssue);
}
  A.features.settings = { selfEditSettings, loadEvidenceSettings, evidenceSettings, showSettings, loadSettingsForm, saveSettings };
})();
