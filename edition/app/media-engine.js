// Offline helper process. No shell, no remote inputs, no HTTP listener.
const {spawn}=require('child_process');
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const {pathToFileURL}=require('url');
const extensions=['mp4','m4v','mov','webm','ogv','ogg','mp3','flac','wav','aac','mkv','avi','wmv','flv','m4a','wma','mpeg','mpg','m2v','mts','m2ts','ts','vob','3gp','3g2','asf','divx','f4v','opus','aiff','aif','ape','ac3','dts','amr','alac','mka','mp2','oga','weba'];
class OfflineEngine{
 constructor({binary,cache,onProgress=()=>{},mf=false,mfForce=false}){this.binary=binary;this.cache=cache;this.onProgress=onProgress;this.job=null;this.serial=0;this.side=new Map();this.sideSerial=0;this.mf=mf;this.mfForce=mfForce;}
 cancel(){this.serial++;if(this.job){this.job.kill();this.job=null;}}
 async prepare(input,force=false,audioIdx=0,opts=null){
  audioIdx=Math.max(0,Math.min(31,parseInt(audioIdx,10)||0));
  this.cancel();const serial=this.serial;
  const st=fs.statSync(input);if(!st.isFile())throw Error('NOT_A_FILE');
  if(!extensions.includes(path.extname(input).slice(1).toLowerCase()))throw Error('UNSUPPORTED_EXTENSION');
  const key=crypto.createHash('sha256').update(path.resolve(input)+'\0'+st.size+'\0'+st.mtimeMs+(audioIdx?'\0a'+audioIdx:'')).digest('hex');
  fs.mkdirSync(this.cache,{recursive:true});
  // Fast path: containers Chromium demuxes natively play immediately; a decode
  // failure in the renderer re-invokes prepare with force for probe + convert.
  const nativeContainer=['mp4','m4v','mov','webm','ogv','ogg','mp3','flac','wav','aac','m4a','opus','oga','weba'].includes(path.extname(input).slice(1).toLowerCase());
  // The harness asks for the Windows path before this fast path can claim the file.
  if(this.mfForce&&!force&&!audioIdx){this.onProgress({state:'idle'});return {url:pathToFileURL(input).href,converted:false,needsMf:true};}
  if(!force&&!audioIdx&&nativeContainer){this.onProgress({state:'idle'});return {url:pathToFileURL(input).href,converted:false};}
  // Read stream headers only, then choose native playback or local conversion.
  this.onProgress({state:'probing',name:path.basename(input),seconds:0});
  const metadata=await this.run(['-hide_banner','-nostdin','-protocol_whitelist','file,pipe,data','-i',input],serial,true);
  if(serial!==this.serial)throw Error('CANCELED');
  // Embedded cover art is an attached picture, not a video track: never let it
  // block direct playback or enter the converted file.
  const videoStreams=[...metadata.matchAll(/^\s*Stream #.*Video:\s*(\w+)[^\n]*$/gm)].map(m=>({codec:m[1],attached:/\(attached pic\)/.test(m[0]),line:m[0]}));
  const video=(videoStreams.find(s=>!s.attached)||{}).codec;
  const audioCodecs=[...metadata.matchAll(/^\s*Stream #.*Audio:\s*(\w+)/gm)].map(m=>m[1]);
  if(audioIdx>=audioCodecs.length)audioIdx=0;
  const audio=audioCodecs[audioIdx];
  if(!video&&!audio)throw Error('NO_READABLE_STREAM');
  const dur=/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(metadata);const total=dur?(+dur[1])*3600+(+dur[2])*60+parseFloat(dur[3]):0;
  const vline=(videoStreams.find(s=>!s.attached)||{}).line||'';const dm=/,\s*(\d{2,5})x(\d{2,5})/.exec(vline);const oddSize=!dm||(+dm[1])%2===1||(+dm[2])%2===1;
  // h264 that Chromium cannot show (10-bit, 4:2:2, 4:4:4) must be re-encoded, not copied.
  const needsEncode=video==='h264'&&/yuv4(?:22|44)p|p10|p12|10le|12le/.test(vline);
  const nativeVideo=!video||['h264','vp8','vp9','av1','theora'].includes(video);
  const nativeAudio=!audio||['aac','mp3','flac','opus','vorbis','pcm_s16le','pcm_s24le','pcm_f32le','mp2'].includes(audio);
  // mkv is demuxed natively by Chromium, but it is only played directly after the probe says its codecs are native too (an AC3 or DTS track would play silent).
  const directOk=nativeContainer||path.extname(input).slice(1).toLowerCase()==='mkv';
  // The harness runs this tree on a stock Electron that can decode H.264 itself, so it asks for
  // the Windows path explicitly; a shipped edition only reaches it for files it cannot play.
  if(this.mfForce&&!force){this.onProgress({state:'idle'});return {url:pathToFileURL(input).href,converted:false,needsMf:true};}
  if(!force&&!audioIdx&&directOk&&nativeVideo&&nativeAudio&&!needsEncode){this.onProgress({state:'idle'});return {url:pathToFileURL(input).href,converted:false};}
  // Windows-decoder edition: this build carries no H.264/AAC decoder of its own, so a file it
  // cannot play is handed to Windows' decoders instead of being converted.
  if(this.mf&&!force){this.onProgress({state:'idle'});return {url:pathToFileURL(input).href,converted:false,needsMf:true};}
  const reencode=!!video&&(video!=='h264'||needsEncode);
  // Why the file cannot play as it is (shown on the preparing screen): the first thing that forced the conversion.
  const reason=(video&&!nativeVideo)?{kind:'video',codec:video}:(needsEncode?{kind:'video10',codec:video}:(!nativeAudio?{kind:'audio',codec:audio}:(audioIdx?{kind:'track',n:audioIdx+1}:(force?{kind:'forced'}:null))));
  const info0={name:path.basename(input),total,mode:video?(reencode?'encode':'copy'):'audio',reason};
  // Audio-only results stay in a plain audio file so every browser decodes them.
  const ext=video?'.mp4':(audio==='mp3'?'.mp3':'.mp4');
  const output=path.join(this.cache,key+ext);
  if(fs.existsSync(output)){this.onProgress({state:'idle'});return {url:pathToFileURL(output).href,converted:true,cached:true};}
  // Play-at-once mode: the picture is already native and every audio track is one Chromium cannot play
  // (so the original file stays silent by itself). The original plays now; the renderer asks for the audio
  // separately (sidecarStart). Only for mkv, and never when an audible native track could double the sound.
  const allSilent=audioCodecs.length>0&&audioCodecs.every(c=>!['aac','mp3','flac','opus','vorbis','pcm_s16le','pcm_s24le','pcm_f32le','mp2'].includes(c));
  if(opts&&opts.sidecar&&!force&&path.extname(input).slice(1).toLowerCase()==='mkv'&&video&&nativeVideo&&!needsEncode&&allSilent){
   this.onProgress({state:'idle'});
   return {url:pathToFileURL(input).href,converted:false,sidecar:{total,codec:audio,idx:audioIdx}};
  }
  this.onProgress({state:'converting',seconds:0,speed:0,...info0});
  const temp=path.join(this.cache,key+'.partial'+ext);
  try{
   // 0:V selects real video only; attached covers are excluded by the muxer too.
   const args=['-hide_banner','-nostdin','-y','-loglevel','error','-protocol_whitelist','file,pipe,data','-i',input,'-map','0:V:0?','-map','0:a:'+audioIdx+'?','-sn','-dn'];
   if(video)args.push(...(!reencode?['-c:v','copy']:[...(oddSize?['-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2']:[]),'-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p']));
   // Keep MP3 audio as an MP3 file; everything else becomes AAC in MP4.
   const copyAudio=audio==='aac'||audio==='mp3';
   // Fast AAC coder: about twice as quick to encode as the default one, no audible loss at this bitrate for playback.
   args.push(...(copyAudio?['-c:a','copy']:['-c:a','aac','-aac_coder','fast','-b:a','192k']));
   if(ext==='.mp4')args.push('-movflags','+faststart');
   args.push('-progress','pipe:1',temp);
   await this.run(args,serial,false,info0);
   if(serial!==this.serial)throw Error('CANCELED');
   fs.renameSync(temp,output);return {url:pathToFileURL(output).href,converted:true};
  }finally{try{fs.unlinkSync(temp)}catch{}if(serial===this.serial)this.onProgress({state:'idle'});}
 }
 run(args,serial,probe=false,info0=null){
  return new Promise((resolve,reject)=>{
   let child;try{child=spawn(this.binary,args,{windowsHide:true,stdio:['ignore','pipe','pipe']})}catch(e){reject(e);return}this.job=child;let error='',progress='';const t0=Date.now();
   child.stderr.on('data',b=>{error=(error+b.toString()).slice(-65536)});
   child.stdout.on('data',b=>{progress+=b.toString();let lines=progress.split('\n');progress=lines.pop();for(let line of lines){if(line.startsWith('out_time_us=')){const us=Number(line.slice(12));if(isFinite(us)&&us>=0&&info0){const sec=us/1000000,el=(Date.now()-t0)/1000;this.onProgress({state:'converting',seconds:sec,speed:el>1.5?sec/el:0,...info0});}}}});
   const timer=probe?setTimeout(()=>child.kill(),30000):null;
   child.once('error',()=>{clearTimeout(timer);reject(Error('ENGINE_MISSING'))});
   child.once('close',code=>{clearTimeout(timer);if(this.job===child)this.job=null;if(serial!==this.serial)reject(Error('CANCELED'));else if(probe)resolve(error);else if(code===0)resolve(error);else reject(Error(/No space left|not enough space/i.test(error)?'DISK_FULL':'CONVERSION_FAILED'));});
  });
 }
 // Read-only helpers. They never touch this.job, so a probe cannot cancel a running conversion.
 probe(input){
  return new Promise(resolve=>{
   let child,err='';try{child=spawn(this.binary,['-hide_banner','-nostdin','-protocol_whitelist','file,pipe,data','-i',input],{windowsHide:true,stdio:['ignore','ignore','pipe']})}catch(e){resolve(null);return}
   const timer=setTimeout(()=>child.kill(),20000);
   child.stderr.on('data',b=>{err=(err+b.toString()).slice(-262144)});
   child.once('error',()=>{clearTimeout(timer);resolve(null)});
   child.once('close',()=>{clearTimeout(timer);resolve(parseProbe(err))});
  });
 }
 extractSubtitle(input,n){
  return new Promise(resolve=>{
   n=Math.max(0,Math.min(63,parseInt(n,10)||0));
   fs.mkdirSync(this.cache,{recursive:true});
   const out=path.join(this.cache,'sub-'+crypto.randomBytes(6).toString('hex')+'.srt');
   let child;try{child=spawn(this.binary,['-hide_banner','-nostdin','-y','-loglevel','error','-protocol_whitelist','file,pipe,data','-i',input,'-map','0:s:'+n,'-f','srt',out],{windowsHide:true,stdio:'ignore'})}catch(e){resolve(null);return}
   const timer=setTimeout(()=>child.kill(),60000);
   const done=()=>{clearTimeout(timer);let t=null;try{t=fs.readFileSync(out,'utf8')}catch{}try{fs.unlinkSync(out)}catch{}resolve(t&&t.trim()?t:null)};
   child.once('error',done);child.once('close',done);
  });
 }
 // Audio-only companion for play-at-once: ffmpeg writes a fragmented MP4 (AAC) that the renderer reads while it grows.
 sidecarStart(input,audioIdx=0){
  audioIdx=Math.max(0,Math.min(31,parseInt(audioIdx,10)||0));
  const st=fs.statSync(input);if(!st.isFile())throw Error('NOT_A_FILE');
  if(!extensions.includes(path.extname(input).slice(1).toLowerCase()))throw Error('UNSUPPORTED_EXTENSION');
  this.sidecarStop();
  const key=crypto.createHash('sha256').update(path.resolve(input)+'\0'+st.size+'\0'+st.mtimeMs+'\0side'+audioIdx).digest('hex');
  fs.mkdirSync(this.cache,{recursive:true});
  const final=path.join(this.cache,key+'.side.mp4'),temp=path.join(this.cache,key+'.side.partial.mp4');
  const id='s'+(++this.sideSerial);
  if(fs.existsSync(final)){const e={id,file:final,done:true,failed:false,child:null};this.side.set(id,e);return {id,cached:true,url:pathToFileURL(final).href};}
  try{fs.unlinkSync(temp)}catch{}
  const e={id,file:temp,final,done:false,failed:false,child:null};
  const args=['-hide_banner','-nostdin','-y','-loglevel','error','-protocol_whitelist','file,pipe,data','-i',input,'-map','0:a:'+audioIdx+'?','-vn','-sn','-dn','-c:a','aac','-aac_coder','fast','-b:a','192k','-ac','2','-movflags','+frag_keyframe+empty_moov+default_base_moof','-frag_duration','1000000','-f','mp4',temp];
  let child;try{child=spawn(this.binary,args,{windowsHide:true,stdio:['ignore','ignore','ignore']})}catch(err){throw Error('ENGINE_MISSING')}
  e.child=child;this.side.set(id,e);
  child.once('error',()=>{e.failed=true;e.done=true;e.child=null;});
  child.once('close',code=>{e.child=null;if(e.stopped)return;if(code===0){try{fs.renameSync(temp,final);e.file=final}catch{}e.done=true}else{e.failed=true;e.done=true}});
  return {id,cached:false};
 }
 sidecarRead(id,offset,len){
  const e=this.side.get(id);if(!e)return null;
  offset=Math.max(0,Math.floor(Number(offset))||0);len=Math.max(0,Math.min(4194304,Math.floor(Number(len))||0));
  let size=0,data=Buffer.alloc(0);
  try{const fd=fs.openSync(e.file,'r');try{size=fs.fstatSync(fd).size;if(len>0&&offset<size){data=Buffer.alloc(Math.min(len,size-offset));fs.readSync(fd,data,0,data.length,offset)}}finally{fs.closeSync(fd)}}catch{}
  return {data,size,done:e.done,failed:e.failed};
 }
 sidecarStop(id){
  for(const [k,e] of this.side){if(id&&k!==id)continue;e.stopped=true;if(e.child){try{e.child.kill()}catch{}e.child=null}if(!e.done&&e.file&&/\.partial\.mp4$/.test(e.file)){const f=e.file;setTimeout(()=>{try{fs.unlinkSync(f)}catch{}},300)}this.side.delete(k)}
 }

 // Convert a plain-text subtitle (ass, ssa, MicroDVD sub, smi) to srt. The text is already UTF-8 decoded by the caller.
 // Text subtitle formats the player cannot read directly are converted to SubRip. ffmpeg reads most of them; sbv and ttml/dfxp are converted in code.
 async convertSubtitleText(text,ext){
  ext=String(ext||'').toLowerCase();
  if(ext==='.sbv')return sbvToSrt(text);
  if(/^\.(ttml|dfxp|xml|itt)$/.test(ext))return ttmlToSrt(text);
  const fm=SUB_FORMATS[ext];if(!fm)return null;
  for(const f of fm){const r=await this.convertWith(text,ext,f);if(r)return /^\.(lrc|vpl|rt|txt)$/.test(ext)?tidySrt(r):r}
  return null;
 }
 convertWith(text,ext,fmt){
  return new Promise(resolve=>{
   fs.mkdirSync(this.cache,{recursive:true});
   const id=crypto.randomBytes(6).toString('hex');
   const inp=path.join(this.cache,'subin-'+id+ext),out=path.join(this.cache,'subout-'+id+'.srt');
   try{fs.writeFileSync(inp,text,'utf8')}catch{resolve(null);return}
   let child;try{child=spawn(this.binary,['-hide_banner','-nostdin','-y','-loglevel','error','-sub_charenc','UTF-8','-protocol_whitelist','file','-f',fmt,'-i',inp,'-f','srt',out],{windowsHide:true,stdio:'ignore'})}catch(e){try{fs.unlinkSync(inp)}catch{}resolve(null);return}
   const timer=setTimeout(()=>child.kill(),30000);
   const done=()=>{clearTimeout(timer);let t=null;try{t=fs.readFileSync(out,'utf8')}catch{}try{fs.unlinkSync(inp)}catch{}try{fs.unlinkSync(out)}catch{}resolve(t&&/-->/.test(t)?t:null)};
   child.once('error',done);child.once('close',done);
  });
 }

 clear(){this.cancel();this.sidecarStop();try{fs.rmSync(this.cache,{recursive:true,force:true});fs.mkdirSync(this.cache,{recursive:true});return true}catch{return false}}
}

// extension -> ffmpeg demuxers to try, in order (a .sub file can be one of several text formats)
const SUB_FORMATS={'.ass':['ass'],'.ssa':['ass'],'.smi':['sami'],'.sami':['sami'],'.sub':['microdvd','subviewer','subviewer1','vplayer','mpl2','mpsub','aqtitle','pjs','jacosub','stl'],
 '.lrc':['lrc'],'.jss':['jacosub'],'.js':['jacosub'],'.rt':['realtext'],'.mpl':['mpl2'],'.mpsub':['mpsub'],'.pjs':['pjs'],'.aqt':['aqtitle'],'.stl':['stl'],'.vpl':['vplayer'],'.txt':['vplayer','mpl2','subviewer','microdvd']};
// Formats that only carry start times (lyrics, VPlayer, RealText): drop empty lines, end each line when the next starts, cap a runaway last line
function tidySrt(srt){
 const cues=[];
 for(const blk of String(srt).replace(/\r/g,'').split(/\n{2,}/)){
  const m=/^\s*\d*\s*\n?(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)\s*\n([\s\S]*)$/.exec(blk);
  if(!m||!m[9].trim())continue;
  cues.push({s:(+m[1])*3600+(+m[2])*60+(+m[3])+(+m[4])/1000,e:(+m[5])*3600+(+m[6])*60+(+m[7])+(+m[8])/1000,t:m[9].trim()});
 }
 cues.forEach((c,i)=>{const nx=cues[i+1];if(c.e-c.s>60)c.e=c.s+5;if(nx&&c.e>nx.s)c.e=nx.s;if(!(c.e>c.s))c.e=c.s+2});
 return cues.length?cues.map((c,i)=>(i+1)+'\n'+srtTime(c.s)+' --> '+srtTime(c.e)+'\n'+c.t+'\n').join('\n'):null;
}
function pad(n,l){return String(n).padStart(l,'0')}
function srtTime(sec){sec=Math.max(0,sec);const ms=Math.round(sec*1000);return pad(Math.floor(ms/3600000),2)+':'+pad(Math.floor(ms/60000)%60,2)+':'+pad(Math.floor(ms/1000)%60,2)+','+pad(ms%1000,3)}
// YouTube SBV: "0:00:01.000,0:00:03.000" then the text
function sbvToSrt(text){
 const out=[];let n=0;
 for(const blk of String(text).replace(/^\uFEFF/,'').replace(/\r/g,'').split(/\n{2,}/)){
  const m=/^\s*(\d+):(\d+):(\d+)[.,](\d+)\s*,\s*(\d+):(\d+):(\d+)[.,](\d+)\s*\n([\s\S]*)$/.exec(blk);
  if(!m)continue;
  const t=(h,mi,s,f)=>(+h)*3600+(+mi)*60+(+s)+parseFloat('0.'+f);
  out.push((++n)+'\n'+srtTime(t(m[1],m[2],m[3],m[4]))+' --> '+srtTime(t(m[5],m[6],m[7],m[8]))+'\n'+m[9].trim()+'\n');
 }
 return out.length?out.join('\n'):null;
}
function xmlText(s){
 return s.replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(x,d)=>String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi,(x,d)=>String.fromCodePoint(parseInt(d,16))).replace(/&amp;/g,'&').replace(/[ \t]*\n[ \t]*/g,'\n').trim();
}
// TTML / DFXP / iTT: clock times "00:00:01.500", offset times "1.5s" / "1500ms" / ticks are handled; "f" frames use frameRate or 30
function ttmlToSrt(text){
 const tt=String(text);
 const tick=(/ttp:tickRate="(\d+)"/.exec(tt)||[])[1];
 const fr=parseFloat((/ttp:frameRate="([\d.]+)"/.exec(tt)||[])[1])||30;
 const par=(v)=>{
  if(v==null)return null;v=v.trim();let m;
  if((m=/^(\d+):(\d+):(\d+)(?:[.,](\d+))?(?::(\d+))?$/.exec(v)))return (+m[1])*3600+(+m[2])*60+(+m[3])+(m[4]?parseFloat('0.'+m[4]):0)+(m[5]?(+m[5])/fr:0);
  if((m=/^([\d.]+)(h|ms|s|m|f|t)$/.exec(v))){const x=parseFloat(m[1]);return ({h:x*3600,m:x*60,s:x,ms:x/1000,f:x/fr,t:x/(tick?+tick:10000000)})[m[2]]}
  return null;
 };
 const out=[];let n=0,m;const re=/<p\b([^>]*?)(?:\/>|>([\s\S]*?)<\/p>)/gi;
 while((m=re.exec(tt))){
  const at=(k)=>{const r=new RegExp('\\b'+k+'="([^"]*)"').exec(m[1]);return r?r[1]:null};
  const b=par(at('begin'));let e=par(at('end'));const d=par(at('dur'));
  if(b==null)continue;if(e==null&&d!=null)e=b+d;if(e==null)continue;
  const body=xmlText(m[2]||'');if(!body)continue;
  out.push((++n)+'\n'+srtTime(b)+' --> '+srtTime(e)+'\n'+body+'\n');
 }
 return out.length?out.join('\n'):null;
}
function parseProbe(text){
 const res={duration:0,fps:0,audio:[],subs:[],chapters:[]};
 const d=/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);if(d)res.duration=(+d[1])*3600+(+d[2])*60+parseFloat(d[3]);
 let cur=null,inMeta=false,ch=null;
 for(const line of String(text).split(/\r?\n/)){
  let m;
  if((m=/^\s*Stream #\d+:\d+(?:\[[^\]]*\])?(?:\(([^)]*)\))?[^:]*:\s*(Video|Audio|Subtitle):\s*([\w\-]+)(.*)$/.exec(line))){
   ch=null;const kind=m[2],lang=(m[1]&&m[1]!=='und')?m[1]:'',codec=m[3],rest=m[4]||'';
   if(kind==='Audio'){const c=/,\s*(mono|stereo|5\.1(?:\([^)]*\))?|7\.1|2\.1|quad|\d+ channels)/.exec(rest);cur={n:res.audio.length,lang,title:'',codec,ch:c?c[1].replace(/\(.*\)/,''):'',def:/\(default\)/.test(line)};res.audio.push(cur)}
   else if(kind==='Subtitle'){cur={n:res.subs.length,lang,title:'',codec,text:!/dvd_subtitle|hdmv_pgs|dvb_subtitle|xsub|pgssub/.test(codec),def:/\(default\)/.test(line)};res.subs.push(cur)}
   else{cur=null;if(!res.fps&&!/attached pic/.test(line)){const f=/,\s*([\d.]+)\s*fps/.exec(rest);if(f)res.fps=parseFloat(f[1])}}
   continue;
  }
  if((m=/^\s*Chapter #\d+:\d+:\s*start\s*([\d.]+),\s*end\s*([\d.]+)/.exec(line))){ch={start:parseFloat(m[1]),end:parseFloat(m[2]),title:''};res.chapters.push(ch);cur=null;continue}
  if((m=/^\s+title\s*:\s*(.*)$/.exec(line))){const t=m[1].trim().slice(0,120);if(ch&&!ch.title)ch.title=t;else if(cur&&!cur.title)cur.title=t;continue}
 }
 return res;
}
module.exports={OfflineEngine,extensions,parseProbe,sbvToSrt,ttmlToSrt};
