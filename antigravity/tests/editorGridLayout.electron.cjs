// Run with Electron from antigravity after building the renderer.
const assert=require('node:assert/strict');
const fs=require('node:fs').promises;
const os=require('node:os');
const path=require('node:path');
const Module=require('node:module');
const {app,BrowserWindow,session}=require('electron');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,name,ms=12000){
  const stop=Date.now()+ms;
  while(Date.now()<stop){const result=await fn();if(result)return result;await delay(35)}
  throw new Error('UI timeout: '+name);
}
(async()=>{
  const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'nexus-grid-test.'));
  const project=path.join(scratch,'project');
  await fs.mkdir(project);
  const verse = '田中「水木金土日月火」　｜硝子《がらす》\r\n山川𠮷「風花雪」\r\n';
  const raw=verse+'漢'.repeat(21)+'「雲海」\r\n縁「霧霞」\r\n'+verse.repeat(12000);
  const target=path.join(project,'原稿用紙.txt');
  await fs.writeFile(target,raw);
  await fs.writeFile(path.join(scratch,'user_settings.json'),JSON.stringify({projectPath:project,activeFile:target}));
  app.setPath('userData',scratch);
  app.on('window-all-closed',()=>{});
  const original=Module._load;
  Module._load=function(name,parent,isMain){
    if(name==='electron'&&parent?.filename===path.resolve('electron/main.cjs')){
      return {...require('electron'),app:{name:'NEXUS grid layout test',isPackaged:true,getPath:key=>app.getPath(key),whenReady:()=>new Promise(()=>{}),on:()=>{}}};
    }
    return original.call(this,name,parent,isMain);
  };
  try {require(path.resolve('electron/main.cjs'));} finally {Module._load=original;}
  await app.whenReady();
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}));
  const win=new BrowserWindow({width:1320,height:820,show:false,webPreferences:{preload:path.resolve('electron/preload.cjs'),backgroundThrottling:false}});
  const run=code=>win.webContents.executeJavaScript(code);
  const targetSelector='.manuscript-editor > .editor-container';
  const setStyle=style=>run(`(() => {
    const el=document.querySelector('select[title="表示モード"]');
    el.value=${JSON.stringify(style)};el.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  const probe=async(chars)=>{
    const debug=win.webContents.debugger;
    if(!debug.isAttached()) debug.attach();
    const {root}=await debug.sendCommand('DOM.getDocument',{depth:-1,pierce:true});
    function find(node){
      if(node.nodeName==='TEXTAREA'&&node.attributes?.join(' ').includes('native-grid-editor')) return node;
      for(const child of node.children||[]){const found=find(child);if(found)return found;}
    }
    const inner=find(root).shadowRoots[0].children.at(-1);
    const {object}=await debug.sendCommand('DOM.resolveNode',{nodeId:inner.nodeId});
    const {result}=await debug.sendCommand('Runtime.callFunctionOn',{
      objectId:object.objectId,
      functionDeclaration:`function(chars,selector) {
        const box=document.querySelector(selector);
        const ta=box.querySelector('textarea');
        const underlay=box.querySelector('.editor-underlay');
        const clip=box.getBoundingClientRect();
        const tr=ta.getBoundingClientRect();
        const style=getComputedStyle(ta);
        const cell=parseFloat(style.lineHeight), pad=parseFloat(style.paddingTop);
        const highlights=[...underlay?.children??[]].filter(e=>Boolean(e.style.backgroundColor));
        const coords=r=>[r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100);
        const walker=document.createTreeWalker(this,NodeFilter.SHOW_TEXT);
        const nodes=[];
        while(walker.nextNode()) if(walker.currentNode.length) nodes.push(walker.currentNode);
        const result=chars.map(c=>{
          const text=nodes.find(n=>n.data.includes(c));
          if(!text)return {c,found:false};
          const offset=text.data.indexOf(c);
          const range=document.createRange();
          range.setStart(text,offset);range.setEnd(text,offset+c.length);
          const rect=range.getBoundingClientRect(), x=(rect.left+rect.right)/2, y=(rect.top+rect.bottom)/2;
          const marked=highlights.find(node=>{const r=node.getBoundingClientRect();return x>=r.left && x<r.right && y>=r.top && y<r.bottom;});
          const mr=marked?.getBoundingClientRect();
          return {c,visible:x>=clip.left&&x<clip.right&&y>=clip.top&&y<clip.bottom,glyph:coords(rect),mark:mr?coords(mr):null};
        });
        return {mode:box.className,cell,pad,ta:coords(tr),result};
      }`,
      arguments:[{value:chars},{value:targetSelector}],returnByValue:true
    });
    await debug.sendCommand('Runtime.releaseObject',{objectId:object.objectId});
    return result.value??result.description;
  };
  try {
    await win.loadFile(path.join(process.env.NEXUS_EDITOR_DIST || path.resolve('dist'),'index.html'));
    await until(()=>run("document.querySelector('.native-grid-editor')?.value.startsWith('田中')"),'draft');
    const chars=['田','中','水','木','火','硝','が','山','𠮷','風','花','雲','海','縁','霧','霞'];
    const failures=[];
    const dialogue=['水','木','火','風','花','雲','海','霧','霞'];
    const measure=async(label,details=chars)=>{
      await delay(1150);
      const info=await probe(details);
      const clean=info.mode.includes('paper-clean');
      for(const point of info.result){
        if(!point.visible) failures.push(label+': '+point.c+' is offscreen');
        const expected=clean ? false : dialogue.includes(point.c)||point.c==='が';
        if(expected && !point.mark) failures.push(label+': '+point.c+' has no highlight');
        if(!expected && point.mark) failures.push(label+': '+point.c+' unexpectedly highlighted');
        if(point.mark && point.glyph){
          for(let axis=0;axis<2;axis++){
            const delta=(point.glyph[axis]+point.glyph[axis+2]/2)-(point.mark[axis]+point.mark[axis+2]/2);
            if(Math.abs(delta)>1) failures.push(label+': '+point.c+' highlight moves '+delta+' CSS px on axis '+axis);
          }
        }
      }
      return info;
    };
    await delay(1800);
    await setStyle('grid');
    const grid=await measure('GRID_INITIAL');
    const screenshot=await win.webContents.capturePage();
    const bitmap=screenshot.toBitmap(), {width}=screenshot.getSize();
    const scale=width/await run('window.innerWidth');
    const [left,top,editorWidth]=grid.ta;
    const contentTop=top+grid.pad;
    const x=Math.round((left+editorWidth-grid.pad-grid.cell+2)*scale);
    const firstRow=Math.ceil(contentTop*scale);
    const lastRow=firstRow+Math.round(3*grid.cell*scale);
    const shades=Array.from({length:lastRow-firstRow},(_,i)=>{
      const index=((firstRow+i)*width+x)*4;
      return (bitmap[index]+bitmap[index+1]+bitmap[index+2])/3;
    });
    const lines=shades.flatMap((shade,i)=>shade<225 && shade>=130 && (i===0 || shades[i-1]>=225) ? [firstRow+i] : []);
    const boundary=firstRow+Math.round(grid.cell*scale);
    if(!lines.some(y=>Math.abs(y-boundary)<=scale)) failures.push('縦の原稿用紙: 罫線がマスの境界と揃わない ('+lines+' vs '+boundary+')');
    await run(`(()=>{const t=document.querySelector('.native-grid-editor');t.focus();t.setSelectionRange(0,0)})()`);
    await win.webContents.insertText('試');
    await measure('AFTER_INSERT',['試',...chars]);
    await setStyle('clean');
    await measure('CLEAN');
    await setStyle('grid');
    await measure('BACK_GRID');
    const button=await run(`[...document.querySelectorAll('button')].filter(e=>/縦書き|横書き/.test(e.title)).map(e=>e.title)`);
    assert.ok(button[0], 'horizontal writing toggle exists');
    await run(`[...document.querySelectorAll('button')].find(e=>e.title===${JSON.stringify(button[0])}).click()`);
    await measure('HORIZONTAL_GRID');
    await setStyle('clean');
    await measure('HORIZONTAL_CLEAN');
    await setStyle('grid');
    await measure('HORIZONTAL_BACK_GRID');
    assert.deepEqual(failures,[]);
    console.log('PASS manuscript grid, dialogue and ruby alignment, mode switches and editing');
  } finally {
    win.destroy();
    await fs.rm(scratch,{recursive:true,force:true});
  }
})().then(()=>app.exit(0),error=>{console.error(error);app.exit(1)});
