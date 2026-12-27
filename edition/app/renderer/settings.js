/* B+ settings: stored on this device only. No network services. */
(() => {
 const defaults={brightness:100,contrast:100,saturation:100,hue:0,boost:100,bass:0,mid:0,treble:0,autoplay:true,autoNext:true,autoHideBar:false,loop:false,seekStep:5,autoSub:true,subEnc:'auto',subFont:'Cairo',subSize:28,subColor:'#ffffff',subBack:false,subAuto:false,subStroke:1.5,subStrokeColor:'#000000',subOpacity:100,subBackOpacity:72,subDelay:0,subBottom:6,subSaveShifted:false,subSide:4,accent:'#4c88c8',language:'ar',recentOn:true,lastOpenOn:false,resumeOn:true,trayMin:false,recentMax:10,playlist:false,rate:1,fit:'contain',shortcutPlay:'Space',shortcutFull:'f',shortcutFsCycle:'Enter',shortcutMute:'m',shortcutNext:'PageDown',shortcutPrev:'PageUp',shortcutStop:'s',shortcutSub:'t',shortcutSubEarlier:'g',shortcutSubLater:'h',shortcutPlaylist:'p',shortcutSettings:',',shortcutSnapshot:'v',shortcutSlower:'z',shortcutFaster:'x',shortcutNormal:'c',shortcutSeekForward:'ArrowRight',shortcutSeekBack:'ArrowLeft',shortcutVolumeUp:'ArrowUp',shortcutVolumeDown:'ArrowDown',theme:'system',opacity:100,vizStyle:'cover',vizSize:'small',thumbPreview:false,updateAuto:true,updatePre:false,iconStyle:'phosphor-fill',siblings:'off',lastSection:'general',alwaysOnTop:false,sortBy:'name',sortDir:1,shade:-1,eqPreset:'custom',normalize:false,dblAction:'fullscreen',midMute:true,perFileVideo:false,playlistKeep:true,rememberTracks:true,titleMode:'video',titleWidth:85,topTitle:'both',tbRecent:true,tbOpen:true,tbPin:true,tbPurefs:true,tbOpacity:false,tbSnap:false,tbMini:false,tbAutoHide:true,tbSubs:false,tbPl:false,tbSpeed:false,tbAB:false,tbOrder:['subs','pl','speed','ab','opacity','snap','mini','recent','open','pin','autohide','purefs']};
 const keyChoices=['Space','Enter','f','m','p','k','s','t','c',',','n','b','v','z','x','PageDown','PageUp','ArrowRight','ArrowLeft','ArrowUp','ArrowDown'];
 let stored={};try{const raw=localStorage.getItem('bplus-prefs')||'{}';try{stored=JSON.parse(raw);if(!stored||typeof stored!=='object'||Array.isArray(stored))throw 0}catch{stored={};try{localStorage.setItem('bplus-prefs-corrupt',String(raw).slice(0,200000))}catch{}}}catch{}
 const hadSaved=Object.keys(stored).length>0; // before the defaults below are filled in
 if(stored.thumbPreview===undefined&&Object.keys(stored).length)stored.thumbPreview=true; // existing installs keep the old behavior; only new installs start with the preview off
 if(stored.siblings===undefined)stored.siblings=stored.addSiblings?'ext':'off';
 if(!stored.fsStepsV1){ // 1.0.24: Enter = fullscreen steps, F = plain fullscreen. An older choice of Enter for plain Fullscreen would win over the steps row, so move it back to F once.
  const others=Object.keys({...defaults,...stored}).filter(k=>k.startsWith('shortcut')&&k!=='shortcutFull'&&k!=='shortcutFsCycle');
  const taken=key=>others.some(k=>({...defaults,...stored})[k]===key);
  if(stored.shortcutFull==='Enter'&&!taken('f'))stored.shortcutFull='f';
  if(stored.shortcutFsCycle===undefined||stored.shortcutFsCycle==='f'){if(!taken('Enter')&&stored.shortcutFull!=='Enter')stored.shortcutFsCycle='Enter'}
  stored.fsStepsV1=true;
 }
 if(stored.perFileVideo===undefined){const nv=(stored.brightness??100)===100&&(stored.contrast??100)===100&&(stored.saturation??100)===100&&(stored.hue??0)===0;stored.perFileVideo=nv} // 1.0.25: existing installs with a global picture tweak keep it until they switch this on
 let prefs={...defaults,...stored};
 {const I=window.BPLUS_I18N;
  // Language mode: 'system' follows the device (Arabic device -> Arabic, anything else -> English); otherwise the saved choice wins.
  // A fresh install starts on 'system'. Anyone who already has saved settings keeps the language they have.
  const had=hadSaved;
  if(stored.langMode!=='system'&&stored.langMode!=='fixed')prefs.langMode=had?'fixed':'system';
  const devLang=()=>String((navigator.languages&&navigator.languages[0])||navigator.language||'').toLowerCase().split('-')[0]==='ar'?'ar':'en';
  let u;
  if(prefs.langMode==='system')u=devLang();
  else{u=stored.uiLang;if(!I.supported(u))u=(stored.language==='ar'||stored.language==='en')?stored.language:I.fromSystem()}
  prefs.uiLang=u;prefs.language=u==='ar'?'ar':'en';
  if(!had){try{localStorage.setItem('bplus-prefs',JSON.stringify(prefs))}catch{}}
 }
 if(!['ar','en'].includes(prefs.language))prefs.language='ar';
 if(!['dark','light','system'].includes(prefs.theme))prefs.theme=defaults.theme;
 prefs.iconStyle={outline:'phosphor',bold:'phosphor',chips:'phosphor-fill',duo:'phosphor-duotone'}[prefs.iconStyle]||prefs.iconStyle;if(!BPLUS_ICONS.FAMILIES[prefs.iconStyle])prefs.iconStyle='phosphor';
 if(!['cover','spectrum','wave','line','dots','ripple','logo'].includes(prefs.vizStyle))prefs.vizStyle='cover';
 if(!['small','medium','large'].includes(prefs.vizSize))prefs.vizSize='small';
 prefs.opacity=Math.min(100,Math.max(65,Number(prefs.opacity)||100));
 if(!prefs.titleWidth85){if(Number(prefs.titleWidth)===100)prefs.titleWidth=85;prefs.titleWidth85=true}{const D=['subs','pl','speed','ab','opacity','snap','mini','autohide','recent','open','pin','purefs'];const o=Array.isArray(prefs.tbOrder)?prefs.tbOrder.filter(x=>D.includes(x)):[];const had=o.includes('autohide');const m=[...new Set([...o,...D])];// 1.0.47: an install saved before this key existed gets the button next to the clean-fullscreen button, once.
 if(!had){const ai=m.indexOf('autohide');if(ai>=0){m.splice(ai,1);const pi=m.indexOf('purefs');m.splice(pi<0?m.length:pi,0,'autohide')}}prefs.tbOrder=m}
 prefs.shade=Math.max(-1,Math.min(100,Math.round(Number(prefs.shade))));if(isNaN(prefs.shade))prefs.shade=-1;if(prefs.shade>=50&&prefs.shade<=69)prefs.shade=prefs.shade<60?49:70; // mid-grey range removed: no text color reads well there
 if(stored.shortcutSnapshot==='c'&&!('shortcutNormal' in stored))prefs.shortcutSnapshot='v'; // C is now Normal speed; the old default snapshot key moves to V
 // Preserve older custom keys before assigning defaults to the newly added actions.
 const used=new Set();Object.keys(defaults).filter(k=>k.startsWith('shortcut')).sort((a,b)=>Number(b in stored)-Number(a in stored)).forEach(k=>{if(!keyChoices.includes(prefs[k])||used.has(prefs[k]))prefs[k]=[defaults[k],...keyChoices].find(v=>!used.has(v));used.add(prefs[k]);});
 window.bplusPrefs=prefs;
 let ctx,source,gain,analyser,comp,makeup,normOn=false,eq=[];let systemTheme='dark';window.bplus.systemTheme().then(t=>{systemTheme=t;apply()});window.bplus.onTheme(t=>{systemTheme=t;apply()});
 function audio(){if(ctx)return;try{ctx=new AudioContext();source=ctx.createMediaElementSource(player);let sideSrc=null;try{if(window.BPLUS_SC)sideSrc=ctx.createMediaElementSource(window.BPLUS_SC.el)}catch(e){}let last=source;[120,1000,8000].forEach((hz,i)=>{let f=ctx.createBiquadFilter();f.type=i===0?'lowshelf':i===2?'highshelf':'peaking';f.frequency.value=hz;f.Q.value=1;last.connect(f);if(i===0&&sideSrc)sideSrc.connect(f);last=f;eq.push(f)});gain=ctx.createGain();last.connect(gain);comp=ctx.createDynamicsCompressor();comp.threshold.value=-32;comp.knee.value=24;comp.ratio.value=6;comp.attack.value=.003;comp.release.value=.25;makeup=ctx.createGain();makeup.gain.value=1.6;comp.connect(makeup);makeup.connect(ctx.destination);gain.connect(ctx.destination);normOn=false;analyser=ctx.createAnalyser();analyser.fftSize=2048;analyser.smoothingTimeConstant=.45;analyser.minDecibels=-100;analyser.maxDecibels=0;gain.connect(analyser);applyAudio()}catch(e){showOsd(prefs.language==='ar'?'تعذر تشغيل معالجة الصوت':'Audio processing unavailable')}}
 function applyAudio(){if(!ctx)return;gain.gain.value=(prefs.boost/100)*(window.bplusVolumeBoost||1);eq.forEach((f,i)=>f.gain.value=prefs[['bass','mid','treble'][i]]);if(!!prefs.normalize!==normOn){normOn=!!prefs.normalize;try{gain.disconnect(normOn?ctx.destination:comp);gain.connect(normOn?comp:ctx.destination)}catch(e){}}ctx.resume().catch(()=>{})}
 player.addEventListener('play',()=>{if(prefs.boost!==100||prefs.bass||prefs.mid||prefs.treble||prefs.normalize||(window.bplusVolumeBoost||1)>1||prefs.vizStyle!=='cover')audio();if(ctx)ctx.resume().catch(()=>{})});
 let cueStyle=document.createElement('style');document.head.append(cueStyle);

 // WCAG contrast helpers: keep text readable at every Theme shade, not only near the two ends
 const rgbOf=c=>{if(Array.isArray(c))return c;let m=/^#([0-9a-f]{6})$/i.exec(c);if(m)return[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));m=/\d+/g;return String(c).match(m).slice(0,3).map(Number)};
 const lumOf=c=>{const[r,g,b]=rgbOf(c).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b};
 const ratioOf=(a,b)=>{const x=lumOf(a),y=lumOf(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
 const minRatio=(c,surf)=>Math.min(...surf.map(x=>ratioOf(c,x)));
 const toward=(c,t,k)=>rgbOf(c).map((v,i)=>Math.round(v+(t-v)*k));
 const rgbStr=a=>`rgb(${a.join(',')})`;
 function ensureRatio(c,surf,min,t){let a=rgbOf(c);for(let k=0;k<=1.0001&&minRatio(a,surf)<min;k+=.02)a=toward(c,t,k);return a}
 const TBKEY={subs:'tbSubs',pl:'tbPl',speed:'tbSpeed',ab:'tbAB',opacity:'tbOpacity',snap:'tbSnap',mini:'tbMini',autohide:'tbAutoHide',recent:'tbRecent',open:'tbOpen',pin:'tbPin',purefs:'tbPurefs'};
 function applyTopBar(){const sep=document.querySelector('#titlebar .tb-sep'),wm=document.getElementById('win-min');if(sep&&wm)wm.parentNode.insertBefore(sep,wm);(prefs.tbOrder||[]).forEach(id=>{const b=document.getElementById('tb-'+id);if(b&&sep)sep.parentNode.insertBefore(b,sep);if(b)b.classList.toggle('tb-off',!prefs[TBKEY[id]])})}
 function apply(){
  applyTopBar();
  const root=document.documentElement.style;
  const baseTheme=prefs.theme==='system'?systemTheme:prefs.theme;
  let theme=baseTheme;
  const shadeVars=['--bg','--chrome','--chrome-2','--video-bg','--text','--text-dim','--text-faint','--border','--hover','--panel','--panel-border','--panel-head','--panel-nav','--panel-text','--ctl-bg','--ctl-fg','--ctl-border'];
  if(prefs.shade>=0){
    // Theme shade slider: 0 = white ... 100 = black; every surface derives from one lightness.
    const L=0.97-prefs.shade*0.0093;
    const grey=x=>{const v=Math.round(Math.min(1,Math.max(0,x))*255);return `rgb(${v},${v},${v})`};
    // pick light or dark text by which one reads better on the surfaces at this shade (was: a fixed switch at the middle)
    const surfN=[L,L+.045,L+.085,L+.05,L+.09] /* text never sits on the video area, so it is left out */.map(x=>{const v=Math.round(Math.min(1,Math.max(0,x))*255);return[v,v,v]});
    const dark=minRatio('#e6e6e6',surfN)>=minRatio('#14161a',surfN);
    theme=dark?'dark':'light';
    root.setProperty('--bg',grey(L));
    root.setProperty('--chrome',grey(L+0.045));
    root.setProperty('--chrome-2',grey(L+0.085));
    root.setProperty('--video-bg',grey(L-0.07));
    root.setProperty('--panel',grey(L+0.05));
    root.setProperty('--panel-head',grey(L+0.09));
    root.setProperty('--panel-nav',grey(L+0.02));
    root.setProperty('--panel-border',dark?'rgba(255,255,255,.16)':'rgba(0,0,0,.18)');
    {const ext=dark?255:0;const surf=surfN;
     const tx=ensureRatio(dark?'#e6e6e6':'#14161a',surf,7,ext),cT=minRatio(tx,surf);
     const dimMin=Math.min(4.5,1+(cT-1)*.85),faintMin=Math.min(4,1+(cT-1)*.65);
     root.setProperty('--panel-text',rgbStr(ensureRatio(dark?'#dddddd':'#1a1c20',surf,7,ext)));
     root.setProperty('--text',rgbStr(tx));
     root.setProperty('--text-dim',rgbStr(ensureRatio(dark?'#a8a8a8':'#3a3d44',surf,dimMin,ext)));
     root.setProperty('--text-faint',rgbStr(ensureRatio(dark?'#8a8a8a':'#555962',surf,faintMin,ext)));
     {const gv=x=>{const v=Math.round(Math.min(1,Math.max(0,x))*255);return[v,v,v]};const cb=gv(dark?L-.09:L+.12),pn=gv(L+.05); // dropdown boxes graduate with the shade: box a step away from the panel, text and outline checked against it
      root.setProperty('--ctl-bg',rgbStr(cb));
      root.setProperty('--ctl-fg',rgbStr(ensureRatio(dark?'#e6e6e6':'#14161a',[cb],5,ext)));
      root.setProperty('--ctl-border',rgbStr(ensureRatio(dark?'#a0a0a0':'#555555',[cb,pn],3,ext)))}
     window.__shadeSurf=surf;window.__shadeExt=ext}
    root.setProperty('--border',dark?'rgba(255,255,255,.06)':'rgba(0,0,0,.1)');
    root.setProperty('--hover',dark?'rgba(255,255,255,.07)':'rgba(0,0,0,.06)');
    if(prefs.shade<=2){ // lightest end: white video area, menus and controls one notch darker so they separate
      ['--bg','--video-bg'].forEach(v=>root.setProperty(v,'#ffffff'));
      [['--chrome','#e9ebee'],['--chrome-2','#dfe2e6'],['--panel','#eceef1'],['--panel-head','#e1e4e8'],['--panel-nav','#e6e8ec'],['--border','#c9cdd3']].forEach(([k,v])=>root.setProperty(k,v));
    }
  } else{shadeVars.forEach(v=>root.removeProperty(v));window.__shadeSurf=theme==='light'?[[222,223,225],[238,238,239]]:[[33,33,33],[43,43,43]];window.__shadeExt=theme==='light'?0:255}
  document.documentElement.dataset.theme=theme;BPLUS_ICONS.apply(prefs.iconStyle);window.bplus.setOpacity(prefs.opacity/100);
  const pinBtn=document.getElementById('tb-pin');if(pinBtn)pinBtn.classList.toggle('on',!!prefs.alwaysOnTop);if(window.bplus.setAlwaysOnTop)window.bplus.setAlwaysOnTop(!!prefs.alwaysOnTop);if(window.bplus.setTray)window.bplus.setTray(!!prefs.trayMin);
  player.style.filter=`brightness(${prefs.brightness}%) contrast(${prefs.contrast}%) saturate(${prefs.saturation}%) hue-rotate(${prefs.hue}deg)`;
  player.style.objectFit=window.BPLUS_X?BPLUS_X.fitValue(prefs.fit):prefs.fit;if(window.BPLUS_X)BPLUS_X.layout();if(window.__ll!==prefs.loop){window.__ll=prefs.loop;if(window.bplusSetLoop)window.bplusSetLoop(prefs.loop);else player.loop=prefs.loop}if(window.__lr!==+prefs.rate){window.__lr=+prefs.rate;player.playbackRate=+prefs.rate;rateIdx=RATES.reduce((b,r,k)=>Math.abs(r-prefs.rate)<Math.abs(RATES[b]-prefs.rate)?k:b,0)}$('b-speed').textContent=(Math.round(player.playbackRate*100)/100)+'×';
  if(!/^#[0-9a-f]{6}$/i.test(prefs.accent))prefs.accent=defaults.accent;
  let effAccent=accentFor(prefs.accent);if(window.__shadeSurf){const sf=window.__shadeSurf.slice(0,2);if(minRatio(effAccent,sf)<2.5){const up=ensureRatio(effAccent,sf,2.5,255),dn=ensureRatio(effAccent,sf,2.5,0);const pref=window.__shadeExt===255?up:dn,alt=window.__shadeExt===255?dn:up;const a=minRatio(pref,sf)>=2.5?pref:alt;effAccent='#'+a.map(x=>x.toString(16).padStart(2,'0')).join('')}} // very light accents switch to dark grey in Day theme so they stay visible
  const rgb=[1,3,5].map(i=>parseInt(effAccent.slice(i,i+2),16));
  root.setProperty('--accent',effAccent);
  root.setProperty('--accent-viz',theme==='light'?effAccent:prefs.accent); // visualizer ink must contrast with the video area, which follows the shade
  {const sf2=window.__shadeSurf||(theme==='light'?[[222,223,225],[238,238,239]]:[[33,33,33],[43,43,43]]),ex2=window.__shadeExt!=null?window.__shadeExt:(theme==='light'?0:255);root.setProperty('--accent-text',rgbStr(ensureRatio(effAccent,sf2,4.5,ex2)))} // accent used as text or icon colour: pushed to 4.5:1 on the surfaces where it can be
  root.setProperty('--accent-soft',`rgba(${rgb.join(',')},0.14)`);
  root.setProperty('--accent-overlay',`rgba(${rgb.join(',')},0.92)`);
  root.setProperty('--accent-light',`rgb(${rgb.map(x=>Math.round(document.documentElement.dataset.theme==='light'?x*.55:x+(255-x)*.52)).join(',')})`);
  const luminance=rgb.map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
  root.setProperty('--accent-ink',luminance>.18?'#101010':'#ffffff');
  if(window.bplusUpdateViz&&apply._lastViz!==prefs.vizStyle+'|'+prefs.vizSize){apply._lastViz=prefs.vizStyle+'|'+prefs.vizSize;window.bplusUpdateViz()}
  document.querySelectorAll('.accent-choice').forEach(b=>{const dot=b.querySelector('i');if(dot)dot.style.background=accentFor(b.dataset.color)});
  document.documentElement.lang=prefs.uiLang;document.documentElement.dir=BPLUS_I18N.isRtl(prefs.uiLang)?'rtl':'ltr';if(window.bplus.setUILanguage)window.bplus.setUILanguage(prefs.language);cueStyle.textContent=`video::cue { font-size:${prefs.subSize}px; color:${prefs.subAuto?'transparent':subTextColor()}; background-color:${prefs.subAuto?'transparent':subBgColor()}; text-shadow:${prefs.subAuto?'none':subShadow()}; font-family:'${prefs.subFont}','Cairo','Segoe UI',Tahoma,sans-serif; }`;
  applyAudio();
 }
 function save(){try{localStorage.setItem('bplus-prefs',JSON.stringify(prefs))}catch(e){if(!save.warned){save.warned=true;try{showOsd(prefs.language==='ar'?'تعذر حفظ الإعدادات':'Could not save settings')}catch{}}}apply();if(window.BPLUS_X)BPLUS_X.onSaved()}
 let subSaveT=0;function subSaveSoon(){clearTimeout(subSaveT);subSaveT=setTimeout(()=>{if(window.BPLUS_SUBSAVE)window.BPLUS_SUBSAVE()},1500)}
 function hexA(h,a){const m=/^#([0-9a-f]{6})$/i.exec(h||'');if(!m)return `rgba(255,255,255,${a})`;const n=parseInt(m[1],16);return `rgba(${n>>16},${(n>>8)&255},${n&255},${a})`}
 function subShadow(){const s=Number(prefs.subStroke)||0;if(s<=0)return 'none';const c=hexA(prefs.subStrokeColor,Math.max(0,Math.min(1,prefs.subOpacity/100)));const d=s,e=+(s*.72).toFixed(2);return [`${d}px 0 0 ${c}`,`-${d}px 0 0 ${c}`,`0 ${d}px 0 ${c}`,`0 -${d}px 0 ${c}`,`${e}px ${e}px 0 ${c}`,`-${e}px ${e}px 0 ${c}`,`${e}px -${e}px 0 ${c}`,`-${e}px -${e}px 0 ${c}`,`0 0 ${(s*1.5).toFixed(2)}px ${c}`].join(',')}
 function subTextColor(){return hexA(prefs.subColor,Math.max(0,Math.min(1,prefs.subOpacity/100)))}
 function subBgColor(){return prefs.subBack?`rgba(0,0,0,${Math.max(0,Math.min(1,prefs.subBackOpacity/100))})`:'transparent'}
 function syncDelay(){for(const tr of player.textTracks){if(!tr.cues)continue;for(const cue of tr.cues){if(cue._bplusOriginal===undefined)cue._bplusOriginal=[cue.startTime,cue.endTime];cue.startTime=Math.max(0,cue._bplusOriginal[0]+Number(prefs.subDelay));cue.endTime=Math.max(cue.startTime+.01,cue._bplusOriginal[1]+Number(prefs.subDelay));try{cue.snapToLines=false;cue.lineAlign='end';cue.line=100-Number(prefs.subBottom);cue.positionAlign='center';cue.position=50;cue.align='center';cue.size=Math.max(30,100-2*Number(prefs.subSide))}catch(e){}}}}
 player.addEventListener('loadedmetadata',()=>{apply();});
 player.addEventListener('load',syncDelay,true);
 const overlay=document.createElement('div');overlay.className='settings-overlay';overlay.hidden=true;overlay.innerHTML=`<section class="settings-window" role="dialog" aria-modal="true"><header class="settings-header"><div><b>B<span>+</span></b><strong id="settings-title"></strong></div><button id="settings-close" aria-label="Close">✕</button></header><div class="settings-body"><nav id="settings-nav"></nav><main id="settings-content"></main></div><footer class="settings-footer"><small id="settings-note"></small><button id="settings-reset"></button><button id="settings-done"></button></footer></section>`;document.body.append(overlay);
 const content=overlay.querySelector('#settings-content'),nav=overlay.querySelector('#settings-nav');let active='video';
 function accentFor(color){if(!/^#[0-9a-f]{6}$/i.test(color))return color;const c=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));const lum=c.map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);return document.documentElement.dataset.theme==='light'&&lum>.55?'#3f444d':color}
 const labels={ar:{general:'عام',lastOpenOn:'فتح آخر ملف تم تشغيله عند بدء البرنامج (جاهز عند الشاشة الرئيسية)',resumeOn:'الاستكمال من الموضع الذي توقفت عنده',trayMin:'التصغير بجوار الساعة (علبة النظام) بدل شريط المهام',title:'إعدادات B+',video:'الصورة',audio:'الصوت',playback:'التشغيل',subtitles:'الترجمة',appearance:'المظهر',topbar:'الشريط العلوي',language:'اللغة',shortcuts:'الاختصارات',files:'الملفات',updates:'التحديثات',updateAuto:'التحقق من التحديثات تلقائيًا عند تشغيل البرنامج',updatePre:'تضمين النسخ التجريبية (Preview) في التحديثات',about:'حول البرنامج',done:'تم',reset:'إعادة ضبط القسم',note:'التغييرات تُحفظ تلقائيًا على هذا الجهاز',brightness:'الإضاءة',contrast:'التباين',saturation:'التشبع',hue:'درجة اللون',boost:'تضخيم الصوت',bass:'الجهير',mid:'الترددات المتوسطة',treble:'الترددات العالية',vizStyle:'شكل عرض الصوتيات',vizSize:'حجم عرض الصوتيات',thumbPreview:'صورة مصغرة عند الوقوف على شريط التقدم',iconStyle:'نمط الأيقونات',siblings:'عند فتح ملف، أضف معه إلى قائمة التشغيل',autoplay:'التشغيل التلقائي عند فتح ملف',autoHideBar:'إخفاء الشريطين العلوي والسفلي تلقائيًا أثناء التشغيل',autoNext:'تشغيل الملف التالي تلقائيًا',loop:'تكرار الملف',seekStep:'خطوة التقديم والتأخير (ثانية)',autoSub:'تحميل الترجمة المجاورة تلقائيًا',subFont:'خط الترجمة',subSize:'حجم خط الترجمة',subColor:'لون الترجمة',subDelay:'تأخير الترجمة (ثانية)',subBottom:'المسافة من الحافة السفلية للفيديو',subSaveShifted:'حفظ نسخة جديدة من الترجمة عند تغيير التوقيت (ملف .synced بجوار الأصلي)',subSide:'المسافة من الحافتين الجانبيتين',accent:'لون التمييز',playlist:'إظهار قائمة التشغيل عند البدء',rate:'سرعة التشغيل الافتراضية',fit:'طريقة ملء الصورة',shortcutPlay:'تشغيل / إيقاف',shortcutFull:'ملء الشاشة',shortcutMute:'كتم الصوت'},en:{general:'General',lastOpenOn:'Open the last played file when B+ starts (ready, not playing)',resumeOn:'Resume from where I stopped',trayMin:'Minimize to the system tray (next to the clock)',title:'B+ Settings',video:'Video',audio:'Audio',playback:'Playback',subtitles:'Subtitles',appearance:'Appearance',topbar:'Top bar',language:'Language',shortcuts:'Shortcuts',files:'File types',updates:'Updates',updateAuto:'Check for updates automatically on startup',updatePre:'Include preview versions in updates',about:'About',done:'Done',reset:'Reset section',note:'Changes saved automatically on this device',brightness:'Brightness',contrast:'Contrast',saturation:'Saturation',hue:'Hue',boost:'Volume boost',bass:'Bass',mid:'Midrange',treble:'Treble',vizStyle:'Audio visualization',vizSize:'Visualizer size',thumbPreview:'Seek bar thumbnail preview',iconStyle:'Icon style',siblings:'When I open a file, also add to the playlist',autoplay:'Play automatically when opening files',autoHideBar:'Auto-hide the top and bottom bars while playing',autoNext:'Play next file automatically',loop:'Repeat current file',seekStep:'Seek step (seconds)',autoSub:'Load matching subtitle automatically',subFont:'Subtitle font',subSize:'Subtitle font size',subColor:'Subtitle color',subDelay:'Subtitle delay (seconds)',subBottom:'Distance from the bottom edge of the video',subSaveShifted:'Save a new subtitle file when the timing is changed (.synced copy next to the original)',subSide:'Distance from the left and right edges',accent:'Accent color',playlist:'Show playlist on startup',rate:'Default playback speed',fit:'Video fit',shortcutPlay:'Play / pause',shortcutFull:'Fullscreen',shortcutMute:'Mute'}};
 const groups={video:['brightness','contrast','saturation','hue','fit','perFileVideo'],audio:['boost','eqPreset','bass','mid','treble','normalize'],general:['recentOn','recentMax','lastOpenOn','resumeOn','siblings','autoplay','playlist','playlistKeep','trayMin','thumbPreview'],playback:['autoNext','loop','seekStep','rate','rememberTracks','dblAction','midMute','autoHideBar'],subtitles:['autoSub','subEnc','subFont','subSize','subColor','subAuto','subStroke','subStrokeColor','subOpacity','subBack','subBackOpacity','subBottom','subSide','subSaveShifted','subDelay'],appearance:['accent','vizStyle','vizSize','iconStyle','theme','shade','opacity'],updates:['updateAuto','updatePre'],topbar:['tbRecent','tbOpen','tbPin','tbPurefs','tbOpacity','tbSnap','tbMini','tbAutoHide','tbSubs','tbPl','tbSpeed','tbAB','tbOrder'],shortcuts:['shortcutPlay','shortcutFull','shortcutFsCycle','shortcutMute','shortcutNext','shortcutPrev','shortcutStop','shortcutSub','shortcutSubEarlier','shortcutSubLater','shortcutPlaylist','shortcutSettings','shortcutSnapshot','shortcutSlower','shortcutFaster','shortcutNormal','shortcutSeekForward','shortcutSeekBack','shortcutVolumeUp','shortcutVolumeDown']};
 const ranges={titleWidth:[35,100,1,'%'],subStroke:[0,6,.5,'px'],subOpacity:[20,100,5,'%'],subBackOpacity:[0,100,5,'%'],opacity:[65,100,1,'%'],brightness:[25,200,1,'%'],contrast:[25,200,1,'%'],saturation:[0,200,1,'%'],hue:[-180,180,1,'°'],boost:[0,200,1,'%'],bass:[-12,12,1,'dB'],mid:[-12,12,1,'dB'],treble:[-12,12,1,'dB'],seekStep:[1,60,1,'s'],subSize:[14,54,1,'px'],subBottom:[0,40,1,'%'],subSide:[0,30,1,'%'],subDelay:[-600,600,.5,'s']};
 function t(k){const extra={titleMode:['اسم الفيديو في الشريط السفلي','Video title in the bottom bar'],titleWidth:['عرض شريط العنوان','Title bar width'],subEnc:['ترميز ملفات الترجمة','Subtitle file encoding'],topTitle:['العنوان في الشريط العلوي','Title in the top bar'],tbRecent:['زر الملفات الحديثة','Recent files button'],tbOpen:['زر فتح ملف','Open file button'],tbPin:['زر التثبيت في المقدمة','Always-on-top button'],tbPurefs:['زر ملء الشاشة بدون قوائم','Clean fullscreen button'],tbOpacity:['زر شفافية النافذة (شريط تمرير)','Window opacity button (slider)'],tbSnap:['زر لقطة الشاشة','Snapshot button'],tbMini:['زر النافذة المصغّرة','Mini window button'],tbAutoHide:['زر إخفاء الشريطين تلقائيًا','Auto-hide bars button'],tbSubs:['زر الترجمة (إظهار / إخفاء)','Subtitles button (show / hide)'],tbPl:['زر قائمة التشغيل','Playlist button'],tbSpeed:['زر سرعة التشغيل','Playback speed button'],tbAB:['زر تكرار مقطع (A-B)','Loop section button (A-B)'],theme:['السمة','Theme'],subStroke:['سُمك حدّ النص','Text outline size'],subStrokeColor:['لون حدّ النص','Text outline colour'],subOpacity:['شفافية النص (النسبة المرئية)','Text opacity'],subBackOpacity:['شفافية الخلفية (النسبة المرئية)','Background opacity'],subAuto:['ضبط مكان الترجمة تلقائيًا حسب حدود الصورة','Auto-position subtitles inside the video picture'],subBack:['خلفية خلف الترجمة (مغلقة افتراضيًا)','Background behind subtitles (off by default)'],shade:['درجة السمة','Theme shade'],opacity:['عتامة النافذة','Window opacity'],shortcutFsCycle:['ملء الشاشة (تدرّج)','Fullscreen steps'],shortcutNext:['التالي','Next'],shortcutPrev:['السابق','Previous'],shortcutStop:['إيقاف','Stop'],shortcutSub:['إظهار الترجمة','Toggle subtitles'],shortcutSubEarlier:['تقديم الترجمة','Subtitles earlier'],shortcutSubLater:['تأخير الترجمة','Subtitles later'],shortcutPlaylist:['قائمة التشغيل','Playlist'],shortcutSettings:['الإعدادات','Settings'],shortcutSnapshot:['لقطة شاشة','Snapshot'],recentOn:['حفظ الملفات الحديثة','Remember recent files'],recentMax:['عدد الملفات المحفوظة','Files to keep'],shortcutSlower:['إبطاء الفيديو','Slower'],shortcutFaster:['تسريع الفيديو','Faster'],shortcutNormal:['السرعة العادية','Normal speed'],shortcutSeekForward:['تقديم','Seek forward'],shortcutSeekBack:['تأخير','Seek back'],shortcutVolumeUp:['رفع الصوت','Volume up'],shortcutVolumeDown:['خفض الصوت','Volume down'],eqPreset:['إعداد المعادل المسبق','Equalizer preset'],normalize:['تسوية مستوى الصوت (تقليل الفروق بين الهادئ والعالي)','Normalize volume (reduce loud and quiet differences)'],dblAction:['النقر المزدوج على الفيديو','Double click on the video'],midMute:['زر الفأرة الأوسط يكتم الصوت','Middle mouse button mutes'],perFileVideo:['حفظ ضبط الصورة ونسبة العرض لكل ملف','Remember picture and aspect settings per file'],playlistKeep:['تذكر قائمة التشغيل بين مرات التشغيل','Remember the playlist between sessions'],rememberTracks:['تذكر لغة الصوت والترجمة لكل مجلد','Remember audio and subtitle language per folder']};return labels[prefs.language][k]||extra[k]?.[prefs.language==='ar'?0:1]||k}
 function row(key){let r=document.createElement('label');r.className='setting-row';let label=document.createElement('span');label.textContent=t(key);r.append(label);let control=document.createElement('div');control.className='setting-control';let input=document.createElement('input');input.dataset.pref=key;
  if(key==='shade'){input.type='range';input.min=0;input.max=100;input.step=1;input.value=prefs.shade<0?(document.documentElement.dataset.theme==='light'?10:90):prefs.shade;let output=document.createElement('output');input.dataset.prev=input.value;output.textContent=prefs.shade<0?(prefs.language==='ar'?'تلقائي':'Auto'):prefs.shade+'%';input.oninput=()=>{let v=Number(input.value);const pv=Number(input.dataset.prev||input.value);if(v>=50&&v<=69)v=Math.abs(v-pv)<=1?(v>pv?70:49):(v<60?49:70);input.value=v;input.dataset.prev=v;prefs.shade=v;output.textContent=input.value+'%';save()};control.append(input,output)}
  else if(ranges[key]){let [min,max,step,unit]=ranges[key];input.type='range';input.min=min;input.max=max;input.step=step;input.value=prefs[key];let output=document.createElement('output');output.textContent=prefs[key]+unit;input.oninput=()=>{prefs[key]=Number(input.value);output.textContent=input.value+unit;if(['boost','bass','mid','treble'].includes(key))audio();if(['bass','mid','treble'].includes(key)&&prefs.eqPreset!=='custom'){prefs.eqPreset='custom';const sp=content.querySelector('select[data-pref=eqPreset]');if(sp)sp.value='custom'}save();if(key==='subDelay'||key==='subBottom'||key==='subSide')syncDelay();if(key==='subDelay')subSaveSoon();if(key==='titleWidth'&&window.fitTitleBar)window.fitTitleBar()};control.append(input,output)}
  else if(typeof defaults[key]==='boolean'){input.type='checkbox';input.checked=prefs[key];input.onchange=()=>{prefs[key]=input.checked;save();if(key==='recentOn')recent.refresh();if(key==='subAuto'){apply();subAutoDraw(true)}if(key==='trayMin'&&window.bplus.setTray)window.bplus.setTray(prefs.trayMin)};control.append(input)}
  else if(key==='subColor'||key==='subStrokeColor'){input.type='color';input.value=prefs[key];input.oninput=()=>{prefs[key]=input.value;save()};control.append(input)}
  else {let options=key==='theme'?['dark','light','system']:key==='vizStyle'?['cover','spectrum','wave','line','dots','ripple','logo']:key==='vizSize'?['small','medium','large']:key==='iconStyle'?Object.keys(BPLUS_ICONS.FAMILIES):key==='rate'?[...new Set([.5,.75,1,1.25,1.5,2,+prefs.rate])].sort((a,b)=>a-b):key==='fit'?['contain','cover','fill']:key==='subFont'?['Cairo','Segoe UI','Tahoma','Arial','Verdana','Times New Roman','Courier New']:key==='recentMax'?[5,10,20,50]:key==='siblings'?['off','series','ext','all']:key==='eqPreset'?['custom','flat','bass','voice','movie']:key==='dblAction'?['fullscreen','clean','none']:key==='titleMode'?['video','hidden']:key==='subEnc'?(window.BPLUS_ENCS||[['auto']]).map(c=>c[0]):key==='topTitle'?['both','app']:key.startsWith('shortcut')?keyChoices:[];let select=document.createElement('select');select.dataset.pref=key;options.forEach(v=>{let o=document.createElement('option');o.value=v;o.textContent=key==='theme'?({dark:prefs.language==='ar'?'ليلي':'Night',light:prefs.language==='ar'?'نهاري':'Day',system:prefs.language==='ar'?'حسب Windows':'Follow Windows'}[v]):key==='vizStyle'?({cover:prefs.language==='ar'?'الغلاف مع أعمدة':'Cover + bars',spectrum:prefs.language==='ar'?'أعمدة':'Bars',wave:prefs.language==='ar'?'موجة':'Wave',line:prefs.language==='ar'?'خط':'Line',dots:prefs.language==='ar'?'نقاط':'Dots',ripple:prefs.language==='ar'?'دوائر':'Circles',logo:prefs.language==='ar'?'شعار B+':'B+ Logo'}[v]):key==='vizSize'?({small:prefs.language==='ar'?'صغير':'Small',medium:prefs.language==='ar'?'وسط':'Medium',large:prefs.language==='ar'?'كبير':'Large'}[v]):key==='iconStyle'?BPLUS_ICONS.LABELS[v][prefs.language]:key==='siblings'?({off:prefs.language==='ar'?'هذا الملف فقط':'Only this file',series:prefs.language==='ar'?'كل حلقات المسلسل':'Whole series',ext:prefs.language==='ar'?'كل الملفات بنفس الصيغة':'Same-format files',all:prefs.language==='ar'?'كل ملفات المجلد':'Whole folder'}[v]):(window.BPLUS_X&&BPLUS_X.optLabel(key,v,prefs.language))||v;select.append(o)});select.value=prefs[key];select.onchange=()=>{if(key.startsWith('shortcut')&&Object.keys(prefs).some(k=>k!==key&&k.startsWith('shortcut')&&prefs[k]===select.value)){showOsd(prefs.language==='ar'?'المفتاح مستخدم بالفعل':'Key already in use');select.value=prefs[key];return}prefs[key]=(key==='rate'||key==='recentMax')?Number(select.value):select.value;if(key==='theme')prefs.shade=-1;if(key==='subEnc'&&typeof curSub!=='undefined'&&curSub&&curSub.srcPath)window.bplus.readSubtitle(curSub.srcPath,prefs.subEnc).then(r=>r&&setSubtitle(r,true));if((key==='titleMode'||key==='topTitle')&&window.refreshTitles)setTimeout(window.refreshTitles,0);if(key==='eqPreset'&&window.BPLUS_X)BPLUS_X.applyPreset(prefs.eqPreset);save();if(key==='eqPreset'){audio();applyAudio();render()}if(key==='theme')render();if(key==='recentMax')recent.trim()};control.append(select)}r.append(control);return r}
 const palette=[['steel','أزرق فولاذي (افتراضي)','Steel blue (default)','#4c88c8'],['blue','أزرق','Blue','#2f89fc'],['orange','برتقالي','Orange','#ff5a26'],['green','أخضر','Green','#36ba78'],['purple','بنفسجي','Purple','#a776f4'],['red','أحمر','Red','#ed5252'],['pink','وردي','Pink','#ed6eaf'],['teal','فيروزي','Teal','#26b7b0'],['amber','كهرماني','Amber','#e5ad26'],['cyan','سماوي','Cyan','#16bed9'],['indigo','نيلي','Indigo','#7375ed'],['lime','ليموني','Lime','#9abd36'],['rose','وردي داكن','Rose','#d54e77'],['silver','فضي','Silver','#a4afbf'],['copper','نحاسي','Copper','#cd8c56'],['white','أبيض','White','#ffffff'],['grey','رمادي فاتح','Light grey','#c8ccd4']];
 function renderPalette(){
  const card=document.createElement('div');card.className='settings-card accent-card';
  const r1=document.createElement('div');r1.className='setting-row';let l1=document.createElement('span');l1.textContent=t('accent');r1.append(l1);
  const ar0=prefs.language==='ar';const grid=document.createElement('div');grid.className='accent-dd';
  const cur=palette.find(p=>p[3]===prefs.accent.toLowerCase());
  const btn=document.createElement('button');btn.type='button';btn.className='accent-dd-btn';btn.setAttribute('aria-haspopup','listbox');
  const bdot=document.createElement('i');bdot.style.background=accentFor(prefs.accent);const bname=document.createElement('span');bname.textContent=cur?(ar0?cur[1]:cur[2]):(ar0?'مخصص':'Custom');const chev=document.createElement('b');chev.textContent='▾';btn.append(bdot,bname,chev);
  let pop=null;const closePop=()=>{if(pop){pop.remove();pop=null;document.removeEventListener('mousedown',outside,true)}};
  function outside(e){if(pop&&!pop.contains(e.target)&&e.target!==btn&&!btn.contains(e.target))closePop()}
  btn.onclick=()=>{if(pop){closePop();return}pop=document.createElement('div');pop.className='accent-dd-list';pop.setAttribute('role','listbox');pop.dir=ar0?'rtl':'ltr';
   palette.forEach(([id,ar,en,color])=>{let o=document.createElement('button');o.type='button';o.className='accent-dd-opt';o.dataset.color=color;o.setAttribute('aria-selected',String(prefs.accent.toLowerCase()===color));let d=document.createElement('i');d.style.background=accentFor(color);let n=document.createElement('span');n.textContent=ar0?ar:en;o.append(d,n);o.onclick=()=>{prefs.accent=color;save();closePop();render()};pop.append(o)});
   document.body.append(pop);const r=btn.getBoundingClientRect();const h=Math.min(pop.scrollHeight,240);const up=r.bottom+h>window.innerHeight-8;pop.style.minWidth=r.width+'px';pop.style.left=Math.min(r.left,window.innerWidth-pop.offsetWidth-8)+'px';pop.style.top=(up?r.top-h-4:r.bottom+4)+'px';pop.style.maxHeight='240px';setTimeout(()=>document.addEventListener('mousedown',outside,true),0)};
  grid.append(btn);r1.append(grid);
  const r2=document.createElement('label');r2.className='setting-row accent-custom';let l2=document.createElement('span');l2.textContent=prefs.language==='ar'?'لون مخصص':'Custom color';r2.append(l2);let ctl=document.createElement('div');ctl.className='setting-control';let picker=document.createElement('input');picker.type='color';picker.id='accent-custom-picker';picker.value=prefs.accent;let value=document.createElement('output');value.textContent=prefs.accent.toUpperCase();picker.oninput=()=>{prefs.accent=picker.value;bdot.style.background=picker.value;bname.textContent=ar0?'مخصص':'Custom';value.textContent=picker.value.toUpperCase();save();grid.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.color===picker.value)))};ctl.append(picker,value);r2.append(ctl);
  card.append(r1,r2);content.append(card);
 }
 function render(){overlay.dir=BPLUS_I18N.isRtl(prefs.uiLang)?'rtl':'ltr';overlay.querySelector('#settings-title').textContent=t('title');overlay.querySelector('#settings-note').textContent=t('note');overlay.querySelector('#settings-reset').textContent=t('reset');overlay.querySelector('#settings-done').textContent=t('done');
  nav.replaceChildren();Object.keys(labels.ar).filter(k=>['general','video','audio','playback','subtitles','appearance','topbar','language','shortcuts','files','updates','about'].includes(k)).forEach(key=>{let b=document.createElement('button');{let sv=document.createElementNS('http://www.w3.org/2000/svg','svg');sv.dataset.ic=key==='audio'?'volume':key==='general'?'m-gear':'nav-'+key;b.append(sv)}b.append(document.createTextNode(t(key)));b.className=active===key?'active':'';b.onclick=()=>{active=key;prefs.lastSection=key;save();render()};nav.append(b)});BPLUS_ICONS.hydrate(nav);content.replaceChildren();let h=document.createElement('h2');h.textContent=t(active);content.append(h);
  const secDesc={general:['الملفات الحديثة وسلوك فتح الملفات وشريط التقدم.','Recent files, how files open, and the seek bar.'],video:['تعديل مظهر الصورة أثناء العرض دون تغيير الملف.','Adjust the picture during playback; the file is unchanged.'],audio:['مستوى الصوت والمعادل.','Volume and equalizer.'],playback:['التشغيل التلقائي والتكرار وخطوة التقديم.','Autoplay, repeat and seek behavior.'],subtitles:['مظهر الترجمة وتوقيتها.','Subtitle appearance and timing.'],appearance:['إعدادات الواجهة وعرض الصوتيات.','Interface settings and the audio visualizer.'],topbar:['اختر الأزرار التي تظهر في الشريط العلوي.','Choose which buttons show in the top bar.'],shortcuts:['تخصيص اختصارات لوحة المفاتيح.','Customize keyboard shortcuts.'],language:['لغة واجهة البرنامج.','App interface language.'],files:['أنواع الملفات المدعومة والملفات المؤقتة.','Supported file types and temporary files.'],updates:['تنزيل التحديثات وتثبيتها مع الحفاظ على إعداداتك.','Download and install updates while keeping your settings.'],about:['معلومات البرنامج والمطور.','App and developer information.']};
  if(secDesc[active]){let d=document.createElement('p');d.className='sec-desc';d.textContent=secDesc[active][prefs.language==='ar'?0:1];content.append(d)}
  if(active==='topbar'){
   const ar=prefs.language==='ar';const c1=document.createElement('div');c1.className='settings-card';
   prefs.tbOrder.forEach((id,idx)=>{const r=row(TBKEY[id]);const ctl=r.querySelector('.setting-control');
    const mk=(txt,d,dis)=>{const bt=document.createElement('button');bt.type='button';bt.className='tb-arrow';bt.textContent=txt;bt.disabled=dis;bt.setAttribute('aria-label',d<0?(ar?'تحريك لليسار':'Move left'):(ar?'تحريك لليمين':'Move right'));bt.onclick=(e)=>{e.preventDefault();e.stopPropagation();const o=prefs.tbOrder,k=idx+d;[o[idx],o[k]]=[o[k],o[idx]];const st=content.scrollTop;save();render();content.scrollTop=st};return bt};
    ctl.prepend(mk('▲',-1,idx===0),mk('▼',1,idx===prefs.tbOrder.length-1));c1.append(r)});
   content.append(c1);
   {const p=document.createElement('p');p.className='settings-info';p.textContent=ar?'ترتيب القائمة هو ترتيب الأزرار في الشريط من اليسار إلى اليمين. أزرار النافذة (تصغير، تكبير، إغلاق) تبقى في النهاية.':'The list order is the button order in the bar, left to right. The window buttons (minimize, maximize, close) always stay at the end.';content.append(p)}
  }
  if(active==='appearance'){
   const ar=prefs.language==='ar';
   const sect=(txt)=>{const h=document.createElement('h3');h.className='sub-title';h.textContent=txt;content.append(h)};
   const cardOf=(keys)=>{const card=document.createElement('div');card.className='settings-card';keys.forEach(k=>card.append(row(k)));content.append(card)};
   sect(ar?'الواجهة':'Interface');
   cardOf(['iconStyle','theme','shade','opacity','titleMode','titleWidth','topTitle']);
   {let p=document.createElement('p');p.className='settings-info';p.textContent=prefs.language==='ar'?'العتامة تؤثر على النافذة كلها بما فيها الفيديو. اختيار «حسب Windows» يتابع تغيير سمة النظام تلقائيًا.':'Opacity affects the whole window, including video. Follow Windows updates with the system theme.';content.append(p)}
   sect(ar?'اللون':'Color');
   renderPalette();
   sect(ar?'عرض الصوتيات':'Visualizer');
   cardOf(['vizStyle','vizSize']);
  } else if(groups[active]&&active!=='general'&&active!=='topbar'){const ADV=active==='subtitles'?['subAuto','subStroke','subStrokeColor','subOpacity','subBack','subBackOpacity']:[];const card=document.createElement('div');card.className='settings-card';groups[active].filter(k=>k!=='accent'&&!ADV.includes(k)).forEach(k=>card.append(row(k)));content.append(card);
   if(ADV.length){const det=document.createElement('details');det.className='adv-box';det.open=!!prefs.subAdvOpen;const sm=document.createElement('summary');sm.textContent=prefs.language==='ar'?'متقدم':'Advanced';det.append(sm);const c2=document.createElement('div');c2.className='settings-card';ADV.forEach(k=>c2.append(row(k)));det.append(c2);det.ontoggle=()=>{prefs.subAdvOpen=det.open;localStorage.setItem('bplus-prefs',JSON.stringify(prefs))};content.append(det)}}
  const note=(text)=>{let p=document.createElement('p');p.className='settings-info';p.textContent=text;content.append(p)};
  if(active==='subtitles'){
   const en=prefs.language==='en';
   let syncRow=document.createElement('div');syncRow.className='settings-card';syncRow.id='sub-sync-row';
   let lab=document.createElement('p');lab.className='settings-info';lab.id='sub-sync-val';
   const fmtV=()=>{const v=Number(prefs.subDelay)||0;const a=Math.abs(v);const mm=Math.floor(a/60),ss=a-mm*60;const txt=(v>0?'+':v<0?'-':'')+(mm?mm+(en?' min ':' د '):'')+(Number.isInteger(ss)?ss:ss.toFixed(1))+(en?' s':' ث');return (en?'Current offset: ':'الإزاحة الحالية: ')+txt;};
   lab.textContent=fmtV();
   const bump=(d)=>{prefs.subDelay=Math.max(-600,Math.min(600,Math.round(((+prefs.subDelay||0)+d)*10)/10));save();syncDelay();subSaveSoon();lab.textContent=fmtV();const sl=content.querySelector('input[data-pref=subDelay]');if(sl){sl.value=prefs.subDelay;const o=sl.parentElement.querySelector('output');if(o)o.textContent=prefs.subDelay+'s'}};
   const mk=(txt,d)=>{let b=document.createElement('button');b.className='settings-action';b.textContent=txt;b.style.marginInlineEnd='6px';b.onclick=()=>bump(d);return b};
   const steps=[[en?'-1 min':'-1 د',-60],[en?'-10 s':'-10 ث',-10],[en?'-0.5 s':'-0.5 ث',-.5],[en?'+0.5 s':'+0.5 ث',.5],[en?'+10 s':'+10 ث',10],[en?'+1 min':'+1 د',60]];
   let bR=document.createElement('button');bR.className='settings-action';bR.textContent=en?'Reset':'إعادة ضبط';bR.onclick=()=>{prefs.subDelay=0;save();syncDelay();lab.textContent=fmtV();const sl=content.querySelector('input[data-pref=subDelay]');if(sl){sl.value=0;const o=sl.parentElement.querySelector('output');if(o)o.textContent='0s'}};
   syncRow.append(lab,...steps.map(([t,d])=>mk(t,d)),bR);content.append(syncRow);
   note(en?'Shift subtitles earlier or later in 0.5s steps, or with the G / H keys during playback.':'قدّم الترجمة أو أخّرها بخطوات 0.5 ثانية، أو بمفتاحي G / H أثناء التشغيل.');
  }
  if(active==='audio')note(prefs.language==='ar'?'التضخيم فوق 100% قد يسبب تشويشًا. اخفضه إذا حدث ذلك. المعادل بثلاثة نطاقات.':'Boost above 100% may distort. Reduce it if needed. Three-band equalizer.');
  if(active==='video')note(prefs.language==='ar'?'التعديلات تؤثر على العرض فقط، ولا تغيّر الملف الأصلي.':'Display effects do not change the original file.');
  if(active==='shortcuts')note(prefs.language==='ar'?'يمكن تغيير 20 اختصارًا أدناه. تظل Ctrl+O لفتح الملفات وCtrl+L للترجمة وCtrl+P للقائمة وF11 لملء الشاشة ثابتة. مفاتيح ثابتة أخرى: A لتكرار المقطع، وAlt مع الأسهم لخطوة الإطار، والقوسان المربعان للتنقل بين الفصول. اختر مفتاحًا مختلفًا لكل إجراء.':'Customize 20 actions below. Ctrl+O: open, Ctrl+L: subtitles, Ctrl+P: playlist and F11: fullscreen remain fixed. Other fixed keys: A for A-B repeat, Alt+arrows for frame step, square brackets for chapters. Use a different key for each action.');
  if(active==='language'){let select=document.createElement('select');{let d=document.createElement('option');d.value='system';d.textContent=prefs.language==='ar'?'لغة الجهاز':'Device language';select.append(d)}BPLUS_I18N.LANGS.forEach(([c,n])=>{let o=document.createElement('option');o.value=c;o.textContent=(c==='ar'||c==='en')?n:n+(prefs.language==='ar'?' (ترجمة آلية)':' (auto-translated)');select.append(o)});select.value=prefs.langMode==='system'?'system':prefs.uiLang;select.onchange=()=>{if(select.value==='system'){prefs.langMode='system';prefs.uiLang=String((navigator.languages&&navigator.languages[0])||navigator.language||'').toLowerCase().split('-')[0]==='ar'?'ar':'en'}else{prefs.langMode='fixed';prefs.uiLang=select.value}prefs.language=prefs.uiLang==='ar'?'ar':'en';save();render();translateChrome();BPLUS_I18N.setLang(prefs.uiLang)};content.append(select);note(prefs.language==='ar'?'لغة واجهة البرنامج. الإعدادات والقوائم وتلميحات الأزرار تتبع هذا الاختيار.':'App interface language. Settings, menus and button tooltips follow this choice.');note(prefs.language==='ar'?'الترجمات غير العربية والإنجليزية آلية ولم يراجعها متحدثون أصليون. تُستخدم الإنجليزية عند غياب النص.':'Translations other than Arabic and English are machine-generated and have not been reviewed by native speakers. English is used where a text is missing.');}
  if(active==='general'){
   {const c2=document.createElement('div');c2.className='settings-card';groups.general.filter(k=>k!=='recentOn'&&k!=='recentMax').forEach(k=>c2.append(row(k)));content.append(c2)}
   {const ar=prefs.language==='ar';const card=document.createElement('div');card.className='settings-card';card.append(row('recentOn'),row('recentMax'));content.append(card);
    let clr=document.createElement('button');clr.className='settings-action';clr.textContent=ar?'مسح قائمة الملفات الحديثة':'Clear recent files';clr.onclick=()=>{recent.clear();showOsd(ar?'تم مسح القائمة':'List cleared')};content.append(clr);
    note(ar?'القائمة تُحفظ على هذا الجهاز فقط (أسماء ومسارات الملفات) ولا تُرسل لأي جهة. الملفات المحذوفة أو المنقولة تختفي من القائمة تلقائيًا.':'The list is kept on this PC only (file names and paths) and is not sent anywhere. Deleted or moved files drop out of the list automatically.');}
  }
  if(active==='files'){
   note(prefs.language==='ar'?'التثبيت يسجل الأنواع أدناه للمستخدم الحالي في «فتح باستخدام». لكي يفتح النقر المزدوج البرنامج، اختر B+ افتراضيًا مرة واحدة في Windows. لا نغيّر اختيارك بالقوة.':'The installer registers the types below in Open with for this user. Choose B+ once as the Windows default for double-click opening. Your defaults are not overridden.');
   let b=document.createElement('button');b.className='settings-action';b.textContent=prefs.language==='ar'?'فتح إعدادات تطبيقات Windows الافتراضية':'Open Windows default apps';b.onclick=()=>window.bplus.openDefaults();content.append(b);
   note('MP4 · M4V · MOV · WebM · MKV · AVI · WMV · FLV · MPEG · MPG · M2V · MTS · M2TS · TS · VOB · 3GP · 3G2 · ASF · DIVX · F4V · OGV');
   note('MP3 · FLAC · WAV · AAC · OGG · M4A · WMA · OPUS · AIFF · AIF · APE · AC3 · DTS · AMR · ALAC · MKA · MP2 · OGA · WEBA');
   note(prefs.language==='ar'?'يعمل FFmpeg المرفق محليًا عند الحاجة. يجهّز أول مسار فيديو وصوت إلى ملف مؤقت قبل التشغيل؛ قد يستغرق الملف الكبير وقتًا ويحتاج مساحة إضافية. إلغاء التجهيز يوقفه. التحويلات تُحذف عند الخروج أو بدء جلسة جديدة. الملف الأصلي لا يتغيّر.':'Bundled FFmpeg runs offline when needed. It remuxes or converts the first video and audio streams to a temporary file before playback. Large files take time and extra disk space. Cancel stops preparation. Conversions are deleted when the app exits or starts a new session. Originals are unchanged.');
   let clearCache=document.createElement('button');clearCache.className='settings-action';clearCache.textContent=prefs.language==='ar'?'مسح الملفات المؤقتة (يوقف التشغيل)':'Clear temporary files (stops playback)';clearCache.onclick=async()=>{playbackSerial++;player.pause();activeResumeKey=null;player.removeAttribute('src');player.load();prep.hidden=true;const ok=await window.bplus.clearMediaCache();showOsd(prefs.language==='ar'?(ok?'تم مسح الملفات المؤقتة':'تعذر المسح. أغلق البرنامج ثم افتحه.'):(ok?'Temporary files cleared':'Could not clear. Close and reopen the app.'));};content.append(clearCache);
   let diagnostics=document.createElement('button');diagnostics.className='settings-action';diagnostics.style.marginInlineStart='8px';diagnostics.textContent=prefs.language==='ar'?'حفظ تقرير فتح الملفات':'Save file-opening report';diagnostics.onclick=()=>window.bplus.exportLaunchReport();content.append(diagnostics);
   note(prefs.language==='ar'?'تقرير فتح الملفات يُحفظ عند طلبك فقط ويحتوي مسارات الملفات المحلية. لا يُرسل إلى أي جهة.':'The file-opening report is saved only on request and includes local file paths. It is not uploaded anywhere.');
   note(prefs.language==='ar'?'الامتداد ليس ضمانًا لكل ترميز. الملفات المحمية DRM والتالفة وبعض الترميزات النادرة غير مدعومة. لا يوجد تبديل لمسارات الصوت أو الترجمات المدمجة. يدعم البرنامج ملفات SRT وVTT الخارجية.':'An extension does not guarantee every codec. DRM, damaged files and some uncommon codecs are unsupported. Embedded audio/subtitle track switching is not included. External SRT and VTT are supported.');
  }
  if(active==='updates'){
   const en=prefs.language==='en';
   window.bplus.appVersion().then(v=>{const el=document.getElementById('upd-cur');if(el)el.textContent=(en?'Current version: B+ ':'الإصدار الحالي: B+ ')+v});
   let cur=document.createElement('p');cur.className='settings-info';cur.id='upd-cur';cur.textContent=(en?'Current version: B+ ':'الإصدار الحالي: B+ ')+(window.BPLUS_APP_VERSION||'');
   let checkBtn=document.createElement('button');checkBtn.className='settings-action';checkBtn.id='upd-check';checkBtn.textContent=en?'Check for updates now':'التحقق من التحديثات الآن';
   let status=document.createElement('p');status.className='settings-info';status.id='upd-status';
   let prog=document.createElement('div');prog.className='upd-progress';prog.id='upd-progress';prog.hidden=true;prog.append(document.createElement('i'));
   let dlBtn=null;let errBox=null;
   const cancelBtn=document.createElement('button');cancelBtn.className='settings-action';cancelBtn.id='upd-cancel';cancelBtn.hidden=true;cancelBtn.textContent=en?'Cancel download':'إلغاء التنزيل';
   cancelBtn.onclick=async()=>{cancelBtn.disabled=true;let ok=false;try{ok=await window.bplus.updateCancel()}catch(e){}cancelBtn.disabled=false;if(ok){cancelBtn.hidden=true;prog.hidden=true;status.textContent=en?'Download canceled. The part already downloaded is kept, so starting again continues from there.':'تم إلغاء التنزيل. الجزء الذي نُزّل محفوظ، فالبدء من جديد يكمل من حيث توقف.';if(dlBtn){dlBtn.disabled=false;dlBtn.textContent=en?'Download and install':'تنزيل وتثبيت'}}};
   const instBtn=document.createElement('button');instBtn.className='settings-action';instBtn.id='upd-install';instBtn.hidden=true;instBtn.textContent=en?'Install now':'تثبيت الآن';
   instBtn.onclick=async()=>{instBtn.disabled=true;let r;try{r=await window.bplus.updateInstall()}catch(e){r='error'}instBtn.disabled=false;if(r==='error')status.textContent=en?'Could not start the installer.':'تعذر تشغيل المثبّت.'};
   window.bplus.updateState().then(s=>{if(!s||document.getElementById('upd-status')!==status)return;if(s.phase==='downloading'){const pct=s.total?Math.min(100,Math.round(s.received/s.total*100)):0;prog.hidden=false;prog.firstElementChild.style.width=pct+'%';status.textContent=(en?'Downloading... ':'جارٍ التنزيل... ')+pct+'%';cancelBtn.hidden=false;checkBtn.disabled=true}else if(s.phase==='ready'){status.textContent=(en?'Update downloaded: B+ ':'تم تنزيل التحديث: B+ ')+s.version;instBtn.hidden=false}}).catch(()=>{});
   checkBtn.onclick=async()=>{checkBtn.disabled=true;status.textContent=en?'Checking for updates...':'جارٍ التحقق من التحديثات...';
    let r;try{r=await window.bplus.updateCheck(!!prefs.updatePre)}catch(e){r=null}checkBtn.disabled=false;
    if(dlBtn){dlBtn.remove();dlBtn=null}
    if(errBox){errBox.remove();errBox=null}
    if(r&&r.status==='available'){status.textContent=(en?'A new version is available: B+ ':'يتوفر إصدار جديد: B+ ')+r.version;
     dlBtn=document.createElement('button');dlBtn.className='settings-action';dlBtn.id='upd-download';dlBtn.textContent=en?'Download and install':'تنزيل وتثبيت';
     dlBtn.onclick=async()=>{dlBtn.disabled=true;prog.hidden=false;prog.firstElementChild.style.width='0%';cancelBtn.hidden=false;
      if(errBox){errBox.remove();errBox=null}
      status.textContent=en?'Downloading... 0%':'جارٍ التنزيل... 0%';
      let d;try{d=await window.bplus.updateDownload(r)}catch(e){d={status:'error',message:String(e&&e.message||e)}}
      cancelBtn.hidden=true;
      if(d&&d.status==='done'){status.textContent=en?'Download complete. The app will restart to install.':'اكتمل التنزيل. سيعاد تشغيل البرنامج للتثبيت.';let ir;try{ir=await window.bplus.updateInstall()}catch(e){ir='error'}
       if(ir==='later'){status.textContent=en?'Update downloaded. Press "Install now" when you are ready.':'تم تنزيل التحديث. اضغط "تثبيت الآن" عندما تكون جاهزًا.';instBtn.hidden=false;prog.hidden=true;dlBtn.hidden=true}
       else if(ir==='error'){status.textContent=en?'Downloaded, but the installer could not start.':'تم التنزيل لكن تعذر تشغيل المثبّت.';instBtn.hidden=false}}
      else if(d&&d.status==='canceled'){prog.hidden=true;dlBtn.disabled=false;dlBtn.textContent=en?'Download and install':'تنزيل وتثبيت';status.textContent=en?'Download canceled. The part already downloaded is kept, so starting again continues from there.':'تم إلغاء التنزيل. الجزء الذي نُزّل محفوظ، فالبدء من جديد يكمل من حيث توقف.'}
      else if(d&&d.status==='busy'){status.textContent=en?'A download is already running. Its progress shows here.':'يوجد تنزيل قيد التشغيل بالفعل. يظهر تقدمه هنا.';prog.hidden=false;cancelBtn.hidden=false}
      else{status.textContent=(en?'Download failed. ':'فشل التنزيل. ')+(d&&d.message?String(d.message):'')+' '+(en?'Press the button to resume where it stopped.':'اضغط الزر للاستكمال من حيث توقف.');dlBtn.textContent=en?'Resume download':'استكمال التنزيل';dlBtn.disabled=false;prog.hidden=true;
       errBox=document.createElement('div');
       let pg=document.createElement('button');pg.className='settings-action';pg.textContent=en?'Open releases page':'فتح صفحة التحديثات';pg.onclick=()=>window.bplus.updateOpenPage(!!prefs.updatePre);
       let cp=document.createElement('button');cp.className='settings-action';cp.textContent=en?'Copy details':'نسخ التفاصيل';cp.onclick=async()=>{try{await navigator.clipboard.writeText(String((d&&d.message)||'no-details'));cp.textContent=en?'Copied':'تم النسخ';setTimeout(()=>{cp.textContent=en?'Copy details':'نسخ التفاصيل'},1500)}catch(e){}};
       errBox.append(pg,cp);
       if(d&&d.logPath){let lp=document.createElement('p');lp.className='settings-info';lp.textContent=(en?'Details saved to: ':'سُجلت التفاصيل في: ')+d.logPath;errBox.append(lp);}
       content.append(errBox);}};
     content.append(dlBtn);}
    else if(r&&r.status==='latest')status.textContent=(en?'You are up to date (B+ ':'أنت على أحدث إصدار (B+ ')+(window.BPLUS_APP_VERSION||document.getElementById('upd-cur')?.textContent.replace(/^[^0-9]*/,'')||'')+').'+(r.version&&!prefs.updatePre?(en?' Latest stable release: ':' آخر إصدار مستقر: ')+r.version+'.':'');
    else if(r&&r.status==='none')status.textContent=en?'No updates published yet. You are on the latest version.':'لا توجد تحديثات منشورة بعد. أنت على أحدث إصدار.';
    else{status.textContent=(en?'Could not check for updates. ':'تعذر التحقق من التحديثات. ')+(r&&r.message?String(r.message)+' — ':'')+(en?'Check your internet connection.':'تحقق من اتصال الإنترنت.');
     errBox=document.createElement('div');
     let pg=document.createElement('button');pg.className='settings-action';pg.textContent=en?'Open releases page':'فتح صفحة التحديثات';pg.onclick=()=>window.bplus.updateOpenPage(!!prefs.updatePre);
     let cp=document.createElement('button');cp.className='settings-action';cp.textContent=en?'Copy details':'نسخ التفاصيل';cp.onclick=async()=>{try{await navigator.clipboard.writeText(String((r&&r.message)||'no-details'));cp.textContent=en?'Copied':'تم النسخ';setTimeout(()=>{cp.textContent=en?'Copy details':'نسخ التفاصيل'},1500)}catch(e){}};
     errBox.append(pg,cp);
     if(r&&r.logPath){let lp=document.createElement('p');lp.className='settings-info';lp.textContent=(en?'Details saved to: ':'سُجلت التفاصيل في: ')+r.logPath;errBox.append(lp);}
     content.append(errBox);}};
   content.append(cur,checkBtn,status,prog,cancelBtn,instBtn);
   note(en?'Updates are downloaded from the official B+ page on GitHub. Your settings are kept when updating.':'تُنزَّل التحديثات من صفحة B+ الرسمية على GitHub. تُحفظ إعداداتك عند التحديث.');
  }
  if(active==='about'){content.style.textAlign='center';}else{content.style.textAlign='start';}
  if(active==='about'){let logo=document.createElement('img');logo.className='about-logo';logo.src='about-logo.png';logo.alt='Bplus Software';logo.style.cssText='width:99px;height:99px;display:block;margin:4px auto 6px;border-radius:20px';content.append(logo);note('B+ 1.0.43');note(prefs.language==='ar'?'تم تطوير البرنامج بواسطة':'Developed by');let identity=document.createElement('div');identity.className='about-identity';identity.dir='auto';identity.textContent=window.BPLUS_IDENTITY?.name||'[الاسم قيد التأكيد]';content.append(identity);note(window.BPLUS_IDENTITY?.email||'[البريد قيد التأكيد]');note(prefs.language==='ar'?'الرجاء الدعاء لوالدي (حلمي سعدون) بالرحمة والمغفرة':'Please pray for my father (Helmy Sadoun) for mercy and forgiveness');aboutApps();note(prefs.language==='ar'?'واجهة أصلية. بدون إعلانات أو تفعيل. مبني على \u2066Electron\u2069 و\u2066Chromium\u2069. محرك \u2066FFmpeg\u2069 منفصل ومرفق. تحتفظ المكونات الخارجية برخصها.':'Original interface. No ads or activation. Built with Electron, Chromium and FFmpeg. Third-party licenses apply.');}
 }
 function aboutApps(){const ar=prefs.language==='ar';const sec=document.createElement('div');sec.className='about-apps';sec.dir=ar?'rtl':'ltr';
  const row=document.createElement('div');row.className='about-links';[['github','GitHub'],['mail',ar?'راسلني':'Email'],['facebook','Facebook'],['youtube','YouTube']].forEach(([k,l])=>{const b=document.createElement('button');b.type='button';b.className='settings-action';b.textContent=l;b.onclick=()=>window.bplus.openAbout(k);row.append(b)});sec.append(row);content.append(sec)}
 function open(section){if(document.getElementById('quick-av'))document.getElementById('quick-av').hidden=true;active=section||prefs.lastSection||'playback';prefs.lastSection=active;save();render();overlay.hidden=false;hidePops()}
 function close(){overlay.hidden=true}
 overlay.querySelector('#settings-close').onclick=close;overlay.querySelector('#settings-done').onclick=close;
 overlay.querySelector('#settings-reset').onclick=()=>{(groups[active]||[]).forEach(k=>prefs[k]=Array.isArray(defaults[k])?defaults[k].slice():defaults[k]);save();syncDelay();render()};
 overlay.addEventListener('click',e=>{if(e.target===overlay)close()});document.addEventListener('keydown',e=>{if(!overlay.hidden&&e.key==='Escape'){e.stopImmediatePropagation();close()}});
 const spd={el:null,
  toPos(v){return Math.round((Math.log2(v)+2)*100)},
  fromPos(x){let v=Math.pow(2,x/100-2);v=Math.round(v*20)/20;if(Math.abs(v-1)<0.04)v=1;return Math.min(4,Math.max(0.25,v))},
  fmt(v){return (Math.round(v*100)/100)+'×'},
  apply(v){v=Math.min(4,Math.max(0.25,Math.round(v*100)/100));prefs.rate=v;save();player.playbackRate=v;rateIdx=RATES.reduce((b,r,k)=>Math.abs(r-v)<Math.abs(RATES[b]-v)?k:b,0);$('b-speed').textContent=spd.fmt(v)},
  close(){if(spd.el){spd.el.remove();spd.el=null;document.removeEventListener('mousedown',spd.out,true);document.removeEventListener('keydown',spd.key,true);player.removeEventListener('ratechange',spd.sync)}},
  out(e){if(spd.el&&!spd.el.contains(e.target)&&!$('b-speed').contains(e.target))spd.close()},
  key(e){if(e.key==='Escape'){spd.close()}},
  sync(){if(!spd.el)return;const v=player.playbackRate;spd.el.querySelector('input').value=spd.toPos(v);spd.el.querySelector('.spd-val').textContent=spd.fmt(v);spd.el.querySelectorAll('.spd-mark').forEach(b=>b.classList.toggle('on',Math.abs(+b.dataset.v-v)<0.001))},
  open(){const ar=prefs.language==='ar';spd.close();const el=document.createElement('div');el.id='speed-pop';el.dir=ar?'rtl':'ltr';
   const head=document.createElement('div');head.className='spd-head';const t=document.createElement('span');t.textContent=ar?'سرعة التشغيل':'Playback speed';const val=document.createElement('b');val.className='spd-val';val.dir='ltr';head.append(t,val);
   const input=document.createElement('input');input.type='range';input.min=0;input.max=400;input.step=1;input.dir='ltr';input.setAttribute('aria-label',t.textContent);
   input.oninput=()=>{spd.apply(spd.fromPos(+input.value))};input.addEventListener('pointerup',()=>input.blur());
   const marks=document.createElement('div');marks.className='spd-marks';marks.dir='ltr';
   [0.25,0.5,1,1.5,2,3,4].forEach(v=>{const b=document.createElement('button');b.type='button';b.className='spd-mark';b.dataset.v=v;b.textContent=v+'×';b.style.left=(spd.toPos(v)/4)+'%';b.onclick=()=>spd.apply(v);marks.append(b)});
   const foot=document.createElement('div');foot.className='spd-foot';const rst=document.createElement('button');rst.type='button';rst.textContent=ar?'إعادة إلى 1×':'Reset to 1×';rst.onclick=()=>spd.apply(1);
   const hint=document.createElement('span');hint.className='spd-hint';hint.textContent=ar?'Z أبطأ · X أسرع · C عادي':'Z slower · X faster · C normal';foot.append(hint,rst);
   el.append(head,input,marks,foot);document.body.append(el);spd.el=el;
   placePanel(el,$('b-speed'));
   document.addEventListener('mousedown',spd.out,true);document.addEventListener('keydown',spd.key,true);player.addEventListener('ratechange',spd.sync);spd.sync();placePanel(el,$('b-speed'))}};
 player.addEventListener('ratechange',()=>{$('b-speed').textContent=spd.fmt(player.playbackRate)});
 $('b-speed').onclick=(ev)=>{ev.stopPropagation();if(spd.el){spd.close();return}hidePops();{const q=document.getElementById('quick-av');if(q)q.hidden=true}spd.open()};
 $('b-av').onclick=(e)=>{e.stopPropagation();openQuick()};$('b-set').onclick=()=>open('playback');window.addEventListener('bplus-about',()=>open('about'));window.bplus.onMenuAction(a=>{if(a==='about')open('about')});
 // Configurable shortcuts. Ctrl file dialogs and F11 remain fixed.
 document.addEventListener('keydown',e=>{if(!overlay.hidden||e.ctrlKey||e.metaKey||e.altKey||['INPUT','SELECT','TEXTAREA','BUTTON','A'].includes(e.target.tagName))return;let key=e.key===' '?'Space':e.key.length===1?e.key.toLowerCase():e.key;if(e.shiftKey&&key.length===1)return;
 const subBump=(d)=>{prefs.subDelay=Math.max(-600,Math.min(600,Math.round(((+prefs.subDelay||0)+d)*10)/10));save();syncDelay();subSaveSoon();const v=prefs.subDelay;showOsd(prefs.language==='ar'?('الترجمة '+(v>0?'متأخرة':'متقدمة')+' '+Math.abs(v).toFixed(1)+' ث'):('Subtitles '+(v>0?'later':'earlier')+' by '+Math.abs(v).toFixed(1)+'s'))};
const rateBump=(m)=>{const v=m===0?1:Math.min(4,Math.max(0.25,Math.round(player.playbackRate*m*100)/100));player.playbackRate=v;rateIdx=RATES.reduce((b,r,i)=>Math.abs(r-v)<Math.abs(RATES[b]-v)?i:b,0);showOsd((prefs.language==='ar'?'السرعة ':'Speed ')+v+'×')};
const actions={shortcutSlower:()=>rateBump(0.8),shortcutFaster:()=>rateBump(1.25),shortcutNormal:()=>rateBump(0),shortcutPlay:togglePlay,shortcutSubEarlier:()=>subBump(-0.5),shortcutSubLater:()=>subBump(0.5),shortcutFull:toggleFullscreen,shortcutFsCycle:cycleFullscreen,shortcutMute:()=>bMute.click(),shortcutNext:next,shortcutPrev:prev,shortcutStop:()=>$('b-stop').click(),shortcutSub:toggleSubtitleVisible,shortcutPlaylist:()=>playlistEl.classList.toggle('hidden'),shortcutSettings:()=>open(),shortcutSnapshot:takeSnapshot,shortcutSeekForward:()=>queuePlaybackSeek(+prefs.seekStep||5,true),shortcutSeekBack:()=>queuePlaybackSeek(-(+prefs.seekStep||5),true),shortcutVolumeUp:()=>{vol.value=Math.min(200,+vol.value+5);vol.dispatchEvent(new Event('input'))},shortcutVolumeDown:()=>{vol.value=Math.max(0,+vol.value-5);vol.dispatchEvent(new Event('input'))}};
 const command=Object.keys(actions).find(k=>prefs[k]===key);if(command){e.preventDefault();e.stopImmediatePropagation();if(e.repeat&&(command==='shortcutFsCycle'||command==='shortcutFull'))return;actions[command]();}
 },true);
 function translateChrome(){let en=prefs.language==='en';const titles={'pl-add':['إضافة ملفات','Add files'],'pl-clear':['مسح الكل','Clear all'],'pl-lib':['المكتبات','Libraries'],'tb-recent':['الملفات الحديثة','Recent files'],'b-play':['تشغيل / إيقاف','Play / pause'],'b-stop':['إيقاف','Stop'],'b-prev':['السابق','Previous'],'b-next':['التالي','Next'],'b-mute':['كتم الصوت','Mute'],'b-subvis':['انقر بزر الفأرة الأيمن لاختيار ترجمة أو البحث عنها','Right-click to choose or search for a subtitle'],'b-snap':['لقطة شاشة','Snapshot'],'b-speed':['سرعة التشغيل','Playback speed'],'b-set':['الإعدادات','Settings'],'b-av':['الصورة والصوت','Video & audio'],'b-pl':['قائمة التشغيل','Playlist'],'tb-menu':['القائمة','Menu'],'tb-purefs':['ملء الشاشة بدون قوائم','Clean fullscreen'],'tb-opacity':['شفافية النافذة','Window opacity'],'tb-snap':['لقطة شاشة','Snapshot'],'tb-mini':['نافذة مصغّرة','Mini window'],'b-mini':['نافذة مصغّرة','Mini window'],'mini-back':['العودة إلى النافذة العادية','Back to the normal window'],'tb-subs':['الترجمة (إظهار / إخفاء)','Subtitles on / off'],'tb-pl':['قائمة التشغيل','Playlist'],'tb-speed':['سرعة التشغيل','Playback speed'],'tb-ab':['تكرار مقطع A-B','Loop section A-B'],'tb-open':['فتح ملف','Open file'],'pl-sort':['ترتيب القائمة','Sort playlist'],'tb-pin':['تثبيت في المقدمة','Always on top'],'win-min':['تصغير','Minimize'],'win-max':['تكبير','Maximize'],'win-close':['إغلاق','Close']};Object.entries(titles).forEach(([id,x])=>$(id).title=x[en?1:0]);document.querySelector('.pl-title').textContent=en?'Playlist':'قائمة التشغيل';{const mb=document.querySelector('#mini-back span');if(mb)mb.textContent=en?'Normal window':'النافذة العادية';const pc=document.querySelector('#media-preparation button');if(pc)pc.textContent=en?'Cancel':'إلغاء';}document.querySelector('.hint-sub').textContent=en?'Drop video or audio here, or press Ctrl+O':'أفلت ملفات الفيديو أو الصوت هنا، أو اضغط Ctrl+O';if(!playlist.length)plEmpty.innerHTML=en?'Playlist is empty<br><span>Add files to start</span>':'القائمة فارغة<br><span>أضف ملفات للبدء</span>';}
 // Translate menu labels at creation, retaining the original action handlers.
 const originalPop=popItem;const menuEnglish={'فتح ملف...':'Open file...','فتح مجلد...':'Open folder...','تحميل ملف ترجمة...':'Load subtitles...','إظهار / إخفاء الترجمة':'Toggle subtitles','قائمة التشغيل':'Playlist','ملء الشاشة':'Fullscreen','حول B+':'About B+','خروج':'Exit','تشغيل / إيقاف مؤقت':'Play / pause','التالي':'Next','السابق':'Previous','تحميل ترجمة...':'Load subtitles...','لقطة شاشة':'Snapshot'};
 popItem=function(container,label,shortcut,fn,opts){return originalPop(container,prefs.language==='en'?(menuEnglish[label]||label):label,shortcut,fn,opts)};
 const quick=document.createElement('div');quick.id='quick-av';quick.hidden=true;quick.dir='rtl';quick.setAttribute('role','dialog');document.body.append(quick);

 /* ---- Recent files: stored only on this PC (localStorage), file paths only ---- */
 const RK='bplus-recent';
 const recent={
  list(){try{const a=JSON.parse(localStorage.getItem(RK)||'[]');return Array.isArray(a)?a.filter(x=>x&&typeof x.path==='string'):[]}catch{return[]}},
  write(a){try{localStorage.setItem(RK,JSON.stringify(a))}catch{}},
  max(){return [5,10,20,50].includes(Number(prefs.recentMax))?Number(prefs.recentMax):10},
  add(item){if(!prefs.recentOn||!item||!item.path)return;const key=resumeKey(item.path);const a=recent.list().filter(x=>resumeKey(x.path)!==key);a.unshift({path:item.path,name:item.name||item.path.split(/[\\/]/).pop()});recent.write(a.slice(0,recent.max()));recent.refresh()},
  trim(){recent.write(recent.list().slice(0,recent.max()));recent.refresh()},
  clear(){recent.write([]);recent.refresh()},
  async live(){const a=recent.list();if(!a.length)return a;let es=[];try{es=await window.bplus.entriesForPaths(a.map(x=>x.path))}catch{return a}if(!Array.isArray(es)||es.length!==a.length)return a;const ok=a.filter((x,i)=>es[i]&&es[i].size!==undefined);if(ok.length!==a.length)recent.write(ok);return ok},
  async open(path){const [e]=await window.bplus.entriesForPaths([path]);if(!e||e.size===undefined){showOsd(prefs.language==='ar'?'الملف غير موجود':'File not found');recent.live().then(recent.refresh);return}if(playlist.length===0)addWithSiblings([e]);else{playlist.push(e);renderPlaylist();playAt(playlist.length-1)}},
  async refresh(){const box=document.getElementById('recent-start');if(!box)return;const ar=prefs.language==='ar';const hidden=!prefs.recentOn||!dropHint||dropHint.classList.contains('hidden');if(hidden){box.hidden=true;return}const a=(await recent.live()).slice(0,5);if(!a.length){box.hidden=true;return}box.replaceChildren();box.dir=BPLUS_I18N.isRtl(prefs.uiLang)?'rtl':'ltr';let h=document.createElement('div');h.className='recent-head';h.textContent=ar?'الملفات الحديثة':'Recent files';box.append(h);a.forEach(x=>{let b=document.createElement('button');b.type='button';b.className='recent-item';b.title=x.path;let n=document.createElement('span');n.className='recent-name';n.dir='auto';n.textContent=x.name;let d=document.createElement('span');d.className='recent-dir';d.dir='auto';d.textContent=x.path.replace(/[\\/][^\\/]*$/,'').split(/[\\/]/).slice(-1)[0]||'';b.append(n,d);b.onclick=()=>recent.open(x.path);box.append(b)});box.hidden=false},
  async fill(c){const ar=prefs.language==='ar';const a=await recent.live();if(!prefs.recentOn)popItem(c,ar?'السجل متوقف في الإعدادات':'History is off in Settings',null,()=>open('general'));else if(!a.length)popItem(c,ar?'لا توجد ملفات حديثة':'No recent files',null,()=>{});else{a.forEach(x=>popItem(c,x.name,null,()=>recent.open(x.path)));popSep(c);popItem(c,ar?'مسح القائمة':'Clear list',null,recent.clear)}},
  async menu(anchor){const ar=prefs.language==='ar';const a=await recent.live();showPop(menuPop,anchor,c=>{popHead(c,ar?'الملفات الحديثة':'Recent files');if(!prefs.recentOn)popItem(c,ar?'السجل متوقف في الإعدادات':'History is off in Settings',null,()=>open('general'));else if(!a.length)popItem(c,ar?'لا توجد ملفات حديثة':'No recent files',null,()=>{});else{a.forEach(x=>popItem(c,x.name,null,()=>recent.open(x.path)));popSep(c);popItem(c,ar?'مسح القائمة':'Clear list',null,recent.clear)}})}
 };
 window.BPLUS_RECENT=recent;
 if(typeof MutationObserver!=='undefined'&&dropHint)new MutationObserver(()=>recent.refresh()).observe(dropHint,{attributes:true,attributeFilter:['class']});
 setTimeout(()=>recent.refresh(),0);
 const QUICK_TABS={video:['brightness','contrast','saturation'],audio:['boost','bass','mid','treble']};
 let quickTab='video';
 function renderQuick(tab){
  quickTab=tab;quick.replaceChildren();quick.dir=BPLUS_I18N.isRtl(prefs.uiLang)?'rtl':'ltr';
  const ar=prefs.language==='ar';
  let h=document.createElement('header');
  let tabs=document.createElement('div');tabs.className='quick-tabs';tabs.setAttribute('role','tablist');
  [['video',ar?'الصورة':'Video'],['audio',ar?'الصوت':'Audio']].forEach(([k,label])=>{let b=document.createElement('button');b.type='button';b.textContent=label;b.setAttribute('role','tab');b.setAttribute('aria-selected',String(k===tab));if(k===tab)b.className='on';b.onclick=()=>{renderQuick(k);placeQuick()};tabs.append(b)});quick.append(tabs);
  QUICK_TABS[tab].forEach(key=>quick.append(row(key)));
  let foot=document.createElement('footer');let reset=document.createElement('button');reset.textContent=ar?'إعادة ضبط':'Reset';reset.onclick=()=>{QUICK_TABS[tab].forEach(k=>prefs[k]=defaults[k]);delete prefs.autoPrev;save();renderQuick(tab)};if(tab==='video'){let st=document.createElement('span');st.className='auto-note';st.id='auto-note';let ab=document.createElement('button');ab.type='button';ab.id='auto-adjust';ab.className='auto-btn';ab.textContent=ar?'ضبط تلقائي':'Auto adjust';ab.onclick=()=>autoAdjust(ab,st,ar);foot.append(st,ab)}foot.append(reset);quick.append(foot);
 }

 /* ---- Auto adjust: one tap sets brightness / contrast / saturation for the current video ----
    Samples the raw picture (no CSS filter) on a small canvas, picks the best values from the real brightness histogram within safe limits, and restores your old values when the next video loads. */
 const AUTO_LIM={brightness:[75,150],contrast:[90,125],saturation:[90,120]};
 function sampleFrame(){
  const w=96,h=54,cv=document.createElement('canvas');cv.width=w;cv.height=h;const cx=cv.getContext('2d',{willReadFrequently:true});
  cx.drawImage(player,0,0,w,h);const d=cx.getImageData(0,0,w,h).data;
  const lum=new Float32Array(w*h);let sat=0;
  for(let i=0,p=0;i<d.length;i+=4,p++){const r=d[i]/255,g=d[i+1]/255,b=d[i+2]/255;lum[p]=0.2126*r+0.7152*g+0.0722*b;const mx=Math.max(r,g,b),mn=Math.min(r,g,b);sat+=mx>0.05?(mx-mn)/mx:0}
  // ignore black bars: rows and columns at the edges that are almost black
  let t=0,bt=h-1,l=0,rt=w-1;const rowMax=y=>{let m=0;for(let x=0;x<w;x++)m=Math.max(m,lum[y*w+x]);return m},colMax=x=>{let m=0;for(let y=0;y<h;y++)m=Math.max(m,lum[y*w+x]);return m};
  while(t<h-4&&rowMax(t)<0.04)t++;while(bt>t+3&&rowMax(bt)<0.04)bt--;while(l<w-4&&colMax(l)<0.04)l++;while(rt>l+3&&colMax(rt)<0.04)rt--;
  const hist=new Float32Array(256);let n=0,sv=0;
  for(let y=t;y<=bt;y++)for(let x=l;x<=rt;x++){const v=lum[y*w+x];hist[Math.min(255,Math.round(v*255))]++;n++}
  return {hist,n,sat:sat/(w*h)};
 }
 function pct(hist,n,q){let c=0;for(let i=0;i<256;i++){c+=hist[i];if(c>=n*q)return i/255}return 1}
 function planAuto(frames){
  const hist=new Float32Array(256);let n=0,sat=0;frames.forEach(f=>{for(let i=0;i<256;i++)hist[i]+=f.hist[i];n+=f.n;sat+=f.sat});sat/=frames.length;
  if(n<50)return null;
  const med=pct(hist,n,0.5),p5=pct(hist,n,0.05),p95=pct(hist,n,0.95),spread=p95-p5;
  if(p95<0.04)return {black:true};
  const good=med>=0.36&&med<=0.54&&spread>=0.55&&p95<=0.97&&p5>=0.02;
  // try every allowed brightness/contrast pair on the histogram and keep the one closest to a well-exposed picture
  let best={cost:1e9,b:100,c:100};
  for(let b=AUTO_LIM.brightness[0];b<=AUTO_LIM.brightness[1];b+=5)for(let c=AUTO_LIM.contrast[0];c<=AUTO_LIM.contrast[1];c+=5){
   const map=v=>Math.min(1,Math.max(0,(v*b/100-0.5)*c/100+0.5));
   const m2=map(med),sp=map(p95)-map(p5);let clipHi=0,clipLo=0;for(let i=0;i<256;i++){const o=map(i/255);if(o>=0.99)clipHi+=hist[i];if(o<=0.01)clipLo+=hist[i]}
   const base=(()=>{let ch=0,cl=0;for(let i=0;i<256;i++){if(i/255>=0.99)ch+=hist[i];if(i/255<=0.01)cl+=hist[i]}return [ch/n,cl/n]})();
   const extraClip=Math.max(0,clipHi/n-Math.max(base[0],0.01))+Math.max(0,clipLo/n-Math.max(base[1],0.01));
   const cost=Math.pow(m2-0.45,2)*4+Math.pow(Math.min(sp,0.8)-0.72,2)*(sp<0.72?1:0)+extraClip*6+(Math.abs(b-100)+Math.abs(c-100))/4000;
   if(cost<best.cost)best={cost,b,c};
  }
  const s=sat<0.15?115:sat<0.22?108:sat>0.65?92:100;
  return {good,b:good?100:best.b,c:good?100:best.c,s:good?100:s,med,sat};
 }
 let autoBusy=false;
 async function autoAdjust(btn,note,ar){
  if(autoBusy)return;
  const say=(a,e)=>{note.textContent=ar?a:e};
  if(!player.videoWidth||player.readyState<2){say('لا توجد صورة لضبطها','No picture to adjust');return}
  autoBusy=true;btn.disabled=true;say('جارٍ التحليل...','Analyzing...');
  try{
   // use the real, unfiltered picture: take a few frames while playing so one dark or bright shot does not decide
   const frames=[];const count=player.paused?1:6;
   for(let i=0;i<count;i++){frames.push(sampleFrame());if(i<count-1)await new Promise(r=>setTimeout(r,180))}
   const plan=planAuto(frames);
   if(!plan){say('تعذر تحليل الصورة','Could not read the picture')}
   else if(plan.black){say('الصورة سوداء الآن، جرّب عند ظهور مشهد','The picture is black right now. Try again on a scene')}
   else if(plan.good){say('الصورة جيدة بالفعل','Already looks good')}
   else{
    if(!prefs.autoPrev)prefs.autoPrev={brightness:prefs.brightness,contrast:prefs.contrast,saturation:prefs.saturation};
    prefs.brightness=plan.b;prefs.contrast=plan.c;prefs.saturation=plan.s;save();
    QUICK_TABS.video.forEach(k=>{const i=quick.querySelector('input[data-pref="'+k+'"]');if(i){i.value=prefs[k];const o=i.parentElement.querySelector('output');if(o)o.textContent=prefs[k]+'%'}});
    note.textContent=ar?'تم الضبط لهذا الفيديو':'Adjusted for this video';
   }
  }catch(e){say('تعذر تحليل الصورة','Could not read the picture')}
  autoBusy=false;btn.disabled=false;
 }
 // the auto values belong to one video: when the next one loads, put the previous values back
 player.addEventListener('loadedmetadata',()=>{if(prefs.autoPrev){Object.assign(prefs,prefs.autoPrev);delete prefs.autoPrev;save()}});
 function placeQuick(){placePanel(quick,$('b-av'))}
 function placePanel(el,btn){const a=$('b-av').getBoundingClientRect();const w=el.offsetWidth,h=el.offsetHeight;el.style.left=Math.max(8,Math.min(a.right-w,innerWidth-w-8))+'px';{const bb=(btn||$('b-av')).getBoundingClientRect(),L=parseFloat(el.style.left);el.style.setProperty('--ax',Math.max(14,Math.min(w-14,bb.left+bb.width/2-L))+'px');el.classList.add('ptr')}const c=document.getElementById('controls').getBoundingClientRect();el.style.top=Math.max(8,c.top-h)+'px'}
 function openQuick(){
  if(!quick.hidden){quick.hidden=true;return}
  hidePops();spd.close();overlay.hidden=true;renderQuick(quickTab);quick.hidden=false;placeQuick();
 }
 quick.addEventListener('click',e=>e.stopPropagation());document.addEventListener('click',()=>quick.hidden=true);document.addEventListener('keydown',e=>{if(e.key==='Escape')quick.hidden=true});
 let updOsdT=0;
 window.bplus.onUpdateProgress(p=>{const el=document.getElementById('upd-progress');const pct=p&&p.total?Math.min(100,Math.round(p.received/p.total*100)):0;
  if(el){el.hidden=false;if(el.firstElementChild)el.firstElementChild.style.width=pct+'%'}
  const st=document.getElementById('upd-status');if(st&&p&&p.total){const mb=x=>(x/1048576).toFixed(1);const en2=prefs.language==='en';st.textContent=(en2?'Downloading... ':'جارٍ التنزيل... ')+pct+'% ('+mb(p.received)+' / '+mb(p.total)+' MB)'+(p.attempt>1?(en2?' - resumed':' - تم الاستئناف'):'')}
  else{const now=Date.now();if(now-updOsdT>900){updOsdT=now;showOsd((prefs.language==='en'?'Downloading update... ':'جارٍ تنزيل التحديث... ')+pct+'%')}}});
 window.bplus.appVersion().then(v=>{window.BPLUS_APP_VERSION=v});
 setTimeout(async()=>{try{if(prefs.updateAuto===false)return;const r=await window.bplus.updateCheck(!!prefs.updatePre);if(r&&r.status==='available')window.bplus.updatePrompt(r)}catch(e){}},7000);
 playlistEl.classList.toggle('hidden',!prefs.playlist);apply();translateChrome();BPLUS_I18N.setLang(prefs.uiLang);
 // Auto-position: the subtitle is drawn by the program inside the real video picture (not the whole window with its black bars), centred, above the bottom gap and inside the side gaps, so it follows window size and aspect ratio. The browser's own cue drawing is made invisible while this is on.
 let sab=null,saKey='';
 function subAutoDraw(force){
  if(!prefs.subAuto){if(sab){sab.remove();sab=null;saKey=''}return}
  const wrap=document.getElementById('video-wrap');if(!wrap||!player.videoWidth||!player.videoHeight){if(sab)sab.hidden=true;return}
  if(!sab){sab=document.createElement('div');sab.id='sub-auto';wrap.append(sab)}
  const cues=[];for(const tr of player.textTracks){if(tr.mode!=='showing'||!tr.activeCues)continue;for(const c of tr.activeCues)cues.push(c)}
  const W=player.clientWidth,H=player.clientHeight,fit=player.style.objectFit||'contain';let pw=W,ph=H;
  if(fit==='contain'){const s=Math.min(W/player.videoWidth,H/player.videoHeight);pw=player.videoWidth*s;ph=player.videoHeight*s}
  const pr=player.getBoundingClientRect(),wr=wrap.getBoundingClientRect();
  const L=pr.left-wr.left+(W-pw)/2,T=pr.top-wr.top+(H-ph)/2;
  const key=[cues.map(c=>c.startTime+'|'+c.text).join('~'),Math.round(L),Math.round(T),Math.round(pw),Math.round(ph),prefs.subSize,prefs.subColor,prefs.subFont,prefs.subBack,prefs.subBackOpacity,prefs.subOpacity,prefs.subStroke,prefs.subStrokeColor,prefs.subBottom,prefs.subSide].join('#');
  if(!force&&key===saKey)return;saKey=key;
  Object.assign(sab.style,{position:'absolute',left:L+'px',top:T+'px',width:pw+'px',height:ph+'px',pointerEvents:'none',display:'flex',alignItems:'flex-end',justifyContent:'center',boxSizing:'border-box',paddingBottom:(ph*Number(prefs.subBottom)/100)+'px',paddingInline:(pw*Number(prefs.subSide)/100)+'px',zIndex:'5'});
  sab.hidden=!cues.length;sab.replaceChildren();
  if(cues.length){const box=document.createElement('div');Object.assign(box.style,{textAlign:'center',whiteSpace:'pre-wrap',fontSize:prefs.subSize+'px',color:subTextColor(),fontFamily:`'${prefs.subFont}','Cairo','Segoe UI',Tahoma,sans-serif`,lineHeight:'1.35',maxWidth:'100%',padding:prefs.subBack?'2px 10px':'0',background:subBgColor(),textShadow:subShadow(),borderRadius:prefs.subBack?'4px':'0'});
   cues.forEach((c,i)=>{if(i)box.append(document.createElement('br'));try{box.append(c.getCueAsHTML())}catch(e){box.append(document.createTextNode(c.text))}});sab.append(box)}
 }
 setInterval(()=>{if(prefs.subAuto)subAutoDraw(false)},120);
 window.BPLUS_SETTINGS={open,close,prefs,apply,save,audio,applyAudio,overlay,getAudio:()=>({ctx,gain,eq,analyser}),syncDelay};
})();
;(function(){ // fill portion of the custom sliders
 const sync=el=>{const mn=+el.min||0,mx=el.max===''?100:+el.max,v=+el.value;el.style.setProperty('--p',(mx>mn?Math.max(0,Math.min(100,(v-mn)/(mx-mn)*100)):0)+'%')};
 const all=()=>document.querySelectorAll('input[type=range]').forEach(sync);
 document.addEventListener('input',e=>{if(e.target&&e.target.type==='range')sync(e.target)},true);
 setInterval(all,300);all();
})();
