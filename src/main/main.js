const { app, BrowserWindow, ipcMain, shell, protocol, dialog, nativeImage, desktopCapturer, session, Tray, Menu, safeStorage, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const Models=require('./models');
const Vision=require('./vision');
const VisionChat=require('./vision-chat');

const SECRET_FIELDS = ['apiKey','arkApiKey','xaiApiKey','openaiApiKey','searchApiKey','visionKey'];
function decryptConfig(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const out = { ...raw };
  if (typeof out._encSecrets === 'string' && out._encSecrets) {
    try {
      const json = safeStorage.decryptString(Buffer.from(out._encSecrets, 'base64'));
      Object.assign(out, JSON.parse(json));
    } catch (e) { console.error('密钥解密失败（可能换机器/用户）:', e && e.message); }
    delete out._encSecrets;
  }
  return out;
}
function encryptConfigForDisk(cfg) {
  const next = { ...DEFAULT_CONFIG, ...cfg };
  const secrets = {};
  for (const k of SECRET_FIELDS) { if (next[k]) { secrets[k] = next[k]; delete next[k]; } }
  if (Object.keys(secrets).length && safeStorage.isEncryptionAvailable()) {
    try { next._encSecrets = safeStorage.encryptString(JSON.stringify(secrets)).toString('base64'); } catch (e) { console.error('密钥加密失败:', e && e.message); Object.assign(next, secrets); }
  } else if (Object.keys(secrets).length) {
    Object.assign(next, secrets);
  }
  return next;
}
function migrateLegacyUserData() {
  try {
    const newDir = app.getPath('userData');
    if (fs.existsSync(path.join(newDir, 'chats.json'))) return;
    const appData = app.getPath('appData');
    const candidates = [path.join(appData, 'ai-group-chat-desktop'), path.join(path.dirname(process.execPath), 'userData'), path.join(path.dirname(process.execPath), '..', 'userData')];
    for (const legacy of candidates) {
      try {
        if (legacy === newDir) continue;
        const oldChats = path.join(legacy, 'chats.json');
        if (!fs.existsSync(oldChats)) continue;
        fs.mkdirSync(newDir, { recursive: true });
        fs.copyFileSync(oldChats, path.join(newDir, 'chats.json'));
        const oldCfg = path.join(legacy, 'config.json');
        let keysNeedReentry = false;
        if (fs.existsSync(oldCfg)) {
          try {
            const c = JSON.parse(fs.readFileSync(oldCfg, 'utf8'));
            for (const k of ['apiKey','arkApiKey','xaiApiKey','openaiApiKey','searchApiKey','visionKey','_encSecrets']) { if (c[k]) { keysNeedReentry = true; delete c[k]; } }
            fs.writeFileSync(path.join(newDir, 'config.json'), JSON.stringify(c, null, 2), 'utf8');
          } catch (_) { fs.copyFileSync(oldCfg, path.join(newDir, 'config.json')); }
        }
        for (const d of ['资料库','录屏档案','generated','write-snapshots']) { const src = path.join(legacy, d); if (fs.existsSync(src)) fs.cpSync(src, path.join(newDir, d), { recursive: true }); }
        fs.writeFileSync(path.join(newDir, 'migrate.log'), JSON.stringify({ from: legacy, to: newDir, ts: Date.now(), keysNeedReentry }, null, 2), 'utf8');
        return;
      } catch (e) { console.error('迁移候选失败', legacy, e && e.message); }
    }
  } catch (e) { console.error('迁移用户数据失败', e && e.message); }
}
migrateLegacyUserData();

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');
const DATA_PATH = path.join(app.getPath('userData'), 'chats.json');

const DEFAULT_CONFIG = {
  apiKey: '',
  baseURL: 'https://api.deepseek.com',
  model: 'deepseek-chat',
  arkApiKey:'',openaiApiKey:'',xaiApiKey:'',xaiModel:'',aiModels:{},closeToTray:true,autoStart:false,
  networkEnabled:true,searchProvider:'auto',searchApiKey:'',visionEnabled:true,visionKey:'',visionBaseURL:Vision.ARK,visionModel:Vision.MODEL,
  imageModel:''
};

function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = decryptConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')));
      return Vision.migrate({ ...DEFAULT_CONFIG, ...raw });
    }
  } catch (e) {
    console.error('读取配置失败：本地配置格式异常');
  }
  try {
    const local = path.join(app.getAppPath(), 'config.json');
    if (fs.existsSync(local)) {
      const raw = JSON.parse(fs.readFileSync(local, 'utf8'));
      return Vision.migrate({ ...DEFAULT_CONFIG, ...raw });
    }
  } catch (_) {}
  const envKey = process.env.DEEPSEEK_API_KEY || '';
  return { ...DEFAULT_CONFIG, apiKey: envKey };
}

