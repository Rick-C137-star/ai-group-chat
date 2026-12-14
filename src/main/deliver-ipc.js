/* CAS-5: 协议不变；writeFile 现为异步真实办公生成，错误由返回值传递。open/saveAs 仍只针对受控 id。 */
const path = require('node:path');
const Deliver = require('./deliver');

function install({ app, ipcMain, dialog, shell, BrowserWindow }) {
  const rootOf = () => path.join(app.getPath('userData'), 'generated');

  ipcMain.handle('deliver:write', async (_e, input) => {
    try {
      return await Deliver.writeFile({
        root: rootOf(),
        filename: input && input.filename,
        content: input && input.content,
        aiId: input && input.aiId,
        conversationId: input && input.conversationId
      });
    } catch (_) {
      return { ok: false, written: false, error: '写入失败，未交付' };
    }
  });

  ipcMain.handle('deliver:open', async (_e, id) => {
    try {
      return await Deliver.openFile(rootOf(), id, (abs) => shell.openPath(abs));
    } catch (_) {
      return { ok: false, error: '打开失败' };
    }
  });

  ipcMain.handle('deliver:saveAs', async (e, id) => {
    try {
      const hit = Deliver.find(rootOf(), id);
      if (!hit) return { ok: false, error: '找不到这份受控附件' };
      const win = BrowserWindow && e && e.sender ? BrowserWindow.fromWebContents(e.sender) : undefined;
      const r = await dialog.showSaveDialog(win || undefined, {
        title: '另存为',
        defaultPath: hit.rec.name,
        filters: [{ name: '文件', extensions: [String(hit.rec.ext || '').replace(/^\./, '') || 'txt'] }]
      });
      if (!r || r.canceled || !r.filePath) return { ok: false, canceled: true };
      return await Deliver.saveAs(rootOf(), id, r.filePath);
    } catch (_) {
      return { ok: false, error: '另存失败' };
    }
  });

  return { rootOf };
}

module.exports = { install };
