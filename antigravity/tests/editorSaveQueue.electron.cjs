// Run with Electron from antigravity after building the renderer.
const assert = require('node:assert/strict');
const fs = require('node:fs').promises;
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { app, BrowserWindow, ipcMain, session } = require('electron');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function until(check, description, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(35);
  }
  throw new Error('UI timeout: ' + description);
}

(async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-save-queue-test.'));
  const project = path.join(scratch, 'project');
  await fs.mkdir(project);
  const target = path.join(project, '原稿.txt');
  const initial = '　保存競合を検証します。';
  const firstAutoSave = initial + '甲';
  const latest = firstAutoSave + '乙丙';
  const pausedManualSave = latest + '丁';
  const latestAutoSave = pausedManualSave + '戊';
  const writes = [];
  let releaseAutoSave;
  let releaseManualSave;
  const acknowledgeAutoSave = new Promise(resolve => { releaseAutoSave = resolve; });
  const acknowledgeManualSave = new Promise(resolve => { releaseManualSave = resolve; });
  await fs.writeFile(target, initial);
  await fs.writeFile(path.join(scratch, 'user_settings.json'),
    JSON.stringify({ projectPath: project, activeFile: target }));
  app.setPath('userData', scratch);
  app.on('window-all-closed', () => {});

  // Register the actual IPC handlers without opening the normal app window.
  const originalLoad = Module._load;
  Module._load = function (name, parent, isMain) {
    if (name === 'electron' && parent?.filename === path.resolve('electron/main.cjs')) {
      return {
        ...require('electron'),
        app: {
          name: 'NEXUS save queue test',
          isPackaged: true,
          getPath: key => app.getPath(key),
          whenReady: () => new Promise(() => {}),
          on: () => {},
        },
      };
    }
    return originalLoad.call(this, name, parent, isMain);
  };
  const originalHandle = ipcMain.handle;
  ipcMain.handle = function (channel, listener) {
    if (channel !== 'fs:writeFile') return originalHandle.call(this, channel, listener);
    return originalHandle.call(this, channel, async (event, filePath, content, options) => {
      if (filePath !== target) return listener(event, filePath, content, options);
      writes.push({ content, expected: options.expectedContent });
      const result = await listener(event, filePath, content, options);
      if (content === firstAutoSave) await acknowledgeAutoSave;
      if (content === pausedManualSave) await acknowledgeManualSave;
      return result;
    });
  };
  try {
    require(path.resolve('electron/main.cjs'));
  } finally {
    Module._load = originalLoad;
    ipcMain.handle = originalHandle;
  }
  await app.whenReady();
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*'] }, (_request, callback) => callback({ cancel: true }),
  );
  const win = new BrowserWindow({
    width: 1320,
    height: 820,
    show: false,
    webPreferences: {
      preload: path.resolve('electron/preload.cjs'),
      backgroundThrottling: false,
    },
  });
  const run = code => win.webContents.executeJavaScript(code);
  const save = () => run("document.querySelector('[title=\"上書き保存\"]').click()");
  const currentText = () => run("document.querySelector('.native-grid-editor')?.value");
  try {
    await win.loadFile(path.resolve(process.env.NEXUS_EDITOR_DIST || 'dist', 'index.html'));
    await until(async () => (await currentText()) === initial, 'manuscript loaded');
    await until(() => run(`(() => {
      if (document.querySelector('[title="上書き保存"]')) return true;
      document.querySelector('.sidebar-nav-item[title="ファイル"]')?.click();
      return false;
    })()`), 'save control');
    await run(`(() => {
      const input = document.querySelector('.native-grid-editor');
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    })()`);
    await win.webContents.insertText('甲');
    // The auto-save wrote "甲" to disk, but the renderer has not received its IPC reply.
    await until(async () => (await fs.readFile(target, 'utf8')) === firstAutoSave, 'auto-save wrote to disk');
    await win.webContents.insertText('乙');
    await save();
    await win.webContents.insertText('丙');
    await delay(350);
    const writesWhileWaiting = writes.length;
    releaseAutoSave();
    assert.equal(writesWhileWaiting, 1, 'manual save must wait for auto-save acknowledgement');

    await until(async () => (await fs.readFile(target, 'utf8')) === latest, 'manual save wrote the latest input');
    await until(() => run("document.querySelector('.footer-save-status')?.textContent.includes('保存済み')"), 'save finished');
    assert.deepEqual(writes, [
      { content: firstAutoSave, expected: initial },
      { content: latest, expected: firstAutoSave },
    ]);

    await win.webContents.insertText('丁');
    await save();
    await until(async () => (await fs.readFile(target, 'utf8')) === pausedManualSave, 'manual save wrote to disk');
    await win.webContents.insertText('戊');
    // Allow the normal five-second auto-save interval to expire during the manual IPC.
    await delay(5500);
    const writesDuringManualSave = writes.length;
    releaseManualSave();
    assert.equal(writesDuringManualSave, 3, 'auto-save must wait for manual save acknowledgement');
    await until(async () => (await fs.readFile(target, 'utf8')) === latestAutoSave, 'auto-save wrote the latest input');
    await until(() => run("document.querySelector('.footer-save-status')?.textContent.includes('保存済み')"), 'auto-save finished');
    assert.deepEqual(writes.slice(2), [
      { content: pausedManualSave, expected: latest },
      { content: latestAutoSave, expected: pausedManualSave },
    ]);

    await fs.writeFile(target, '別のアプリが更新した本文');
    await win.webContents.insertText('己');
    await save();
    await until(() => run("document.body.textContent.includes('Codexなどによる外部更新を検知しました')"), 'external change warning');
    assert.equal(await fs.readFile(target, 'utf8'), '別のアプリが更新した本文');
    assert.equal(await currentText(), latestAutoSave + '己');
    console.log('PASS auto/manual save ordering, latest draft, and external change protection');
  } finally {
    releaseAutoSave();
    releaseManualSave();
    win.destroy();
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
})().then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});