function writeConfig(cfg) {
  ensureDir(CONFIG_PATH);
  const next = { ...DEFAULT_CONFIG, ...cfg };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(encryptConfigForDisk(next), null, 2), 'utf8');
  return next;
}

function readChats() {
  try {
    if (fs.existsSync(DATA_PATH)) {
      return JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
    }
  } catch (e) {
    console.error('读取会话失败：本地会话格式异常');
  }
  return null;
}

function writeChats(data) {
  ensureDir(DATA_PATH);
  fs.writeFileSync(DATA_PATH+'.tmp',JSON.stringify(data,null,2),'utf8');
  fs.renameSync(DATA_PATH+'.tmp',DATA_PATH);
}

function resolveKey(cfg) {
  return (cfg.apiKey || process.env.DEEPSEEK_API_KEY || '').trim();
}

const __origIpcHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => __origIpcHandle(channel, (event, ...args) => {
  try {
    const raw = event && event.senderFrame ? event.senderFrame.url : '';
    const u = new URL(raw);
    const file = decodeURIComponent(u.pathname).replace(/^\//, '');
    const rendererRoot = path.resolve(__dirname, '..', 'renderer');
    const ok = u.protocol === 'file:' && path.resolve(file).startsWith(rendererRoot);
    if (!ok) { console.error('Rejected IPC from non-app page:', raw, channel); return { ok: false, error: 'Invalid caller' }; }
  } catch (_) { return { ok: false, error: 'Invalid caller' }; }
  return handler(event, ...args);
});
let mainWindow = null;
function attachContextMenu(w) {
  try {
    w.webContents.on('context-menu', (_event, params) => {
      try {
        const items = [];
        const flags = params.editFlags || {};
        if (params.isEditable) {
          items.push({ role: 'cut', enabled: !!flags.canCut });
          items.push({ role: 'copy', enabled: !!flags.canCopy });
          items.push({ role: 'paste', enabled: !!flags.canPaste });
          items.push({ type: 'separator' });
          items.push({ role: 'selectAll' });
        } else if (params.selectionText && String(params.selectionText).trim()) {
          items.push({ role: 'copy' });
          items.push({ role: 'selectAll' });
        }
        if (items.length) Menu.buildFromTemplate(items).popup({ window: w });
      } catch (_) {}
    });
  } catch (_) {}
}
if(!app.requestSingleInstanceLock())app.exit(0);
app.on('second-instance',()=>{if(!mainWindow||mainWindow.isDestroyed()){createWindow();return;}mainWindow.show();mainWindow.restore();mainWindow.focus();});

function createWindow() {
  mainWindow = new BrowserWindow({
    show:!process.argv.includes('--background'),
    width: 1100,
    height: 720,
    minWidth: 720,
    minHeight: 480,
    resizable: true,
    maximizable: true,
    frame: process.platform === 'darwin',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    roundedCorners: true,
    title: 'AI Group Chat',
    backgroundColor: '#111111',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      backgroundThrottling:false,
      nodeIntegration: false,
      sandbox: true
    }
  });

  try {
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
  } catch (_) {}
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  attachContextMenu(mainWindow);
  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  mainWindow.webContents.on('will-navigate',(e,url)=>{
    try {
      const parsed=new URL(url);
      const appRoot=path.resolve(__dirname,'..');
      const filePath=decodeURIComponent(parsed.pathname).replace(/^\//,'');
      if(parsed.protocol!=='file:' || !path.resolve(filePath).startsWith(appRoot)) e.preventDefault();
    } catch(_) { e.preventDefault(); }
  });
  // 模块23：自我修复的副本自测——启动后截一张图就退出（只在程序启动副本时设置这个环境变量）
  if(process.env.AIGC_SELFTEST_SHOT){mainWindow.webContents.once('did-finish-load',()=>setTimeout(async()=>{try{const img=await mainWindow.webContents.capturePage();fs.writeFileSync(process.env.AIGC_SELFTEST_SHOT,img.toPNG());}catch(_){}app.exit(0);},4000));}
}

ipcMain.handle('win:minimize', (event) => { try { BrowserWindow.fromWebContents(event.sender)?.minimize(); } catch (_) {} return { ok: true }; });
ipcMain.handle('win:toggleMax', (event) => { try { const w = BrowserWindow.fromWebContents(event.sender); if (w) { w.isMaximized() ? w.unmaximize() : w.maximize(); } } catch (_) {} return { ok: true }; });
ipcMain.handle('win:close', (event) => { try { BrowserWindow.fromWebContents(event.sender)?.close(); } catch (_) {} return { ok: true }; });
ipcMain.handle('clipboard:writeText', (_event, text) => { try { clipboard.writeText(String(text == null ? '' : text)); return { ok: true }; } catch (e) { return { ok: false, error: String(e.message || e) }; } });

app.whenReady().then(() => {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      const hasPlain = SECRET_FIELDS.some(k => raw[k] && String(raw[k]).length > 0);
      if (hasPlain && safeStorage.isEncryptionAvailable()) {
        const backup = CONFIG_PATH + '.plaintext-backup-' + Date.now();
        fs.copyFileSync(CONFIG_PATH, backup);
        writeConfig(readConfig());
        try { fs.unlinkSync(backup); console.log('明文密钥已加密，明文备份已删除'); } catch (_) { console.log('明文密钥已加密，备份保留:', backup); }
      }
    }
  } catch (e) { console.error('密钥加密迁移失败:', e && e.message); }
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('config:get', () => {
  const cfg = readConfig();
  return {
    ...cfg,
    apiKey: cfg.apiKey || '',
    openaiApiKey:'',hasOpenaiKey:!!(cfg.openaiApiKey),defaultProvider:cfg.defaultProvider||'',openaiModel:cfg.openaiModel||'',
    xaiApiKey:'',hasXaiKey:!!(cfg.xaiApiKey),xaiModel:cfg.xaiModel||'',
    arkApiKey:'',hasArkKey:!!cfg.arkApiKey,aiModels:Models.publicModels(cfg),
    hasKey: Boolean(resolveKey(cfg)),
    defaultRoute: Models.publicDefaultRoute(cfg),
    visionKey:'',hasVisionKey:(()=>{try{return Boolean(Vision.resolve(cfg).key)}catch(_){return false}})(),
    configPath: CONFIG_PATH
  };
});

ipcMain.handle('config:set', (_e, cfg) => {
  const old=readConfig();
  if('arkApiKey' in cfg&&!cfg.arkApiKey&&!cfg.clearArkKey)delete cfg.arkApiKey;
  if('visionKey' in cfg&&!cfg.visionKey&&!cfg.clearVisionKey)delete cfg.visionKey;
  if('openaiApiKey' in cfg&&!cfg.openaiApiKey&&!cfg.clearOpenaiKey)delete cfg.openaiApiKey;
  if('xaiApiKey' in cfg&&!cfg.xaiApiKey&&!cfg.clearXaiKey)delete cfg.xaiApiKey;
  const saved = writeConfig({...old,...cfg});
  return { ok: true, hasKey: Boolean(resolveKey(saved)) };
});

ipcMain.handle('chats:load',()=>{const data=readChats(),cfg=readConfig();const migrated=Models.migrate(data,cfg);const routes=Models.ensureSeededRoutes?Models.ensureSeededRoutes(cfg):{changed:false};if(migrated||routes.changed)writeConfig(cfg);if(migrated&&data)writeChats(data);return data;});
ipcMain.handle('chats:save', (_e, data) => {
  const cfg=readConfig();if(Models.migrate(data,cfg))writeConfig(cfg);
  writeChats(data);
  return { ok: true, revision: 0, taskMessagesAdded: [] };
});

let runChat=(payload)=>Models.chat(readConfig(),payload);
ipcMain.handle('deepseek:chat',(_e,payload)=>runChat(payload));
ipcMain.handle('chat:cancel',(_e,d)=>Models.cancelInFlight(d||{}));
ipcMain.handle('models:set',(_e,input)=>{try{const saved=writeConfig(Models.saveModel(readConfig(),input));return{ok:true,aiModels:Models.publicModels(saved)};}catch(_){return{ok:false,error:'保存失败，请检查模型设置中的接口地址。'};}});
ipcMain.handle('models:test',async(_e,input)=>{const cfg=readConfig();let merged;try{merged=Models.saveModel(cfg,input);}catch(_){return{ok:false,error:'接口地址格式不对，请检查 Base URL。'};}const result=await Models.chat(merged,{aiId:input.aiId,messages:[{role:'user',content:'仅回复：连接成功'}],temperature:0});return result.ok?{ok:true,message:'连接成功：'+result.provider+' / '+result.model}:{ok:false,error:result.error};});

// 旧流式调用也走统一路由，以完整一块返回；当前界面本来使用非流式。
ipcMain.handle('deepseek:chatStream',async(event,payload)=>{const r=await runChat(payload);if(r.ok){event.sender.send('deepseek:streamChunk',{requestId:payload.requestId,delta:r.content,full:r.content});event.sender.send('deepseek:streamEnd',{requestId:payload.requestId,full:r.content});}return r;});

ipcMain.handle('shell:openExternal', async (_e, url) => {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u)) return { ok: false, error: '只打开公开http(s)链接' };
  try { await shell.openExternal(u); return { ok: true }; } catch (_) { return { ok: false, error: '打开失败' }; }
});
const trayHub=new (require('./tray-hub').TrayHub)({app,Tray,Menu,nativeImage,getWindow:()=>mainWindow});
const library=require('./evidence-ipc').install({app,protocol,ipcMain,dialog,nativeImage,readConfig,readChats});
runChat=async(payload)=>{
  const p=payload||{};
  if(Models.wasCancelled(p))return{ok:false,aborted:true,cancelled:true,notSent:true,error:'已取消，没有发出请求'};
  const prepared=await VisionChat.prepare(p,{readConfig,readChats,library,Archive:require('../shared/archive'),resizer:VisionChat.nativeImageResizer(nativeImage)});
  const next=Object.assign({},prepared&&prepared.payload?prepared.payload:p);
  if(p.requestId)next.requestId=p.requestId;
  if(p.conversationId)next.conversationId=p.conversationId;
  if(p.turnToken)next.turnToken=p.turnToken;
  if(Models.wasCancelled(next))return{ok:false,aborted:true,cancelled:true,notSent:true,error:'已取消，没有发出请求'};
  const cfg=readConfig();
  return Models.chat(cfg,next);
};

const usage=require('./usage').install({app,ipcMain,Models});
require('./media-tools').install({ipcMain,readConfig,library,usage});
require('./editor-tools').install({ipcMain,library});
require('./butler-admin').install({app,ipcMain,getWindow:()=>mainWindow});
require('./deliver-ipc').install({app,ipcMain,dialog,shell,BrowserWindow});


const callAudit=require('./call-audit').install({app,ipcMain});
if(Models.setDiagHooks)Models.setDiagHooks({write:(row)=>callAudit.appendDiag(row)});
require('./transfer').install({app,ipcMain,dialog});
