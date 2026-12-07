// Subtitle file reading: encoding detection and decoding. Pure functions, no Electron.
const ENCODINGS=[
 ['auto','Auto','تلقائي'],['utf-8','UTF-8','UTF-8'],['utf-16le','UTF-16','UTF-16'],['windows-1256','Arabic (Windows-1256)','عربي \u2066Windows-1256\u2069'],
 ['windows-1252','Western (Windows-1252)','غربي \u2066Windows-1252\u2069'],['windows-1251','Cyrillic (Windows-1251)','سيريلي \u2066Windows-1251\u2069'],
 ['windows-1254','Turkish (Windows-1254)','تركي \u2066Windows-1254\u2069'],['windows-1255','Hebrew (Windows-1255)','عبري \u2066Windows-1255\u2069'],
 ['windows-1253','Greek (Windows-1253)','يوناني \u2066Windows-1253\u2069'],['windows-1250','Central European (Windows-1250)','وسط أوروبا \u2066Windows-1250\u2069'],
 ['gbk','Chinese (GBK)','صيني \u2066GBK\u2069'],['shift_jis','Japanese (Shift-JIS)','ياباني \u2066Shift-JIS\u2069'],['euc-kr','Korean (EUC-KR)','كوري \u2066EUC-KR\u2069']
];
const NAMES=new Set(ENCODINGS.map(e=>e[0]));
function dec(buf,enc){try{return new TextDecoder(enc,{fatal:false}).decode(buf)}catch{return new TextDecoder('utf-8').decode(buf)}}
function bomOf(buf){
 if(buf.length>=3&&buf[0]===0xEF&&buf[1]===0xBB&&buf[2]===0xBF)return 'utf-8';
 if(buf.length>=2&&buf[0]===0xFF&&buf[1]===0xFE)return 'utf-16le';
 if(buf.length>=2&&buf[0]===0xFE&&buf[1]===0xFF)return 'utf-16be';
 return null;
}
// Guess the encoding of a text file without a BOM.
function detect(buf){
 const b=bomOf(buf);if(b)return b;
 // UTF-16 without BOM: every other byte is zero in Latin or Arabic text.
 let z0=0,z1=0;const n=Math.min(buf.length,4000);for(let i=0;i<n;i++){if(buf[i]===0){if(i%2)z1++;else z0++}}
 // Arabic or other non-Latin text has few ASCII letters, so a small share of zero bytes (the timestamps and digits) is enough when they all sit on one side.
 if(n>=8&&z1>=n/50&&z1>=4&&z0<=z1/50)return 'utf-16le';if(n>=8&&z0>=n/50&&z0>=4&&z1<=z0/50)return 'utf-16be';
 try{new TextDecoder('utf-8',{fatal:true}).decode(buf);return 'utf-8'}catch{}
 let high=0;for(let i=0;i<n;i++)if(buf[i]>=0x80)high++;
 if(!high)return 'utf-8';
 const slice=buf.subarray(0,Math.min(buf.length,20000));
 const t56=dec(slice,'windows-1256');let ar=0;for(const ch of t56){const c=ch.codePointAt(0);if(c>=0x0621&&c<=0x064A)ar++}
 const h2=(()=>{let h=0;for(let i=0;i<slice.length;i++)if(slice[i]>=0x80)h++;return h})();
 if(h2&&ar/h2>=0.85)return 'windows-1256';
 const t51=dec(slice,'windows-1251');let cy=0;for(const ch of t51){const c=ch.codePointAt(0);if((c>=0x0410&&c<=0x044F)||c===0x0401||c===0x0451)cy++}
 if(h2>=8&&cy/h2>=0.85)return 'windows-1251';
 return 'windows-1252';
}
// Returns {text, encoding}. enc 'auto' (or unknown) detects.
function decodeSubtitle(buf,enc){
 let e=NAMES.has(enc)&&enc!=='auto'?enc:detect(buf);
 const b=bomOf(buf);
 if(e==='utf-16le'&&b!=='utf-16le'&&buf.length&&b==='utf-16be')e='utf-16be';
 let text=dec(buf,e==='utf-16be'?'utf-16be':e);
 if(text.charCodeAt(0)===0xFEFF)text=text.slice(1);
 if(!/^utf-16/.test(e)&&text.indexOf('\u0000')>=0)text=text.replace(/\u0000/g,'');
 return {text,encoding:e};
}
// What a file really is, judged by its bytes and not by its name.
// vobsub: MPEG program stream (.sub next to an .idx). pgs: Blu-ray subtitle segments (.sup). archive: zip/gzip/rar/7z. video: mkv/mp4/avi container.
// binary: other non-text data. text: anything that can be decoded as subtitle text (junk NUL bytes are removed).
function sniff(buf){
 const h=buf.subarray(0,4096);
 if(h.length>=4&&h[0]===0&&h[1]===0&&h[2]===1&&h[3]===0xBA)return 'vobsub';
 if(h.length>=13&&h[0]===0x50&&h[1]===0x47&&[0x14,0x15,0x16,0x17,0x80].includes(h[10]))return 'pgs';
 const at=(i,str)=>{for(let k=0;k<str.length;k++)if(h[i+k]!==str.charCodeAt(k))return false;return h.length>=i+str.length};
 if(at(0,'PK\x03\x04')||(h[0]===0x1F&&h[1]===0x8B)||at(0,'Rar!')||at(0,'7z\xBC\xAF')||at(0,'BZh'))return 'archive';
 if((h[0]===0x1A&&h[1]===0x45&&h[2]===0xDF&&h[3]===0xA3)||at(4,'ftyp')||(at(0,'RIFF')&&at(8,'AVI ')))return 'video';
 if(!h.includes(0))return 'text';
 if(/^utf-16/.test(detect(buf)))return 'text';
 let z=0,c=0;for(const x of h){if(x===0)z++;else if(x<9||(x>13&&x<32&&x!==27))c++}
 return (z<=h.length/100&&c<=h.length/50)?'text':'binary';
}

