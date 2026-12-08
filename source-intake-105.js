/* 105: bounded local XLSX reader and master-only intake editor. No third-party parser, no network from file reader. */
(function(root){"use strict";
const SPECS=[
 ["성원","people",["person_id","display_name","gender","group_id","group_name","source_group_history","source_attendee_type"]],
 ["차량","vehicles",["person_id","plate_last4","manufacturer","model","source_date"]],
 ["집회일","meeting_dates",["date","meeting_type","weekday","source_row"]],
 ["임명표","appointments",["date","meeting_type","person_id","assignment_text","source_row","source_column"]],
 ["좌석","seats",["seat_id","kind","label","source_col","source_row","source_col_span"]],
 ["출처","source_files",["name","sha256"]]];
const COLS_KO={person_id:"성원 ID",display_name:"성명",gender:"성별",group_id:"집단 ID",group_name:"집단명",source_group_history:"원본 소속 이력(JSON)",source_attendee_type:"원본 참석자 유형",plate_last4:"차량번호 끝 4자리",manufacturer:"제조사",model:"차종",source_date:"자료 기준일",date:"집회일",meeting_type:"집회 종류",weekday:"요일",source_row:"원본 행 번호",assignment_text:"임명 내용",source_column:"원본 열 번호",seat_id:"좌석 ID",kind:"구역",label:"좌석명",source_col:"좌석 열",source_col_span:"좌석 너비",name:"출처 파일명",sha256:"출처 SHA-256"};
const PARTS=Object.freeze([
 {id:"roster",label:"01 회중명단·차량 배정",filename:"01_회중명단_차량배정.xlsx",keys:["people","vehicles"]},
 {id:"program_weekday",label:"02-1 평일 집회 프로 임명표",filename:"02-1_평일_집회_프로_임명표.xlsx",keys:["appointments"]},
 {id:"program_weekend",label:"02-2 주말 집회 프로 임명표",filename:"02-2_주말_집회_프로_임명표.xlsx",keys:["appointments"]},
 {id:"guides",label:"03-1 안내인 임명표",filename:"03_안내인_임명표.xlsx",keys:["appointments"]},
 {id:"sound",label:"03-2 확성부 임명표",filename:"03-2_확성부_임명표.xlsx",keys:["appointments"]},
 {id:"other",label:"04 기타 자료",filename:"04_기타_자료.xlsx",keys:["meeting_dates","seats","source_files"]}
].map(Object.freeze));
const partSpec=id=>PARTS.find(p=>p.id===id);
function belongs(row,id){
 const duty=String(row.assignment_text??"").trim().replace(/[\s·]/g,""),sound=duty.replace(/^확성부[:：]?/,"").toUpperCase();
 if(["실내안내","실내안내인","청중석안내","청중석안내인","출입안내","출입구안내","출입구안내인","출입안내인"].includes(duty))return id==="guides";
 if(["PC","앰프","노트","주마이크","청중마이크1","청중마이크2"].includes(sound))return id==="sound";
 const type=String(row.meeting_type??"").trim();
 if(["평일 집회","평일","WEEKDAY","MIDWEEK"].includes(type))return id==="program_weekday";
 if(["공개 강연","주말 집회","주말","공개 강연 및 파수대 연구","WEEKEND","순회 방문 공개 강연","특별 강연"].includes(type))return id==="program_weekend";
 return false;
}
const LIMIT=262143, SCHEMA="atasst-private-source-v1", numberFields=new Set(["source_row","source_column","source_col","source_col_span"]);
const req=(v,msg)=>{if(!v)throw Error(msg);};
const utf=new TextDecoder("utf-8",{fatal:true});
const text=(v)=>v===null||v===undefined?"":typeof v==="object"?JSON.stringify(v):String(v);
const xml=(s)=>{req(!/<!DOCTYPE|<!ENTITY/i.test(s),"XML 선언 제한");const x=new DOMParser().parseFromString(s,"application/xml");req(!x.getElementsByTagName("parsererror").length,"XML 형식 오류");return x;};
const tags=(x,n)=>Array.from(x.getElementsByTagNameNS("*",n));
const attr=(x,n)=>x.getAttribute(n);
async function unzipXlsx(buf){
 req(buf.byteLength<=8*1024*1024,"파일 최대 8MB");const d=new DataView(buf),b=new Uint8Array(buf),u16=o=>d.getUint16(o,true),u32=o=>d.getUint32(o,true);
 let e=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===b.length){e=i;break;}
 req(e>=0&&u16(e+4)===0&&u16(e+6)===0&&u16(e+8)===u16(e+10),"지원하지 않는 XLSX ZIP 형식");
 const count=u16(e+10),size=u32(e+12),start=u32(e+16);req(count<=300&&start+size===e,"ZIP 크기 제한");
 const entries=new Map();let p=start,total=0;
 for(let i=0;i<count;i++){req(p+46<=e&&u32(p)===0x02014b50,"ZIP 디렉터리 오류");const flag=u16(p+8),method=u16(p+10),compressed=u32(p+20),plain=u32(p+24),nl=u16(p+28),ex=u16(p+30),cl=u16(p+32),off=u32(p+42);req(p+46+nl+ex+cl<=e&&!(flag&1)&&[0,8].includes(method)&&plain<=4*1024*1024,"암호화 또는 크기 초과");const name=utf.decode(b.subarray(p+46,p+46+nl));req(!entries.has(name)&&!name.includes("..")&&!name.startsWith("/")&&!name.includes("\\")&&!/vbaProject|externalLinks|embeddings/i.test(name),"외부 연결/매크로/중복 ZIP 금지");total+=plain;req(total<=24*1024*1024,"압축 해제 크기 제한");entries.set(name,{off,method,compressed,plain});p+=46+nl+ex+cl;}
 req(p===e,"ZIP 종료 오류");
 return async name=>{const z=entries.get(name);req(z,"필수 XLSX 파일 없음");const o=z.off;req(o+30<=start&&u32(o)===0x04034b50&&u16(o+8)===z.method,"ZIP 헤더 오류");const at=o+30+u16(o+26)+u16(o+28);req(at+z.compressed<=start,"ZIP 범위 오류");let raw=b.subarray(at,at+z.compressed);
 if(z.method===8){req(typeof DecompressionStream==="function","이 브라우저의 XLSX 압축 해제 미지원");const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();const parts=[];let n=0;try{for(;;){const a=await reader.read();if(a.done)break;n+=a.value.length;req(n<=z.plain,"압축 해제 크기 오류");parts.push(a.value);}}finally{await reader.cancel().catch(()=>{});}raw=new Uint8Array(n);let at=0;for(const a of parts){raw.set(a,at);at+=a.length;}}
 req(raw.length===z.plain,"ZIP 데이터 길이 오류");return utf.decode(raw);};
}
async function readXlsx(buf,partId=null,{initialOnly=false,backupOnly=false}={}){
 const get=await unzipXlsx(buf),book=xml(await get("xl/workbook.xml")),rels=xml(await get("xl/_rels/workbook.xml.rels"));const rel=new Map();
 for(const x of tags(rels,"Relationship")){req(attr(x,"TargetMode")!=="External","외부 연결 금지");let path=attr(x,"Target");req(path,"관계 오류");path=path.startsWith("/")?path.slice(1):"xl/"+path;req(!path.includes(".."),"관계 경로 오류");rel.set(attr(x,"Id"),{path,type:attr(x,"Type")});}
 const sharedRel=[...rel.values()].find(x=>x.type?.endsWith("/sharedStrings"));
 const shared=sharedRel?tags(xml(await get(sharedRel.path)),"si").map(x=>tags(x,"t").map(t=>t.textContent).join("")):[];
 const sheets=new Map();
 for(const x of tags(book,"sheet")){const name=attr(x,"name"),rid=x.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id")||attr(x,"r:id");req(!sheets.has(name),"중복 시트");sheets.set(name,rel.get(rid)?.path);}
 async function table(name){
  req(sheets.get(name),"필수 시트 누락: "+name);const doc=xml(await get(sheets.get(name))),rows=new Map();
  for(const c of tags(doc,"c")){const ref=attr(c,"r"),m=/^([A-Z]{1,2})([1-9][0-9]{0,4})$/.exec(ref||"");req(m,"셀 주소 오류");let col=0;for(const ch of m[1])col=col*26+ch.charCodeAt(0)-64;const row=Number(m[2]);req(row<=4000&&col<=40,"시트 범위 제한");req(!tags(c,"f").length,"수식 금지: "+name+" "+ref);const type=attr(c,"t"),v=tags(c,"v")[0]?.textContent??"";let value=v;
   if(type==="s"){req(/^\d+$/.test(v)&&Number(v)<shared.length,"공유 문자열 오류");value=shared[Number(v)];}else if(type==="inlineStr")value=tags(c,"t").map(x=>x.textContent).join("");else req(!type||["n","str","b"].includes(type),"지원하지 않는 셀: "+name+" "+ref);
   req(value.length<=8000,"셀 길이 초과");if(!rows.has(row))rows.set(row,[]);req(rows.get(row)[col-1]===undefined,"중복 셀");rows.get(row)[col-1]=value;}
  return [...rows].sort((a,b)=>a[0]-b[0]).map(([n,values])=>({n,values}));
 }
 const data={schema:SCHEMA,source_note:"AtAsst 엑셀 입력 후보"};
 const guide=await table("안내"),meta=Object.fromEntries(guide.map(r=>r.values.slice(0,2))),part=partSpec(partId),initialFull=meta.schema==="atasst-initial-source-xlsx-v1",initialPart=meta.schema==="atasst-initial-part-xlsx-v1",verifiedBackup=meta.schema==="atasst-full-source-backup-v1";
 req((initialFull||initialPart)===initialOnly&&verifiedBackup===backupOnly,"전용 양식은 지정된 메뉴에서 불러오세요");
 if(initialFull)req(!partId&&!meta.part&&meta.spec_version==="1.0","최초 양식 오류");
 if(initialPart)req(part&&meta.part===partId&&meta.spec_version==="1.0","최초 분리 양식 오류");
 if(partId)req(initialPart,"최초 분리 양식 필요");
 const specs=SPECS.filter(([,key])=>!part||part.keys.includes(key));
 if(initialOnly||backupOnly)req(sheets.size===specs.length+1+(verifiedBackup?1:0)&&[...sheets.keys()].every(n=>n==="안내"||(verifiedBackup&&n==="원본보존")||specs.some(([name])=>name===n)),"전용 양식 시트 구조 오류");
 if(typeof meta.source_note==="string")data.source_note=meta.source_note;
 if(initialPart){data.part=partId;data.import_schema=meta.schema;}
 for(const [name,key,cols] of specs){const rows=await table(name);const head=rows.find(r=>r.n===1)?.values||[];req(cols.every((c,i)=>head[i]===c)&&head.slice(cols.length).every(v=>!v),"열 이름 또는 순서 불일치: "+name);data[key]=[];
 for(const {n,values} of rows.filter(r=>r.n>1)){if(!values.some(v=>v!==""&&v!==undefined))continue;req(values.slice(cols.length).every(v=>!v),"추가 열: "+name+" "+n);const obj={};for(const [i,c] of cols.entries())obj[c]=values[i]??"";data[key].push(obj);}}
 if(verifiedBackup){
  req(/^[a-f0-9]{64}$/.test(meta.source_sha256||"")&&/^\d+$/.test(meta.source_revision||"")&&Number.isSafeInteger(Number(meta.source_revision)),"백업 식별 정보 오류");
  const rows=await table("원본보존");
  req(rows.length>=2&&rows.length<=100&&rows[0].n===1&&rows[0].values[0]==="index"&&rows[0].values[1]==="payload_base64"&&rows[0].values.slice(2).every(v=>!v),"원본 보존 형식 오류");
  const chunks=rows.slice(1).map(({n,values},i)=>{req(n===i+2&&values[0]===String(i)&&typeof values[1]==="string"&&values[1].length<=6000&&values.slice(2).every(v=>!v),"백업 원본 조각 오류");return values[1];});
  const encoded=chunks.join("");req(encoded.length<=350000&&/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)&&encoded.length%4===0,"백업 원본 인코딩 오류");
  const payload_json=utf.decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));
  const raw={schema:SCHEMA,sha256:meta.source_sha256,payload_json},original=await root.AtRealSource103.decode(raw);
  req(JSON.stringify(canonical(original))===JSON.stringify(canonical(data)),"백업 편집표와 보존 원본 불일치");
  data.backup={revision:Number(meta.source_revision),raw};
 }
 return data;
}
function canonical(input){
 const out={schema:SCHEMA,source_note:text(input.source_note).slice(0,8000)};
 for(const [name,key,cols] of SPECS){req(Array.isArray(input[key])&&input[key].length<=1500,"행 수 제한: "+name);out[key]=input[key].filter(r=>cols.some(c=>text(r[c])!=="")).map((r,i)=>{const o={};for(const c of cols){let v=text(r[c]);req(v.length<=8000,"셀 길이 초과: "+name+" "+(i+2));if(numberFields.has(c)){req(/^\d+$/.test(v)&&Number.isSafeInteger(Number(v)),"정수 필요: "+name+" "+(i+2)+" "+c);v=Number(v);}else if(c==="source_group_history"){try{v=JSON.parse(v||"{}");}catch{throw Error("소속 이력 JSON 오류: "+(i+2));}req(v&&typeof v==="object"&&!Array.isArray(v),"소속 이력 형식 오류");}else if(c==="plate_last4"){req(/^\d{4}$/.test(v),"차량번호 4자리 텍스트 필요: "+(i+2));}o[c]=v;}return o;});}
 const date=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
 for(const x of out.source_files)req(x.name.length>0&&/^[a-f0-9]{64}$/.test(x.sha256),"출처 이름 또는 SHA-256 오류");
 const dates=new Set();for(const x of out.meeting_dates){req(date(x.date)&&x.meeting_type&&!dates.has(x.date),"집회일 오류 또는 중복");dates.add(x.date);}
 for(const x of out.appointments)req(dates.has(x.date)&&out.meeting_dates.some(m=>m.date===x.date&&m.meeting_type===x.meeting_type),"임명표 집회일 불일치");
 const groups=new Map();for(const p of out.people){req(!groups.has(p.group_id)||groups.get(p.group_id)===p.group_name,"집단 ID와 명칭 불일치");groups.set(p.group_id,p.group_name);}
 return out;
}
async function envelope(input){const data=canonical(input),payload_json=JSON.stringify(data),bytes=new TextEncoder().encode(payload_json);req(bytes.length<=LIMIT,"원본 크기 제한 256KiB");const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");const doc={schema:SCHEMA,sha256,payload_json};await root.AtRealSource103.decode(doc);return doc;}
function checkEditableSource(input){
 if(!input)return;
 const known=new Set(["schema","source_note",...SPECS.map(x=>x[1])]);
 req(Object.keys(input).every(k=>known.has(k)),"추가 DB 필드 보존 필요 · 현재 편집 경로 잠금");
 req(text(input.source_note).length<=8000,"원본 설명 보존 필요");
 for(const [name,key,cols] of SPECS)if(Array.isArray(input[key]))for(const row of input[key])req(Object.keys(row).every(k=>cols.includes(k)),"추가 필드 보존 필요: "+name);
}
const enc=new TextEncoder(),escapeXml=v=>String(v??"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("\r","&#13;");
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(a){let c=0xffffffff;for(const v of a)c=crcTable[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function zipStore(files){
 const local=[],central=[];let offset=0,centralLen=0;
 for(const [name,value] of files){const n=enc.encode(name),data=enc.encode(value),crc=crc32(data),a=new Uint8Array(30+n.length),v=new DataView(a.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,n.length,true);a.set(n,30);local.push(a,data);
 const z=new Uint8Array(46+n.length),w=new DataView(z.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(14,33,true);w.setUint32(16,crc,true);w.setUint32(20,data.length,true);w.setUint32(24,data.length,true);w.setUint16(28,n.length,true);w.setUint32(42,offset,true);z.set(n,46);central.push(z);centralLen+=z.length;offset+=a.length+data.length;}
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralLen,true);e.setUint32(16,offset,true);return new Blob([...local,...central,end],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
function colLetter(i){let s="";for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
function blankInitialSource(){return Object.assign({schema:SCHEMA,source_note:"최초 기초자료 입력"},Object.fromEntries(SPECS.map(x=>[x[1],[]])));}
function mergeInitialPart(base,imported,id){
 const part=partSpec(id);req(PARTS.includes(part)&&imported?.part===id&&imported.import_schema==="atasst-initial-part-xlsx-v1","최초 분리 양식 종류 오류");
 checkEditableSource(base);const next=structuredClone(base);
 const identity={people:["person_id"],vehicles:["person_id","plate_last4"],meeting_dates:["date"],appointments:["date","person_id","assignment_text"],seats:["seat_id"],source_files:["name"]};
 for(const [name,key,cols] of SPECS.filter(([,key])=>part.keys.includes(key))){
  req(Array.isArray(imported[key])&&imported[key].length<=1500&&Array.isArray(next[key]),"최초 입력 행 제한: "+name);
  const asCells=row=>Object.fromEntries(cols.map(c=>[c,text(row[c])]));
  const rowKey=row=>{const ids=identity[key].map(c=>text(row[c]));req(ids.every(v=>v.trim()!==""),"필수 식별자 누락: "+name);return JSON.stringify(ids);};
  const seen=new Map();for(const row of next[key]){const k=rowKey(row);req(!seen.has(k),"기존 편집표 중복: "+name);seen.set(k,JSON.stringify(asCells(row)));}
  for(const row of imported[key]){
   const v=asCells(row),k=rowKey(v),value=JSON.stringify(v);
   if(key==="appointments")req(belongs(v,id),"임명 파일 종류 오류");
   if(seen.has(k)){req(seen.get(k)===value,"같은 식별자의 다른 내용 · 직접 편집 후 다시 확인: "+name);continue;}
   next[key].push(v);seen.set(k,value);
  }
  req(next[key].length<=1500,"전체 행 제한: "+name);
 }
 // Cross-file dependencies are validated by the existing full envelope at save.
 return next;
}
function exportInitialTemplate(id=null){
 const part=id===null?null:partSpec(id);req(id===null||PARTS.includes(part),"최초 분리 양식 종류 오류");const specs=SPECS.filter(([,key])=>!part||part.keys.includes(key));
 const sheets=[["안내",[["schema",part?"atasst-initial-part-xlsx-v1":"atasst-initial-source-xlsx-v1"],...(part?[["part",part.id]]:[]),["spec_version","1.0"],["source_note","최초 기초자료 입력"],["입력방법","각 시트의 첫 행(열 이름)을 유지하세요. 실제 자료를 2행부터 입력하세요."],["날짜","YYYY-MM-DD 텍스트"],["ID","성원·집단·좌석의 고유 ID를 유지하세요."],["차량","끝 4자리 텍스트, 앞자리 0 보존"],["소속 이력","확인된 정보만 입력. 불명은 추정 금지. 별도 검증된 소속 이력 필요"],["보안","인증키·비밀번호·계정 토큰 입력 금지. 파일 비공개 보관."],["등록","최초 원본 후보 전용 · 기존 DB 덮어쓰기 금지"],...specs.flatMap(([name,key,cols])=>cols.map(c=>[name+" / "+c,COLS_KO[c]||c]))]]];
 for(const [name,key,cols] of specs)sheets.push([name,[cols]]);
 return workbook(sheets);
}
async function exportFullBackup(server){
 req(server?.data&&server.raw?.sha256===server.sha256&&Number.isSafeInteger(server.revision)&&server.revision>=0,"서버 원본 백업 정보 오류");
 const raw={schema:server.raw.schema,sha256:server.raw.sha256,payload_json:server.raw.payload_json};
 const original=await root.AtRealSource103.decode(raw),data=canonical(original);await envelope(data);
 req(JSON.stringify(canonical(server.data))===JSON.stringify(data),"서버 원본 불일치");
 const bytes=enc.encode(raw.payload_json);let binary="";for(let i=0;i<bytes.length;i+=4096)binary+=String.fromCharCode(...bytes.subarray(i,i+4096));
 const encoded=btoa(binary),parts=[];for(let i=0;i<encoded.length;i+=6000)parts.push([String(parts.length),encoded.slice(i,i+6000)]);
 const sheets=[["안내",[["schema","atasst-full-source-backup-v1"],["source_note",data.source_note],["source_revision",String(server.revision)],["source_sha256",raw.sha256],["주의","정확한 Excel 원본 백업 · 편집 금지 · 참석 확정 기록 및 인증 계정 제외"]]]];
 for(const [name,key,cols] of SPECS)sheets.push([name,[cols,...data[key].map(r=>cols.map(k=>text(r[k])))]]);sheets.push(["원본보존",[["index","payload_base64"],...parts]]);
 return workbook(sheets);
}
function workbook(sheets){
 const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main",rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships",pkg="http://schemas.openxmlformats.org/package/2006/relationships";
 const files=[["[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+'</Types>'],
 ["_rels/.rels",'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
 ["xl/workbook.xml",'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets.map(([name],i)=>'<sheet name="'+escapeXml(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>'],
 ["xl/_rels/workbook.xml.rels",'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+'</Relationships>']];
 for(const [i,[name,rows]] of sheets.entries())files.push(["xl/worksheets/sheet"+(i+1)+".xml",'<worksheet xmlns="'+ns+'"><sheetData>'+rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((value,c)=>'<c r="'+colLetter(c)+(r+1)+'" t="inlineStr"><is><t xml:space="preserve">'+escapeXml(value)+'</t></is></c>').join("")+'</row>').join("")+'</sheetData></worksheet>']);
 return zipStore(files);
}
function create({make,button,authorized,refresh,readState,save,afterSave}){
 let draft=null,base=null,notice="",busy=false,tab=0,epoch=0,fileName="",validation="대기",serverStatus="서버 확인 대기",knownBase=null,origin="";
 function clear(){epoch++;draft=null;base=null;notice="";busy=false;tab=0;fileName="";validation="대기";serverStatus="서버 확인 대기";knownBase=null;origin="";}
 const msg=s=>make("p",s,"hint");const active=e=>authorized()&&epoch===e;
 async function readBase(recheck=false){const e=epoch;try{const r=await readState();if(!active(e))return;if(recheck&&knownBase&&(knownBase.revision!==r.revision||knownBase.sha256!==r.sha256)){base=null;serverStatus="서버 자료가 변경됨 · 현재 DB 불러오기 후 다시 편집하세요.";return;}base=r;knownBase={revision:r.revision,sha256:r.sha256};serverStatus=r.data?"서버 연결 완료 · 현재 버전 "+r.revision:"서버 연결 완료 · 최초 등록 가능";}catch(err){if(!active(e))return;base=null;serverStatus=err?.code==="permission-denied"?"Firebase 등록/조회 권한 미적용 · 저장 잠금":"서버 기준 조회 실패 · 저장 잠금";}}
 async function choose(file){if(!authorized()||busy||!file)return;if(draft&&!confirm("현재 편집표를 Excel 자료로 교체할까요? 아직 저장하지 않은 변경은 사라집니다."))return;const e=epoch;busy=true;notice="엑셀 읽는 중";refresh();try{req(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,".xlsx 파일(8MB 이하)만 허용");const candidate=await readXlsx(await file.arrayBuffer());await envelope(candidate);if(!active(e))return;draft=candidate;origin="excel";fileName=file.name;validation="PASS";tab=0;knownBase=null;await readBase();if(active(e))notice="엑셀 불러오기 완료 · 자료를 확인하고 등록하세요.";}catch(err){if(active(e))notice="읽기/검증 실패: "+String(err.message).slice(0,150);}finally{if(active(e)){busy=false;refresh();}}}
 function blank(){return blankInitialSource();}
 const initialDraft=()=>["new","initial-excel","initial-parts","initial-backup"].includes(origin);
 const emptySource=s=>s&&s.data===null&&s.revision===0&&s.sha256===null;
 function download(blob,name){if(!authorized())return;const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
 async function initialUpload(file,id=null,backupOnly=false){
  if(!file||busy||!authorized())return;
  const e=epoch;busy=true;refresh();
  try{
   req(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,".xlsx 파일(8MB 이하)만 허용");
   const server=await readState();if(!active(e))return;req(emptySource(server),"기존 자료 존재 또는 서버 확인 불가 · 최초 등록 차단");
   req(!draft||initialDraft(),"기존 편집 자료 확인 필요");
   if(draft&&knownBase)req(knownBase.revision===server.revision&&knownBase.sha256===server.sha256,"최초 자료 기준 변경");
   const parsed=await readXlsx(await file.arrayBuffer(),id,{initialOnly:!backupOnly,backupOnly});if(!active(e))return;
   let next;
   if(id){req(origin!=="initial-backup","검증된 복원 자료와 혼합 금지");next=mergeInitialPart(draft??blank(),parsed,id);}
   else{if(draft&&!confirm("현재 최초 편집 자료를 선택한 전체 자료로 교체할까요?"))return;await envelope(parsed);if(!active(e))return;next=parsed;}
   base=server;knownBase={revision:0,sha256:null};draft=next;origin=backupOnly?"initial-backup":id?"initial-parts":"initial-excel";tab=id?SPECS.findIndex(x=>x[1]===partSpec(id).keys[0]):0;fileName=file.name;validation=id?"부분 입력 · 전체 검증 필요":"PASS";serverStatus="빈 원본 확인 · 최초 등록 후보";notice="자료 확인 완료 · 저장 전까지 서버 미반영";
  }catch(err){if(active(e))notice="최초 자료 불러오기 실패: "+String(err.message).slice(0,150);}
  finally{if(active(e)){busy=false;refresh();}}
 }
 async function backupCurrent(){if(busy||!authorized())return;const e=epoch;busy=true;refresh();try{const s=await readState();if(!active(e))return;const blob=await exportFullBackup(s);if(active(e)){download(blob,"AtAsst_기초자료_백업_v"+s.revision+".xlsx");notice="기초자료 백업 생성 완료";}}catch{if(active(e))notice="기초자료 백업 생성 실패";}finally{if(active(e)){busy=false;refresh();}}}

 async function loadCurrent(key,{ask=true}={}){
  if(busy||!authorized())return false;
  if(ask&&draft&&!confirm("편집 중인 표를 서버 자료로 바꿀까요? 아직 저장하지 않은 변경은 사라집니다."))return false;
  const e=epoch;busy=true;refresh();await readBase();
  if(!active(e))return false;
  if(base?.data){draft=JSON.parse(JSON.stringify(base.data));origin="current";fileName="서버 현재 버전 "+base.revision;validation="서버 원본 확인";notice="기존 자료를 수정하거나 항목을 추가할 수 있습니다.";if(key)tab=SPECS.findIndex(x=>x[1]===key);}
  else if(base){notice="아직 서버에 등록된 원본이 없습니다. Excel 자료 관리에서 최초 등록하세요.";}
  busy=false;refresh();return !!base?.data;
 }
 async function openSection(key){
  const n=SPECS.findIndex(x=>x[1]===key);if(n<0||!authorized())return;
  tab=n;if(busy)return;
  if(!draft)await loadCurrent(key,{ask:false});
 }
 async function startNew(key=null){
  if(busy||!authorized())return;
  const e=epoch;busy=true;refresh();await readBase();
  if(!active(e))return;
  if(!base){notice="서버 기존 자료 확인 실패 · 신규 작성 차단";busy=false;refresh();return;}
  if(!emptySource(base)){notice="기존 자료가 등록되어 있습니다. 신규 전체 작성은 차단됩니다. 기존 자료 조회·수정 기능을 이용하세요.";busy=false;refresh();return;}
  if(draft&&initialDraft()){tab=key?SPECS.findIndex(x=>x[1]===key):tab;busy=false;notice="최초 편집 자료 유지";refresh();return;}
  if(!confirm("서버에 기존 자료가 없습니다. 신규 전체 자료를 빈 표에서 작성할까요? 현재 편집표는 교체됩니다.")){busy=false;refresh();return;}
  draft=blank();origin="new";fileName="신규 전체 자료";validation="입력 필요";tab=key?SPECS.findIndex(x=>x[1]===key):0;busy=false;refresh();
 }
 function render(parent,scope="excel"){if(!authorized())return;const scoped=scope!=="excel",target=SPECS.findIndex(x=>x[1]===scope);if(scoped&&target<0)return;if(scoped)tab=target;
 const box=make("section",undefined,"at-import");box.append(make("h3",scoped?"기존 자료 조회·수정":"1. 작업 방법 선택"));
 box.append(msg(scoped?"성원 ID 등 기존 식별자는 변경하지 마세요. 편집한 내용은 저장하기 전까지 서버에 반영되지 않습니다.":"Excel은 전체 자료의 새 버전 등록용입니다. 기존 자료에 단순 추가하려면 개별 관리 메뉴를 이용하세요."));
 const actions=make("div",undefined,"modes");const read=button("기존 자료 조회·수정",()=>loadCurrent(scoped?scope:null));read.disabled=busy;actions.append(read);if(scoped){const b=button("최초 자료 직접 입력",()=>startNew(scope));b.disabled=busy;actions.append(b);}box.append(actions);
 if(!scoped){const file=make("input");file.type="file";file.accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";file.disabled=busy;file.setAttribute("aria-label","Excel 자료 불러오기");file.onchange=()=>choose(file.files?.[0]);box.append(make("label","Excel 자료 불러오기"),file);
 const initial=make("section");initial.append(make("h3","최초 기초자료 등록"),msg("다른 기능 출시와 별개로 기초 원본을 먼저 저장합니다. 기존 원본이 있으면 최초 등록을 차단합니다."));
 const input=(label,fn)=>{const f=make("input");f.type="file";f.accept=".xlsx";f.disabled=busy;f.setAttribute("aria-label",label);f.onchange=()=>fn(f.files?.[0]);initial.append(make("label",label),f);};
 const template=button("최초 통합 Excel 양식 다운로드",()=>download(exportInitialTemplate(),"AtAsst_최초등록_표준양식_v1.xlsx"));template.disabled=busy;initial.append(template);input("최초 통합 Excel 불러오기",f=>initialUpload(f));
 for(const part of PARTS){const b=button(part.label+" 최초 양식 다운로드",()=>download(exportInitialTemplate(part.id),"AtAsst_최초_"+part.id+"_v1.xlsx"));b.disabled=busy;initial.append(b);input(part.label+" 최초 Excel 불러오기",f=>initialUpload(f,part.id));}
 const backup=button("기초자료 Excel 백업",backupCurrent);backup.disabled=busy;initial.append(backup);input("빈 서버에 기초자료 백업 복원",f=>initialUpload(f,null,true));box.append(initial);
 const advanced=make("details");advanced.append(make("summary","고급 · 최초 전체 자료 등록"));const start=button("신규 전체 자료 작성",()=>startNew());start.disabled=busy;advanced.append(msg("기존 서버 자료가 있는 경우 빈 표 작성은 차단됩니다."),start);box.append(advanced);}
 if(fileName)box.append(msg("현재 편집 자료: "+fileName));
 const server=make("div",undefined,"at-intake-status");server.append(make("strong","서버 상태: "+serverStatus));if(draft&&!base){const again=button("입력 내용 유지 · 서버 다시 확인",async()=>{if(busy||!authorized())return;const e=epoch;busy=true;refresh();await readBase(true);if(active(e)){busy=false;refresh();}});again.disabled=busy;server.append(again);}box.append(server);
 if(scoped&&draft&&origin!=="current"&&!initialDraft()){box.append(msg("Excel 또는 신규 전체 자료 편집 중입니다. 기존 자료를 조회하거나 Excel 자료 관리에서 편집을 계속하세요."));parent.append(box);return;}
 if(draft){box.append(make("h3",scoped?"편집 내용 확인":"2. 편집 내용 확인"));const tabs=make("div",undefined,"modes");SPECS.forEach(([n,k],i)=>{const b=button(n+" "+draft[k].length,()=>{tab=i;refresh();});b.setAttribute("aria-pressed",String(i===tab));b.disabled=busy;tabs.append(b);});if(!scoped)box.append(tabs);const [name,key,cols]=SPECS[tab],wrap=make("div",undefined,"at-import-scroll"),table=make("table"),head=make("tr");head.append(make("th","행"));for(const c of cols)head.append(make("th",COLS_KO[c]||c));table.append(head);draft[key].forEach((r,i)=>{const tr=make("tr");tr.append(make("th",String(i+2)));for(const c of cols){const td=make("td"),inp=make("input");inp.type="text";inp.value=text(r[c]);inp.disabled=busy||origin==="initial-backup";inp.setAttribute("aria-label",name+" "+(i+2)+" "+(COLS_KO[c]||c));inp.oninput=()=>{if(authorized()&&!busy){r[c]=inp.value;validation="수정됨 · 저장 전 자동 재검증";const v=box.querySelector("[data-intake-validation]");if(v)v.textContent="자료 검증: "+validation;}};td.append(inp);tr.append(td);}table.append(tr);});wrap.append(table);box.append(wrap);const add=button("항목 추가",()=>{if(!authorized()||busy)return;draft[key].push(Object.fromEntries(cols.map(c=>[c,""])));validation="수정됨 · 저장 전 자동 재검증";refresh();});add.disabled=busy||origin==="initial-backup";box.append(add);
 const validate=button("변경 내용 검증",async()=>{const e=epoch;try{const doc=await envelope(draft);if(active(e)){validation="PASS";notice="자료 검증 완료 · Firebase 저장을 실행하세요.";}}catch(err){if(active(e)){validation="실패";notice="검증 실패: "+String(err.message).slice(0,150);}}if(active(e))refresh();});validate.disabled=busy;box.append(validate);const valid=make("p","자료 검증: "+validation,"at-intake-status");valid.dataset.intakeValidation="";box.append(valid,make("h3","3. 변경사항 저장"));
 const commit=button("변경사항 저장 및 반영",async()=>{if(busy||!authorized()||!base)return;const e=epoch;busy=true;refresh();try{const doc=await envelope(draft);if(!active(e))return;if(initialDraft()){const fresh=await readState();if(!active(e))return;req(emptySource(fresh)&&emptySource(base),"기존 자료 존재 또는 서버 기준 변경 · 최초 등록 저장 차단");}
 const exact=origin==="initial-backup"?draft.backup.raw:doc;if(origin==="initial-backup")req(JSON.stringify(canonical(await root.AtRealSource103.decode(exact)))===JSON.stringify(canonical(draft)),"백업 원본 불일치");
 const next=JSON.parse(exact.payload_json);if(base.data){const old=base.data;const missing=old.people.filter(p=>!next.people.some(q=>q.person_id===p.person_id)).length+old.seats.filter(p=>!next.seats.some(q=>q.seat_id===p.seat_id)).length;req(!missing,"기존 성원/좌석 ID 누락 · 삭제는 별도 승인 필요");for(const k of ["vehicles","meeting_dates","appointments","source_files"])req(next[k].length>=old[k].length,"기존 "+k+" 행 수 감소 · 삭제는 별도 승인 필요");}if(!confirm("실제 자료를 Firebase의 새 비공개 버전으로 등록합니다. 성원 "+next.people.length+"명, 차량 "+next.vehicles.length+"건, 임명 "+next.appointments.length+"건. 기존 버전은 보존됩니다. 저장 후 현재 미저장 참석 화면 입력은 초기화됩니다. 계속할까요?"))return;const res=await save(exact,base);if(!active(e))return;const actual=await readState();if(!active(e))return;req(actual.sha256===exact.sha256&&actual.revision===res.revision,"서버 저장 재조회 불일치");notice="서버 등록 및 재조회 PASS · 버전 "+res.revision;origin="current";draft=actual.data;base=actual;knownBase={revision:res.revision,sha256:exact.sha256};serverStatus="저장 완료 · 서버 버전 "+res.revision;validation="PASS";afterSave();}catch(err){if(active(e))notice=err?.code==="permission-denied"?"등록 권한 미적용 · 기존 자료 변경 없음":"등록 미확정: "+String(err.message).slice(0,150)+" · 현재 DB를 다시 확인하세요.";base=null;serverStatus="저장 결과 재확인 필요";}finally{if(active(e)){busy=false;refresh();}}});commit.disabled=busy||!base;box.append(commit,msg("파일 선택·검증만으로는 저장되지 않습니다. 저장 버튼을 눌러 서버 버전 확인이 완료되어야 합니다."));
 }
 const result=make("p",notice||"파일을 선택하거나 현재 DB를 불러오세요.","at-intake-status");result.setAttribute("role","status");box.append(result);parent.append(box);}
 return {clear,render,openSection,isBusy:()=>busy};
}
root.AtSourceIntake105=Object.freeze({readXlsx,canonical,envelope,create,SPECS,PARTS,blankInitialSource,mergeInitialPart,exportInitialTemplate,exportFullBackup,workbook});
})(globalThis);