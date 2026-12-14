#!/usr/bin/env node
/* T6 交互冒烟：fixture 启动 → 设置 6 页 → 通讯录 → 资料库 → 聊天；不调 AI、不写生产数据。 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(APP_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const TMP = path.join(APP_ROOT, '_dev_tmp', 'interact-userData');
const PORT = 9232;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function getJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let d = ''; res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
function killTree(child) { try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch (_) {} }

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  fs.mkdirSync(TMP, { recursive: true });
  fs.copyFileSync(path.join(APP_ROOT, 'tests', 'fixtures', 'mini-chats.json'), path.join(TMP, 'chats.json'));
  const cfg = path.join(APP_ROOT, 'userData', 'config.json');
  if (fs.existsSync(cfg)) fs.copyFileSync(cfg, path.join(TMP, 'config.json'));
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const child = spawn(ELECTRON, ['--remote-debugging-port=' + PORT, '--user-data-dir=' + TMP, APP_ROOT], { cwd: APP_ROOT, windowsHide: true, env });
  let failed = false;
  try {
    let page = null;
    for (let i = 0; i < 60; i++) { await sleep(500); try { const list = await getJson('/json/list'); page = list.find((t) => t.type === 'page'); if (page) break; } catch (_) {} }
    if (!page) throw new Error('CDP page not found');
    const WS = globalThis.WebSocket || require('ws');
    const ws = new WS(page.webSocketDebuggerUrl);
    let id = 0; const pending = new Map(); const exceptions = []; const errors = [];
    const send = (method, params) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
    if (typeof ws.on === 'function' && !('onopen' in ws)) await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
    else await new Promise((res) => (ws.onopen = res));
    const onMessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown') exceptions.push(JSON.stringify(m.params.exceptionDetails).slice(0, 200));
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(String((m.params.args || []).map((a) => a.value || a.description).join(' ')).slice(0, 200));
    };
    if (typeof ws.on === 'function') ws.on('message', (data) => onMessage({ data: String(data) })); else ws.onmessage = onMessage;
    await send('Runtime.enable');
    await sleep(1500);
    const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 200)); return r.result && r.result.result ? r.result.result.value : undefined; };
    const click = async (sel) => ev(`(function(){var b=document.querySelector(${JSON.stringify(sel)});if(b){b.click();return true}return false})()`);
    const checks = {};
    const sessions = await ev("document.querySelectorAll('.session-item').length");
    checks.sessions_ge_7 = sessions >= 7;
    // 设置 6 页
    await click('[data-panel="settings"]'); await sleep(500);
    checks.settings_open = await ev("(function(){var p=document.getElementById('settingsPane');return !!p && !p.hidden})()");
    const secs = ['keys', 'net', 'perm', 'chat', 'bg', 'data'];
    for (const s of secs) { await click(`[data-set-sec="${s}"]`); await sleep(250); }
    checks.settings_sections_ok = await ev("document.querySelectorAll('[data-set-sec]').length >= 6");
    // 通讯录
    await click('[data-panel="contacts"]'); await sleep(400);
    checks.contacts_open = await ev("(function(){var p=document.getElementById('contactsPane');return !!p && !p.hidden})()");
    checks.contacts_rendered = await ev("(function(){var l=document.getElementById('contactsList');return !!l && l.innerText.trim().length>0})()");
    // 资料库
    await click('[data-panel="settings"]'); await sleep(300);
    await click('[data-set-sec="data"]'); await sleep(250);
    await click('#btnOpenLibrary'); await sleep(500);
    checks.library_open = await ev("(function(){var d=document.getElementById('libraryDialog');return !!d && d.open})()");
    await ev("(function(){var d=document.getElementById('libraryDialog');if(d)d.close();return true})()");
    // 回聊天
    await click('[data-panel="chats"]'); await sleep(300);
    checks.back_to_chat = await ev("(function(){var p=document.getElementById('settingsPane');return !!p && p.hidden})()");
    checks.exceptions_0 = exceptions.length === 0;
    checks.console_errors_0 = errors.length === 0;
    console.log(JSON.stringify({ sessions, checks, exceptions, errors }, null, 1));
    failed = Object.values(checks).some((v) => !v);
    ws.close();
  } catch (e) {
    console.error('INTERACT ERROR:', String((e && e.message) || e));
    failed = true;
  } finally {
    killTree(child); await sleep(800); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