// Subtitles downloaded from the net often arrive as a zip or gzip with the original name changed to .srt. Unpack in memory (nothing is written to disk).
const zlib=require('zlib');
const MAX_OUT=20e6;
function unzipEntries(buf){
 const out=[];
 let e=-1;for(let i=buf.length-22;i>=Math.max(0,buf.length-22-65535);i--){if(buf.readUInt32LE(i)===0x06054b50){e=i;break}}
 if(e<0)return null;
 const n=buf.readUInt16LE(e+10);let p=buf.readUInt32LE(e+16);
 if(n===0xFFFF||p===0xFFFFFFFF)return null; // zip64: not supported
 for(let k=0;k<Math.min(n,500);k++){
  if(p+46>buf.length||buf.readUInt32LE(p)!==0x02014b50)return null;
  const flags=buf.readUInt16LE(p+8),method=buf.readUInt16LE(p+10),csize=buf.readUInt32LE(p+20),usize=buf.readUInt32LE(p+24);
  const nl=buf.readUInt16LE(p+28),xl=buf.readUInt16LE(p+30),cl=buf.readUInt16LE(p+32),lho=buf.readUInt32LE(p+42);
  const utf8=(flags&0x800)!==0;
  const raw=buf.subarray(p+46,p+46+nl);
  const name=utf8?raw.toString('utf8'):raw.toString('latin1');
  out.push({name,flags,method,csize,usize,lho});
  p+=46+nl+xl+cl;
 }
 return out;
}
// Returns {data,name,ext} for the first usable subtitle inside a zip/gzip, or {error}. textExts: allowed text subtitle extensions.
function unpack(buf,textExts){
 const base=(n)=>String(n).split(/[\\/]/).pop();
 const extOf=(n)=>{const m=/\.[^.\\/]+$/.exec(base(n));return m?m[0].toLowerCase():''};
 try{
  if(buf[0]===0x1F&&buf[1]===0x8B){
   const data=zlib.gunzipSync(buf,{maxOutputLength:MAX_OUT});
   return {data,name:'subtitle',ext:'.srt'};
  }
  if(buf[0]===0x50&&buf[1]===0x4B){
   const ents=unzipEntries(buf);
   if(!ents)return {error:'zip'};
   const cand=ents.filter(x=>!/[\\/]$/.test(x.name)&&!/^__MACOSX[\\/]/.test(x.name)&&!/^\._/.test(base(x.name)));
   const hasImg=cand.some(x=>['.idx','.sup'].includes(extOf(x.name)));
   const text=cand.filter(x=>textExts.includes(extOf(x.name))&&!(hasImg&&extOf(x.name)==='.sub')&&!['.idx','.sup'].includes(extOf(x.name)));
   const pick=text.sort((a,b)=>(extOf(a.name)==='.srt'?0:1)-(extOf(b.name)==='.srt'?0:1)||b.usize-a.usize)[0];
   if(!pick)return {error:cand.some(x=>['.idx','.sub','.sup'].includes(extOf(x.name)))?'zipimg':'zipnone'};
   if(pick.flags&1)return {error:'zipenc'};
   if(pick.method!==0&&pick.method!==8)return {error:'zipmethod'};
   if(pick.usize>MAX_OUT)return {error:'zip'};
   const l=pick.lho;
   if(l+30>buf.length||buf.readUInt32LE(l)!==0x04034b50)return {error:'zip'};
   const start=l+30+buf.readUInt16LE(l+26)+buf.readUInt16LE(l+28);
   const comp=buf.subarray(start,start+pick.csize);
   const data=pick.method===0?Buffer.from(comp):zlib.inflateRawSync(comp,{maxOutputLength:MAX_OUT});
   return {data,name:base(pick.name),ext:extOf(pick.name)};
  }
 }catch(e){return {error:'zip'}}
 return {error:'archive'};
}
module.exports={ENCODINGS,detect,decodeSubtitle,sniff,unpack};
