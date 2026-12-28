const startupAt = performance.now();
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const {OfflineEngine,extensions}=require('./media-engine');
// Windows-decoder edition: Windows' own decoders do the decoding, so the app carries none of its
// own. The flag is the presence of the helper next to the app, not a build constant.
function mfBinaryPath(){return app.isPackaged?path.join(process.resourcesPath,'mfstream.exe'):path.join(__dirname,'..','native','mfstream.exe');}
const MF_EDITION = process.platform==='win32' && fs.existsSync(mfBinaryPath());
const MEDIA_EXTS = extensions.map(ext=>'.'+ext);
const TEXT_SUB_EXTS = ['.srt', '.vtt', '.ass', '.ssa', '.sub', '.smi', '.sami', '.lrc', '.sbv', '.ttml', '.dfxp', '.itt', '.jss', '.rt', '.mpl', '.mpsub', '.pjs', '.aqt', '.stl', '.vpl'];
const IMG_SUB_EXTS = ['.idx', '.sup'];
const SUB_EXTS = TEXT_SUB_EXTS.concat(IMG_SUB_EXTS);
const SUB_DIALOG_EXTS = SUB_EXTS.map(x => x.slice(1));
const { ImageSubs } = require('./imgsub');
const subs = require('./subs');
const {parseMediaArguments} = require('./launch');
const {snapshotFilename} = require('./snapshot-name');
let win = null;
let rendererReady = false;
let pendingExternal = parseMediaArguments(process.argv);
const launchLog=[];
function logLaunch(event, paths){launchLog.push({event,at:new Date().toISOString(),paths});if(launchLog.length>25)launchLog.shift();}
logLaunch('initial-arguments',process.argv);
let deliveryId=1;
function queueExternal(paths) {
 if (!paths.length) return;
 pendingExternal = paths;deliveryId++;logLaunch('queued',paths);
 flushExternal();
}
function flushExternal() {
 if (!rendererReady || !win || win.isDestroyed() || !pendingExternal.length) return;
 win.webContents.send('media:external', {id:deliveryId,entries:pendingExternal.map(mediaEntry)});
}
ipcMain.on('renderer:ready', () => {rendererReady=true;flushExternal();});
ipcMain.handle('launch:pull',()=>{rendererReady=true;logLaunch('renderer-pull',pendingExternal);return {id:deliveryId,entries:pendingExternal.map(mediaEntry)};});
ipcMain.on('launch:ack',(e,id)=>{if(id===deliveryId){pendingExternal=[];logLaunch('acknowledged',[]);}});
ipcMain.handle('launch:diagnostics',()=>({argv:process.argv,log:launchLog,packaged:app.isPackaged,version:app.getVersion()}));
ipcMain.handle('launch:export',async()=>{
 const result=await dialog.showSaveDialog(win,{defaultPath:'Bplus-launch-report.json',filters:[{name:'JSON',extensions:['json']}]});
 if(result.canceled||!result.filePath)return false;
 fs.writeFileSync(result.filePath,JSON.stringify({version:app.getVersion(),platform:process.platform,os:require('os').release(),packaged:app.isPackaged,executable:process.execPath,argv:process.argv,launchEvents:launchLog,decoderPresent:fs.existsSync(getDecoderBinary())},null,2));return true;
});
let uiLang='ar';
ipcMain.on('ui:language',(e,l)=>{uiLang=l==='en'?'en':'ar';});
/* ---------- Update feature: checks public GitHub Releases, no token ---------- */
/* Org repo first; the old owner path stays as a fallback (GitHub redirects it after a transfer). */
// Windows-codecs edition: its own channel, so it can never be offered as an update to B+ Media Player.
const UPD_REPOS=['Bplus-Software/Bplus-media-player-windows'];
let UPD_REPO=UPD_REPOS[0];
function cmpVer(a,b){const p=s=>String(s||'').replace(/^v/i,'').split('.').map(n=>parseInt(n,10)||0);const x=p(a),y=p(b);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]-y[i]}return 0}
async function fetchLatestRelease(pre){
 let last={status:'error',message:'no repository'};
 for(const repo of UPD_REPOS){UPD_REPO=repo;try{last=await fetchLatestReleaseOne(pre)}catch(e){last={status:'error',message:String(e&&e.message||e)}}if(last.status==='ok')return last;}
 return last;
}
async function fetchLatestReleaseOne(pre){
 const ua={'User-Agent':'Bplus-Player'};
 // Chromium stack first (system proxy + cert store); if the session blocks it, fall back to Node's own fetch.
 const nf=()=>async(url,opt)=>{try{return await require('electron').net.fetch(url,opt)}catch(e){if(typeof fetch==='function'&&/BLOCKED|ERR_/i.test(String(e&&e.message||e)))return await fetch(url,opt);throw e}};
 const T=()=>AbortSignal.timeout(15000);
 const synth=(tag)=>{const ver=String(tag).replace(/^v/i,'');
  return{status:'ok',version:ver,name:'B+ '+ver,notes:'',asset:{name:'Bplus-Media-Player-Windows-'+ver+'-Setup.exe',url:'https://github.com/'+UPD_REPO+'/releases/download/'+tag+'/Bplus-Media-Player-Windows-'+ver+'-Setup.exe',size:0}};};
 // Electron's net.fetch uses the Chromium network stack: the Windows system
 // proxy and the Windows certificate store apply automatically.
 // 0) Preview versions wanted: newest non-draft release (prereleases included) that carries an .exe.
 if(pre){try{
  const rp=await nf()('https://api.github.com/repos/'+UPD_REPO+'/releases?per_page=30',{headers:ua,signal:T()});
  if(rp.ok){const list=await rp.json();let best=null;
   for(const j of list||[]){if(j.draft)continue;const asset=(j.assets||[]).find(a=>/^Bplus-.*-Setup\.exe$/i.test(a.name));if(!asset)continue;const v=String(j.tag_name||'').replace(/^v/i,'');if(!best||cmpVer(v,best.version)>0)best={status:'ok',version:v,name:j.name||'',notes:j.body||'',asset:{name:asset.name,url:asset.browser_download_url,size:asset.size}}}
   if(best)return best}
 }catch(e){}}
 // 1) GitHub API: exact JSON with the asset list.
 try{
  const r=await nf()('https://api.github.com/repos/'+UPD_REPO+'/releases/latest',{headers:ua,signal:T()});
  if(r.status===404)return{status:'none'};
  if(r.ok){
   const j=await r.json();
   const asset=(j.assets||[]).find(a=>/\.exe$/i.test(a.name));
   return{status:'ok',version:String(j.tag_name||'').replace(/^v/i,''),name:j.name||'',notes:j.body||'',asset:asset?{name:asset.name,url:asset.browser_download_url,size:asset.size}:null};
  }
  var lastErr='GitHub API: HTTP '+r.status;
 }catch(e){var lastErr='GitHub API: '+String(e&&e.message||e)}
 // 2) Atom feed: plain XML over github.com, no redirect semantics involved.
 // Stable mode skips the feed: it also lists pre-releases. releases/latest (step 3) only follows stable ones.
 if(pre)try{
  const rA=await nf()('https://github.com/'+UPD_REPO+'/releases.atom',{headers:ua,signal:T()});
  if(rA.ok){
   const xml=await rA.text();
   const m=/\/releases\/tag\/(v?[^\s/?#<"]+)/i.exec(xml);
   if(m)return synth(m[1]);
   lastErr+=' | atom feed: no release tag found';
  }else lastErr+=' | atom feed: HTTP '+rA.status;
 }catch(e){lastErr+=' | atom feed: '+String(e&&e.message||e)}
 // 3) releases/latest: follow the redirect, the final URL carries the tag.
 try{
  const r2=await nf()('https://github.com/'+UPD_REPO+'/releases/latest',{headers:ua,signal:T()});
  const m=/\/releases\/(?:tag|download)\/(v?[^\s/?#]+)/i.exec(r2.url||'');
  if(m)return synth(m[1]);
  lastErr+=' | github.com: HTTP '+r2.status;
 }catch(e){lastErr+=' | github.com: '+String(e&&e.message||e)}
 return{status:'error',message:lastErr};
}
let checkedUpdate=null;
ipcMain.handle('update:check',async(e,pre)=>{
 checkedUpdate=null;
 try{
  const rel=await fetchLatestRelease(!!pre);
  if(rel.status==='none')return{status:'none'};
  if(rel.status==='error'){const lp=path.join(app.getPath('userData'),'update-check.log');try{fs.appendFileSync(lp,new Date().toISOString()+' '+(rel.message||'unknown')+'\n')}catch(e){}return{status:'error',message:rel.message,logPath:lp};}
  if(!rel.asset)return{status:'error',message:'no-asset'};
  const result={status:cmpVer(rel.version,app.getVersion())>0?'available':'latest',version:rel.version,name:rel.name,notes:rel.notes,asset:rel.asset};
  if(result.status==='available')checkedUpdate=result;
  return result;
 }catch(e){return{status:'error',message:String(e&&e.message||e)}}
});
let updDownloading=false;
let updState={phase:'idle',received:0,total:0,version:'',path:'',ctl:null};
async function downloadUpdate(request){
 const info=checkedUpdate;
 if(!info||request?.version!==info.version||request?.asset?.name!==info.asset.name) return {status:'error',message:'Check for updates again before downloading.'};
 if(updDownloading||installStarting)return{status:'busy'};
 updDownloading=true;
 const lp=path.join(app.getPath('userData'),'update-check.log');
 const log=(s)=>{try{fs.appendFileSync(lp,new Date().toISOString()+' [download] '+s+'\n')}catch(e){}};
 try{
  const nfetch=async(u,o)=>{try{return await require('electron').net.fetch(u,o)}catch(e){if(typeof fetch==='function'&&/BLOCKED|ERR_/i.test(String(e&&e.message||e)))return await fetch(u,o);throw e}};
  const dir=path.join(app.getPath('userData'),'updates');
  const dest=require('./updater-verify').installerPath(info,UPD_REPOS,dir);
  fs.mkdirSync(dir,{recursive:true});
  log('start '+info.asset.url);
  updState={phase:'downloading',received:0,total:info.asset.size||0,version:info.version||'',path:'',ctl:new AbortController()};
  const res=await require('./updater-dl').downloadResumable({fetchFn:nfetch,url:info.asset.url,dest,expectedSize:info.asset.size||0,headers:{'User-Agent':'Bplus-Player'},cancelSignal:updState.ctl.signal,onProgress:p=>{updState.received=p.received;updState.total=p.total||updState.total;send('update:progress',p)},onLog:log});
  log('done '+res.size+' bytes');
  // Verify against SHA256SUMS.txt from the same release. An installer must match a published checksum.
  const vr=await require('./updater-verify').verifyInstaller({fetchFn:nfetch,assetUrl:info.asset.url,assetName:info.asset.name,file:dest,onLog:log});
  log('checksum: '+vr.state+(vr.reason?' ('+vr.reason+')':''));
  if(vr.state==='mismatch'){try{fs.unlinkSync(dest)}catch(e){}try{fs.unlinkSync(dest+'.part')}catch(e){}throw new Error('The downloaded installer does not match its published checksum. It was deleted. Try again later.')}
  if(vr.state!=='ok')throw new Error('Could not verify the published installer checksum. Try again or open the releases page.');
  updDownloading=false;
  updState={phase:'ready',digest:vr.digest,received:res.size,total:res.size,version:info.version||'',path:dest,ctl:null};
  return{status:'done',path:dest};
 }catch(err){updDownloading=false;const msg=String(err&&err.message||err);updState={phase:'idle',received:0,total:0,version:'',path:'',ctl:null};if(msg==='CANCELED'){log('canceled by user (partial file kept for resume)');return{status:'canceled'}}log('FAILED '+msg);return{status:'error',message:msg,logPath:lp}}
}
ipcMain.handle('update:download',async(e,info)=>downloadUpdate(info));
const ABOUT_LINKS={mail:'mailto:basem.sadoun@gmail.com',facebook:'https://www.facebook.com/share/1Dc1WUNHUF/',youtube:'https://youtube.com/@basem.sadoun',github:'https://github.com/Bplus-Software',app0:'https://github.com/Bplus-Software/Bplus-media-player',app1:'https://github.com/Bplus-Software/Bplus-Offline-Share',app2:'https://github.com/Bplus-Software/Bplus-windows-tweaks',app3:'https://github.com/Bplus-Software/Bplus-Cad-Tools',app4:'https://github.com/Bplus-Software/Bplus-Downloader'};
ipcMain.handle('about:open',(e,key)=>{const u=Object.prototype.hasOwnProperty.call(ABOUT_LINKS,key)?ABOUT_LINKS[key]:null;return u?shell.openExternal(u):false});
ipcMain.handle('update:open-page',(_e,pre)=>shell.openExternal('https://github.com/'+UPD_REPOS[0]+'/releases'+(pre===true?'':'/latest')));
ipcMain.handle('update:cancel',()=>{if(updState.ctl){updState.ctl.abort();return true}return false});
ipcMain.handle('update:state',()=>({phase:updState.phase,received:updState.received,total:updState.total,version:updState.version,path:updState.path}));
// Starts the installer and closes B+. If something is playing, asks first; 'later' keeps the downloaded installer ready.
let installStarting=false;
async function finishInstall(){
 if(installStarting||updState.phase!=='ready')return 'error';
 installStarting=true;
 const ready=updState;
 try{return await startReadyInstaller(ready)}finally{installStarting=false}
}
async function startReadyInstaller(ready){
 const en=uiLang==='en';
 let playing=false;
 try{playing=!!(win&&!win.isDestroyed()&&await win.webContents.executeJavaScript("(()=>{const v=document.getElementById('player');return !!(v&&v.currentSrc&&!v.paused&&!v.ended)})()"))}catch(e){}
 if(playing){
  const r=await dialog.showMessageBox(win,{type:'question',title:'B+',noLink:true,
   message:en?'Install now and close B+?':'تثبيت الآن وإغلاق B+؟',
   detail:en?'A file is playing. B+ will close and the update will install. You can also install later from Settings > Updates.':'يوجد ملف قيد التشغيل. سيُغلق B+ ويبدأ تثبيت التحديث. ويمكنك التثبيت لاحقًا من الإعدادات > التحديثات.',
   buttons:en?['Install now and close B+','Later']:['تثبيت الآن وإغلاق B+','لاحقًا'],defaultId:1,cancelId:1});
  if(r.response!==0)return 'later';
 }
 try{
  if(!await require('./updater-verify').matchesInstaller(ready.path,ready.digest))return 'error';
  const{spawn}=require('child_process');const c=spawn(ready.path,[],{detached:true,stdio:'ignore'});
  // Quit only once the installer process really started; a spawn failure arrives as an async 'error' event.
  return await new Promise(res=>{c.once('error',()=>res('error'));c.once('spawn',()=>{c.unref();res('started');app.quit()})})}catch(err){return 'error'}
}
ipcMain.handle('update:install',()=>finishInstall());
ipcMain.handle('update:prompt',async(e,info)=>{
 const en=uiLang==='en';
 const r=await dialog.showMessageBox(win,{type:'info',title:'B+',noLink:true,
  message:en?('A new version of B+ is available: '+info.version):('يتوفر إصدار جديد من B+: '+info.version),
  detail:String(info.notes||'').slice(0,600),
  buttons:en?['Download and install','Later']:['تنزيل وتثبيت','لاحقًا'],defaultId:0,cancelId:1});
 if(r.response!==0)return false;
 const d=await downloadUpdate(info);
 if(d.status==='done'){return (await finishInstall())==='started'}
 if(d.status==='canceled'||d.status==='busy')return false;
 await dialog.showMessageBox(win,{type:'error',title:'B+',noLink:true,message:en?'Download failed. Check your internet connection and try again.':'فشل التنزيل. تحقق من اتصال الإنترنت وحاول مجددًا.'});
 return false;
});
ipcMain.handle('system:shutdown',()=>new Promise(res=>{if(process.platform!=='win32'){res(false);return}try{require('child_process').execFile('shutdown',['/s','/t','0'],{windowsHide:true},err=>res(!err))}catch(e){res(false)}}));
ipcMain.handle('app:version',()=>app.getVersion());
ipcMain.handle('dialog:confirm',async(e,opts)=>{const r=await dialog.showMessageBox(win,{type:'warning',buttons:opts.buttons,defaultId:0,cancelId:1,title:opts.title,message:opts.message,detail:opts.detail});return r.response;});
ipcMain.handle('media:trash',async(e,p)=>{try{if(typeof p!=='string'||!path.isAbsolute(p)||!MEDIA_EXTS.includes(path.extname(p).toLowerCase()))return {ok:false,error:'not a media file'};await shell.trashItem(p);return {ok:true};}catch(err){return {ok:false,error:String(err)};}});
ipcMain.handle('window:opacity',(e,value)=>{if(win)win.setOpacity(Math.min(1,Math.max(.65,Number(value)||1)));});
ipcMain.handle('window:fullscreen',(e,flag)=>{if(!win||win.isDestroyed())return false;if(!!flag!==win.isFullScreen())win.setFullScreen(!!flag);return win.isFullScreen();});
ipcMain.handle('window:always-on-top',(e,flag)=>{if(!win)return false;win.setAlwaysOnTop(!!flag);return win.isAlwaysOnTop();});
ipcMain.handle('system:theme',()=>require('electron').nativeTheme.shouldUseDarkColors?'dark':'light');

if (process.env.BPLUS_TEST || process.env.BPLUS_DEMO) {
  app.commandLine.appendSwitch('disable-gpu');
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function mediaEntry(p) {
  const e = { path: p, url: pathToFileURL(p).href, name: path.basename(p) };
  try { const s = fs.statSync(p); e.size = s.size; e.mtime = s.mtimeMs; } catch {}
  return e;
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

async function openMedia() {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: uiLang==='en' ? 'Media files' : 'ملفات الوسائط', extensions: MEDIA_EXTS.map(e => e.slice(1)) },
      { name: uiLang==='en' ? 'All files' : 'كل الملفات', extensions: ['*'] }
    ]
  });
  if (!r.canceled && r.filePaths.length) send('playlist:add', r.filePaths.map(mediaEntry));
}

async function openFolder() {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths.length) return;
  const dir = r.filePaths[0];
  const files = fs.readdirSync(dir)
    .filter(f => MEDIA_EXTS.includes(path.extname(f).toLowerCase()))
    .sort()
    .map(f => mediaEntry(path.join(dir, f)));
  if (files.length) send('playlist:add', files);
}

// Read a subtitle file: detect (or use the chosen) text encoding; ass/ssa/sub(MicroDVD)/smi are converted to srt with the bundled ffmpeg.
async function loadSubFile(p, enc) {
  const name = path.basename(p);
  try {
    const st = fs.statSync(p);
    const ext = path.extname(p).toLowerCase();
    if (st.isFile() && IMG_SUB_EXTS.includes(ext)) return { name, path: '', image: true, imgPath: p, srcPath: p };
    if (st.isFile() && ext === '.sub') { // a binary .sub is the picture data of a VobSub pair; the .idx next to it describes it
      const fd = fs.openSync(p, 'r'); const head = Buffer.alloc(4096); const got = fs.readSync(fd, head, 0, 4096, 0); fs.closeSync(fd);
      if (subs.sniff(head.subarray(0, got)) === 'vobsub') {
        const idx = path.join(path.dirname(p), path.basename(p, path.extname(p)) + '.idx');
        const found = fs.readdirSync(path.dirname(p)).find(f => f.toLowerCase() === path.basename(idx).toLowerCase());
        return found ? { name, path: '', image: true, imgPath: path.join(path.dirname(p), found), srcPath: p } : { name, path: p, content: '', error: 'idx' };
      }
    }
    if (!st.isFile() || st.size > 20e6) return { name, path: p, content: '', error: 'format' };
    let buf = fs.readFileSync(p), ext2 = ext, inner = '';
    let kind = subs.sniff(buf);
    if (kind === 'archive') { // zip/gzip with a subtitle inside (often renamed to .srt by download sites): read it in memory
      const x = subs.unpack(buf, TEXT_SUB_EXTS);
      if (x.error) return { name, path: p, content: '', error: x.error };
      buf = x.data; ext2 = x.ext; inner = x.name; kind = subs.sniff(buf);
    }
    if (kind !== 'text' && !(kind === 'binary' && /^utf-16/.test(String(enc)))) return { name, path: p, content: '', error: kind }; // vobsub / pgs / archive / video / binary: said by what it really is
    const { text, encoding } = subs.decodeSubtitle(buf, enc);
    if (inner) { // unpacked from an archive: shown under the inner name, never written back next to the original
      if (ext2 === '.srt' || ext2 === '.vtt') return { name: inner, path: '', content: text, encoding, unpacked: true };
      if (!engine) return { name, path: p, content: '', error: 'engine' };
      const c2 = await engine.convertSubtitleText(text, ext2);
      return c2 ? { name: inner, path: '', content: c2, encoding, converted: true, unpacked: true } : { name, path: p, content: '', error: 'format' };
    }
    if (ext === '.srt' || ext === '.vtt') return { name, path: p, srcPath: p, content: text, encoding };
    if (!engine) return { name, path: p, content: '', error: 'engine' };
    const conv = await engine.convertSubtitleText(text, ext);
    return conv ? { name, path: '', srcPath: p, content: conv, encoding, converted: true } : { name, path: p, content: '', error: 'format' };
  } catch (err) { return { name, path: p, content: '', error: 'read' }; }
}
async function openSubtitle(e, dir, enc) {
  // start in the folder of the video that is playing (when it is a real local folder); otherwise the system default
  let defaultPath;
  try { if (typeof dir === 'string' && path.isAbsolute(dir) && fs.statSync(dir).isDirectory()) defaultPath = dir; } catch {}
  const r = await dialog.showOpenDialog(win, {
    ...(defaultPath ? { defaultPath } : {}),
    properties: ['openFile'],
    filters: [{ name: uiLang==='en' ? 'Subtitle files' : 'ملفات الترجمة', extensions: SUB_DIALOG_EXTS }]
  });
  if (r.canceled || !r.filePaths.length) return;
  const p = r.filePaths[0];
  send('subtitle:load', await loadSubFile(p, enc));
}

function getDecoderBinary(){return process.platform==='win32'?(app.isPackaged?path.join(process.resourcesPath,'ffmpeg','ffmpeg.exe'):path.join(__dirname,'..','vendor','ffmpeg','ffmpeg.exe')):(process.env.BPLUS_FFMPEG||'/usr/bin/ffmpeg');}
let engine, imgsubs;
app.whenReady().then(()=>{
 const binary=getDecoderBinary();
 const cache=path.join(app.getPath('temp'),'Bplus-offline-'+require('os').userInfo().username.replace(/[^a-z0-9]/gi,'_'));
 // BPLUS_MF_FORCE lets the Windows harness take the same path with a file this build could in
 // fact decode, so the switch itself is what gets exercised. It is never set in a shipped app.
 const mfForce=process.env.BPLUS_MF_FORCE==='1';
 console.log('edition: MF_EDITION='+MF_EDITION+' mfForce='+mfForce+' helper='+mfBinaryPath());
 engine=new OfflineEngine({binary,cache,onProgress:info=>send('media:preparation',info),mf:MF_EDITION,mfForce});
 // Converted files are session-only. Originals are never modified.
 engine.clear();
 imgsubs=new ImageSubs({binary,cache});
});
app.on('before-quit',()=>{try{imgsubs&&imgsubs.stopAll()}catch{}});
ipcMain.handle('media:prepare',(e,p,force,audioIdx,opts)=>engine.prepare(p,force,audioIdx,opts&&opts.sidecar===true?{sidecar:true}:null));

// The decode helper streams framed packets here and the renderer paints them.
const {MfBridge} = require('./mf-bridge');
let mfBridge = null;
ipcMain.handle('mf:open', async (_e, file) => {
  if (!MF_EDITION) throw new Error('MF_EDITION_OFF');
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('BAD_PATH');
  if (!mfBridge) mfBridge = new MfBridge({binary: mfBinaryPath(), send: p => { if (win && !win.isDestroyed()) win.webContents.send('mf:packet', p); }, onLog: line => { try { require('fs').appendFileSync(path.join(app.getPath('userData'), 'mf.log'), line + '\n'); } catch (e) {} }});
  try {
    return await mfBridge.open({file, startMs: 0});
  } catch (e) {
    console.log('mf:open failed', JSON.stringify({binary: mfBinaryPath(), exists: fs.existsSync(mfBinaryPath()), file, error: String(e && e.message), stderr: (mfBridge.lastStderr || '').slice(-800)}));
    throw e;
  }
});
// HEVC is not part of Windows: it needs Microsoft's HEVC extension, which is the paid package
// everywhere except on machines whose maker licensed it. The app says which case this machine is
// in instead of guessing, so "this device cannot decode it" is never the end of the story.
let hevcCache = null;
async function hevcStatus() {
  if (hevcCache) return hevcCache;
  const ps = 'Get-AppxPackage -Name Microsoft.HEVCVideoExtension* | Select-Object -First 1 -ExpandProperty Version';
  const r = await new Promise((resolve) => {
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
      { windowsHide: true, timeout: 20000 }, (err, out) => resolve({ ok: !err, version: String(out || '').trim() }));
  });
  hevcCache = { installed: !!r.version, version: r.version || null, probed: r.ok };
  return hevcCache;
}
ipcMain.handle('mf:hevc', () => hevcStatus());

