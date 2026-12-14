#!/usr/bin/env node
/* 产品化冒烟：用临时 userData 启动 Electron，检查启动异常、会话数、设置页旧卡、密钥配置可读。
   运行：<bundled node> tests/smoke/launch.js
   退出码 0=通过；1=失败。 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(APP_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const TMP = path.join(APP_ROOT, '_dev_tmp', 'smoke-userData');
const PORT = 9231;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function getJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let d = ''; res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
function killTree(child) {
  try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch (_) {}
}

(async () => {
  if (!fs.existsSync(ELECTRON)) { console.error('electron not found:', ELECTRON); process.exit(1); }
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  fs.mkdirSync(TMP, { recursive: true });
  const fixture = path.join(APP_ROOT, 'tests', 'fixtures', 'mini-chats.json');
  fs.copyFileSync(fixture, path.join(TMP, 'chats.json'));
  const cfgSrc = path.join(APP_ROOT, 'userData', 'config.json');
  if (fs.existsSync(cfgSrc)) fs.copyFileSync(cfgSrc, path.join(TMP, 'config.json'));
  const env = Object.assign({}, process.env); delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const child = spawn(ELECTRON, ['--remote-debugging-port=' + PORT, '--user-data-dir=' + TMP, APP_ROOT], { cwd: APP_ROOT, windowsHide: true, env });
  let childErr = ''; child.stderr.on('data', (b) => { childErr += b.toString(); if (childErr.length > 4000) childErr = childErr.slice(-2000); });
  child.on('close', (code) => { if (failed) console.error('electron exit', code, childErr.slice(-800)); });
  let failed = false;
  try {
    let page = null;
    for (let i = 0; i < 60; i++) {
      await sleep(500);
      try { const list = await getJson('/json/list'); page = list.find((t) => t.type === 'page'); if (page) break; } catch (_) {}
    }
    if (!page) throw new Error('CDP page not found');
    const WS = globalThis.WebSocket || require('ws');
    const ws = new WS(page.webSocketDebuggerUrl);
    let id = 0; const pending = new Map(); const exceptions = []; const errors = [];
    const send = (method, params) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
    if (typeof ws.on === 'function' && !('onopen' in ws)) { await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); }); } else { await new Promise((resolve) => (ws.onopen = resolve)); }
    const onMessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown') exceptions.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300));
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(String((m.params.args || []).map((a) => a.value || a.description).join(' ')).slice(0, 300));
    };
    if (typeof ws.on === 'function') ws.on('message', (data) => onMessage({ data: String(data) })); else ws.onmessage = onMessage;
    await send('Runtime.enable');
    await sleep(1500);
    const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result && r.result.result ? r.result.result.value : undefined; };
    const sessions = await ev("document.querySelectorAll('.session-item').length");
    const oldIds = ['cfgRepairEnabled', 'cfgRepairEngineer', 'repairBackupsBtn', 'cfgComputer', 'computerLogBtn', 'cfgOmarchyHost', 'tasksDialog', 'btnTasks', 'setPermDot'];
    const oldCount = await ev(`(${JSON.stringify(oldIds)}).reduce(function(n,id){return n+document.querySelectorAll('#'+id).length},0)`);
    const sendOk = await ev("(function(){var b=document.getElementById('btnSend');return !!b && typeof b.onclick==='function'})()");
    const cfg = await ev("(async function(){try{var c=await window.api.getConfig();return JSON.stringify({hasArk:!!c.hasArkKey,hasKey:!!c.hasKey})}catch(e){return 'ERR '+e.message}})()");
    const checks = {
      sessions_ge_7: sessions >= 7,
      old_settings_ids_0: oldCount === 0,
      send_button_bound: !!sendOk,
      config_readable: cfg && cfg.indexOf('hasArk') >= 0,
      exceptions_0: exceptions.length === 0,
      console_errors_0: errors.length === 0,
    };
    console.log(JSON.stringify({ sessions, oldCount, cfg, exceptions, errors, checks }, null, 1));
    failed = Object.values(checks).some((v) => !v);
    ws.close();
  } catch (e) {
    console.error('SMOKE ERROR:', String((e && e.message) || e));
    failed = true;
  } finally {
    killTree(child);
    await sleep(800);
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
