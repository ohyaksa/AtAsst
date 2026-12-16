/* 105: bounded local XLSX reader and master-only intake editor. No third-party parser, no network from file reader. */
(function(root){"use strict";
const SPECS=[
 ["성원","people",["person_id","display_name","gender","group_id","group_name","source_group_history","source_attendee_type"]],
 ["차량","vehicles",["person_id","plate_last4","manufacturer","model","source_date","color","vehicle_type"]],
 ["집회일","meeting_dates",["date","meeting_type","weekday","source_row"]],
 ["임명표","appointments",["date","meeting_type","person_id","assignment_text","source_row","source_column"]],
 ["좌석","seats",["seat_id","kind","label","source_col","source_row","source_col_span"]],
 ["출처","source_files",["name","sha256"]]];
// Pure input contract; existing storage and backup schemas remain unchanged.
const PURE_INPUT_SPECS=[
 ["성원","people",["person_id","display_name","gender","group_id","group_name","attendee_type"]],
 ["차량","vehicles",["person_id","plate_last4","color","vehicle_type","manufacturer","model"]],
 ["집회일","meeting_dates",["date","meeting_type"]],
 ["임명표","appointments",["date","meeting_type","person_id","assignment_text"]],
 ["좌석","seats",["seat_id","kind","label","seat_row","seat_column","seat_column_span"]]
];
const inputKey=k=>({attendee_type:"source_attendee_type",seat_row:"source_row",seat_column:"source_col",seat_column_span:"source_col_span"}[k]||k);
const pureSpecs=part=>PURE_INPUT_SPECS.filter(([,key])=>!part||part.keys.includes(key));
const pureCells=(row,cols)=>cols.map(k=>text(row[inputKey(k)]));
const orderedAppointments=rows=>root.AtRealSource103.sortAppointmentRows(rows);
const VEHICLE_TYPES=Object.freeze(["승용차","SUV","트럭","기타"]);
const SEAT_KINDS=Object.freeze(["left","center","right","stage","podium","auxpodium","sound","mic","attendant","eldersOther"]);
const INPUT_GUIDE=Object.freeze({
 person_id:["성원 ID","필수","영문·숫자·_·- 1~120자. 다른 시트의 동일 성원 ID 사용","P001"],
 display_name:["성명","필수","60자 이하, 명단과 동일","가상성원"],
 gender:["성별","필수","남자 또는 여자","남자"],
 group_id:["집단 ID","필수","영문·숫자·_·- 1~120자, 집단별 동일 ID","G01"],
 group_name:["집단명","필수","60자 이하, 같은 ID는 같은 명칭","1집단"],
 attendee_type:["참석자 유형","선택","실제로 확인한 텍스트, 모르면 공란",""],
 plate_last4:["차량번호 끝 4자리","필수","숫자 4자리 텍스트, 앞 0 유지","0123"],
 color:["색상","선택","실제 색상 텍스트, 모르면 공란","흰색"],
 vehicle_type:["차종","선택",VEHICLE_TYPES.join(" / ")+" 중 하나, 모르면 공란","SUV"],
 manufacturer:["제조사","선택","실제 제조사, 모르면 공란","현대"],
 model:["차모델","선택","실제 모델명, 모르면 공란","소나타"],
 date:["집회일","필수","실제 날짜 YYYY-MM-DD 텍스트. 04 집회일과 일치","2027-01-07"],
 meeting_type:["집회 종류","필수","04 집회일과 글자까지 일치. 평일 집회 / 주말 집회 권장","평일 집회"],
 assignment_text:["임명 내용","필수","실제 임명명 1~2000자. 안내·확성부는 역할 하나당 한 행","사회"],
 seat_id:["좌석 ID","필수","영문·숫자·_·- 1~120자, 중복 금지","S001"],
 kind:["구역","필수","left 왼쪽 / center 가운데 / right 오른쪽 / stage 무대 / podium 연단 / auxpodium 보조연단 / sound 확성부 / mic 마이크 / attendant 안내 / eldersOther 장로 기타","left"],
 label:["좌석명","필수","100자 이하 실제 표시명","L1"],
 seat_row:["실제 좌석 행","필수","1~100 정수, 원본 엑셀 행 아님","1"],
 seat_column:["실제 좌석 열","필수","1~100 정수, 원본 엑셀 열 아님","2"],
 seat_column_span:["좌석 너비","필수","1~10 정수","1"],
 is_active:["활성 성원","필수","TRUE 텍스트","TRUE"],
 active_state:["집단 상태","필수","ACTIVE 또는 INACTIVE","ACTIVE"],
 membership_id:["소속 이력 ID","필수","영문·숫자·_·- 1~120자, 중복 금지","H001"],
 valid_from:["적용 시작일","필수","YYYY-MM-DD 텍스트, 시작일 포함","2025-01-01"],
 valid_to:["적용 종료일","선택","YYYY-MM-DD 텍스트, 종료일 미포함. 현재 소속은 공란",""],
 number:["강연 번호","필수","1~194 정수. 최초 목록은 194개, 활성 162개","1"],
 title:["강연 제목","필수","정확한 제목 500자 이하. 비활성은 (사용하지 않음) 또는 사용하지 않음","가상 강연 제목"],
 active:["사용 여부","필수","TRUE 또는 FALSE 텍스트","TRUE"],
 speaker_id:["연사 ID","필수","영문·숫자·_·- 1~120자. LOCAL은 성원 ID, EXTERNAL은 외부 연사 ID","E001"],
 name:["외부 연사명","필수","실제 성명 200자 이하, 앞뒤 공백 없음","가상연사"],
 congregation:["회중","필수","확인된 회중명 200자 이하, 앞뒤 공백 없음","가상회중"],
 topic_number:["강연 번호","필수","활성 강연 제목 번호 1~194","1"],
 speaker_kind:["연사 구분","필수","LOCAL 또는 EXTERNAL","EXTERNAL"],
 speaker_name:["연사 성명","필수","확인된 성원/외부 연사 ID와 일치","가상연사"],
 status:["실시 상태","필수","SCHEDULED 예정 / HELD 실시 / CANCELLED 취소. 실제 상태만 작성","SCHEDULED"]
});
function inputGuideRows(specs,scope){
 const rows=[["입력 방법","입력 시트 첫 행 변경 금지. 2행부터 실제 자료만 입력. 예시는 이 안내 시트 전용입니다."],["공란","선택 항목은 모를 때 빈칸. 필수 항목은 추정하지 말고 확인 후 작성."],["텍스트","날짜·ID·번호·TRUE/FALSE는 텍스트로 작성. 수식·외부 연결 금지."],["파일","표준 .xlsx. 시트 및 열 이름·순서 유지. 파일명·작성 도구는 입력값과 무관."],["항목(시트 / 열)","한글 설명","필수 여부","입력 규칙","가상 예시"]];
 for(const [name,key,cols] of specs)for(const c of cols){const v=INPUT_GUIDE[c];req(v,"입력 안내 누락: "+c);rows.push([name+" / "+c,...v]);}
 if(scope==="guides")rows.push(["안내 역할","실내 안내 / 출입 안내 중 하나씩 한 행"]);
 if(scope==="sound")rows.push(["확성부 역할","PC / 앰프 / 노트 / 주마이크 / 청중마이크 1 / 청중마이크 2 중 하나씩 한 행"]);
 if(scope==="program_weekday")rows.push(["평일 프로","평일 집회 임명만 입력. 안내·확성부는 별도 파일. 실제 진행 순서로 표시하며 학생 과제 번호와 전도인/보조 구분 유지."]);
 if(scope==="program_weekend")rows.push(["주말 프로","주말 집회 임명만 입력. 안내·확성부는 별도 파일."]);
 if(scope==="other")rows.push(["좌석","좌·중·우 각각 1개 이상 필요. 집회일은 날짜별 한 행."]);
 if(scope==="membership")rows.push(["소속 검증","성원·집단 ID는 명단과 일치. 기간 중복 금지. 독립 증빙 확인은 AtAsst 별도 검토 절차."]);
 if(scope==="talk")rows.push(["강연 검증","주말 집회일만. 신규 취소 자료는 기존 일정 확인 필요. 최초 제목 194개(활성 162개). 이후 제목 변경이 없으면 제목 시트 공란 가능."]);
 return rows;
}
function validatePureInputRow(name,key,row,n,cols){
 const fail=(c,msg)=>{throw Error(name+" "+colLetter(cols.indexOf(c))+n+" ("+c+"): "+msg);};
 const required=(c)=>{if(!String(row[c]??"").trim())fail(c,"필수 입력값 누락");};
 const id=c=>{if(!/^[A-Za-z0-9_-]{1,120}$/.test(row[c]??""))fail(c,"영문·숫자·_·- 1~120자 ID 필요");};
 const date=c=>{const v=row[c];if(!/^\d{4}-\d{2}-\d{2}$/.test(v??"")||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail(c,"실제 YYYY-MM-DD 날짜 텍스트 필요");};
 if(key==="people"){id("person_id");id("group_id");for(const c of ["display_name","group_name"]){required(c);if(row[c].length>60)fail(c,"60자 이하");}if(!["남자","여자"].includes(row.gender))fail("gender","남자 또는 여자");}
 if(key==="vehicles"){id("person_id");if(!/^\d{4}$/.test(row.plate_last4??""))fail("plate_last4","끝 4자리 텍스트 필요 (예: 0123)");if(row.vehicle_type&&!VEHICLE_TYPES.includes(row.vehicle_type))fail("vehicle_type","허용값: "+VEHICLE_TYPES.join(", "));}
 if(key==="meeting_dates"||key==="appointments"){date("date");required("meeting_type");}
 if(key==="appointments"){id("person_id");required("assignment_text");if(row.assignment_text.length>2000)fail("assignment_text","2000자 이하");}
 if(key==="seats"){id("seat_id");required("label");if(row.label.length>100)fail("label","100자 이하");if(!SEAT_KINDS.includes(row.kind))fail("kind","정해진 구역 코드 필요");for(const [c,max] of [["seat_row",100],["seat_column",100],["seat_column_span",10]])if(!/^\d+$/.test(row[c]??"")||Number(row[c])<1||Number(row[c])>max)fail(c,"1~"+max+" 정수 필요");}
}
function internalInputRow(key,row,i){
 const out=Object.fromEntries(Object.entries(row).map(([k,v])=>[inputKey(k),v]));
 if(key==="people")out.source_group_history={};
 if(key==="vehicles")out.source_date="";
 if(key==="meeting_dates"){const ms=Date.parse(out.date+"T00:00:00Z");out.weekday=Number.isFinite(ms)?weekdays[new Date(ms).getUTCDay()]:"";out.source_row=i+1;}
 if(key==="appointments"){out.source_row=i+1;out.source_column=1;}
 return out;
}
const COLS_KO={person_id:"성원 ID",display_name:"성명",gender:"성별",group_id:"집단 ID",group_name:"집단명",source_group_history:"원본 소속 이력(JSON)",source_attendee_type:"원본 참석자 유형",plate_last4:"차량번호 끝 4자리",manufacturer:"제조사",model:"차모델",color:"색상",vehicle_type:"차종",attendee_type:"참석자 유형",seat_row:"실제 좌석 행",seat_column:"실제 좌석 열",seat_column_span:"좌석 너비",source_date:"자료 기준일",date:"집회일",meeting_type:"집회 종류",weekday:"요일",source_row:"원본 행 번호",assignment_text:"임명 내용",source_column:"원본 열 번호",seat_id:"좌석 ID",kind:"구역",label:"좌석명",source_col:"좌석 열",source_col_span:"좌석 너비",name:"출처 파일명",sha256:"출처 SHA-256"};
// Historical evidence is a separate private input, never inferred from current group.
const MEMBERSHIP_SPECS=[
 ["성원 확인","people",["person_id","display_name","is_active"]],
 ["집단 확인","groups",["group_id","group_name","active_state"]],
 ["소속 이력","memberships",["membership_id","person_id","group_id","valid_from","valid_to","evidence_sha256"]]];
const MEMBERSHIP_INPUT_SPECS=MEMBERSHIP_SPECS.map(([name,key,cols])=>[name,key,cols.filter(c=>c!=="evidence_sha256")]);
const PARTS=Object.freeze([
 {id:"roster",label:"01 회중명단·차량 배정",filename:"01_회중명단_차량배정.xlsx",keys:["people","vehicles"]},
 {id:"program_weekday",label:"02-1 평일 집회 프로 임명표",filename:"02-1_평일_집회_프로_임명표.xlsx",keys:["appointments"]},
 {id:"program_weekend",label:"02-2 주말 집회 프로 임명표",filename:"02-2_주말_집회_프로_임명표.xlsx",keys:["appointments"]},
 {id:"guides",label:"03-1 안내인 임명표",filename:"03_안내인_임명표.xlsx",keys:["appointments"]},
 {id:"sound",label:"03-2 확성부 임명표",filename:"03-2_확성부_임명표.xlsx",keys:["appointments"]},
 {id:"other",label:"04 기타 자료",filename:"04_기타_자료.xlsx",keys:["meeting_dates","seats","source_files"]}
].map(Object.freeze));
// Legacy 02 workbooks remain available in the advanced menu, not the six normal scopes.
const LEGACY_PROGRAM=Object.freeze({id:"program",label:"기존 통합 프로 임명표",filename:"02_프로_임명표.xlsx",keys:["appointments"]});
const partSpec=id=>id==="program"?LEGACY_PROGRAM:PARTS.find(p=>p.id===id);
const dateMergeScope=id=>["program_weekday","program_weekend","guides","sound"].includes(id);
const LIMIT=root.AtRealSource103?.referenceLimit??262143, SCHEMA="atasst-private-source-v1", numberFields=new Set(["source_row","source_column","source_col","source_col_span"]);
const req=(v,msg)=>{if(!v)throw Error(msg);};
const utf=new TextDecoder("utf-8",{fatal:true});
const text=(v)=>v===null||v===undefined?"":typeof v==="object"?JSON.stringify(v):String(v);
const xml=(s)=>{req(!/<!DOCTYPE|<!ENTITY/i.test(s),"XML 선언 제한");const x=new DOMParser().parseFromString(s,"application/xml");req(!x.getElementsByTagName("parsererror").length,"XML 형식 오류");return x;};
const tags=(x,n)=>Array.from(x.getElementsByTagNameNS("*",n));
const attr=(x,n)=>x.getAttribute(n);
async function unzipXlsx(buf,{operationalArchive=false}={}){
 const maxFile=(operationalArchive?80:8)*1024*1024,maxInflated=(operationalArchive?100:24)*1024*1024;
 req(buf.byteLength<=maxFile,"XLSX 파일 크기 제한");const d=new DataView(buf),b=new Uint8Array(buf),u16=o=>d.getUint16(o,true),u32=o=>d.getUint32(o,true);
 let e=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===b.length){e=i;break;}
 req(e>=0&&u16(e+4)===0&&u16(e+6)===0&&u16(e+8)===u16(e+10),"지원하지 않는 XLSX ZIP 형식");
 const count=u16(e+10),size=u32(e+12),start=u32(e+16);req(count<=300&&start+size===e,"ZIP 크기 제한");
 const entries=new Map();let p=start,total=0;
 for(let i=0;i<count;i++){req(p+46<=e&&u32(p)===0x02014b50,"ZIP 디렉터리 오류");const flag=u16(p+8),method=u16(p+10),compressed=u32(p+20),plain=u32(p+24),nl=u16(p+28),ex=u16(p+30),cl=u16(p+32),off=u32(p+42);req(p+46+nl+ex+cl<=e&&!(flag&1)&&[0,8].includes(method)&&plain<=4*1024*1024,"암호화 또는 크기 초과");const name=utf.decode(b.subarray(p+46,p+46+nl));req(!entries.has(name)&&!name.includes("..")&&!name.startsWith("/")&&!name.includes("\\")&&!/vbaProject|externalLinks|embeddings/i.test(name),"외부 연결/매크로/중복 ZIP 금지");total+=plain;req(total<=maxInflated,"압축 해제 크기 제한");entries.set(name,{off,method,compressed,plain});p+=46+nl+ex+cl;}
 req(p===e,"ZIP 종료 오류");
 return async name=>{const z=entries.get(name);req(z,"필수 XLSX 파일 없음");const o=z.off;req(o+30<=start&&u32(o)===0x04034b50&&u16(o+8)===z.method,"ZIP 헤더 오류");const at=o+30+u16(o+26)+u16(o+28);req(at+z.compressed<=start,"ZIP 범위 오류");let raw=b.subarray(at,at+z.compressed);
 if(z.method===8){req(typeof DecompressionStream==="function","이 브라우저의 XLSX 압축 해제 미지원");const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();const parts=[];let n=0;try{for(;;){const a=await reader.read();if(a.done)break;n+=a.value.length;req(n<=z.plain,"압축 해제 크기 오류");parts.push(a.value);}}finally{await reader.cancel().catch(()=>{});}raw=new Uint8Array(n);let at=0;for(const a of parts){raw.set(a,at);at+=a.length;}}
 req(raw.length===z.plain,"ZIP 데이터 길이 오류");return utf.decode(raw);};
}
async function readXlsx(buf,partId=null,{independent=false,initialOnly=false,membershipEvidence=false,operationalArchive=false,officialTalk=false,officialSourcePart=false}={}){
 const get=await unzipXlsx(buf,{operationalArchive}),book=xml(await get("xl/workbook.xml")),rels=xml(await get("xl/_rels/workbook.xml.rels"));const rel=new Map();
 for(const x of tags(rels,"Relationship")){req(attr(x,"TargetMode")!=="External","외부 연결 금지");let path=attr(x,"Target");req(path,"관계 오류");path=path.startsWith("/")?path.slice(1):"xl/"+path;req(!path.includes(".."),"관계 경로 오류");rel.set(attr(x,"Id"),{path,type:attr(x,"Type")});}
 const sharedRel=[...rel.values()].find(x=>x.type?.endsWith("/sharedStrings"));
 const shared=sharedRel?tags(xml(await get(sharedRel.path)),"si").map(x=>tags(x,"t").map(t=>t.textContent).join("")):[];
 const sheets=new Map();
 for(const x of tags(book,"sheet")){const name=attr(x,"name"),rid=x.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id")||attr(x,"r:id");req(!sheets.has(name),"중복 시트");sheets.set(name,rel.get(rid)?.path);}
 async function table(name){
  req(sheets.get(name),"필수 시트 누락: "+name);const doc=xml(await get(sheets.get(name))),rows=new Map();
  for(const c of tags(doc,"c")){const ref=attr(c,"r"),m=/^([A-Z]{1,3})([1-9][0-9]{0,4})$/.exec(ref||"");req(m,"셀 주소 오류");let col=0;for(const ch of m[1])col=col*26+ch.charCodeAt(0)-64;const row=Number(m[2]);req(row<=4000&&col<=(name==="공개 강연 제목"?512:40),"시트 범위 제한");req(!tags(c,"f").length,"수식 금지: "+name+" "+ref);const type=attr(c,"t"),v=tags(c,"v")[0]?.textContent??"";let value=v;
   if(type==="s"){req(/^\d+$/.test(v)&&Number(v)<shared.length,"공유 문자열 오류");value=shared[Number(v)];}else if(type==="inlineStr")value=tags(c,"t").map(x=>x.textContent).join("");else req(!type||["n","str","b"].includes(type),"지원하지 않는 셀: "+name+" "+ref);
   req(value.length<=8000,"셀 길이 초과");if(!rows.has(row))rows.set(row,[]);req(rows.get(row)[col-1]===undefined,"중복 셀");rows.get(row)[col-1]=value;}
  return [...rows].sort((a,b)=>a[0]-b[0]).map(([n,values])=>({n,values}));
 }
 const data={schema:SCHEMA,source_note:"AtAsst 엑셀 입력 후보"};
 const guide=await table("안내");const meta=Object.fromEntries(guide.map(r=>r.values.slice(0,2)));const part=partSpec(partId);
 const fullArchive=meta.schema==="atasst-full-backup-xlsx-v3";
 req(fullArchive===operationalArchive,"전체 DB 백업은 전용 격리 검증 경로에서만 열 수 있습니다");
 if(fullArchive){req(!partId&&!independent&&!initialOnly&&!membershipEvidence,"전체 DB 백업 경로 오류");const {readOperationalArchiveWorkbook}=await import("./atasst-operational-archive-xlsx-candidate.mjs");return readOperationalArchiveWorkbook({meta,partId,sheetNames:[...sheets.keys()],table});}
 const officialTalkFile=meta.schema==="atasst-public-talk-input-xlsx-v1";
 req(officialTalkFile===officialTalk,"공개 강연 입력 파일은 전용 검토 경로에서만 열 수 있습니다");
 if(officialTalkFile){req(!independent&&!initialOnly&&!membershipEvidence&&!operationalArchive&&!officialSourcePart,"공개 강연 경로 오류");const {readTalkInput}=await import("./atasst-official-input-candidate.mjs");return readTalkInput({meta,partId,sheetNames:[...sheets.keys()],table});}
 const membershipInput=meta.schema==="atasst-membership-input-xlsx-v2",membership=membershipInput||meta.schema==="atasst-membership-evidence-xlsx-v1";
 req(membership===membershipEvidence,"소속 이력 전용 양식은 전용 검토 메뉴에서만 사용하세요");
 if(membership){
  const membershipSpecs=membershipInput?MEMBERSHIP_INPUT_SPECS:MEMBERSHIP_SPECS;
  req(!partId&&!initialOnly&&!independent&&!meta.part&&meta.spec_version===(membershipInput?"2.0":"1.0")&&sheets.size===membershipSpecs.length+1&&[...sheets.keys()].every(n=>n==="안내"||membershipSpecs.some(([name])=>name===n)),"소속 이력 양식 구조 오류");
  const evidence={};
  for(const [name,key,cols] of membershipSpecs){
   const rows=await table(name),head=rows.find(r=>r.n===1)?.values??[];req(cols.every((c,i)=>head[i]===c)&&head.slice(cols.length).every(v=>!v),"소속 이력 열 오류: "+name);
   evidence[key]=rows.filter(r=>r.n>1&&r.values.some(v=>v!==""&&v!==undefined)).map(({values})=>{req(values.slice(cols.length).every(v=>!v),"소속 이력 추가 열 금지");const row=Object.fromEntries(cols.map((c,i)=>[c,values[i]??""]));if(key==="people"){req(row.is_active==="TRUE","활성 성원 확인 필요");row.is_active=true;}if(key==="memberships"&&row.valid_to==="")row.valid_to=null;return row;});
   req(evidence[key].length<=(key==="memberships"?2000:150),"소속 이력 행 제한");
  }
  return {schema:meta.schema,evidence};
 }
 const pure=["atasst-initial-source-xlsx-v2","atasst-initial-part-xlsx-v2","atasst-appointment-import-v2"].includes(meta.schema),initialFull=["atasst-initial-source-xlsx-v1","atasst-initial-source-xlsx-v2"].includes(meta.schema),initialPart=["atasst-initial-part-xlsx-v1","atasst-initial-part-xlsx-v2"].includes(meta.schema),initial=initialFull||initialPart;
 let specs=pure?pureSpecs(part):SPECS.filter(x=>!part||part.keys.includes(x[1]));
 // Existing exact raw backups may have the original vehicle view header. Never drop new values from current input.
 if(!pure&&specs.some(x=>x[1]==="vehicles")&&sheets.has("차량")){const h=(await table("차량")).find(r=>r.n===1)?.values??[];const old=["person_id","plate_last4","manufacturer","model","source_date"];if(old.every((c,i)=>h[i]===c)&&h.slice(old.length).every(v=>!v))specs=specs.map(x=>x[1]==="vehicles"?[x[0],x[1],old]:x);}
 const annotated=meta.independent_month!==undefined||meta.independent_digest!==undefined;
 req(!annotated||independent===true&&(meta.schema==="atasst-excel-design-v2"||initialPart),"독립 임명 Excel은 월별 임명관리 메뉴에서만 불러오세요");
 req(initial===initialOnly||officialSourcePart===true&&initialPart&&!initialOnly&&!independent||independent&&initialPart,"최초 등록 전용 양식은 최초 등록 메뉴에서만 불러오세요");
 if(initialFull)req(!partId&&!independent&&!meta.part&&meta.spec_version===(pure?"2.0":"1.0")&&sheets.size===specs.length+1&&[...sheets.keys()].every(n=>n==="안내"||specs.some(([name])=>name===n)),"최초 등록 양식 구조 오류");
 if(initialPart)req(PARTS.includes(part)&&(!independent||dateMergeScope(partId))&&meta.part===partId&&meta.spec_version===(pure?"2.0":"1.0")&&sheets.size===specs.length+1&&[...sheets.keys()].every(n=>n==="안내"||specs.some(([name])=>name===n)),"최초 분리 양식 구조 오류");
 req(!independent||annotated||pure&&initialPart&&dateMergeScope(partId),'최신 월별 독립 임명 Excel 필요');
 if(meta.schema==="atasst-full-reference-backup-v2"){
  const {readReferenceBackup}=await import("./atasst-reference-backup-candidate.mjs");
  return readReferenceBackup({meta,partId,sheetNames:[...sheets.keys()],table,SPECS,canonical});
 }
 if(meta.schema==="atasst-excel-design-v2"){
  const {readFinalDesign}=await import("./atasst-final-excel-candidate.mjs");
  const result=await readFinalDesign({meta,partId,sheetNames:[...sheets.keys()],table,SPECS});
  if(meta.independent_month!==undefined){req(/^\d{4}-(0[1-9]|1[0-2])$/.test(meta.independent_month)&&/^[a-f0-9]{64}$/.test(meta.independent_digest||''),'독립 임명 기준 오류');result.independentBinding={month:meta.independent_month,digest:meta.independent_digest};}
  return result;
 }
 if(meta.schema==="atasst-horizontal-duty-v1"){
  req(["guides","sound"].includes(partId)&&meta.part===partId&&sheets.size===2&&sheets.has("임명표"),"가로형 임명표 종류 불일치");
  const {DUTIES}=await import("./public-talk-db-candidate.mjs"),cols=["집회일","집회 종류",...DUTIES[partId]],rows=await table("임명표"),head=rows.find(r=>r.n===1)?.values??[];
  req(cols.every((c,i)=>head[i]===c)&&head.slice(cols.length).every(v=>!v),"가로형 임명표 열 이름 오류");
  const horizontal_rows=[];for(const {n,values} of rows.filter(r=>r.n>1)){if(!values.some(v=>v!==""&&v!==undefined))continue;req(values.slice(cols.length).every(v=>!v),"추가 열: "+n);horizontal_rows.push(Object.fromEntries(["date","meeting_type",...DUTIES[partId]].map((c,i)=>[c,values[i]??""])));}
  return {...data,part:partId,import_schema:meta.schema,horizontal_rows};
 }
 if(partId){const delta=dateMergeScope(partId)&&["atasst-appointment-import-v1","atasst-appointment-import-v2"].includes(meta.schema);req(part&&meta.part===part.id&&(initialPart||delta||meta.schema==="atasst-split-xlsx-v1"&&/^[a-f0-9]{64}$/.test(meta.part_sha256||"")),"파일 종류 또는 백업 기준 불일치");req(sheets.size===specs.length+1&&[...sheets.keys()].every(n=>n==="안내"||specs.some(([name])=>name===n)),"다른 종류의 시트 포함 금지");data.part=part.id;data.part_sha256=meta.part_sha256;data.import_schema=meta.schema;if(annotated){req(/^\d{4}-(0[1-9]|1[0-2])$/.test(meta.independent_month)&&/^[a-f0-9]{64}$/.test(meta.independent_digest||""),"독립 임명 기준 오류");data.independentBinding={month:meta.independent_month,digest:meta.independent_digest};}}
 else req(!meta.part,"분리 파일은 지정된 메뉴에서 불러오세요");
 const verifiedBackup=!partId&&meta.schema==="atasst-full-source-backup-v1";
 if(verifiedBackup)req(sheets.size===8&&[...sheets.keys()].every(n=>n==="안내"||n==="원본보존"||SPECS.some(([name])=>name===n)),"전체 백업 시트 불일치");
 if(typeof meta.source_note==="string")data.source_note=meta.source_note;
 for(const [name,key,cols] of specs){const rows=await table(name);const head=rows.find(r=>r.n===1)?.values||[];req(cols.every((c,i)=>head[i]===c)&&head.slice(cols.length).every(v=>!v),"열 이름 또는 순서 불일치: "+name);data[key]=[];
 for(const {n,values} of rows.filter(r=>r.n>1)){if(!values.some(v=>v!==""&&v!==undefined))continue;req(values.slice(cols.length).every(v=>!v),"추가 열: "+name+" "+n);const obj={};for(const [i,c] of cols.entries())obj[c]=values[i]??"";if(pure)validatePureInputRow(name,key,obj,n,cols);data[key].push(pure?internalInputRow(key,obj,data[key].length):obj);}}
 if(pure){if(!part||part.id==="other")data.source_files=[];data.source_note="AtAsst 직접 입력";}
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
 for(const [name,key,cols] of SPECS){req(Array.isArray(input[key])&&input[key].length<=1500,"행 수 제한: "+name);out[key]=input[key].filter(r=>cols.some(c=>text(r[c])!=="")).map((r,i)=>{const o={};for(const c of cols){let v=text(r[c]);req(v.length<=8000,"셀 길이 초과: "+name+" "+(i+2));if(numberFields.has(c)){req(/^\d+$/.test(v)&&Number.isSafeInteger(Number(v)),"정수 필요: "+name+" "+(i+2)+" "+c);v=Number(v);}else if(c==="source_group_history"){try{v=JSON.parse(v||"{}");}catch{throw Error("소속 이력 JSON 오류: "+(i+2));}req(v&&typeof v==="object"&&!Array.isArray(v),"소속 이력 형식 오류");}else if(c==="plate_last4"){req(/^\d{4}$/.test(v),"차량번호 4자리 텍스트 필요: "+(i+2));}if(key==="vehicles"&&["color","vehicle_type"].includes(c)){if(c==="vehicle_type")req(!v||VEHICLE_TYPES.includes(v),"차량 "+(i+2)+" 차종 허용값 오류");if(!v)continue;}o[c]=v;}return o;});}
 const date=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
 for(const x of out.source_files)req(x.name.length>0&&/^[a-f0-9]{64}$/.test(x.sha256),"출처 이름 또는 SHA-256 오류");
 const dates=new Set();for(const x of out.meeting_dates){req(date(x.date)&&x.meeting_type&&!dates.has(x.date),"집회일 오류 또는 중복");dates.add(x.date);}
 for(const x of out.appointments)req(dates.has(x.date)&&out.meeting_dates.some(m=>m.date===x.date&&m.meeting_type===x.meeting_type),"임명표 집회일 불일치");
 const groups=new Map();for(const p of out.people){req(!groups.has(p.group_id)||groups.get(p.group_id)===p.group_name,"집단 ID와 명칭 불일치");groups.set(p.group_id,p.group_name);}
 return out;
}
function checkEditableSource(input){
 if(!input)return;
 const known=new Set(["schema","source_note",...SPECS.map(x=>x[1])]);
 req(Object.keys(input).every(k=>known.has(k)),"추가 DB 필드 보존 필요 · 현재 편집 경로 잠금");
 req(text(input.source_note).length<=8000,"원본 설명 보존 필요");
 for(const [name,key,cols] of SPECS)if(Array.isArray(input[key]))for(const row of input[key])req(Object.keys(row).every(k=>cols.includes(k)),"추가 필드 보존 필요: "+name);
}
async function envelope(input){const data=canonical(input),payload_json=JSON.stringify(data),bytes=new TextEncoder().encode(payload_json);req(bytes.length<=LIMIT,"원본 크기 제한 초과");const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");const doc={schema:SCHEMA,sha256,payload_json};await root.AtRealSource103.decode(doc);return doc;}

function appointmentClass(x){
 const lines=String(x.assignment_text??"").split(/\r?\n/).filter(v=>v.trim());
 const guides=lines.filter(v=>root.AtRealSource103.appointmentRole(v)),sound=lines.filter(v=>root.AtRealSource103.soundRole(v));
 req(!(guides.length||sound.length)||lines.length===1,"안내·확성부·프로 복합 임명 셀은 분리 편집 필요");
 if(guides.length)return "guides";
 if(sound.length)return "sound";
 const t=String(x.meeting_type??"").trim();
 if(["평일 집회","평일","WEEKDAY","MIDWEEK"].includes(t))return "program_weekday";
 if(["공개 강연","주말 집회","주말","공개 강연 및 파수대 연구","WEEKEND","순회 방문 공개 강연","특별 강연"].includes(t))return "program_weekend";
 // Unclassified legacy or exceptional meetings are preserved, never guessed
 // from the day of week. Advanced combined program import/export retains them.
 return "program_unclassified";
}
function belongs(x,id){const k=appointmentClass(x);return id==="program"?k!=="guides"&&k!=="sound":k===id;}
function partData(input,id){
 const part=partSpec(id);req(part,"알 수 없는 파일 종류");
 const out={};if(id==="other")out.source_note=text(input.source_note);
 for(const k of part.keys){req(Array.isArray(input[k]),"필수 자료 없음: "+k);out[k]=k==="appointments"?input[k].filter(x=>belongs(x,id)):input[k];}
 return out;
}
async function digestPart(input,id){const data=partData(input,id),bytes=new TextEncoder().encode(JSON.stringify(data));return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");}
async function mergePart(base,imported,id){
 req(imported?.import_schema!=="atasst-excel-design-v2","최초 설계 양식은 현재 DB 수정용 백업이 아닙니다 · 통합 초기등록/검증 경로 필요");
 checkEditableSource(base);
 const p=partSpec(id);req(p&&imported.part===id,"파일 종류 불일치");
 req(await digestPart(base,id)===imported.part_sha256,"해당 자료가 백업 이후 변경됨 · 최신 파일에서 다시 편집하세요");
 const old=partData(base,id),next=JSON.parse(JSON.stringify(base));
 for(const k of p.keys){req(Array.isArray(imported[k]),"필수 시트 누락");req(imported[k].length>=old[k].length,"기존 "+k+" 행 감소 · 삭제는 별도 승인 필요");
  if(k==="appointments"){
   req(imported[k].every(x=>belongs(x,id)),"평일·주말·안내·확성부 임명 파일 종류 오류");let at=0;
   next[k]=base[k].map(x=>belongs(x,id)?imported[k][at++]:x);next[k].push(...imported[k].slice(at));
  }else next[k]=imported[k];
 }
 if(id==="other")next.source_note=imported.source_note;
 const normalized=canonical(next);await envelope(normalized);return normalized;
}

const weekdays=["일요일","월요일","화요일","수요일","목요일","금요일","토요일"];
const appointmentKey=x=>JSON.stringify([x.date,x.meeting_type,x.person_id,root.AtRealSource103.appointmentRole(x.assignment_text)||root.AtRealSource103.soundRole(x.assignment_text)||x.assignment_text]);
const sameRows=(a,b)=>JSON.stringify(a.map(appointmentKey).sort())===JSON.stringify(b.map(appointmentKey).sort());
async function mergeAppointmentsByDate(base,imported,id,decide=()=>false,resolveName){
 if(imported?.import_schema==="atasst-excel-design-v2"){
  const {expandProgramRows}=await import("./atasst-final-excel-candidate.mjs");
  if(["guides","sound"].includes(id))imported={...imported,import_schema:"atasst-horizontal-duty-v1"};
  else{
   req(imported.part===id&&["program_weekday","program_weekend"].includes(id),"임명표 종류 오류");
   req(id!=="program_weekend","주말 v2 자료는 공개 강연과의 통합 DB 저장 경로 검증 후 반영 가능합니다");
   imported={...imported,appointments:expandProgramRows(imported.program_rows,id,{people:base.people,meetingDates:base.meeting_dates,resolveName})};
  }
 }
 if(imported?.import_schema==="atasst-horizontal-duty-v1"){
  req(imported.part===id&&["guides","sound"].includes(id),"가로형 임명표 종류 오류");
  const {expandDutyRows}=await import("./public-talk-db-candidate.mjs");
  imported={...imported,appointments:expandDutyRows(imported.horizontal_rows,id,{people:base.people,meetingDates:base.meeting_dates,resolveName})};
 }
 checkEditableSource(base);
 req(dateMergeScope(id)&&imported.part===id&&Array.isArray(imported.appointments),"임명표 파일 종류 오류");
 req(imported.appointments.length>0,"불러올 임명 없음");
 const raw=canonical({...base,appointments:[]}),dates=new Map(raw.meeting_dates.map(x=>[x.date,x])),incoming=new Map(),keys=new Set();
 for(const a of imported.appointments){
  const date=String(a.date),type=String(a.meeting_type),ms=Date.parse(date+"T00:00:00Z");
  req(/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===date&&type.trim()===type&&type,"집회일 오류");
  req(belongs(a,id),"평일·주말·안내·확성부 임명 파일 종류 오류");
  req(!dates.has(date)||dates.get(date).meeting_type===type,"동일 날짜 집회 종류 불일치: "+date);
  if(!dates.has(date))dates.set(date,{date,meeting_type:type,weekday:weekdays[new Date(ms).getUTCDay()],source_row:a.source_row});
  const k=appointmentKey(a);if(keys.has(k))continue;keys.add(k);
  if(!incoming.has(date))incoming.set(date,[]);incoming.get(date).push(a);
 }
 // Validate all imported rows and references before showing any decision prompt.
 const verified=canonical({...base,meeting_dates:[...dates.values()],appointments:[...incoming.values()].flat()});
 await envelope(verified);
 const next=canonical(base),report={added:0,replaced:0,unchanged:0,kept:0},approvedDates=[];
 const grouped=new Map();for(const x of verified.appointments){if(!grouped.has(x.date))grouped.set(x.date,[]);grouped.get(x.date).push(x);}
 for(const [date,rows] of [...grouped].sort(([a],[b])=>a.localeCompare(b))){
  const old=next.appointments.filter(x=>x.date===date&&belongs(x,id));
  if(sameRows(old,rows)){report.unchanged++;continue;}
  if(old.length){
   if(await decide({date,meeting_type:rows[0].meeting_type,old:orderedAppointments(old),incoming:orderedAppointments(rows)})!==true){report.kept++;continue;}
   approvedDates.push(date);report.replaced++;
   next.appointments=next.appointments.filter(x=>!(x.date===date&&belongs(x,id)));
  }else report.added++;
  if(!next.meeting_dates.some(x=>x.date===date))next.meeting_dates.push(verified.meeting_dates.find(x=>x.date===date));
  // Source cell coordinates are used as a management identity. Allocate
  // unused coordinates only where an imported coordinate collides.
  const used=new Set(next.appointments.filter(x=>x.date===date&&x.meeting_type===rows[0].meeting_type).map(x=>x.source_row+":"+x.source_column));
  for(const a of rows){let x={...a};req(x.source_row>0&&x.source_column>0,"임명 원본 행/열 오류");while(used.has(x.source_row+":"+x.source_column)){x.source_column++;req(Number.isSafeInteger(x.source_column),"임명 열 범위 오류");}used.add(x.source_row+":"+x.source_column);next.appointments.push(x);}
 }

 const data=canonical(next);await envelope(data);return {data,report,approvedDates};
}

// Minimal XLSX writer: standard OOXML, uncompressed ZIP, all cells are literal text, never formulas.
const enc=new TextEncoder(),escapeXml=v=>String(v??"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("\r","&#13;");
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(a){let c=0xffffffff;for(const v of a)c=crcTable[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function zipStore(files,prepared=null){
 const local=[],central=[];let offset=0,centralLen=0;
 for(const [i,[name,value]] of files.entries()){const n=enc.encode(name),raw=prepared?.[i]?.raw??enc.encode(value),data=prepared?.[i]?.data??raw,method=prepared?.[i]?.method??0,crc=crc32(raw),a=new Uint8Array(30+n.length),v=new DataView(a.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(8,method,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,raw.length,true);v.setUint16(26,n.length,true);a.set(n,30);local.push(a,data);
 const z=new Uint8Array(46+n.length),w=new DataView(z.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(10,method,true);w.setUint16(14,33,true);w.setUint32(16,crc,true);w.setUint32(20,data.length,true);w.setUint32(24,raw.length,true);w.setUint16(28,n.length,true);w.setUint32(42,offset,true);z.set(n,46);central.push(z);centralLen+=z.length;offset+=a.length+data.length;}
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralLen,true);e.setUint32(16,offset,true);return new Blob([...local,...central,end],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
function colLetter(i){let s="";for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
async function exportPart(input,id){
 const data=partData(input,id),part=partSpec(id),hash=await digestPart(input,id);
 const sheets=[["안내",[["schema","atasst-split-xlsx-v1"],["part",id],["part_sha256",hash],["source_note",id==="other"?data.source_note:""],["주의","개인정보 포함 · 비공개 보관 · 기준 해시는 수정하지 마세요."]]]];
 for(const [name,key,cols] of SPECS.filter(x=>part.keys.includes(x[1])))sheets.push([name,[cols,...data[key].map(r=>cols.map(k=>text(r[k])))]]);
 return workbook(sheets);
}
// Blank delta template needs no live backup hash. The rows are still checked
// against the current source and date scope on actual import.
function exportAppointmentImport(id,rows=[]){
 req(dateMergeScope(id)&&Array.isArray(rows)&&rows.length<=1500&&rows.every(x=>belongs(x,id)),"임명 양식 종류 오류");
 const cols=PURE_INPUT_SPECS.find(x=>x[1]==="appointments")[2];
 return workbook([["안내",[["schema","atasst-appointment-import-v2"],["part",id],["주의","날짜 YYYY-MM-DD · 성원 ID · 실제 임명 내용만 입력 · 동일 날짜는 확인 후 수정"]]],["임명표",[cols,...orderedAppointments(rows).map(x=>pureCells(x,cols))]]]);
}
async function exportHorizontalDuty(input,id,finalDesign=false,guideRows=[]){
 req(["guides","sound"].includes(id),"가로형 임명표 종류 오류");
 const {DUTIES}=await import("./public-talk-db-candidate.mjs"),roles=DUTIES[id],rows=[];
 if(input){
  const people=new Map(input.people.map(p=>[p.person_id,p])),groups=new Map();
  for(const a of partData(input,id).appointments){
   const role=id==="sound"?root.AtRealSource103.soundRole(a.assignment_text):root.AtRealSource103.appointmentRole(a.assignment_text)==="inside"?"실내 안내":"출입 안내";
   req(roles.includes(role)&&people.has(a.person_id),"기존 임명 역할/성원 불명");
   const p=people.get(a.person_id),name=p.display_name,duplicates=input.people.filter(q=>q.display_name.normalize("NFC").trim().replace(/\s+/g," ")===name.normalize("NFC").trim().replace(/\s+/g," ")).length;
   const label=duplicates>1?name+" ["+p.person_id+"]":name;
   if(!groups.has(a.date))groups.set(a.date,{type:a.meeting_type,byRole:new Map()});
   const group=groups.get(a.date);req(group.type===a.meeting_type,"집회 종류 충돌");
   if(!group.byRole.has(role))group.byRole.set(role,[]);
   const list=group.byRole.get(role);if(!list.includes(label))list.push(label);
  }
  for(const [date,g] of [...groups].sort(([a],[b])=>a.localeCompare(b)))rows.push([date,g.type,...roles.map(r=>(g.byRole.get(r)??[]).join("\n"))]);
 }
 return workbook([["안내",[["schema",finalDesign?"atasst-excel-design-v2":"atasst-horizontal-duty-v1"],...(finalDesign?[["spec_version","1.0"]]:[]),["part",id],...guideRows,["주의","날짜 YYYY-MM-DD · 성원 이름 · 동일 담당 여러 명은 줄바꿈 · 동명은 이름 [성원 ID] · 빈 날짜 삭제 금지"]]],["임명표",[["집회일","집회 종류",...roles],...rows]]]);
}
async function exportReferencePart({source,talk},id,guideRows=[]){
 if(["guides","sound"].includes(id))return exportHorizontalDuty(source,id,true,guideRows);
 const sheets=[["안내",[["schema","atasst-excel-design-v2"],["spec_version","1.0"],["part",id],...guideRows]]];
 if(["roster","other"].includes(id)){
  for(const [name,key,cols] of SPECS.filter(([,key])=>partSpec(id).keys.includes(key)))sheets.push([name,[cols,...source[key].map(row=>cols.map(k=>text(row[k])))]]);
  if(id==="other"){
   const {topicExcelRows}=await import("./public-talk-db-candidate.mjs"),{slots,rows}=topicExcelRows(talk);
   req(slots<=509,"강연 날짜 열 제한");sheets.push(["공개 강연 제목",[["번호","공개 강연 제목","사용 여부",...Array.from({length:slots},(_,i)=>"연설일 "+(i+1))],...rows]]);
  }
 }else{
  const {isLegacyPublicTalkAssignment,TALK_INPUT_COLUMNS}=await import("./atasst-final-excel-candidate.mjs");
  const members=new Map(source.people.map(p=>[p.person_id,p.display_name]));
  const rows=orderedAppointments(partData(source,id).appointments).map(row=>{
   req(id!=="program_weekend"||!isLegacyPublicTalkAssignment(row.assignment_text),"기존 공개 강연 행 확인 필요 · 전체자료 백업을 사용하세요");
   req(members.has(row.person_id),"성원 참조 오류");
   return [row.date,members.get(row.person_id)+" ["+row.person_id+"]",row.assignment_text];
  });
  sheets.push([id==="program_weekday"?"임명표":"주말 프로",[["집회일","이름","임명 내용"],...rows]]);
  if(id==="program_weekend")sheets.push(["공개 강연",[TALK_INPUT_COLUMNS,...talk.assignments.filter(a=>a.status!=="CANCELLED").map(a=>[a.date,a.congregation,a.speaker_name,a.topic_number])]]);
 }
 return workbook(sheets);
}
function exportMembershipInputTemplate(){return workbook([["안내",[["schema","atasst-membership-input-xlsx-v2"],["spec_version","2.0"],["작성","실제 소속 데이터만 입력 · 승인 및 증빙 확인은 프로그램의 별도 절차"],["is_active","TRUE (텍스트)"],["active_state","ACTIVE 또는 INACTIVE"],["valid_from","YYYY-MM-DD"],["valid_to","종료일 미포함 · 현재 소속이면 빈칸"],...inputGuideRows(MEMBERSHIP_INPUT_SPECS,"membership")]],...MEMBERSHIP_INPUT_SPECS.map(([name,key,cols])=>[name,[cols]])],{inputTemplate:true});}
function exportMembershipEvidenceTemplate(){
 return workbook([["안내",[["schema","atasst-membership-evidence-xlsx-v1"],["spec_version","1.0"],["작성","실제 증빙을 확인한 자료만 입력 · 원본과 독립 대조 필요"],["is_active","TRUE (텍스트)"],["active_state","ACTIVE 또는 INACTIVE"],["valid_from","소속 적용 시작일 YYYY-MM-DD 텍스트"],["valid_to","적용 종료일(미포함) YYYY-MM-DD · 현재 소속이면 빈칸"],["evidence_sha256","확인한 증빙의 SHA-256 64자리 · 추정 금지"],["보안","비밀번호·토큰·인증키 입력 금지 · 비공개 보관"]]],...MEMBERSHIP_SPECS.map(([name,key,cols])=>[name,[cols]])]);
}
function blankInitialSource(){return Object.assign({schema:SCHEMA,source_note:"최초 기초자료 입력"},Object.fromEntries(SPECS.map(x=>[x[1],[]])));}
function mergeInitialPart(base,imported,id){
 const part=partSpec(id);req(PARTS.includes(part)&&imported?.part===id&&["atasst-initial-part-xlsx-v1","atasst-initial-part-xlsx-v2"].includes(imported.import_schema),"최초 분리 양식 종류 오류");
 checkEditableSource(base);const next=structuredClone(base),pure=imported.import_schema==="atasst-initial-part-xlsx-v2";
 const identity={people:["person_id"],vehicles:["person_id","plate_last4"],meeting_dates:["date"],appointments:["date","person_id","assignment_text"],seats:["seat_id"],source_files:["name"]};
 for(const [name,key,cols] of SPECS.filter(([,key])=>part.keys.includes(key))){
  if(pure&&key==="source_files")continue;
  req(Array.isArray(imported[key])&&imported[key].length<=1500&&Array.isArray(next[key]),"최초 입력 행 제한: "+name);
  const asCells=row=>Object.fromEntries(cols.map(c=>[c,text(row[c])]));
  const rowKey=row=>{const ids=identity[key].map(c=>text(row[c]));req(ids.every(v=>v.trim()!==""),"필수 식별자 누락: "+name);return JSON.stringify(ids);};
  const compare=row=>pure?JSON.stringify(pureCells(row,PURE_INPUT_SPECS.find(x=>x[1]===key)[2])):JSON.stringify(asCells(row));
  const seen=new Map();for(const row of next[key]){const k=rowKey(row);req(!seen.has(k),"기존 편집표 중복: "+name);seen.set(k,compare(row));}
  for(const row of imported[key]){
   const v=asCells(row),k=rowKey(v),value=compare(v);
   if(key==="appointments")req(belongs(v,id),"임명 파일 종류 오류");
   if(seen.has(k)){req(seen.get(k)===value,"같은 식별자의 다른 내용 · 직접 편집 후 다시 확인: "+name);continue;}
   if(pure&&key==="appointments"){const used=new Set(next[key].filter(x=>x.date===v.date).map(x=>text(x.source_row)+":"+text(x.source_column)));let row=1;while(used.has(row+":1"))row++;v.source_row=String(row);v.source_column="1";}
   next[key].push(v);seen.set(k,value);
  }
  req(next[key].length<=1500,"전체 행 제한: "+name);
 }
 // Cross-file dependencies are validated by the existing full envelope at save.
 return next;
}
function exportInitialTemplate(id=null){
 const part=id===null?null:partSpec(id);req(id===null||PARTS.includes(part),"최초 분리 양식 종류 오류");const specs=pureSpecs(part);
 const sheets=[["안내",[["schema",part?"atasst-initial-part-xlsx-v2":"atasst-initial-source-xlsx-v2"],...(part?[["part",part.id]]:[]),["spec_version","2.0"],["입력방법","첫 행 유지 · 실제 입력값만 작성 · 원본 행·열·파일 정보 입력하지 않음"],["날짜","YYYY-MM-DD 텍스트"],["ID","성원·집단·좌석의 고유 ID를 유지하세요."],["차량","끝 4자리 텍스트, 앞자리 0 보존"],["소속 이력","확인된 정보만 입력. 불명은 추정 금지. 별도 검증된 소속 이력 필요"],["보안","인증키·비밀번호·계정 토큰 입력 금지. 파일 비공개 보관."],["등록","최초 원본 후보 전용 · 기존 DB 덮어쓰기 금지"],...inputGuideRows(specs,id)]]];
 for(const [name,key,cols] of specs)sheets.push([name,[cols]]);
 return workbook(sheets,{inputTemplate:true});
}
async function exportFull(input){
 const data=canonical(input);await envelope(data);
 const sheets=[["안내",[["schema",SCHEMA],["source_note",data.source_note],["주의","전체 Excel 원본 자료 · 비공개 보관 · 참석 확정 기록 및 인증 계정은 포함하지 않음"]]]];
 for(const [name,key,cols] of SPECS)sheets.push([name,[cols,...data[key].map(r=>cols.map(k=>text(r[k])))]]);return workbook(sheets);
}
// Preserve exact server payload bytes, even if future source versions have
// fields not displayed in the current Excel columns.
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
async function prepareFullRestore(candidate,current){
 req(candidate?.backup?.raw&&current?.data&&Number.isSafeInteger(current.revision)&&/^[a-f0-9]{64}$/.test(current.sha256||""),"검증된 백업 및 현재 서버 원본 필요");
 const raw=candidate.backup.raw,original=await root.AtRealSource103.decode(raw);
 req(JSON.stringify(canonical(original))===JSON.stringify(canonical(candidate)),"복원 후보가 변경되었습니다 · 백업을 다시 선택하세요");
 for(const [list,key] of [["people","person_id"],["seats","seat_id"]]){const ids=new Set(original[list].map(x=>x[key]));req(current.data[list].every(x=>ids.has(x[key])),"기존 성원/좌석 ID 누락 · 복원 차단");}
 const counts=Object.fromEntries(SPECS.map(([,key])=>[key,{before:current.data[key]?.length??0,after:original[key]?.length??0}]));
 return {raw,counts,expectedSha:current.sha256,expectedRevision:current.revision,unchanged:raw.sha256===current.sha256};
}
function workbookFiles(sheets,{inputTemplate=false}={}){
 const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main",rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships",pkg="http://schemas.openxmlformats.org/package/2006/relationships";
 const files=[["[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+'</Types>'],
 ["_rels/.rels",'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
 ["xl/workbook.xml",'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets.map(([name],i)=>'<sheet name="'+escapeXml(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>'],
 ["xl/_rels/workbook.xml.rels",'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+'</Relationships>']];
 if(inputTemplate){files[0][1]=files[0][1].replace("</Types>",'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');files[3][1]=files[3][1].replace("</Relationships>",'<Relationship Id="rIdStyles" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>');files.push(["xl/styles.xml",'<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF16794B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>']);}
 for(const [i,[name,rows]] of sheets.entries())files.push(["xl/worksheets/sheet"+(i+1)+".xml",'<worksheet xmlns="'+ns+'">'+(inputTemplate?(name==='안내'?'<cols><col min="1" max="1" width="36" customWidth="1"/><col min="2" max="2" width="70" customWidth="1"/><col min="3" max="3" width="12" customWidth="1"/><col min="4" max="4" width="78" customWidth="1"/><col min="5" max="5" width="24" customWidth="1"/></cols>':'<cols><col min="1" max="'+rows[0].length+'" width="23" customWidth="1" style="1"/></cols>'):'')+'<sheetData>'+rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((value,c)=>'<c r="'+colLetter(c)+(r+1)+'"'+(inputTemplate&&name!=='안내'?(r===0?' s="2"':' s="1"'):'')+' t="inlineStr"><is><t xml:space="preserve">'+escapeXml(value)+'</t></is></c>').join("")+'</row>').join("")+'</sheetData></worksheet>']);
 return files;
}
function workbook(sheets,options){return zipStore(workbookFiles(sheets,options));}
async function compressedArchiveWorkbook(sheets){
 req(sheets.length<=290,"전체 백업 시트 제한");const files=workbookFiles(sheets),prepared=[];let total=0;
 for(const [,value] of files){const raw=enc.encode(value);total+=raw.length;req(raw.length<=4*1024*1024&&total<=100*1024*1024,"전체 백업 압축 해제 크기 제한");let data=raw,method=0;
  if(typeof CompressionStream==="function"){try{const compressed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());if(compressed.length<raw.length){data=compressed;method=8;}}catch{/* standard stored ZIP remains valid */}}
  prepared.push({raw,data,method});
 }
 const blob=zipStore(files,prepared);req(blob.size<=80*1024*1024,"전체 백업 파일 용량 제한");return blob;
}
function create({make,button,authorized,refresh,readState,save,afterSave,restoreSource=null,referenceLab=null,unifiedWorkflow=()=>null,pureAppointmentUpdates=false,officialTalkUpdates=false,managedRegistration=false,today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10)}){
 let draft=null,base=null,notice="",busy=false,tab=0,epoch=0,fileName="",validation="대기",serverStatus="서버 확인 대기",knownBase=null,origin="",approvedPayload=null,pendingUnified=null;
 function clear(){unifiedWorkflow()?.clear();pendingUnified=null;epoch++;draft=null;base=null;notice="";busy=false;tab=0;fileName="";validation="대기";serverStatus="서버 확인 대기";knownBase=null;origin="";approvedPayload=null;}
 const msg=s=>make("p",s,"hint");const active=e=>authorized()&&epoch===e;
 async function readBase(recheck=false){const e=epoch;try{const r=await readState();if(!active(e))return;if(recheck&&knownBase&&(knownBase.revision!==r.revision||knownBase.sha256!==r.sha256)){base=null;serverStatus="서버 자료가 변경됨 · 현재 DB 불러오기 후 다시 편집하세요.";return;}base=r;knownBase={revision:r.revision,sha256:r.sha256};serverStatus=r.data?"서버 연결 완료 · 현재 버전 "+r.revision:"서버 연결 완료 · 최초 등록 가능";}catch(err){if(!active(e))return;base=null;serverStatus=err?.code==="permission-denied"?"Firebase 등록/조회 권한 미적용 · 저장 잠금":"서버 기준 조회 실패 · 저장 잠금";}}
 async function backupPart(id){if(!authorized()||busy)return;const e=epoch;busy=true;refresh();try{const snapshot=referenceLab&&PARTS.some(p=>p.id===id)?await referenceLab("load",{}):null;const server=snapshot?snapshot.sourceState:await readState();if(!active(e))return;req(server?.data,"현재 서버 자료 없음");const blob=snapshot?await exportReferencePart(snapshot,id):["guides","sound"].includes(id)?await exportHorizontalDuty(server.data,id):await exportPart(server.data,id);if(!active(e))return;const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=partSpec(id).filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);notice="현재 서버 버전 "+server.revision+" 백업 요청 완료 · 기기 다운로드 확인";}catch(err){if(active(e))notice="백업 실패: "+String(err.message).slice(0,150);}finally{if(active(e)){busy=false;refresh();}}}
 async function choosePart(file,id){if(!authorized()||busy||!file)return;if((draft||pendingUnified)&&!confirm("현재 편집표를 서버 자료와 선택한 파일로 교체할까요? 미저장 변경은 사라집니다."))return;unifiedWorkflow()?.clear();pendingUnified=null;const e=epoch;busy=true;notice="분리 Excel 검증 중";refresh();try{req(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,".xlsx 파일만 허용");const server=await readState();if(!active(e))return;req(server?.data,"현재 서버 자료 필요 · 최초 등록은 고급 메뉴 이용");const candidate=await readXlsx(await file.arrayBuffer(),id,{officialSourcePart:true});let next,summary="";
 if(["atasst-initial-part-xlsx-v1","atasst-initial-part-xlsx-v2"].includes(candidate.import_schema)){
  if(dateMergeScope(id)){
   req(pureAppointmentUpdates&&unifiedWorkflow(),"공통 임명 입력 파일은 기존 자료의 추가·취소 검토 경로에서만 반영 · 기존 기록 보존");
   const {planPureFutureAppointments}=await import("./atasst-master-reference-candidate.mjs");
   const result=await planPureFutureAppointments(server.data,candidate,id,{today:today(),decide:info=>active(e)&&confirm(info.date+" · 기존 "+info.old.length+"건 / 신규 "+info.incoming.length+"건\n"+info.old.map(x=>x.person_id+" "+x.assignment_text).join(" / ")+" → "+info.incoming.map(x=>x.person_id+" "+x.assignment_text).join(" / ")+"\n해당 날짜의 이 종류 임명만 반영할까요?")});
   next=result.data;approvedPayload=JSON.stringify(next);summary=" · 변경 "+result.changedDates.length+"일";
  }else{const {planOfficialSourcePart}=await import("./atasst-official-input-candidate.mjs");next=(await planOfficialSourcePart(server.data,candidate,id)).data;approvedPayload=null;}
 }else if(referenceLab&&id==="other"&&candidate.public_talk_topics){
  try{await referenceLab("load",{});}catch(error){if(error.message!=="REFERENCE_NOT_INITIALIZED")throw error;
   if(!confirm("현재 기초자료와 확인한 강연 목록으로 격리 DB를 시작할까요?"))return;
   await referenceLab("initialize",{candidate,confirmed:true});Object.assign(server,(await referenceLab("load",{})).sourceState);
  }
 }
 if(["atasst-initial-part-xlsx-v1","atasst-initial-part-xlsx-v2"].includes(candidate.import_schema)){/* verified additive plan already built above */}
 else if(id==="program_weekend"&&candidate.import_schema==="atasst-excel-design-v2"){
  const workflow=unifiedWorkflow();req(workflow,"주말 통합 저장 경로 미승인 · 운영 저장 잠금");
  const preview=await workflow.previewWeekend(candidate,{
   decide:({date,oldRows,program,oldTalk,talk})=>active(e)&&confirm(date+"\n기존 일반 임명 "+oldRows.length+"건 / 신규 "+program.length+"건\n기존 강연 "+(oldTalk?oldTalk.topic_number+"번 "+oldTalk.title:"없음")+"\n신규 강연 "+(talk?talk.topic_number+"번":"변경 없음")+"\n이 날짜의 변경사항을 반영하시겠습니까?"),
   resolveName:({date,role,name,candidates})=>active(e)&&candidates.length?prompt(date+" "+role+" · "+name+"\n"+candidates.map(p=>p.person_id+" · "+p.group_name).join("\n")+"\n성원 ID를 정확히 입력하세요."):null,
   selectSpeaker:({row,candidates,people})=>{
    if(!active(e))return null;
    const locals=people.filter(p=>String(p.display_name).normalize("NFC").trim().replace(/\s+/g," ")===String(row.speaker_name).normalize("NFC").trim().replace(/\s+/g," "));
    const labels=[...candidates.map(p=>"E:"+p.speaker_id+" · "+p.name+" · "+p.congregation),...locals.map(p=>"L:"+p.person_id+" · "+p.display_name+" · "+p.group_name)];
    const answer=prompt(row.date+" · "+row.speaker_name+" · "+row.congregation+"\n"+labels.join("\n")+"\n기존 연사 코드(E:/L:) 또는 NEW 입력. 취소하면 저장하지 않습니다.");
    if(answer==="NEW"&&confirm("신규 외부 연사로 등록하시겠습니까?"))return {kind:"NEW",id:crypto.randomUUID(),confirmNew:true};
    if(candidates.some(p=>answer==="E:"+p.speaker_id))return {kind:"EXISTING",id:answer.slice(2)};
    if(locals.some(p=>answer==="L:"+p.person_id))return {kind:"LOCAL",id:answer.slice(2)};
    return null;
   }});
  if(!active(e))return;draft=null;base=null;approvedPayload=null;pendingUnified=preview;fileName=file.name;validation="PASS";serverStatus="통합 변경 계획 검증 완료";notice="일반 임명 및 공개 강연 · 저장 전 검토";return;
 }
 if(["atasst-initial-part-xlsx-v1","atasst-initial-part-xlsx-v2"].includes(candidate.import_schema)){/* retain already verified additive result */}
 else if(referenceLab&&candidate.import_schema==="atasst-excel-design-v2"&&["roster","other"].includes(id)){
  checkEditableSource(server.data);
  if(id==="other"){const {planCatalogImport}=await import("./atasst-final-excel-candidate.mjs");planCatalogImport(candidate,(await referenceLab("load",{})).talk,{confirmed:true});}
  next=structuredClone(server.data);
  for(const key of partSpec(id).keys){req(Array.isArray(candidate[key])&&candidate[key].length>=next[key].length,"기존 행 누락");next[key]=candidate[key];}
  next=canonical(next);await envelope(next);
 }else if(dateMergeScope(id)){
  const result=await mergeAppointmentsByDate(server.data,candidate,id,({date,meeting_type,old,incoming})=>active(e)&&confirm(date+" · "+meeting_type+"\n기존 "+old.length+"건: "+old.map(x=>x.person_id+" "+x.assignment_text).join(" / ")+"\n신규 "+incoming.length+"건: "+incoming.map(x=>x.person_id+" "+x.assignment_text).join(" / ")+"\n해당 날짜의 이 종류 임명표만 수정하시겠습니까?"),({date,role,name,candidates})=>active(e)&&candidates.length?prompt(date+" "+role+" · "+name+"\n"+candidates.map(p=>p.person_id+" · "+p.group_name).join("\n")+"\n성원 ID를 정확히 입력하세요."):null);
  next=result.data;summary=" · 추가 "+result.report.added+"일 · 수정 "+result.report.replaced+"일 · 동일 "+result.report.unchanged+"일 · 유지 "+result.report.kept+"일";
  approvedPayload=JSON.stringify(next);
 }else{next=await mergePart(server.data,candidate,id);approvedPayload=null;}
 if(!active(e))return;base=server;knownBase={revision:server.revision,sha256:server.sha256};draft=next;origin="excel";tab=SPECS.findIndex(x=>x[1]===partSpec(id).keys[0]);fileName=file.name;validation="PASS";serverStatus="서버 연결 완료 · 현재 버전 "+server.revision;notice="선택한 범위만 반영한 편집표 · 다른 자료 유지 · 저장 전 확인"+summary;}catch(err){if(active(e))notice="분리 파일 검증 실패: "+String(err.message).slice(0,150);}finally{if(active(e)){busy=false;refresh();}}}

 async function downloadAppointmentTemplate(id){
  if(!authorized()||busy||!dateMergeScope(id))return;
  try{const blob=exportInitialTemplate(id);if(!authorized())return;const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=partSpec(id).filename.replace(/\.xlsx$/,"_신규입력양식.xlsx");document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);notice="신규 임명표 입력 양식 다운로드 요청 완료";refresh();}catch(err){notice="양식 생성 실패: "+String(err.message).slice(0,150);refresh();}
 }
 async function backupFull(){
  if(!authorized()||busy)return;const e=epoch;busy=true;refresh();
  try{const server=await readState();if(!active(e))return;req(server?.data,"현재 서버 자료 없음");const workflow=unifiedWorkflow(),bundle=workflow?await workflow.backup():null;const blob=bundle?bundle.blob:await exportFullBackup(server);if(!active(e))return;
   const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=bundle?"AtAsst_기초자료_강연_v"+bundle.revision+"_"+bundle.talkRevision+".xlsx":"AtAsst_전체원본자료_v"+server.revision+".xlsx";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);notice="전체 Excel 원본 자료 백업 요청 완료 · 버전 "+server.revision;
  }catch(err){if(active(e))notice="전체 백업 실패: "+String(err.message).slice(0,150);}finally{if(active(e)){busy=false;refresh();}}
 }
 async function choose(file,restore=false,initialOnly=false){if(!authorized()||busy||!file)return;if(managedRegistration&&(restore||initialOnly)){notice='통합 등록·복원 전용 경로를 이용하세요. 일반 자료 화면에서는 저장할 수 없습니다.';refresh();return;}if((draft||pendingUnified)&&!confirm("현재 편집표를 Excel 자료로 교체할까요? 아직 저장하지 않은 변경은 사라집니다."))return;unifiedWorkflow()?.clear();pendingUnified=null;const e=epoch;busy=true;notice="엑셀 읽는 중";refresh();try{req(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,".xlsx 파일(8MB 이하)만 허용");const candidate=await readXlsx(await file.arrayBuffer(),null,{initialOnly});if(referenceLab&&restore&&candidate?.schema==="atasst-full-reference-backup-v2"){
  if(!confirm("검증한 전체 백업을 비어 있는 격리 DB에 복원할까요?"))return;
  const result=await referenceLab("restore",{backup:candidate,confirmed:true}),actual=await referenceLab("load",{});
  req(actual.sourceState.sha256===result.sourceSha&&actual.talkSha===result.talkSha,"복원 재조회 불일치");
  notice="전체 백업 복원 및 재조회 완료";return;
 }req(candidate?.schema!=="atasst-full-reference-backup-v2","확장 백업은 전용 통합 복원 경로 검증 후 복원 가능합니다");await envelope(candidate);if(!active(e))return;
 if(initialOnly){const server=await readState();if(!active(e))return;req(emptySource(server),"기존 자료 존재 또는 최초 등록 상태 확인 불가 · 최초 Excel 등록 차단");base=server;knownBase={revision:server.revision,sha256:server.sha256};}
 if(restore){req(candidate.backup,"검증된 전체 백업 파일을 선택하세요");const server=await readState();if(!active(e))return;const plan=await prepareFullRestore(candidate,server);if(!active(e))return;base=server;knownBase={revision:server.revision,sha256:server.sha256};serverStatus="서버 연결 완료 · 현재 버전 "+server.revision;notice="백업 무결성 확인 · "+Object.entries(plan.counts).map(([k,v])=>SPECS.find(x=>x[1]===k)[0]+" "+v.before+"→"+v.after).join(" · ");}
 else{req(!candidate.backup,"전체 백업 파일은 전체자료 복원하기에서 선택하세요");}
 draft=candidate;origin=initialOnly?"initial-excel":restore?"restore":"excel";approvedPayload=null;fileName=file.name;validation="PASS";tab=0;
 if(initialOnly){serverStatus="빈 원본 확인 · 최초 등록 후보";notice="최초 Excel 검증 완료 · 자료 검토 후 등록하세요. 독립 검토 및 기초자료 확정은 별도 단계입니다.";}else if(!restore){knownBase=null;await readBase();if(active(e))notice="엑셀 불러오기 완료 · 자료를 확인하고 등록하세요.";}}catch(err){if(active(e))notice="읽기/검증 실패: "+String(err.message).slice(0,150);}finally{if(active(e)){busy=false;refresh();}}}
 function blank(){return blankInitialSource();}
 const initialDraft=()=>["new","initial-excel","initial-parts","initial-backup"].includes(origin);
 const emptySource=s=>s&&s.data===null&&s.revision===0&&s.sha256===null;
 async function chooseOfficialTalk(file){
  if(!authorized()||busy||!file)return;
  if((draft||pendingUnified)&&!confirm("현재 미저장 편집 자료를 교체하시겠습니까?"))return;
  const e=epoch;busy=true;refresh();
  try{
   req((referenceLab||officialTalkUpdates)&&unifiedWorkflow(),"공개 강연 공식 입력 저장 경로 미승인");
   req(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,".xlsx 파일(8MB 이하)만 허용");
   const candidate=await readXlsx(await file.arrayBuffer(),"talk",{officialTalk:true});if(!active(e))return;
   // Initialize the verified catalog first through the existing guarded path;
   // never initialize merely on selecting a file.
   const workflow=unifiedWorkflow();
   if(referenceLab)try{await referenceLab("load",{});}catch(error){
    if(error.message!=="REFERENCE_NOT_INITIALIZED")throw error;
    req(candidate.topics.length===194,"최초 강연 제목 목록 194종 필요");
    if(!active(e)||!confirm("실제 확인한 강연 제목 194종(사용 162종)을 격리 DB에 등록하시겠습니까?"))return;
    await referenceLab("initialize",{candidate:{part:"other",public_talk_topics:candidate.topics,derived_talk_dates:candidate.topics.map(t=>({number:t.number,dates:[]}))},confirmed:true});
    if(!active(e))return;
   }
   const preview=await workflow.previewOfficialTalk(candidate,{decide:info=>active(e)&&confirm(info.kind==="NEW_SPEAKER"?"신규 외부 연사 등록: "+info.row.name+" · "+info.row.congregation:"공개 강연 "+info.row.date+" · "+info.row.speaker_name+" · "+info.row.topic_number+"번 · "+info.row.status+"\n"+(info.before?"기존 "+info.before.speaker_name+" · "+info.before.status+"\n":"")+"반영하시겠습니까?")});
   if(!active(e))return;draft=null;base=null;approvedPayload=null;pendingUnified=preview.talkChanged?preview:null;fileName=file.name;validation="PASS";notice=preview.talkChanged?"공개 강연 변경 검토 완료 · 아직 저장되지 않음":"변경 없음 · 강연 목록 최초 등록 여부는 서버에서 확인";serverStatus="공개 강연 검토";
  }catch(err){if(active(e)){unifiedWorkflow()?.clear();pendingUnified=null;notice="공개 강연 확인 필요 · 최초 목록 등록 여부를 서버에서 재조회하세요: "+String(err.message).slice(0,120);}}
  finally{if(active(e)){busy=false;refresh();}}
 }
 async function chooseInitialBackup(file){
  if(managedRegistration||!file||busy||!authorized())return;
  if((draft||pendingUnified)&&!confirm("현재 미저장 편집표를 검증된 최초 복원 자료로 교체하시겠습니까?"))return;
  const e=epoch;busy=true;refresh();
  try{
   req(!referenceLab,"확장 자료 복원은 전용 경로 사용");
   req(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,".xlsx 파일(8MB 이하)만 허용");
   const server=await readState();if(!active(e))return;req(emptySource(server),"기존 자료 존재 또는 서버 확인 불가 · 최초 복원 차단");
   const candidate=await readXlsx(await file.arrayBuffer());if(!active(e))return;
   req(candidate?.backup?.raw,"기초자료 v1 원본 백업 필요");await envelope(candidate);if(!active(e))return;
   unifiedWorkflow()?.clear();pendingUnified=null;base=server;knownBase={revision:0,sha256:null};draft=candidate;origin="initial-backup";approvedPayload=null;fileName=file.name;validation="PASS";tab=0;serverStatus="빈 원본 확인 · 최초 복원 후보";notice="백업 무결성 확인 · 원본은 저장 전까지 서버 미반영";
  }catch(err){if(active(e))notice="최초 복원 실패: "+String(err.message).slice(0,150);}
  finally{if(active(e)){busy=false;refresh();}}
 }
 async function chooseInitialPart(file,id){
  if(managedRegistration||!authorized()||busy||!file)return;
  const e=epoch;busy=true;notice="최초 분리 Excel 확인 중";refresh();
  try{
   req(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,".xlsx 파일(8MB 이하)만 허용");
   req(!pendingUnified&&(!draft||initialDraft()),"기존 자료 편집 중 · 최초 등록 경로와 혼합할 수 없습니다");
   const server=await readState();if(!active(e))return;req(emptySource(server),"기존 자료 존재 또는 서버 확인 불가 · 최초 분리 등록 차단");
   if(draft&&knownBase)req(knownBase.revision===server.revision&&knownBase.sha256===server.sha256,"최초 자료 기준 변경 · 다시 확인하세요");
   const candidate=await readXlsx(await file.arrayBuffer(),id,{initialOnly:true});if(!active(e))return;
   req(origin!=="initial-backup","검증된 복원 자료와 혼합 금지");
   const next=mergeInitialPart(draft??blank(),candidate,id);
   base=server;knownBase={revision:server.revision,sha256:server.sha256};draft=next;origin="initial-parts";approvedPayload=null;fileName="최초 자료 누적 편집";tab=SPECS.findIndex(x=>x[1]===partSpec(id).keys[0]);validation="부분 입력 · 전체 검증 필요";serverStatus="빈 원본 확인 · 최초 등록 후보";notice="분리 Excel 추가 완료 · 다른 입력 자료 보존 · 전체 검증 전 서버 미저장";
  }catch(err){if(active(e))notice="최초 분리 Excel 입력 실패: "+String(err.message).slice(0,150);}
  finally{if(active(e)){busy=false;refresh();}}
 }
 function downloadInitial(id=null){
  if(busy||!authorized())return;
  const blob=exportInitialTemplate(id),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=id?"AtAsst_최초_"+id+"_v2.xlsx":"AtAsst_최초등록_표준양식_v2.xlsx";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 async function loadCurrent(key,{ask=true}={}){
  if(busy||!authorized())return false;
  if(ask&&(draft||pendingUnified)&&!confirm("편집 중인 표를 서버 자료로 바꿀까요? 아직 저장하지 않은 변경은 사라집니다."))return false;
  if(pendingUnified&&!ask)return false;
  unifiedWorkflow()?.clear();pendingUnified=null;const e=epoch;busy=true;refresh();await readBase();
  if(!active(e))return false;
  if(base?.data){draft=JSON.parse(JSON.stringify(base.data));origin="current";approvedPayload=null;fileName="서버 현재 버전 "+base.revision;validation="서버 원본 확인";notice="기존 자료를 수정하거나 항목을 추가할 수 있습니다.";if(key)tab=SPECS.findIndex(x=>x[1]===key);}
  else if(base){notice="아직 서버에 등록된 원본이 없습니다. Excel 자료 관리에서 최초 등록하세요.";}
  busy=false;refresh();return !!base?.data;
 }
 async function openSection(key){
  const n=SPECS.findIndex(x=>x[1]===key);if(n<0||!authorized())return;
  tab=n;if(busy)return;
  if(!draft)await loadCurrent(key,{ask:false});
 }
 async function startNew(key=null){
  if(managedRegistration||busy||!authorized())return;
  const e=epoch;busy=true;refresh();await readBase();
  if(!active(e))return;
  if(!base){notice="서버 기존 자료 확인 실패 · 신규 작성 차단";busy=false;refresh();return;}
  if(!emptySource(base)){notice="기존 자료가 등록되어 있습니다. 신규 전체 작성은 차단됩니다. 기존 자료 조회·수정 기능을 이용하세요.";busy=false;refresh();return;}
  if(draft&&initialDraft()){tab=key?SPECS.findIndex(x=>x[1]===key):tab;notice="최초 편집 자료 유지 · 직접 입력 계속";busy=false;refresh();return;}
  if(!confirm("서버에 기존 자료가 없습니다. 신규 전체 자료를 빈 표에서 작성할까요? 현재 편집표는 교체됩니다.")){busy=false;refresh();return;}
  unifiedWorkflow()?.clear();pendingUnified=null;draft=blank();origin="new";approvedPayload=null;fileName="신규 전체 자료";validation="입력 필요";tab=key?SPECS.findIndex(x=>x[1]===key):0;busy=false;refresh();
 }
 function render(parent,scope="excel"){if(!authorized())return;const scoped=scope!=="excel",target=SPECS.findIndex(x=>x[1]===scope);if(scoped&&target<0)return;if(scoped)tab=target;
 const box=make("section",undefined,"at-import");box.append(make("h3",scoped?"기존 자료 조회·수정":"1. 작업 방법 선택"));
 box.append(msg(scoped?"성원 ID 등 기존 식별자는 변경하지 마세요. 편집한 내용은 저장하기 전까지 서버에 반영되지 않습니다.":"6종 Excel 파일은 현재 서버 자료를 기준으로 각각 백업·편집할 수 있습니다. 선택한 자료만 반영하며 다른 범위는 보존합니다."));
 const actions=make("div",undefined,"modes");const read=button("기존 자료 조회·수정",()=>loadCurrent(scoped?scope:null));read.disabled=busy;actions.append(read);if(scoped&&!managedRegistration){const manual=button('최초 자료 직접 입력',()=>startNew(scope));manual.disabled=busy;actions.append(manual);}box.append(actions);
 if(!scoped){
 if(managedRegistration)box.append(msg('최초 등록은 설정 목록의 8종 통합 등록을 사용하세요. 등록 후 이 화면에서 기초자료 6종과 공개강연을 수정합니다. 소속이력 정정 및 성원 추가·이동은 설정 목록의 전용 관리 기능을 이용하세요.'));
 for(const part of PARTS){const section=make("section",undefined,"at-split-excel");section.dataset.part=part.id;section.append(make("h4",part.label));const backup=button("Excel 백업",()=>backupPart(part.id));backup.disabled=busy;const file=make("input");file.type="file";file.accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";file.disabled=busy;file.setAttribute("aria-label",part.label+" 불러오기");file.onchange=()=>choosePart(file.files?.[0],part.id);if(part.id==="sound")section.append(msg("PC · 앰프 · 노트 · 주마이크 · 청중마이크 1 · 청중마이크 2 · 날짜별 추가 및 수정"));if(dateMergeScope(part.id)){const template=button("신규 입력 양식",()=>downloadAppointmentTemplate(part.id));template.disabled=busy;section.append(template);}section.append(backup,file);box.append(section);}
 const full=make("section",undefined,"at-full-excel");full.append(make("h4",managedRegistration?"기초자료·공개강연 Excel 백업":"전체 자료 백업·복원 (Excel 원본)"),msg(managedRegistration?"기초자료 및 공개강연 버전 백업입니다. 소속이력·참석 확정 기록·인증 및 권한을 포함하는 전체 DB 백업과 구분됩니다. 운영 복원은 별도 승인 전 잠금 상태입니다.":"성원·차량·집회일·프로·안내·확성부 임명·좌석·출처 포함. 참석 확정 기록, 인증 계정 및 권한은 별도 보존 대상입니다."));
 const allBackup=button(managedRegistration?"기초자료·공개강연 백업하기":"전체자료 백업하기",backupFull);allBackup.disabled=busy;const allRestore=make("input");allRestore.type="file";allRestore.accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";allRestore.disabled=busy;allRestore.setAttribute("aria-label","전체자료 복원하기");allRestore.onchange=()=>choose(allRestore.files?.[0],true);full.append(allBackup);if(!managedRegistration)full.append(make("label","전체자료 복원하기"),allRestore);box.append(full);
 if(!managedRegistration){const initial=make("section",undefined,"at-initial-excel");initial.append(make("h4","최초 기초자료 등록 (표준 Excel)"),msg("전용 양식에 자료를 작성하여 불러오세요. 기존 자료가 있으면 최초 등록을 차단합니다."));const template=button("최초 등록 Excel 양식 다운로드",()=>downloadInitial());template.disabled=busy;const initialFile=make("input");initialFile.type="file";initialFile.accept=".xlsx";initialFile.disabled=busy;initialFile.setAttribute("aria-label","최초 등록 Excel 불러오기");initialFile.onchange=()=>choose(initialFile.files?.[0],false,true);initial.append(template,initialFile);
 const separate=make("details");separate.append(make("summary","최초 자료별 Excel 입력 (개별 양식)"),msg("파일별 자료는 누적됩니다. 입력 순서 자유 · 저장 전 전체 검증 필요"));
 for(const part of PARTS){const section=make("section");section.dataset.initialPart=part.id;section.append(make("h4",part.label));const download=button("최초 개별 양식 다운로드",()=>downloadInitial(part.id)),file=make("input");download.disabled=busy;file.type="file";file.accept=".xlsx";file.disabled=busy;file.setAttribute("aria-label","최초 "+part.label+" 불러오기");file.onchange=()=>chooseInitialPart(file.files?.[0],part.id);section.append(download,file);separate.append(section);}
 initial.append(separate);
 if(!referenceLab){const firstRestore=make("input");firstRestore.type="file";firstRestore.accept=".xlsx";firstRestore.disabled=busy;firstRestore.setAttribute("aria-label","빈 서버에 기초자료 백업 복원");firstRestore.onchange=()=>chooseInitialBackup(firstRestore.files?.[0]);initial.append(msg("기초자료 v1 백업으로 빈 서버 최초 등록 · 기존 원본 덮어쓰기 금지"),firstRestore);}
 box.append(initial);}
 if(referenceLab||officialTalkUpdates){const talk=make("section");talk.append(make("h4","05 공개 강연 공식 Excel"),msg("기존 제목과 연사 ID 확인 · 개별 강연 검토 및 저장"));
 const download=button("공개 강연 양식 다운로드",async()=>{if(busy||!authorized())return;const e=epoch;const mod=await import("./atasst-official-input-candidate.mjs");if(!active(e))return;const url=URL.createObjectURL(mod.exportOfficialInputTemplate("talk")),a=document.createElement("a");a.href=url;a.download="05_공개강연.xlsx";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);});
 const input=make("input");input.type="file";input.accept=".xlsx";input.disabled=download.disabled=busy;input.setAttribute("aria-label","공개 강연 공식 Excel 불러오기");input.onchange=()=>chooseOfficialTalk(input.files?.[0]);talk.append(download,input);box.append(talk);}
 const advanced=make("details");advanced.append(make("summary",managedRegistration?"고급 · 기존 Excel 호환":"고급 · 최초 전체 자료 등록"));const file=make("input");file.type="file";file.accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";file.disabled=busy;file.setAttribute("aria-label","기존 통합 Excel 호환 불러오기");file.onchange=()=>choose(file.files?.[0]);advanced.append(msg("기존 통합 Excel 파일 호환용 · 일상 작업은 위 6종 사용"),file);
  const legacyBackup=button("기존 통합 프로 임명표 백업",()=>backupPart("program"));legacyBackup.disabled=busy;
  const legacyFile=make("input");legacyFile.type="file";legacyFile.accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";legacyFile.disabled=busy;legacyFile.setAttribute("aria-label","기존 통합 프로 임명표 불러오기");legacyFile.onchange=()=>choosePart(legacyFile.files?.[0],"program");
  advanced.append(msg("기존 02 통합 프로 파일 및 미분류 특별 모임 호환용"),legacyBackup,legacyFile);const start=button("신규 전체 자료 작성",()=>startNew());start.disabled=busy;if(!managedRegistration)advanced.append(msg("기존 서버 자료가 있는 경우 빈 표 작성은 차단됩니다."),start);box.append(advanced);}
 if(fileName)box.append(msg("현재 편집 자료: "+fileName));
 const server=make("div",undefined,"at-intake-status");server.append(make("strong","서버 상태: "+serverStatus));if(draft&&!base){const again=button("입력 내용 유지 · 서버 다시 확인",async()=>{if(busy||!authorized())return;const e=epoch;busy=true;refresh();await readBase(true);if(active(e)){busy=false;refresh();}});again.disabled=busy;server.append(again);}box.append(server);
 if(scoped&&draft&&origin!=="current"&&!initialDraft()){box.append(msg("Excel 또는 신규 전체 자료 편집 중입니다. 기존 자료를 조회하거나 Excel 자료 관리에서 편집을 계속하세요."));parent.append(box);return;}
 if(pendingUnified&&!scoped){
  const preview=pendingUnified,wrap=make("section"),official=preview.kind==="officialTalk";wrap.append(make("h3",official?"공개 강연 변경 확인 · 신규 연사 "+preview.newSpeakers+"명":"2. 주말 임명·공개 강연 통합 확인"));
  for(const d of preview.dates)wrap.append(msg(d.date+" · "+({ADDED:"추가",REPLACED:"수정",UNCHANGED:"동일",KEPT:"유지"}[d.result]??d.result)+(d.title?" · 제"+d.topic_number+"번. "+d.title+" · "+d.speaker_name+" · "+d.congregation:"")));
  for(const warning of preview.warnings)wrap.append(msg(warning.date+" · 기존 제목 무시 · DB 제목 "+warning.canonical_title));
  const commit=button(official?"공개 강연 변경 저장":"주말 임명·공개 강연 통합 저장",async()=>{
   if(busy||!authorized()||pendingUnified!==preview||!confirm(official?"검토한 공개 강연 변경을 저장하시겠습니까?":"검토한 주말 임명표와 공개 강연을 한 번에 저장하시겠습니까?"))return;
   const e=epoch;busy=true;refresh();try{req(unifiedWorkflow(),"통합 저장 경로 잠금");const result=await unifiedWorkflow().commitWeekend(preview.token,{confirmed:true});if(!active(e))return;pendingUnified=null;notice="통합 저장 및 재조회 PASS · 기초 "+result.sourceRevision+" · 강연 "+result.talkRevision;serverStatus="서버 버전 확인 완료";afterSave();}
   catch(err){if(active(e)){pendingUnified=null;notice="통합 저장 결과 재확인 필요: "+String(err.message).slice(0,150);serverStatus="서버 재조회 후 다시 검토";}}
   finally{if(active(e)){busy=false;refresh();}}
  });commit.disabled=busy;const cancel=button("미리보기 취소",()=>{if(!authorized()||busy)return;unifiedWorkflow()?.clear();pendingUnified=null;notice="미리보기 취소 · 저장하지 않음";refresh();});cancel.disabled=busy;wrap.append(commit,cancel);box.append(wrap);
 }
 if(draft){box.append(make("h3",scoped?"편집 내용 확인":"2. 편집 내용 확인"));const tabs=make("div",undefined,"modes");SPECS.forEach(([n,k],i)=>{if(k==="source_files")return;const b=button(n+" "+draft[k].length,()=>{tab=i;refresh();});b.setAttribute("aria-pressed",String(i===tab));b.disabled=busy;tabs.append(b);});if(!scoped)box.append(tabs);const [name,key]=SPECS[tab],cols=(PURE_INPUT_SPECS.find(x=>x[1]===key)?.[2]??[]).map(inputKey),wrap=make("div",undefined,"at-import-scroll"),table=make("table"),head=make("tr");head.append(make("th","행"));for(const c of cols)head.append(make("th",key==="seats"?({source_row:"실제 좌석 행",source_col:"실제 좌석 열",source_col_span:"좌석 너비"}[c]||COLS_KO[c]||c):c==="source_attendee_type"?"참석자 유형":COLS_KO[c]||c));table.append(head);const displayRows=key==="appointments"?orderedAppointments(draft[key]):draft[key];if(key==="appointments"){const n=root.AtRealSource103.appointmentOrderPlan(draft[key]).unresolved.length;if(n)box.append(make("p","진행 순서 확인 필요 "+n+"건 · 원본 내용 보존","hint"));}displayRows.forEach((r,i)=>{const tr=make("tr");tr.append(make("th",String(i+2)));for(const c of cols){const td=make("td"),inp=make("input");inp.type="text";inp.value=text(r[c]);inp.disabled=busy||origin==="restore"||origin==="initial-backup";inp.setAttribute("aria-label",name+" "+(i+2)+" "+(COLS_KO[c]||c));inp.oninput=()=>{if(authorized()&&!busy){r[c]=inp.value;if(key==="meeting_dates"&&c==="date"){const ms=Date.parse(inp.value+"T00:00:00Z");r.weekday=Number.isFinite(ms)?weekdays[new Date(ms).getUTCDay()]:"";}validation="수정됨 · 저장 전 자동 재검증";const v=box.querySelector("[data-intake-validation]");if(v)v.textContent="자료 검증: "+validation;}};td.append(inp);tr.append(td);}table.append(tr);});wrap.append(table);box.append(wrap);const add=button("항목 추가",()=>{if(!authorized()||busy)return;if(key==="source_files")return;const input=Object.fromEntries((PURE_INPUT_SPECS.find(x=>x[1]===key)[2]).map(c=>[c,""])),row=internalInputRow(key,input,draft[key].length);if(key==="appointments"){row.source_row=Math.max(0,...draft[key].map(x=>Number(x.source_row)||0))+1;}draft[key].push(row);validation="수정됨 · 저장 전 자동 재검증";refresh();});add.disabled=busy||origin==="restore"||origin==="initial-backup";box.append(add);
 const validate=button("변경 내용 검증",async()=>{const e=epoch;try{const doc=await envelope(draft);if(active(e)){validation="PASS";notice="자료 검증 완료 · Firebase 저장을 실행하세요.";}}catch(err){if(active(e)){validation="실패";notice="검증 실패: "+String(err.message).slice(0,150);}}if(active(e))refresh();});validate.disabled=busy;box.append(validate);const valid=make("p","자료 검증: "+validation,"at-intake-status");valid.dataset.intakeValidation="";box.append(valid,make("h3","3. 변경사항 저장"));
 const commit=button("변경사항 저장 및 반영",async()=>{if(busy||!authorized()||!base)return;const e=epoch;busy=true;refresh();try{
 if(origin==="restore"){
  req(!managedRegistration,"운영 복원은 승인 전 잠금");
  const plan=await prepareFullRestore(draft,base);if(!active(e))return;
  if(plan.unchanged){notice="현재 원본과 동일 · 복원 불필요";return;}
  req(typeof restoreSource==="function","과거 원본 복원 경로 미연결 · 실제 운영 복원은 잠겨 있습니다");
  if(!confirm("전체 Excel 원본을 복원합니다. "+Object.entries(plan.counts).map(([k,v])=>SPECS.find(x=>x[1]===k)[0]+" "+v.before+"→"+v.after).join(" · ")+"\n이전 원본 버전 및 참석 확정 기록은 보존합니다. 계속할까요?"))return;
  const res=await restoreSource(plan);if(!active(e))return;const actual=await readState();if(!active(e))return;
  req(actual.sha256===plan.raw.sha256&&actual.revision===res.revision,"복원 서버 재조회 불일치");draft=canonical(actual.data);origin="current";approvedPayload=null;base=actual;knownBase={revision:actual.revision,sha256:actual.sha256};serverStatus="복원 완료 · 서버 버전 "+actual.revision;notice="전체 원본 복원 및 서버 재조회 PASS";validation="PASS";afterSave();return;
 }
 const canonicalDoc=await envelope(draft);if(!active(e))return;
 const doc=origin==="initial-backup"?draft.backup.raw:canonicalDoc;
 if(origin==="initial-backup"){req(JSON.stringify(canonical(await root.AtRealSource103.decode(doc)))===JSON.stringify(canonical(draft)),"백업 원본 불일치");if(!active(e))return;}
 const next=JSON.parse(doc.payload_json);if(initialDraft()){req(!managedRegistration,"최초 등록은 8종 통합 경로 사용");const fresh=await readState();if(!active(e))return;req(emptySource(fresh)&&emptySource(base),"기존 자료 존재 또는 서버 기준 변경 · 최초 등록 저장 차단");}if(origin==="new")req(!base.data,"기존 자료 존재 · 신규 전체 작성 저장 차단");if(base.data){const old=base.data;checkEditableSource(old);const missing=old.people.filter(p=>!next.people.some(q=>q.person_id===p.person_id)).length+old.seats.filter(p=>!next.seats.some(q=>q.seat_id===p.seat_id)).length;req(!missing,"기존 성원/좌석 ID 누락 · 삭제는 별도 승인 필요");for(const k of ["vehicles","meeting_dates","appointments","source_files"]){
 const approvedAppointmentReduction=k==="appointments"&&approvedPayload!==null&&approvedPayload===JSON.stringify(next);
 req(next[k].length>=old[k].length||approvedAppointmentReduction,"기존 "+k+" 행 수 감소 · 삭제는 별도 승인 필요");
 }}if(!confirm((origin==="restore"?"전체 Excel 원본 복원 · ":"")+"실제 자료를 Firebase의 새 비공개 버전으로 등록합니다. 성원 "+next.people.length+"명, 차량 "+next.vehicles.length+"건, 임명 "+next.appointments.length+"건. 기존 버전은 보존됩니다. 저장 후 현재 미저장 참석 화면 입력은 초기화됩니다. 계속할까요?"))return;const res=await save(doc,base);if(!active(e))return;const actual=await readState();if(!active(e))return;req(actual.sha256===doc.sha256&&actual.revision===res.revision,"저장 후 서버 재조회 불일치");notice="서버 등록 및 재조회 PASS · 버전 "+res.revision;origin="current";approvedPayload=null;base={revision:res.revision,sha256:doc.sha256,data:next};knownBase={revision:res.revision,sha256:doc.sha256};serverStatus="저장 완료 · 서버 버전 "+res.revision;validation="PASS";afterSave();}catch(err){if(active(e))notice=err?.code==="permission-denied"?"등록 권한 미적용 · 기존 자료 변경 없음":"등록 미확정: "+String(err.message).slice(0,150)+" · 현재 DB를 다시 확인하세요.";base=null;serverStatus="저장 결과 재확인 필요";}finally{if(active(e)){busy=false;refresh();}}});commit.disabled=busy||!base;box.append(commit,msg("파일 선택·검증만으로는 저장되지 않습니다. 저장 버튼을 눌러 서버 버전 확인이 완료되어야 합니다."));
 }
 const result=make("p",notice||"파일을 선택하거나 현재 DB를 불러오세요.","at-intake-status");result.setAttribute("role","status");box.append(result);parent.append(box);}
 return {clear,render,openSection,isBusy:()=>busy};
}
root.AtSourceIntake105=Object.freeze({readXlsx,canonical,envelope,create,SPECS,PURE_INPUT_SPECS,INPUT_GUIDE,inputGuideRows,PARTS,partData,digestPart,mergePart,mergeAppointmentsByDate,exportPart,exportAppointmentImport,exportHorizontalDuty,exportReferencePart,exportInitialTemplate,exportMembershipInputTemplate,exportMembershipEvidenceTemplate,blankInitialSource,mergeInitialPart,exportFull,exportFullBackup,prepareFullRestore,workbook,compressedArchiveWorkbook});
})(globalThis);