ipcMain.on('mf:cmd', (_e, line) => {
  if (!mfBridge || typeof line !== 'string') return;
  if (line === 'play') mfBridge.play();
  else if (line === 'pause') mfBridge.pause();
  else if (line === 'quit') mfBridge.close();
  else if (line.startsWith('seek ')) mfBridge.seek(Number(line.slice(5)) || 0);
  else if (line.startsWith('rate ')) mfBridge.setRate(Number(line.slice(5)) || 1);
});
app.on('before-quit', () => { if (mfBridge) mfBridge.close(); });
ipcMain.handle('media:sidecar-start',(e,p,idx)=>typeof p==='string'&&path.isAbsolute(p)?engine.sidecarStart(p,idx):null);
ipcMain.handle('media:sidecar-read',(e,id,off,len)=>engine.sidecarRead(String(id),off,len));
ipcMain.handle('media:sidecar-stop',(e,id)=>engine.sidecarStop(id?String(id):undefined));
ipcMain.handle('media:probe',(e,p)=>typeof p==='string'&&path.isAbsolute(p)?engine.probe(p):null);
ipcMain.handle('media:extract-sub',(e,p,n)=>typeof p==='string'&&path.isAbsolute(p)?engine.extractSubtitle(p,n):null);
// Mini window: small, always on top, remembers the previous size and position.
let miniPrev=null;
ipcMain.handle('window:mini',(e,flag)=>{
 if(!win||win.isDestroyed())return false;
 if(flag&&!miniPrev){
  miniPrev={bounds:win.getBounds(),max:win.isMaximized(),top:win.isAlwaysOnTop(),minSize:win.getMinimumSize()};
  if(miniPrev.max)win.unmaximize();
  const wa=require('electron').screen.getDisplayMatching(win.getBounds()).workArea;
  win.setMinimumSize(320,200);const w=400,h=260;
  win.setBounds({x:wa.x+wa.width-w-16,y:wa.y+wa.height-h-16,width:w,height:h});win.setAlwaysOnTop(true);
 }else if(!flag&&miniPrev){
  const m=miniPrev;miniPrev=null;win.setMinimumSize(m.minSize[0],m.minSize[1]);win.setAlwaysOnTop(!!m.top);
  win.setBounds(m.bounds);if(m.max)win.maximize();
 }
 return !!miniPrev;
});
const imgOk=(p,ext)=>typeof p==='string'&&path.isAbsolute(p)&&(ext?IMG_SUB_EXTS.includes(path.extname(p).toLowerCase()):MEDIA_EXTS.includes(path.extname(p).toLowerCase()));
ipcMain.handle('media:imgsub-start',(e,p,n,external)=>{try{return imgsubs&&imgOk(p,external===true)?imgsubs.start(p,n,external===true):null}catch(err){return {error:String(err&&err.message||err)}}});
ipcMain.handle('media:imgsub-get',(e,id,from)=>{try{return imgsubs&&typeof id==='string'?imgsubs.get(id,from):null}catch{return null}});
ipcMain.handle('media:imgsub-stop',(e,id)=>{try{if(imgsubs&&typeof id==='string')imgsubs.stop(id)}catch{}return true});
ipcMain.handle('media:cancel',()=>engine.cancel());
ipcMain.handle('media:clear-cache',()=>engine.clear());
ipcMain.handle('media:open', openMedia);
ipcMain.handle('media:entries', (e, paths) => paths.map(mediaEntry));
// Same-format siblings of an opened file, natural-sorted. Read-only directory listing.
ipcMain.handle('media:siblings', (e, p, mode) => {
  try {
    const dir = path.dirname(p);
    const ext = path.extname(p).toLowerCase();
    if (!ext) return [mediaEntry(p)];
    // series: same name once digit runs are ignored (Show S01E02 matches Show S01E03); ext: same extension; all: any media file
    const shape = (f) => path.basename(f, path.extname(f)).toLowerCase().replace(/\d+/g, '#');
    const mine = shape(p);
    const keep = mode === 'all' ? (n) => MEDIA_EXTS.includes(path.extname(n).toLowerCase())
      : mode === 'series' ? (n) => path.extname(n).toLowerCase() === ext && shape(n) === mine
      : (n) => path.extname(n).toLowerCase() === ext;
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isFile() && keep(d.name))
      .map(d => d.name)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }))
      .map(f => mediaEntry(path.join(dir, f)));
  } catch { return [mediaEntry(p)]; }
});
ipcMain.handle('media:open-folder', openFolder);
// Pick media for a library without touching the playlist. kind: 'files' | 'folder'. Returns entries (snapshot of the files now).
ipcMain.handle('media:pick', async (e, kind) => {
  if (kind === 'folder') {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths.length) return [];
    const dir = r.filePaths[0];
    return fs.readdirSync(dir).filter(f => MEDIA_EXTS.includes(path.extname(f).toLowerCase()))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })).map(f => mediaEntry(path.join(dir, f)));
  }
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [
    { name: uiLang==='en' ? 'Media files' : 'ملفات الوسائط', extensions: MEDIA_EXTS.map(x => x.slice(1)) },
    { name: uiLang==='en' ? 'All files' : 'كل الملفات', extensions: ['*'] }] });
  return r.canceled ? [] : r.filePaths.map(mediaEntry);
});
ipcMain.handle('subtitle:open', openSubtitle);
ipcMain.handle('cover:extract', async (e, p) => {
 try {
  const bin = getDecoderBinary();
  if (!bin || !fs.existsSync(bin) || !p || !fs.existsSync(p)) return null;
  const dir = path.join(app.getPath('userData'), 'covers');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, 'cover-' + require('crypto').createHash('sha1').update(String(p)).digest('hex') + '.png');
  if (!fs.existsSync(out) || !fs.statSync(out).size) {
   await new Promise((resolve) => {
    require('child_process').execFile(bin, ['-y', '-v', 'error', '-i', p, '-an', '-vframes', '1', '-c:v', 'png', out], { timeout: 20000 }, () => resolve());
   });
  }
  if (fs.existsSync(out) && fs.statSync(out).size > 0) return pathToFileURL(out).href;
  try { fs.unlinkSync(out); } catch {}
  return null;
 } catch { return null; }
});
ipcMain.handle('app:about', () => send('menu:action', 'about'));
ipcMain.handle('subtitle:read', (e, p, enc) => (typeof p === 'string' && path.isAbsolute(p) && SUB_EXTS.includes(path.extname(p).toLowerCase())) ? loadSubFile(p, String(enc || 'auto')) : null);
ipcMain.handle('subtitle:save-shifted', (e, src, content) => {
  try {
    if (!src || typeof src !== 'string' || !path.isAbsolute(src) || !SUB_EXTS.includes(path.extname(src).toLowerCase()) || typeof content !== 'string' || content.length > 20e6) return null;
    const ext = path.extname(src);
    const out = path.join(path.dirname(src), path.basename(src, ext) + '.synced' + ext);
    if (path.resolve(out).toLowerCase() === path.resolve(src).toLowerCase()) return null;
    fs.writeFileSync(out, content, 'utf8');
    return path.basename(out);
  } catch (err) { return null; }
});
ipcMain.handle('subtitle:auto', async (e, videoPath, enc) => {
  const dir = path.dirname(videoPath);
  const base = path.basename(videoPath, path.extname(videoPath)).toLowerCase();
  try {
    const same = fs.readdirSync(dir).filter(f => SUB_EXTS.includes(path.extname(f).toLowerCase()) && path.basename(f, path.extname(f)).toLowerCase() === base)
      .sort((x, y) => (IMG_SUB_EXTS.includes(path.extname(x).toLowerCase()) ? 1 : 0) - (IMG_SUB_EXTS.includes(path.extname(y).toLowerCase()) ? 1 : 0));
    for (const f of same) {
      const r = await loadSubFile(path.join(dir, f), String(enc || 'auto'));
      if (r && !r.error) return r;
    }
  } catch (_) {}
  return null;
});

