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
 if(n>20&&z1>n/5&&z0===0)return 'utf-16le';if(n>20&&z0>n/5&&z1===0)return 'utf-16be';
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
 return {text,encoding:e};
}
module.exports={ENCODINGS,detect,decodeSubtitle};
