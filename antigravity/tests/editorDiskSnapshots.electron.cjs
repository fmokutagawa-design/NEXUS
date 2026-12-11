// Run with Electron from antigravity after building the renderer.
const assert = require('node:assert/strict');
const fs = require('node:fs').promises;
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { app, BrowserWindow, session } = require('electron');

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
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-disk-snapshot-test.'));
  const project = path.join(scratch, 'project');
  await fs.mkdir(project);
  const line = '　「｜硝子《がらす》は見つかった」𠮷😀。\n';
  const body = line.repeat(Math.ceil(410000 / line.length)) + '末尾確認\n\n';
  const footer = '［METADATA］\ntags: [試験]\n［/METADATA］\n';
  const target = path.join(project, '長編.txt');
  await fs.writeFile(target, body + footer);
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
          name: 'NEXUS disk snapshot test',
          isPackaged: true,
          getPath: key => app.getPath(key),
          whenReady: () => new Promise(() => {}),
          on: () => {},
        },
      };
    }
    return originalLoad.call(this, name, parent, isMain);
  };
  try {
    require(path.resolve('electron/main.cjs'));
  } finally {
    Module._load = originalLoad;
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
  const run = code => win.webContents.executeJavaScript(code).catch(error => {
    throw new Error('Renderer step failed: ' + code, { cause: error });
  });
  const click = label => run(`[...document.querySelectorAll('button')].find(
    button => button.textContent.trim() === ${JSON.stringify(label)})?.click()`);
  const hasButton = label => run(`[...document.querySelectorAll('button')].some(
    button => button.textContent.trim() === ${JSON.stringify(label)} && !button.disabled)`);
  const list = () => run(`window.api.snapshots.list(${JSON.stringify(target)})`);
  const read = id => run(`window.api.snapshots.read(${JSON.stringify(target)}, ${JSON.stringify(id)})`);
  const tail = () => run("document.querySelector('.native-grid-editor')?.value.slice(-20)");
  const goToEnd = async () => {
    await click('文末');
    await run(`(() => {
      const editor = document.querySelector('.native-grid-editor');
      editor.focus();
      editor.setSelectionRange(editor.value.length, editor.value.length);
    })()`);
  };
  try {
    await win.loadFile(path.resolve(process.env.NEXUS_EDITOR_DIST || 'dist', 'index.html'));
    await until(async () => (await list()).length === 1, 'automatic snapshot on open');
    assert.equal(await read((await list())[0].id), body + footer);
    await until(() => hasButton('文末'), 'paged manuscript');
    await click('文末');
    await until(async () => (await tail())?.endsWith('末尾確認\n\n'), 'manuscript end');
    await goToEnd();

    const addition = '加筆'.repeat(260);
    await win.webContents.insertText(addition);
    await until(() => run("document.querySelector('.footer-save-status')?.textContent.includes('未保存')"), 'published draft');
    await until(async () => (await list()).length === 2, 'automatic snapshot after large edit', 38000);
    assert.equal(await read((await list()).at(-1).id), body + addition + '\n\n' + footer);

    await run("document.querySelector('.sidebar-nav-item[title=\"スナップショット履歴\"]').click()");
    await until(() => hasButton('今すぐ保存'), 'snapshot now is enabled');
    await goToEnd();
    await win.webContents.insertText('直前入力');
    await click('今すぐ保存');
    await until(async () => (await list()).length === 3, 'manual snapshot');
    const edited = body + addition + '直前入力\n\n' + footer;
    assert.equal(await read((await list()).at(-1).id), edited);
    await until(() => run("document.body.textContent.includes('3件の履歴')"), 'history refreshed');

    await run(`[...document.querySelectorAll('div')].filter(
      element => element.style.cursor === 'pointer' && element.textContent.includes('（ディスク保存）')
    ).at(-1).click()`);
    await until(() => hasButton('↩ この状態に復元'), 'snapshot difference preview');
    await click('↩ この状態に復元');
    await until(() => hasButton('復元を取り消す'), 'restore review opens');
    const beforeCancel = await fs.readFile(target, 'utf8');
    await click('復元を取り消す');
    assert.equal(await fs.readFile(target, 'utf8'), beforeCancel, 'preview and cancel do not change the disk');
    await goToEnd();
    await until(async () => (await tail())?.endsWith('直前入力'), 'cancel restores the pre-review editor draft');

    await run("document.querySelector('.sidebar-nav-item[title=\"ファイル\"]').click()");
    await until(() => run("Boolean(document.querySelector('[title=\"上書き保存\"]'))"), 'manual save control');
    await run("document.querySelector('[title=\"上書き保存\"]').click()");
    await until(async () => (await fs.readFile(target, 'utf8')) === edited, 'edited manuscript saved');
    await run("document.querySelector('.sidebar-nav-item[title=\"スナップショット履歴\"]').click()");
    await until(() => run("document.body.textContent.includes('3件の履歴')"), 'history reopened');
    await run(`[...document.querySelectorAll('div')].filter(
      element => element.style.cursor === 'pointer' && element.textContent.includes('（ディスク保存）')
    ).at(-1).click()`);
    await until(() => hasButton('↩ この状態に復元'), 'restore initial version');
    await click('↩ この状態に復元');
    await until(() => hasButton('この内容を保存'), 'restoration requires explicit save');
    assert.equal(await fs.readFile(target, 'utf8'), edited);
    await click('この内容を保存');
    await until(async () => (await fs.readFile(target, 'utf8')) === body + footer, 'original restored exactly');
    console.log('PASS 410k manuscript: automatic and manual history, preview, cancel, and explicit restoration');
  } finally {
    win.destroy();
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
})().then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});