// Look for subtitle files that belong to a video: same folder plus Subs/Subtitles subfolders. Best match first.
ipcMain.handle('subtitle:find', async (e, videoPath, enc) => {
  try {
    const dir = path.dirname(videoPath);
    // letters and digits of any script; an empty name never matches anything
    const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const base = norm(path.basename(videoPath, path.extname(videoPath)));
    if (!base) return null;
    const dirs = [...new Set([dir, path.join(dir, 'Subs'), path.join(dir, 'Subtitles'), path.join(dir, 'subs')])];
    const cands = [];
    for (const d of dirs) {
      let files; try { files = fs.readdirSync(d); } catch { continue; }
      for (const f of files) {
        const ext = path.extname(f).toLowerCase();
        if (!SUB_EXTS.includes(ext)) continue;
        const n = norm(path.basename(f, ext));
        if (!n) continue;
        const score0 = n === base ? 3 : (n.startsWith(base) || base.startsWith(n) ? 2 : (n.includes(base) || base.includes(n) ? 1 : 0));
        if (!score0) continue;
        // text subtitles first (they follow the font/size/colour settings); picture subtitles only win when nothing text matches as well
        cands.push({ score: score0 + (IMG_SUB_EXTS.includes(ext) ? 0 : 1.5) + (ext === '.srt' || ext === '.vtt' ? 0.1 : 0), p: path.join(d, f) });
      }
    }
    cands.sort((x, y) => y.score - x.score);
    let firstErr = null;
    for (const c of cands.slice(0, 6)) { // a candidate that cannot be read does not stop the next one from being tried
      const r = await loadSubFile(c.p, String(enc || 'auto'));
      if (r && !r.error) return r;
      if (r && !firstErr) firstErr = r;
    }
    return firstErr;
  } catch { return null; }
});
// Web search in the default browser. Only a fixed https search URL is ever opened; the query is URL-encoded text.
ipcMain.handle('subtitle:web-search', (e, name) => {
  const q = String(name || '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]+/g, ' ').trim().slice(0, 200);
  if (!q) return false;
  shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(q + ' subtitles'));
  return true;
});

