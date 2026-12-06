/* Play-at-once audio. For an mkv whose picture Chromium can show but whose audio it cannot decode (AC3, DTS...),
   the original file plays right away and the sound arrives from a second, hidden audio element.
   The video element is the clock: the audio follows its play, pause, seek, speed and volume.
   The audio itself is encoded in the background by ffmpeg into a growing fragmented MP4 that is fed to a MediaSource. */
(()=>{
const side=new Audio();side.preload='auto';side.hidden=true;side.setAttribute('aria-hidden','true');
const MIME='audio/mp4; codecs="mp4a.40.2"',AHEAD=90,KEEP=30,CHUNK=524288;
let S=null;
const SC=window.BPLUS_SC={el:side,onfail:null,get active(){return !!S},state(){return S?{cached:!!S.cached,frags:S.index.length,appended:S.nextIdx,done:S.done,notReady:!!S.notReadySince}:null}};
const rd=async(id,off,len)=>{const r=await window.bplus.sidecarRead(id,off,len);if(!r)throw Error('GONE');return {data:new Uint8Array(r.data||[]),size:r.size,done:r.done,failed:r.failed}};
const u32=(b,o)=>((b[o]*16777216)+(b[o+1]<<16)+(b[o+2]<<8)+b[o+3]);
const tag=(b,o)=>String.fromCharCode(b[o],b[o+1],b[o+2],b[o+3]);
const find=(b,t)=>{for(let i=4;i+4<=b.length;i++)if(b[i]===t.charCodeAt(0)&&b[i+1]===t.charCodeAt(1)&&b[i+2]===t.charCodeAt(2)&&b[i+3]===t.charCodeAt(3))return i;return -1};
const once=(el,ev)=>new Promise(r=>el.addEventListener(ev,r,{once:true}));
function L2(ar,en){return typeof L==='function'?L(ar,en):en}
function fail(why){const cb=SC.onfail;stop();if(cb)cb(why)}
function hasData(t){const b=side.buffered;for(let i=0;i<b.length;i++)if(t>=b.start(i)-0.1&&t<b.end(i)-0.05)return true;return false}
// Walk the growing file box by box. Each moof+mdat pair becomes one index entry {off,end,t}; mdat bodies are skipped, never read.
async function scan(s){
 for(;;){
  if(s.stopped)return;
  const r=await rd(s.id,s.scanOff,16);s.done=r.done;
  if(r.failed&&r.size<=s.scanOff){s.failed=true;return}
  if(r.data.length<8)return;
  const size=u32(r.data,0),type=tag(r.data,4);
  if(size<8)throw Error('BAD_BOX');
  if(r.size<s.scanOff+size)return;
  if(type==='moof'){
   const m=await rd(s.id,s.scanOff,size);
   if(s.initEnd==null){
    s.initEnd=s.scanOff;const init=await rd(s.id,0,s.initEnd);s.init=init.data;
    const i=find(init.data,'mdhd');s.ts=48000;if(i>0){const v=init.data[i+4];s.ts=u32(init.data,i+4+(v===1?20:12))||48000}
   }
   const i=find(m.data,'tfdt');let t=0;if(i>0){const v=m.data[i+4];t=(v===1?u32(m.data,i+8)*4294967296+u32(m.data,i+12):u32(m.data,i+8))/s.ts}
   s.pend={off:s.scanOff,t};s.scanOff+=size;
  }else if(type==='mdat'){
   if(s.pend){s.index.push({off:s.pend.off,end:s.scanOff+size,t:s.pend.t});s.pend=null}
   s.scanOff+=size;
  }else{
   // Do not step over a box that is still being written.
   s.scanOff+=size;
  }
 }
}
async function waitIdle(sb){if(sb.updating)await once(sb,'updateend')}
async function append(s,bytes){
 const sb=s.sb;await waitIdle(sb);
 try{sb.appendBuffer(bytes)}catch(e){
  if(e&&e.name==='QuotaExceededError'){const c=player.currentTime;try{sb.remove(0,Math.max(0,c-5));await once(sb,'updateend');sb.appendBuffer(bytes)}catch(_){return false}}else return false;
 }
 await once(sb,'updateend');return true;
}
async function pump(s){
 if(s.busy||s.stopped||!s.sb)return;
 s.busy=true;
 try{
  await scan(s);
  if(s.stopped)return;
  if(s.failed&&!s.index.length){fail('CONVERSION_FAILED');return}
  if(!s.index.length||s.ms.readyState!=='open')return;
  const sb=s.sb,cur=player.currentTime||0;
  if(!s.started){await append(s,s.init);s.started=true}
  if(s.resetTo!=null){
   const t=s.resetTo;s.resetTo=null;
   let k=-1;for(let i=0;i<s.index.length;i++){if(s.index[i].t<=t)k=i;else break}
   const last=s.index[s.index.length-1];
   if(k>=0&&!(k===s.index.length-1&&t>last.t+1.5)){
    await waitIdle(sb);try{sb.remove(0,Infinity);await once(sb,'updateend')}catch(e){}
    s.nextIdx=Math.max(0,k-1);
    side.currentTime=t;
   }
  }
  const total=s.total;if(total>0&&isFinite(s.ms.duration)&&s.ms.duration<total&&!sb.updating){try{s.ms.duration=total}catch(e){}}
  let guard=0;
  while(!s.stopped&&s.resetTo==null&&s.nextIdx<s.index.length&&s.index[s.nextIdx].t<=(player.currentTime||0)+AHEAD&&guard++<40){
   const a=s.index[s.nextIdx];let k=s.nextIdx+1;
   while(k<s.index.length&&s.index[k].t<=(player.currentTime||0)+AHEAD&&s.index[k].end-a.off<CHUNK)k++;
   const last=s.index[k-1];
   const r=await rd(s.id,a.off,last.end-a.off);
   if(s.stopped||s.resetTo!=null)break;
   if(r.data.length!==last.end-a.off)break;
   if(!(await append(s,r.data)))break;
   s.nextIdx=k;
  }
  const c2=player.currentTime||0;
  if(c2-KEEP>5&&!sb.updating&&!s.busyRemove&&side.buffered.length&&side.buffered.start(0)<c2-KEEP-5){try{sb.remove(0,c2-KEEP)}catch(e){}}
 }catch(e){if(!s.stopped&&!(e&&e.message==='GONE'))fail(String(e&&e.message||e))}
 finally{s.busy=false}
}
function sync(){
 const s=S;if(!s||s.stopped)return;
 const v=player;
 side.volume=v.volume;side.muted=v.muted;
 const want=!v.paused&&!v.ended&&v.readyState>=3&&!v.seeking;
 if(!want){if(!side.paused)side.pause();s.notReadySince=0;return}
 const t=v.currentTime;
 if(!hasData(t)&&!(s.cached&&side.readyState>=2)){
  if(!side.paused)side.pause();
  if(!s.notReadySince)s.notReadySince=Date.now();
  else if(Date.now()-s.notReadySince>1500&&Date.now()-(s.lastNote||0)>8000){s.lastNote=Date.now();showOsd(L2('الصوت قيد التجهيز…','Audio is still being prepared…'))}
  return;
 }
 s.notReadySince=0;
 const d=side.currentTime-t,ad=Math.abs(d);
 if(ad>0.25&&Date.now()-(s.lastJump||0)>600){s.lastJump=Date.now();side.currentTime=t}
 const rate=v.playbackRate||1;
 side.playbackRate=rate*((ad>0.04&&ad<=0.25)?(d>0?0.97:1.03):1);
 if(side.paused)side.play().catch(()=>{});
}
function onSeek(){
 const s=S;if(!s)return;
 const t=player.currentTime||0;
 if(s.cached||!s.sb){side.currentTime=t;return}
 if(hasData(t)&&hasData(t+0.5)){side.currentTime=t}
 else{s.resetTo=t;side.pause()}
 pump(s);
}
function stop(){
 const s=S;if(!s)return;
 S=null;s.stopped=true;clearInterval(s.timer);
 try{window.bplus.sidecarStop(s.id)}catch(e){}
 try{side.pause();side.removeAttribute('src');side.load()}catch(e){}
 if(s.url)try{URL.revokeObjectURL(s.url)}catch(e){}
}
async function start(p,idx,total){
 stop();
 const s=S={id:null,index:[],scanOff:0,initEnd:null,init:null,ts:48000,pend:null,nextIdx:0,total:total||0,cached:false,sb:null,ms:null,url:null,busy:false,stopped:false,started:false,resetTo:null,done:false};
 try{
  const r=await window.bplus.sidecarStart(p,idx);
  if(S!==s){if(r&&r.id)try{window.bplus.sidecarStop(r.id)}catch(e){}return}
  if(!r)throw Error('NO_SIDECAR');
  s.id=r.id;
  if(r.cached){s.cached=true;side.src=r.url;side.load()}
  else{
   if(!window.MediaSource||!MediaSource.isTypeSupported(MIME))throw Error('NO_MSE');
   s.ms=new MediaSource();s.url=URL.createObjectURL(s.ms);side.src=s.url;
   await once(s.ms,'sourceopen');if(S!==s)return;
   s.sb=s.ms.addSourceBuffer(MIME);
   s.resetTo=player.currentTime||0;
  }
  s.timer=setInterval(()=>{sync();pump(s)},250);
  sync();pump(s);
  if(s.cached)side.currentTime=player.currentTime||0;
 }catch(e){if(S===s)fail(String(e&&e.message||e))}
}
SC.start=start;SC.stop=stop;
['play','playing','pause','waiting','ratechange','volumechange','ended','stalled','canplay'].forEach(ev=>player.addEventListener(ev,()=>{if(S)sync()}));
player.addEventListener('seeking',onSeek);player.addEventListener('seeked',()=>{if(S){sync();pump(S)}});
player.addEventListener('emptied',()=>stop());
window.addEventListener('beforeunload',()=>{try{stop()}catch(e){}});
})();
