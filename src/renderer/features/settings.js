(function(){
  const A = window.AIGC;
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
  // 后台与窗口：沿用原来定时任务里的同一个保存接口（会同时处理开机自启）
  let prefsErr = '';
  const tray = $('#cfgCloseToTray'), auto = $('#cfgAutoStart');
  if (tray && auto && window.api.taskPrefs && (tray.checked !== (was.closeToTray !== false) || auto.checked !== !!was.autoStart)) {
    const r = await window.api.taskPrefs({ closeToTray: tray.checked, autoStart: auto.checked });
    if (!r || !r.ok) prefsErr = (r && r.error) || '后台设置没保存成功';
  }
  await loadSettingsForm();
  const msg = prefsErr ? '接口设置已保存；' + prefsErr
    : (state.config.hasKey ? '已保存。点左侧「聊天」即可继续。' : '已保存，但默认密钥为空；请给角色填专属 API，或稍后再填默认密钥。');
  if (window.SettingsUI) window.SettingsUI.flash(msg, !prefsErr);
}
  A.features.settings = { selfEditSettings, loadEvidenceSettings, evidenceSettings, showSettings, loadSettingsForm, saveSettings };
})();