ipcMain.handle('snapshot:save', async (e, dataUrl, sourceName, playbackSeconds) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: snapshotFilename(sourceName, playbackSeconds),
    filters: [{ name: 'PNG', extensions: ['png'] }]
  });
  if (r.canceled || !r.filePath) { send('snapshot:saved', null); return; }
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  fs.writeFileSync(r.filePath, Buffer.from(base64, 'base64'));
  send('snapshot:saved', path.basename(r.filePath));
});

ipcMain.handle('system:defaults', () => process.platform === 'win32' ? shell.openExternal('ms-settings:defaultapps') : Promise.resolve('Windows only'));
ipcMain.handle('system:info', () => ({ platform: process.platform, installed: !process.env.PORTABLE_EXECUTABLE_FILE && app.isPackaged }));


let trayOn=false, tray=null;
function destroyTray(){if(tray){try{tray.destroy()}catch(e){}tray=null}}
function restoreFromTray(){destroyTray();if(win){win.show();if(win.isMinimized())win.restore();win.focus()}}
async function hideToTray(){
  if(!win||tray)return;
  try{
    const img=await app.getFileIcon(process.execPath,{size:'small'});
    tray=new Tray(img);tray.setToolTip('B+ Media Player (Windows)');
    tray.on('click',restoreFromTray);tray.on('double-click',restoreFromTray);
    tray.setContextMenu(Menu.buildFromTemplate([{label:uiLang==='en'?'Open B+':'فتح B+',click:restoreFromTray},{label:uiLang==='en'?'Exit':'خروج',click:()=>{destroyTray();app.quit()}}]));
    win.hide();
  }catch(e){destroyTray();if(win&&!win.isVisible())win.show()}
}
ipcMain.handle('tray:set',(e,flag)=>{trayOn=!!flag;if(!trayOn&&tray)restoreFromTray();return trayOn});
ipcMain.on('win:min', () => win && win.minimize());
ipcMain.on('win:max-toggle', () => { if (win) { win.isMaximized() ? win.unmaximize() : win.maximize(); } });
ipcMain.on('win:close', () => win && win.close());
ipcMain.on('win:progress', (e, v, paused) => { try { if (win && !win.isDestroyed()) win.setProgressBar(typeof v === 'number' && v >= 0 ? Math.min(1, v) : -1, { mode: paused ? 'paused' : 'normal' }); } catch (_) {} });

