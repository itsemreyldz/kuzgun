// Windows Release benchmark. Use a new directory for each run. All pages and profiles are synthetic.
// Usage: node profile-release.mjs <exe> <new output dir> [soak hours, whole number 1–24]
// Use "ui-memory" instead of hours for a separate accelerated run with forced GC.
// "ui-memory-control" bypasses native address editing to isolate its undo history.
// native-preview and native-no-decode sample renderer allocations without forcing GC.
// private-preview counts screenshot commands on private and regular tabs.
// capture-on/off isolate the settled-tab thumbnail timer in disposable profiles.
// Requires the WebView2 diagnostic endpoint and PowerShell for sample-tree.ps1.
// Set KUZGUN_E2E_SECOND_INSTANCE=1 to run two copies at once; without it the second one hands over to the first.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, copyFileSync, existsSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { connect } from '../test/standalone.mjs';
import { sleep, until } from '../test/helpers.mjs';

const [binary, output] = process.argv.slice(2);
// Compare archived and current binaries without changing either application's isolation.
// "compare-quick" stops at 24 live pages.
const comparison = ['compare-phase03', 'compare-current', 'compare-quick'].includes(process.argv[4]);
const most = process.argv[4] === 'compare-quick' ? 24 : 100;
// Archived builds gave the interface a browser process of its own, in a folder of its own.
const shellFolder = () => existsSync(join(output,'KuzgunData','webview-ui','EBWebView')) ? 'webview-ui' : 'webview';
const inputControl = process.argv[4] === 'ui-memory-control';
const uiMemory = inputControl || process.argv[4] === 'ui-memory';
const privacy = process.argv[4] === 'private-preview';
const native = ['native-preview','native-no-decode'].includes(process.argv[4]);
const captureStudy = ['capture-on', 'capture-off'].includes(process.argv[4]);
const churn = ['shell-churn', 'page-churn'].includes(process.argv[4]);
const soakHours = comparison || uiMemory || privacy || native || captureStudy || churn ? 0 : Number(process.argv[4] ?? 0);
if (!Number.isInteger(soakHours) || soakHours < 0 || soakHours > 24) throw Error('Expected 0–24 whole soak hours');
if (!binary || !output || existsSync(output)) throw Error('Expected an executable and a new profile directory');
mkdirSync(output);
const exe = join(resolve(output), 'kuzgun-desktop.exe');
copyFileSync(binary, exe);
// How this run draws its pages (drawing.rs); without it, what a new computer gets.
if (process.env.KUZGUN_E2E_DRAWING) { mkdirSync(join(resolve(output), 'KuzgunData')); writeFileSync(join(resolve(output), 'KuzgunData', 'pages.drawing'), process.env.KUZGUN_E2E_DRAWING); }
const log = (kind, data) => appendFileSync(join(output, 'profile.jsonl'), JSON.stringify({kind, ...data})+'\n');
// PowerShell 7 when it is there, the one that comes with Windows otherwise.
let shell = 'pwsh';
try { execFileSync(shell,['-NoProfile','-Command','exit 0'],{stdio:'ignore',windowsHide:true}); } catch { shell = 'powershell'; }
const seen = new Set();
const site = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  seen.add(url.pathname);
  if(url.pathname==='/clip.mp4'){
    const bytes=readFileSync(new URL('../../assets/videos/kuzgun-v2-vertical-reel.mp4',import.meta.url));
    res.writeHead(200,{'content-type':'video/mp4','content-length':bytes.length});
    return res.end(bytes);
  }
  if(url.pathname==='/video'){
    res.setHeader('content-type','text/html');
    return res.end('<title>video</title><video src="/clip.mp4" muted autoplay loop playsinline></video>');
  }
  res.setHeader('content-type','text/html');
  const id = Number(url.pathname.slice(1)) || 0;
  res.end('<title>bench-'+id+'</title><main></main><script>const m=document.querySelector("main");for(let i=0;i<600;i++)m.append(document.createElement("p")).textContent="local row "+i;window.rows=Array.from({length:8000},(_,i)=>({i,text:"item"+i}));</script>');
});
await new Promise(r => site.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+site.address().port+'/';
let child, page, endpoint;
const pw=randomUUID()+'aB1!';
const ask=expr=>page.evaluate(expr);
const click=sel=>ask('document.querySelector('+JSON.stringify(sel)+')?.click()');
async function enter(sel, value) {
  await ask('(()=>{const e=document.querySelector('+JSON.stringify(sel)+'); e.focus();e.select()})()');
  if (inputControl) {
    await ask(`(() => {
      const input = document.activeElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
  } else {
    await page.send('Input.insertText',{text:value});
  }
  for(const type of ['keyDown','keyUp']) await page.send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
}
async function start(phase) {
  const t=performance.now();
  child=spawn(exe,[],{stdio:'ignore',windowsHide:true,env:{...process.env,KUZGUN_PORTABLE:'1',WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=0'}});
  const ui=await until('isolated shell endpoint',async()=>{
    if(child.exitCode!==null)throw Error('exited '+child.exitCode);
    const file=join(output,'KuzgunData',shellFolder(),'EBWebView','DevToolsActivePort');
    const port=Number(readFileSync(file,'utf8').split('\n')[0]);
    endpoint='http://127.0.0.1:'+port+'/json';
    return (await (await fetch(endpoint)).json()).find(t=>t.type==='page' && t.url.includes('tauri.localhost'));
  },{interval:25,timeout:25000});
  page=await connect(ui.webSocketDebuggerUrl);
  const found=performance.now()-t;
  await until('interaction control',()=>ask(phase==='fresh'?'Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="Başla" && !b.disabled)':'Boolean(document.querySelector("input[type=password]:not(:disabled)"))'),{interval:15});
  log('startup',{phase,found,ready:performance.now()-t});
}
async function stop() {
  page?.close();page=null;
  if(child && child.exitCode===null && !child.signalCode){
    const done=new Promise(r=>child.once('exit',r));child.kill();await done;
  }
}
async function pageTargets() {
  const file=join(output,'KuzgunData','webview','EBWebView','DevToolsActivePort');
  if (!existsSync(file)) return [];
  const port=Number(readFileSync(file,'utf8').split('\n')[0]);
  return (await fetch('http://127.0.0.1:'+port+'/json')).json();
}
// Query only the browser endpoints created in this disposable test directory.
async function roles(folder) {
  const file=join(output,'KuzgunData',folder,'EBWebView','DevToolsActivePort');
  if (!existsSync(file)) return [];
  const [port,path]=readFileSync(file,'utf8').split(/\r?\n/);
  assert.match(port,/^\d+$/);
  assert.match(path,/^\/devtools\/browser\/[\w-]+$/);
  const socket=new WebSocket('ws://127.0.0.1:'+port+path);
  let timer;
  try {
    return await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('Process information timed out')),3000);
      socket.onopen=()=>socket.send(JSON.stringify({id:1,method:'SystemInfo.getProcessInfo'}));
      socket.onerror=()=>reject(Error('Browser endpoint unavailable'));
      socket.onmessage=event=>{
        const reply=JSON.parse(event.data);
        if(reply.id!==1) return;
        if(reply.error) return reject(Error(reply.error.message));
        resolve(reply.result.processInfo.map(({id,type})=>({id,type,folder})));
      };
    });
  } finally { clearTimeout(timer); socket.close(); }
}
async function sample(scenario) {
  await sleep(2200);
  const script=fileURLToPath(new URL('./sample-tree.ps1',import.meta.url));
  const data=JSON.parse(execFileSync(shell,['-NoProfile','-ExecutionPolicy','Bypass','-File',script,'-RootId',String(child.pid)],{encoding:'utf8',windowsHide:true}));
  const targets=await pageTargets();
  if (comparison || soakHours || uiMemory || native || captureStudy || churn) data.roles=(await Promise.all([...new Set([shellFolder(),'webview'])].map(roles))).flat();
  // Counters only: reading them does not collect anything.
  if (uiMemory || churn || soakHours) {
    data.heap = await diagnostic('Runtime.getHeapUsage');
    data.dom = await diagnostic('Memory.getDOMCounters');
    data.attached = await ask('document.getElementsByTagName("*").length');
  }
  log('sample',{scenario,root:child.pid,pages:targets.filter(t=>t.type==='page' && t.url.startsWith(base)).length,...data});
}
const tabs='[role=tab][data-tab]';
const numTabs=()=>ask('document.querySelectorAll('+JSON.stringify(tabs)+').length');
async function localDocument(path){
  const target=await until('document '+path,async()=>(await pageTargets()).find(t=>t.type==='page' && t.url===base+path));
  return connect(target.webSocketDebuggerUrl);
}
async function expectTitle(n) {
  await until('selected tab title '+n,()=>ask('document.querySelector(\'[role=tab][aria-selected=true]\')?.getAttribute("aria-label")?.split(",")[0] === '+JSON.stringify('bench-'+n)),{interval:5});
  await until('local WebView document '+n,async()=>(await pageTargets()).some(t=>t.type==='page' && t.url===base+n && t.title==='bench-'+n),{interval:5});
}
async function closeActive() {
  const n=await numTabs();
  await ask('document.querySelector(\'[role=tab][aria-selected=true]\')?.parentElement.querySelector(\'button[aria-label$="sekmesini kapat"]\')?.click()');
  if(n>1) await until('tab closed',async()=>await numTabs()===n-1,{interval:20});
}
async function diagnostic(method) {
  const reply = await page.send(method);
  if (!reply.result) throw Error(method + ': ' + (reply.error?.message ?? 'connection closed'));
  return reply.result;
}
async function exerciseTabs(cycle) {
  await enter('#address-bar', base + (201 + cycle % 7));
  await expectTitle(201 + cycle % 7);
  for (let n = 0; n < 4; n++) {
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await enter('#address-bar', base + (301 + n));
    await expectTitle(301 + n);
  }
  for (let n = 0; n < 4; n++) await closeActive();
  assert.equal(await numTabs(), 1);
}
async function profileUI() {
  log('ui-memory', {inputControl});
  for (let cycle = 1; cycle <= 50; cycle++) {
    await exerciseTabs(cycle - 1);
    if (![1, 10, 25, 50].includes(cycle)) continue;
    await sample('ui-' + cycle);
    await diagnostic('HeapProfiler.collectGarbage');
    await sample('ui-' + cycle + '-gc');
  }
}
// Sample with one settled document at each boundary. Include browser time in elapsed hours.
async function soak(hours) {
  const started = performance.now();
  let cycle = 0;
  let next = 1;
  while (next <= hours * 12) {
    await exerciseTabs(cycle);
    cycle++;
    if (performance.now() - started >= next * 300000) {
      await sample('soak-' + next * 5 + 'min');
      log('soak-progress', {minutes:(performance.now()-started)/60000,cycle});
      next++;
    } else await sleep(15000);
  }
  // Growth that goes away when the window rests was garbage waiting its turn; growth that survives
  // a full collection is held by something. Both are read after the measured hour, never during it.
  await sleep(120000);
  await sample('soak-rested');
  await diagnostic('HeapProfiler.collectGarbage');
  await sample('soak-collected');
  await soakEnd();
}
/** Closes the way a person does, says how the program ended and what it left running, then opens it again. */
async function soakEnd() {
  const list = () => JSON.parse(execFileSync(shell,['-NoProfile','-Command',"ConvertTo-Json @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name)"],{encoding:'utf8',windowsHide:true,maxBuffer:1<<26}));
  const all = list(); const mine = new Set([child.pid]);
  for (let grew = true; grew;) { grew = false; for (const p of all) if (mine.has(p.ParentProcessId) && !mine.has(p.ProcessId)) { mine.add(p.ProcessId); grew = true; } }
  const count = await numTabs();
  const ended = new Promise((r) => child.once('exit', (code, signal) => r({ code, signal })));
  const t = performance.now();
  page.close(); page = null;
  execFileSync(shell,['-NoProfile','-Command',`[void](Get-Process -Id ${child.pid}).CloseMainWindow()`],{windowsHide:true});
  const how = await Promise.race([ended, sleep(20000).then(() => ({ code: 'still running' }))]);
  const ms = performance.now() - t;
  await sleep(3000);
  log('soak-closed', { ...how, ms, tabs: count, processes: mine.size, left: list().filter((p) => mine.has(p.ProcessId)).map((p) => p.Name) });
  await start('warm');
  await unlock();
  await sleep(2000);
  log('soak-reopened', { tabs: await numTabs() });
  await sample('soak-reopened');
}
async function unlock() {
  await ask('document.querySelector("input[type=password]").focus()');
  await page.send('Input.insertText',{text:pw});
  await until('unlock enabled',()=>ask('Boolean(document.querySelector("form button[type=submit]:not(:disabled)"))'));
  await click('form button[type=submit]');
  await until('browser address bar',()=>ask('Boolean(document.querySelector("#address-bar"))'));
}
try{
  await start('fresh');
  await ask("window.__TAURI_INTERNALS__.invoke('vault_create',{password:"+JSON.stringify(pw)+"})");
  await stop();await sleep(1100);
  await start('warm');
  await unlock();
  await sample('empty');
  const timings = await ask(`(async () => {
    const samples = [];
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      await window.__TAURI_INTERNALS__.invoke('network_open');
      samples.push(performance.now() - start);
    }
    return samples;
  })()`);
  log('ipc', {command:'network_open', timings});
  if (native || privacy) {
    await diagnostic('Debugger.enable');
    await ask('window.shots = 0');
    const fn = await page.send('Runtime.evaluate',{expression:'window.__TAURI_INTERNALS__.invoke'});
    const watch = await page.send('Debugger.setBreakpointOnFunctionCall',{
      objectId:fn.result.result.objectId,
      condition:"(arguments[0] === 'pane_screenshot' && window.shots++, false)"
    });
    assert.ok(watch.result?.breakpointId);
  }
  if (churn) {
    // Keep one real page throughout. Vary only the four temporary tabs.
    const pages = process.argv[4] === 'page-churn';
    await enter('#address-bar', base + 800);
    await expectTitle(800);
    await sample('anchor');
    for (let cycle = 1; cycle <= 80; cycle++) {
      const started = performance.now();
      for (let n = 0; n < 4; n++) {
        await click('[aria-label="Yeni sekme"]:not([role="tab"])');
        await until('new tab', async () => await numTabs() === n + 2, {interval:20});
        if (pages) {
          await enter('#address-bar', base + (801 + n));
          await expectTitle(801 + n);
        }
      }
      const closing = performance.now();
      for (let n = 0; n < 4; n++) await closeActive();
      const closedMs = performance.now() - closing;
      await expectTitle(800);
      log('churn',{cycle,pages,closedMs});
      await sleep(Math.max(0, 800 - (performance.now() - started)));
      if (cycle % 20 === 0) await sample('churn-' + cycle);
    }
    await sleep(15000);
    await sample('settled');
  } else if (captureStudy) {
    const enabled = process.argv[4] === 'capture-on';
    await ask(`(() => {
      const schedule = window.setTimeout.bind(window);
      window.settledTabs = 0;
      window.setTimeout = (fn, delay, ...args) => {
        if (delay !== 1500 || !String(fn).includes('.capture(')) return schedule(fn, delay, ...args);
        return schedule(() => {
          window.settledTabs++;
          if (${enabled}) fn(...args);
        }, delay);
      };
    })()`);
    for (let cycle=1; cycle<=160; cycle++) {
      await exerciseTabs(cycle-1);
      if (cycle !== 1 && cycle % 20) { await sleep(1900); continue; }
      await sample('capture-'+cycle);
      const settled = await ask('window.settledTabs');
      log('capture',{enabled,cycle,settled});
      assert.ok(settled >= cycle);
    }
  } else if (native) {
    const skip = process.argv[4] === 'native-no-decode';
    if (skip) await ask(`(() => {
      const original = window.createImageBitmap;
      window.createImageBitmap = () => Promise.reject(new Error('diagnostic control'));
      if (window.createImageBitmap === original) throw Error('Cannot isolate decoding');
    })()`);
    const start = await page.send('Memory.startSampling',{samplingInterval:32768});
    log('native-start',{skip,error:start.error});
    for (let cycle=1; cycle<=60; cycle++) {
      await exerciseTabs(cycle-1);
      if (cycle !== 1 && cycle % 10) continue;
      await sample('native-'+cycle);
      const shots = await ask('window.shots');
      assert.ok(shots > 0);
      const profile = start.error ? null : (await diagnostic('Memory.getSamplingProfile')).profile;
      const samples = profile?.samples ?? [];
      log('native',{cycle,shots,count:samples.length,bytes:samples.reduce((n,s)=>n+s.total,0),
        top:samples.sort((a,b)=>b.total-a.total).slice(0,10)});
    }
    if (!start.error) await diagnostic('Memory.stopSampling');
  } else if (privacy) {
    for (const secret of [true, false]) {
      await click(secret ? '[aria-label="Yeni gizli sekme"]' : '[aria-label="Yeni sekme"]:not([role="tab"])');
      await until('new tab', async () => await numTabs() === (secret ? 2 : 3));
      const n = secret ? 801 : 802;
      await ask('window.shots = 0');
      await enter('#address-bar',base+n);
      const selected = '[role=tab][aria-selected=true]';
      await until('loaded tab', () => ask(`document.querySelector('${selected}')?.getAttribute('aria-label')?.startsWith('bench-${n}')`));
      assert.equal(await ask(`document.querySelector('${selected}').getAttribute('aria-label').includes('gizli')`),secret);
      await sleep(2200);
      await click('[aria-label="Tüm sekmeleri göster"]');
      await until('overview',()=>ask('!!document.querySelector("[role=option][aria-selected=true]")'));
      await sleep(500);
      const shots = await ask('window.shots');
      const image = await ask('!!document.querySelector("[role=option][aria-selected=true] img")');
      log('preview',{secret,shots,image});
      assert.equal(shots > 0,!secret);
      assert.equal(image,!secret);
      await click('[role=option][aria-selected=true] button');
      await until('overview closed',()=>ask('!document.querySelector("[role=option][aria-selected=true]")'));
    }
  } else if (uiMemory) {
    await profileUI();
  } else if (soakHours) {
    await soak(soakHours);
  } else {
  for(let n=1;n<=most;n++){
    const t=performance.now();
    if(n>1) await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await enter('#address-bar',base+n);
    await expectTitle(n);
    if(!seen.has('/'+n)) throw Error('missing local request '+n);
    log('open',{n,ms:performance.now()-t});
    if([1,5,10,20,24,33,50,100].includes(n)){
      assert.equal(await numTabs(),n);
      await sample('tabs-'+n);
    }
  }
  if (comparison) {
    const version = readFileSync(join(output,'KuzgunData','webview','EBWebView','Last Version'),'utf8').trim();
    log('comparison', {version, shellFolder: shellFolder()});
    for(let i=1;i<most;i++) await closeActive();
    await sample('one-after-close');
  } else {
  for(const index of [0,99,0,99,1,98]){
    const t=performance.now();
    await ask('document.querySelectorAll('+JSON.stringify(tabs)+')['+index+'].click()');
    await expectTitle(index+1);
    log('switch',{index,ms:performance.now()-t});
  }
  for(let i=0;i<99;i++) await closeActive();
  await sample('one-after-close');
  for(let i=1;i<=3;i++){await sleep(20000);await sample('idle-'+i);}
  await enter('#address-bar',base+'video');
  const movie=await localDocument('video');
  try{
    await until('video advancing',()=>movie.evaluate('document.querySelector("video")?.currentTime > 0.3'));
    await sample('video-foreground');
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await enter('#address-bar',base+'101');
    await expectTitle(101);
    await sample('video-background');
    log('media',{state:await movie.evaluate('({t:document.querySelector("video").currentTime, paused:document.querySelector("video").paused})')});
  }finally{movie.close();}
  const heavy=await localDocument('101');
  try{
    await heavy.evaluate('window.benchTimer=setInterval(()=>{const end=performance.now()+10;let v=0;while(performance.now()<end){v+=Math.sin(v+1)}window.sum=v},40)');
    await sample('synthetic-js-foreground');
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await sample('synthetic-js-background');
    await heavy.evaluate('clearInterval(window.benchTimer)');
  }finally{heavy.close();}
  while (await numTabs() > 1) await closeActive();
  await ask("window.__TAURI_INTERNALS__.invoke('panes_sync',{panes:[]})");
  await sample('normal-session-gap');
  }
  }
}finally{
  await stop();site.closeAllConnections();site.close();
}
