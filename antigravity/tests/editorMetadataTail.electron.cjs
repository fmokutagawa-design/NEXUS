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
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-tail-test.'));
  const project = path.join(scratch, 'project');
  await fs.mkdir(project);
  const originalBody = '　これは未保存の入力が消えないことを調べる試験用本文です。\n'.repeat(3000)
    + '末尾確認\n\n';
  const footer = '［METADATA］\ntags: [試験]\n［/METADATA］\n';
  const target = path.join(project, '末尾編集.txt');
  const other = path.join(project, '別原稿.txt');
  const expected = originalBody + '甲乙丙丁赤\n\n' + footer;
  await fs.writeFile(target, originalBody + footer);
  await fs.writeFile(other, expected);
  await fs.writeFile(path.join(project, '試験用本文.txt'), 'リンク先の資料');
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
          name: 'NEXUS draft echo test',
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
  const tail = () => run("document.querySelector('.native-grid-editor')?.value.slice(-36)");
  const assertTail = async suffix => assert.equal((await tail()).slice(-suffix.length), suffix,
    'the end of the editor retains the latest input');
  const selectLast = count => run(`(() => {
    const input=document.querySelector('.native-grid-editor');
    input.focus();
    input.setSelectionRange(input.value.length-${count},input.value.length);
  })()`);
  try {
    await win.loadFile(path.resolve(process.env.NEXUS_EDITOR_DIST || 'dist', 'index.html'));
    await until(() => run("Boolean(document.querySelector('.manuscript-editor-scroll input'))"), 'ranged editor');
    await run("[...document.querySelectorAll('.manuscript-editor-scroll button')].find(button=>button.textContent==='文末').click()");
    await until(async () => (await tail())?.endsWith('末尾確認\n\n'), 'last range of metadata manuscript');
    await until(() => run(`(() => {
      if (document.querySelector('[title="上書き保存"]')) return true;
      document.querySelector('.sidebar-nav-item[title="ファイル"]')?.click();
      return false;
    })()`), 'save control');

    await selectLast(0);
    await win.webContents.insertText('甲');
    await delay(720);
    await win.webContents.insertText('乙');
    await assertTail('甲乙');
    await delay(1400);
    await assertTail('甲乙');

    await win.webContents.insertText('\n\n');
    await delay(1400);
    await assertTail('甲乙\n\n');
    await selectLast(2);
    await run("document.execCommand('delete')");
    await assertTail('甲乙');
    await delay(720);
    await win.webContents.insertText('丙');
    await delay(1400);
    await assertTail('甲乙丙');

    await win.webContents.insertText('丁');
    await delay(720);
    win.webContents.debugger.attach();
    await win.webContents.debugger.sendCommand('Input.imeSetComposition',
      { text: 'あか', selectionStart: 0, selectionEnd: 2 });
    await delay(470);
    await assertTail('甲乙丙丁あか');
    await win.webContents.debugger.sendCommand('Input.insertText', { text: '赤' });
    await delay(1400);
    await assertTail('甲乙丙丁赤');

    await run("document.querySelector('[title=\"上書き保存\"]').click()");
    await until(async () => (await fs.readFile(target, 'utf8')) === expected,'exact saved text and metadata');
    await until(() => run("document.querySelector('.footer-save-status')?.textContent.includes('保存済み')"), 'save finished');
    await run("[...document.querySelectorAll('.tree-label')].find(label=>label.textContent==='別原稿.txt').click()");
    await until(() => run("document.querySelector('.footer-file-name')?.textContent.trim()==='別原稿.txt'"), 'other file opened');
    await until(() => run("[...document.querySelectorAll('.manuscript-editor-scroll button')].some(button=>button.textContent==='文末')"), 'other file is paged');
    await run("[...document.querySelectorAll('.manuscript-editor-scroll button')].find(button=>button.textContent==='文末').click()");
    await until(async () => (await tail())?.endsWith('甲乙丙丁赤\n\n'), 'the other file loads its own body');
    console.log('PASS metadata echo preserves trailing edits, deleted blank lines and active composition');

    const navigate = async tab => {
      await run("document.querySelector('.sidebar-nav-item[title=\"ナビゲート (タグ/リンク/検索)\"]')?.click()");
      await until(() => run(`(() => {
        const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === ${JSON.stringify(tab)});
        button?.click();
        return Boolean(button);
      })()`), tab);
    };
    await navigate('🏷️ タグ');
    await selectLast(0);
    await win.webContents.insertText('タグ直前の入力');
    await run("[...document.querySelectorAll('.tag-btn')].find(button => button.textContent.trim().endsWith(' 伏線')).click()");
    const updatedFooter = footer.replace('[試験]', '[試験, 伏線]');
    const updated = originalBody + '甲乙丙丁赤\n\nタグ直前の入力\n\n' + updatedFooter;
    await until(async () => (await fs.readFile(other, 'utf8')) === updated, 'tag update also saved unpublished input');
    await assertTail('タグ直前の入力');

    await navigate('🔗 リンク');
    const numberShown = () => run("document.querySelectorAll('.mention-item').length");
    await until(async () => (await numberShown()) === 100, 'first 100 link candidates');
    await run("[...document.querySelectorAll('.link-btn')].find(button => button.textContent.includes('さらに表示')).click()");
    assert.equal(await numberShown(), 200);
    await run("document.querySelector('.mention-item .link-btn').click()");
    await until(async () => (await fs.readFile(other, 'utf8')) === updated.replace('試験用本文', '[[試験用本文]]'),
      'link insertion updates the selected text and preserves the single metadata footer');
    console.log('PASS tag update keeps pending text and linking preserves metadata and all candidates');
  } finally {
    win.destroy();
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
})().then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});