ipcMain.on('test:result', (e, result) => {
  console.log('TEST_RESULT ' + JSON.stringify(result));
  app.exit(result && result.ok ? 0 : 1);
});

function createWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 720,
    minWidth: 680,
    minHeight: 440,
    frame: false,
    backgroundColor: '#0e0e11',
    title: 'B+ Media Player (Windows)',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  win.on('enter-full-screen',()=>send('window:fullscreen-changed',true));
  win.on('leave-full-screen',()=>send('window:fullscreen-changed',false));
  win.on('minimize', () => { if (trayOn) hideToTray(); });
  win.on('closed', () => destroyTray());
  // The player window never talks to the network. Main-process requests (no webContentsId) to the
// GitHub update hosts are allowed: the blanket block used to cancel our own updater (ERR_BLOCKED_BY_CLIENT).
  const UPD_HOSTS = /^(?:api\.github\.com|github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|github-releases\.githubusercontent\.com)$/i;
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, cb) => {
    let ok = false;
    try { const u = new URL(details.url); ok = u.protocol === 'https:' && UPD_HOSTS.test(u.hostname) && (details.webContentsId == null); } catch (e) {}
    cb({ cancel: !ok });
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { if(process.env.BPLUS_BENCH) console.log('STARTUP_MS '+Math.round(performance.now()-startupAt)); });
  win.webContents.on('did-start-loading',()=>{rendererReady=false;});
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    if (process.env.BPLUS_TEST && process.env.BPLUS_TEST_FILES) {
      send('test:run', JSON.parse(process.env.BPLUS_TEST_FILES).map(mediaEntry));
    } else if (process.env.BPLUS_DEMO && process.env.BPLUS_TEST_FILES) {
      send('playlist:add', JSON.parse(process.env.BPLUS_TEST_FILES).map(mediaEntry));
    } else { flushExternal(); }
  });
}

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
else {
  app.on('second-instance', (e, argv, cwd) => {
    queueExternal(parseMediaArguments(argv,cwd));
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('open-file',(e,p)=>{e.preventDefault();queueExternal([p]);});
  app.whenReady().then(()=>{createWindow();require('electron').nativeTheme.on('updated',()=>send('theme:changed',require('electron').nativeTheme.shouldUseDarkColors?'dark':'light'));});
}
app.on('before-quit',()=>{if(engine)engine.clear();});
app.on('window-all-closed', () => app.quit());
