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
async function readXlsx(buf){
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
 const guide=await table("안내");const note=guide.find(r=>r.values[0]==="source_note");if(note)data.source_note=note.values[1]||data.source_note;
 for(const [name,key,cols] of SPECS){const rows=await table(name);const head=rows.find(r=>r.n===1)?.values||[];req(cols.every((c,i)=>head[i]===c)&&head.slice(cols.length).every(v=>!v),"열 이름 또는 순서 불일치: "+name);data[key]=[];
 for(const {n,values} of rows.filter(r=>r.n>1)){if(!values.some(v=>v!==""&&v!==undefined))continue;req(values.slice(cols.length).every(v=>!v),"추가 열: "+name+" "+n);const obj={};for(const [i,c] of cols.entries())obj[c]=values[i]??"";data[key].push(obj);}}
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
function create({make,button,authorized,refresh,readState,save,afterSave}){
 let draft=null,base=null,notice="",busy=false,tab=0,epoch=0,fileName="",validation="대기",serverStatus="서버 확인 대기",knownBase=null,origin="";
 function clear(){epoch++;draft=null;base=null;notice="";busy=false;tab=0;fileName="";validation="대기";serverStatus="서버 확인 대기";knownBase=null;origin="";}
 const msg=s=>make("p",s,"hint");const active=e=>authorized()&&epoch===e;
 async function readBase(recheck=false){const e=epoch;try{const r=await readState();if(!active(e))return;if(recheck&&knownBase&&(knownBase.revision!==r.revision||knownBase.sha256!==r.sha256)){base=null;serverStatus="서버 자료가 변경됨 · 현재 DB 불러오기 후 다시 편집하세요.";return;}base=r;knownBase={revision:r.revision,sha256:r.sha256};serverStatus=r.data?"서버 연결 완료 · 현재 버전 "+r.revision:"서버 연결 완료 · 최초 등록 가능";}catch(err){if(!active(e))return;base=null;serverStatus=err?.code==="permission-denied"?"Firebase 등록/조회 권한 미적용 · 저장 잠금":"서버 기준 조회 실패 · 저장 잠금";}}
 async function choose(file){if(!authorized()||busy||!file)return;if(draft&&!confirm("현재 편집표를 Excel 자료로 교체할까요? 아직 저장하지 않은 변경은 사라집니다."))return;const e=epoch;busy=true;notice="엑셀 읽는 중";refresh();try{req(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,".xlsx 파일(8MB 이하)만 허용");const candidate=await readXlsx(await file.arrayBuffer());await envelope(candidate);if(!active(e))return;draft=candidate;origin="excel";fileName=file.name;validation="PASS";tab=0;knownBase=null;await readBase();if(active(e))notice="엑셀 불러오기 완료 · 자료를 확인하고 등록하세요.";}catch(err){if(active(e))notice="읽기/검증 실패: "+String(err.message).slice(0,150);}finally{if(active(e)){busy=false;refresh();}}}
 function blank(){return Object.assign({schema:SCHEMA,source_note:"프로그램 직접 입력"},Object.fromEntries(SPECS.map(x=>[x[1],[]])));}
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
 async function startNew(){
  if(busy||!authorized())return;
  const e=epoch;busy=true;refresh();await readBase();
  if(!active(e))return;
  if(!base){notice="서버 기존 자료 확인 실패 · 신규 작성 차단";busy=false;refresh();return;}
  if(base.data){notice="기존 자료가 등록되어 있습니다. 신규 전체 작성은 차단됩니다. 기존 자료 조회·수정 기능을 이용하세요.";busy=false;refresh();return;}
  if(!confirm("서버에 기존 자료가 없습니다. 신규 전체 자료를 빈 표에서 작성할까요? 현재 편집표는 교체됩니다.")){busy=false;refresh();return;}
  draft=blank();origin="new";fileName="신규 전체 자료";validation="입력 필요";tab=0;busy=false;refresh();
 }
 function render(parent,scope="excel"){if(!authorized())return;const scoped=scope!=="excel",target=SPECS.findIndex(x=>x[1]===scope);if(scoped&&target<0)return;if(scoped)tab=target;
 const box=make("section",undefined,"at-import");box.append(make("h3",scoped?"기존 자료 조회·수정":"1. 작업 방법 선택"));
 box.append(msg(scoped?"성원 ID 등 기존 식별자는 변경하지 마세요. 편집한 내용은 저장하기 전까지 서버에 반영되지 않습니다.":"Excel은 전체 자료의 새 버전 등록용입니다. 기존 자료에 단순 추가하려면 개별 관리 메뉴를 이용하세요."));
 const actions=make("div",undefined,"modes");const read=button("기존 자료 조회·수정",()=>loadCurrent(scoped?scope:null));read.disabled=busy;actions.append(read);box.append(actions);
 if(!scoped){const file=make("input");file.type="file";file.accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";file.disabled=busy;file.setAttribute("aria-label","Excel 자료 불러오기");file.onchange=()=>choose(file.files?.[0]);box.append(make("label","Excel 자료 불러오기"),file);
 const advanced=make("details");advanced.append(make("summary","고급 · 최초 전체 자료 등록"));const start=button("신규 전체 자료 작성",startNew);start.disabled=busy;advanced.append(msg("기존 서버 자료가 있는 경우 빈 표 작성은 차단됩니다."),start);box.append(advanced);}
 if(fileName)box.append(msg("현재 편집 자료: "+fileName));
 const server=make("div",undefined,"at-intake-status");server.append(make("strong","서버 상태: "+serverStatus));if(draft&&!base){const again=button("입력 내용 유지 · 서버 다시 확인",async()=>{if(busy||!authorized())return;const e=epoch;busy=true;refresh();await readBase(true);if(active(e)){busy=false;refresh();}});again.disabled=busy;server.append(again);}box.append(server);
 if(scoped&&draft&&origin!=="current"){box.append(msg("Excel 또는 신규 전체 자료 편집 중입니다. 기존 자료를 조회하거나 Excel 자료 관리에서 편집을 계속하세요."));parent.append(box);return;}
 if(draft){box.append(make("h3",scoped?"편집 내용 확인":"2. 편집 내용 확인"));const tabs=make("div",undefined,"modes");SPECS.forEach(([n,k],i)=>{const b=button(n+" "+draft[k].length,()=>{tab=i;refresh();});b.setAttribute("aria-pressed",String(i===tab));b.disabled=busy;tabs.append(b);});if(!scoped)box.append(tabs);const [name,key,cols]=SPECS[tab],wrap=make("div",undefined,"at-import-scroll"),table=make("table"),head=make("tr");head.append(make("th","행"));for(const c of cols)head.append(make("th",COLS_KO[c]||c));table.append(head);draft[key].forEach((r,i)=>{const tr=make("tr");tr.append(make("th",String(i+2)));for(const c of cols){const td=make("td"),inp=make("input");inp.type="text";inp.value=text(r[c]);inp.disabled=busy;inp.setAttribute("aria-label",name+" "+(i+2)+" "+(COLS_KO[c]||c));inp.oninput=()=>{if(authorized()&&!busy){r[c]=inp.value;validation="수정됨 · 저장 전 자동 재검증";const v=box.querySelector("[data-intake-validation]");if(v)v.textContent="자료 검증: "+validation;}};td.append(inp);tr.append(td);}table.append(tr);});wrap.append(table);box.append(wrap);const add=button("항목 추가",()=>{if(!authorized()||busy)return;draft[key].push(Object.fromEntries(cols.map(c=>[c,""])));validation="수정됨 · 저장 전 자동 재검증";refresh();});add.disabled=busy;box.append(add);
 const validate=button("변경 내용 검증",async()=>{const e=epoch;try{const doc=await envelope(draft);if(active(e)){validation="PASS";notice="자료 검증 완료 · Firebase 저장을 실행하세요.";}}catch(err){if(active(e)){validation="실패";notice="검증 실패: "+String(err.message).slice(0,150);}}if(active(e))refresh();});validate.disabled=busy;box.append(validate);const valid=make("p","자료 검증: "+validation,"at-intake-status");valid.dataset.intakeValidation="";box.append(valid,make("h3","3. 변경사항 저장"));
 const commit=button("변경사항 저장 및 반영",async()=>{if(busy||!authorized()||!base)return;const e=epoch;busy=true;refresh();try{const doc=await envelope(draft);if(!active(e))return;const next=JSON.parse(doc.payload_json);if(origin==="new")req(!base.data,"기존 자료 존재 · 신규 전체 작성 저장 차단");if(base.data){const old=base.data;const missing=old.people.filter(p=>!next.people.some(q=>q.person_id===p.person_id)).length+old.seats.filter(p=>!next.seats.some(q=>q.seat_id===p.seat_id)).length;req(!missing,"기존 성원/좌석 ID 누락 · 삭제는 별도 승인 필요");for(const k of ["vehicles","meeting_dates","appointments","source_files"])req(next[k].length>=old[k].length,"기존 "+k+" 행 수 감소 · 삭제는 별도 승인 필요");}if(!confirm("실제 자료를 Firebase의 새 비공개 버전으로 등록합니다. 성원 "+next.people.length+"명, 차량 "+next.vehicles.length+"건, 임명 "+next.appointments.length+"건. 기존 버전은 보존됩니다. 저장 후 현재 미저장 참석 화면 입력은 초기화됩니다. 계속할까요?"))return;const res=await save(doc,base);if(!active(e))return;notice="서버 등록 및 재조회 PASS · 버전 "+res.revision;origin="current";base={revision:res.revision,sha256:doc.sha256,data:next};knownBase={revision:res.revision,sha256:doc.sha256};serverStatus="저장 완료 · 서버 버전 "+res.revision;validation="PASS";afterSave();}catch(err){if(active(e))notice=err?.code==="permission-denied"?"등록 권한 미적용 · 기존 자료 변경 없음":"등록 미확정: "+String(err.message).slice(0,150)+" · 현재 DB를 다시 확인하세요.";base=null;serverStatus="저장 결과 재확인 필요";}finally{if(active(e)){busy=false;refresh();}}});commit.disabled=busy||!base;box.append(commit,msg("파일 선택·검증만으로는 저장되지 않습니다. 저장 버튼을 눌러 서버 버전 확인이 완료되어야 합니다."));
 }
 const result=make("p",notice||"파일을 선택하거나 현재 DB를 불러오세요.","at-intake-status");result.setAttribute("role","status");box.append(result);parent.append(box);}
 return {clear,render,openSection,isBusy:()=>busy};
}
root.AtSourceIntake105=Object.freeze({readXlsx,canonical,envelope,create,SPECS});
})(globalThis);