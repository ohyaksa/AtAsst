// Complete *reference data* backup candidate: legacy source + public talk logical state.
// Does not claim to include all Firestore attendance/auth/history or perform a live restore.
// Exact raw bytes and visible sheet agreement, not a cryptographic signature.
import {validateTalkState,topicExcelRows} from './public-talk-db-candidate.mjs';
import './real-source-103.js';
const SCHEMA='atasst-full-reference-backup-v2',TS='atasst-public-talk-v1',SRC='atasst-private-source-v1';
const check=(v,c)=>{if(!v)throw Error(c)};
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const num=x=>/^\d+$/.test(x??'')&&rev(Number(x))?Number(x):null;
const text=x=>x==null?'':typeof x==='object'?JSON.stringify(x):String(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const clone=x=>JSON.parse(JSON.stringify(x));
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const aKeys=['date','topic_number','title','speaker_kind','speaker_id','speaker_name','congregation','status','revision','operation_id'];
const sKeys=['speaker_id','name','congregation'];
const exactKeys=(obj,keys)=>obj&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
function checkTalk(state){
 validateTalkState(state);
 check(exactKeys(state,['schema','topics','speakers','assignments','history'])&&state.topics.every(x=>exactKeys(x,['number','title','active']))&&state.speakers.every(x=>exactKeys(x,sKeys))&&[...state.assignments,...state.history].every(x=>exactKeys(x,aKeys)),'UNSUPPORTED_TALK_BACKUP_FIELDS');
 check([state.speakers,state.assignments,state.history].every(x=>x.length<=3999),'REFERENCE_ARCHIVE_ROW_CAPACITY');
}
function toChunks(payload){
 const bytes=enc.encode(payload);let binary='';
 for(let i=0;i<bytes.length;i+=4096)binary+=String.fromCharCode(...bytes.subarray(i,i+4096));
 const encoded=btoa(binary),rows=[['index','payload_base64']];
 for(let i=0;i<encoded.length;i+=6000)rows.push([String(rows.length-1),encoded.slice(i,i+6000)]);
 return rows;
}
async function fromChunks(table,name,max){
 const rows=await table(name),actual=rows.filter(r=>r.values.some(v=>v!==''&&v!==undefined));
 check(actual.length>=2&&actual.length<=Math.ceil(max*4/3/6000)+2&&actual[0].n===1&&actual[0].values[0]==='index'&&actual[0].values[1]==='payload_base64'&&actual[0].values.slice(2).every(v=>!v),'REFERENCE_RAW_HEADER');
 const encoded=actual.slice(1).map(({n,values},i)=>{check(n===i+2&&values[0]===String(i)&&typeof values[1]==='string'&&values[1].length<=6000&&values.slice(2).every(v=>!v),'REFERENCE_RAW_CHUNK');return values[1]}).join('');
 check(encoded.length<=Math.ceil(max/3)*4&&/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)&&encoded.length%4===0,'REFERENCE_RAW_ENCODING');
 const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));check(bytes.length<=max,'REFERENCE_RAW_CAPACITY');return dec.decode(bytes);
}
function manifest(sourceRevision,sourceSha,talkRevision,talkSha){
 return {schema:SCHEMA,source_revision:sourceRevision,source_sha256:sourceSha,talk_revision:talkRevision,talk_sha256:talkSha,scope:'reference-only'};
}
function visible(source,talk,SPECS,canonical){
 const s=canonical(source),topic=topicExcelRows(talk);
 check(topic.slots<=509,'REFERENCE_DATE_COLUMNS_CAPACITY');
 const tabs=SPECS.map(([name,key,cols])=>[name,[cols,...s[key].map(r=>cols.map(k=>text(r[k])))]]);
 return [...tabs,['공개 강연 제목',[['번호','공개 강연 제목','사용 여부',...Array.from({length:topic.slots},(_,i)=>'연설일 '+(i+1))],...topic.rows]],['외부 연사',[sKeys,...talk.speakers.map(x=>sKeys.map(k=>text(x[k])))]],['공개 강연 임명',[aKeys,...talk.assignments.map(x=>aKeys.map(k=>text(x[k])))]],['공개 강연 이력',[aKeys,...talk.history.map(x=>aKeys.map(k=>text(x[k])))]]];
}
async function verifiedPayloads(sourceRaw,talkRaw,sourceLimit){
 const source=await globalThis.AtRealSource103.decode(sourceRaw,sourceLimit);
 check(talkRaw?.schema===TS&&sha(talkRaw.sha256)&&typeof talkRaw.payload_json==='string'&&enc.encode(talkRaw.payload_json).length<=1048576&&await hash(talkRaw.payload_json)===talkRaw.sha256,'TALK_BACKUP_HASH');
 const talk=JSON.parse(talkRaw.payload_json);checkTalk(talk);
 // A local speaker may have left the current roster but its original assignment
 // snapshot must remain intact. Never infer or register a replacement.
 return {source,talk};
}
export async function createReferenceBackup({sourceState,talkState,talkRevision,readback,workbook=globalThis.AtSourceIntake105?.workbook,SPECS=globalThis.AtSourceIntake105?.SPECS,canonical=globalThis.AtSourceIntake105?.canonical}){
 check(sourceState?.raw?.sha256===sourceState?.sha256&&rev(sourceState.revision)&&rev(talkRevision)&&readback?.sourceRevision===sourceState.revision&&readback?.sourceSha===sourceState.sha256&&readback?.talkRevision===talkRevision,'REFERENCE_SNAPSHOT_DRIFT');
 checkTalk(talkState);const talkJson=JSON.stringify(talkState),talkRaw={schema:TS,sha256:await hash(talkJson),payload_json:talkJson};
 check(readback.talkSha===talkRaw.sha256,'REFERENCE_TALK_SNAPSHOT_DRIFT');
 const sourceRaw={schema:sourceState.raw.schema,sha256:sourceState.raw.sha256,payload_json:sourceState.raw.payload_json};
 const {source,talk}=await verifiedPayloads(sourceRaw,talkRaw);
 check(same(source,sourceState.data),'REFERENCE_SOURCE_VIEW_MISMATCH');
 const m=manifest(sourceState.revision,sourceRaw.sha256,talkRevision,talkRaw.sha256),bundleSha=await hash(JSON.stringify(m));
 const tabs=visible(source,talk,SPECS,canonical);
 const blob=workbook([['안내',[...Object.entries(m),['bundle_sha256',bundleSha],['주의','기초자료 및 공개 강연 원본 백업 · 참석 공식기록·인증·권한·전체 서버 감사 이력 제외 · 편집/운영 복원 금지']]],...tabs,['원본보존',toChunks(sourceRaw.payload_json)],['강연원본보존',toChunks(talkRaw.payload_json)]]);
 check(blob.size<=8*1024*1024,'REFERENCE_ARCHIVE_CAPACITY');return blob;
}
export async function readReferenceBackup({meta,partId,sheetNames,table,SPECS,canonical}){
 check(!partId&&meta.schema===SCHEMA&&meta.scope==='reference-only'&&sha(meta.source_sha256)&&sha(meta.talk_sha256)&&sha(meta.bundle_sha256),'REFERENCE_BACKUP_METADATA');
 const sourceRevision=num(meta.source_revision),talkRevision=num(meta.talk_revision);check(sourceRevision!==null&&talkRevision!==null,'REFERENCE_BACKUP_REVISION');
 const m=manifest(sourceRevision,meta.source_sha256,talkRevision,meta.talk_sha256);
 check(await hash(JSON.stringify(m))===meta.bundle_sha256,'REFERENCE_BUNDLE_HASH');
 const sourceRaw={schema:SRC,sha256:m.source_sha256,payload_json:await fromChunks(table,'원본보존',globalThis.AtRealSource103.referenceLimit)},talkRaw={schema:TS,sha256:m.talk_sha256,payload_json:await fromChunks(table,'강연원본보존',1048576)};
 const {source,talk}=await verifiedPayloads(sourceRaw,talkRaw);
 const h=(await table('차량')).find(r=>r.n===1)?.values??[],old=['person_id','plate_last4','manufacturer','model','source_date'];const viewSpecs=old.every((c,i)=>h[i]===c)&&h.slice(old.length).every(v=>!v)&&source.vehicles.every(v=>!v.color&&!v.vehicle_type)?SPECS.map(x=>x[1]==='vehicles'?[x[0],x[1],old]:x):SPECS;
 const tabs=visible(source,talk,viewSpecs,canonical),names=['안내',...tabs.map(x=>x[0]),'원본보존','강연원본보존'];
 check(sheetNames.length===names.length&&names.every(n=>sheetNames.includes(n)),'REFERENCE_BACKUP_SHEETS');
 for(const [name,expected] of tabs){
  const rows=(await table(name)).filter(r=>r.values.some(v=>v!==''&&v!==undefined));
  check(rows.length===expected.length,'REFERENCE_VISIBLE_COUNT: '+name);
  for(let i=0;i<expected.length;i++){
   const actual=rows[i],cols=expected[i];
   check(actual.n===i+1&&cols.every((c,j)=>(actual.values[j]??'')===text(c))&&actual.values.slice(cols.length).every(v=>!v),'REFERENCE_VISIBLE_MISMATCH: '+name+' '+(i+1));
  }
 }
 return {schema:SCHEMA,manifest:m,bundleSha:meta.bundle_sha256,sourceRaw,talkRaw,source,talk,verified:true};
}
// A preparation plan only. Restore into isolated empty target, never replace a
// nonempty live dataset or pretend an untrusted boolean establishes authority.
export async function planIsolatedReferenceRecovery(backup,{projectId,inventory,confirmed=false,sourceLimit}={}){
 check(backup?.schema===SCHEMA&&backup.verified===true&&confirmed===true&&/^demo-atasst-[A-Za-z0-9-]+$/.test(projectId??'')&&Array.isArray(inventory)&&inventory.length===0,'ISOLATED_EMPTY_RECOVERY_REQUIRED');
 const m=backup.manifest;check(m?.schema===SCHEMA&&m.scope==='reference-only'&&rev(m.source_revision)&&rev(m.talk_revision)&&await hash(JSON.stringify(m))===backup.bundleSha&&m.source_sha256===backup.sourceRaw?.sha256&&m.talk_sha256===backup.talkRaw?.sha256,'REFERENCE_RECOVERY_MANIFEST');
 const {source,talk}=await verifiedPayloads(backup.sourceRaw,backup.talkRaw,sourceLimit);
 check(same(source,backup.source)&&same(talk,backup.talk),'REFERENCE_RECOVERY_EDITED');
 return {schema:'atasst-isolated-reference-recovery-plan-v1',projectId,sourceRaw:clone(backup.sourceRaw),sourceRevision:m.source_revision,talkRevision:m.talk_revision,talk:clone(talk),counts:{people:source.people.length,seats:source.seats.length,appointments:source.appointments.length,topics:talk.topics.length,speakers:talk.speakers.length,talkAssignments:talk.assignments.length,talkHistory:talk.history.length},requiresVerifiedEmptyTarget:true,activationAllowed:false,officialAttendanceIncluded:false};
}
