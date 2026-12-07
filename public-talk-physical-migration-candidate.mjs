// Physical layout candidate for the four approved logical public talk collections.
// This module does not authorize writes. Preserve the exact legacy batch separately.
import {validateTalkState,talkReports,TALK_DB} from './public-talk-db-candidate.mjs';
import {decodeTalk} from './atasst-spark-weekend-commit-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const canon=x=>JSON.stringify(stable(x));
const same=(a,b)=>canon(a)===canon(b);
const clone=x=>JSON.parse(JSON.stringify(x));
const enc=new TextEncoder();
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const keys=(x,a)=>x&&Object.keys(x).length===a.length&&a.every(k=>Object.hasOwn(x,k));
const rowKeys=['date','topic_number','title','speaker_kind','speaker_id','speaker_name','congregation','status','revision','operation_id'];
const speakerKeys=['speaker_id','name','congregation'],topicKeys=['number','title','active'];
const ordered=[['topics',TALK_DB.topics,x=>String(x.number),topicKeys],['speakers',TALK_DB.speakers,x=>x.speaker_id,speakerKeys],['assignments',TALK_DB.assignments,x=>x.date,rowKeys],['history',TALK_DB.history,x=>x.date+'/versions/'+x.revision,rowKeys]];
const documentLimit=65536,legacyLimit=262143;
function strict(state){
 validateTalkState(state);check(keys(state,['schema','topics','speakers','assignments','history']),'STRUCTURED_UNKNOWN_FIELDS');
 const topics=new Map(state.topics.map(t=>[t.number,t])),speakers=new Map(state.speakers.map(s=>[s.speaker_id,s]));
 for(const [key,,,fields] of ordered)check(state[key].every(x=>keys(x,fields)),'STRUCTURED_UNKNOWN_ROW_FIELDS');
 for(const x of [...state.assignments,...state.history]){
  // Catalog is immutable under the current contract. Future title revisions
  // need versioned catalog references, not retrospective title replacement.
  const t=topics.get(x.topic_number);check(t?.active&&t.title===x.title,'STRUCTURED_TOPIC_SNAPSHOT_MISMATCH');
  if(x.speaker_kind==='EXTERNAL'){const s=speakers.get(x.speaker_id);check(s?.name===x.speaker_name&&s.congregation===x.congregation,'STRUCTURED_SPEAKER_SNAPSHOT_MISMATCH');}
 }
}
export function layoutTalkState(state){
 strict(state);const docs=[];
 for(const [key,collection,pathFor] of ordered)state[key].forEach((row,index)=>{
  const data={schema:'atasst-public-talk-row-v1',sequence:index,row:clone(row)};
  check(enc.encode(canon(data)).length<=documentLimit,'STRUCTURED_DOCUMENT_LIMIT');
  docs.push({path:collection+'/'+pathFor(row),data});
 });
 check(new Set(docs.map(d=>d.path)).size===docs.length,'STRUCTURED_PATH_COLLISION');
 return docs.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
export function reconstructTalkState(docs){
 check(Array.isArray(docs)&&new Set(docs.map(d=>d.path)).size===docs.length,'STRUCTURED_DUPLICATE_DOCUMENT');
 const state={schema:'atasst-public-talk-v1',topics:[],speakers:[],assignments:[],history:[]};
 for(const [key,collection,pathFor,fields] of ordered){
  const rows=docs.filter(d=>d.path.split('/')[0]===collection);
  check(rows.every(d=>keys(d.data,['schema','sequence','row'])&&d.data.schema==='atasst-public-talk-row-v1'&&Number.isSafeInteger(d.data.sequence)&&d.data.sequence>=0&&keys(d.data.row,fields)&&d.path===collection+'/'+pathFor(d.data.row)),'STRUCTURED_DOCUMENT_INVALID');
  rows.sort((a,b)=>a.data.sequence-b.data.sequence);
  check(rows.every((d,i)=>d.data.sequence===i),'STRUCTURED_INVENTORY_GAP');
  state[key]=rows.map(d=>clone(d.data.row));
 }
 check(Object.values(state).filter(Array.isArray).reduce((n,a)=>n+a.length,0)===docs.length,'STRUCTURED_UNEXPECTED_COLLECTION');
 strict(state);return state;
}
export async function planTalkPhysicalMigration({raw,pointer,sourceRevision,sourceSha,inventory,confirmed=false}){
 check(confirmed===true&&Array.isArray(inventory)&&inventory.length===0,'STRUCTURED_EMPTY_TARGET_REQUIRED');
 check(pointer?.schema==='atasst-public-talk-pointer-v1'&&pointer.sha256===raw?.sha256&&pointer.catalog_sha256===raw.catalog_sha256&&Number.isSafeInteger(pointer.revision)&&pointer.revision>=0&&pointer.source_revision===sourceRevision&&pointer.source_sha256===sourceSha&&Number.isSafeInteger(sourceRevision)&&sourceRevision>=1&&/^[a-f0-9]{64}$/.test(sourceSha),'STRUCTURED_POINTER_MISMATCH');
 const state=await decodeTalk(raw),docs=layoutTalkState(state),rebuilt=reconstructTalkState(docs);
 check(same(rebuilt,state)&&same(talkReports(rebuilt),talkReports(state)),'STRUCTURED_RECONSTRUCTION_MISMATCH');
 return {schema:'atasst-talk-physical-migration-plan-v1',manifest:{source_sha256:sourceSha,source_revision:sourceRevision,legacy_talk_sha256:raw.sha256,legacy_talk_revision:pointer.revision,catalog_sha256:raw.catalog_sha256,logical_sha256:await hash(canon(state)),counts:Object.fromEntries(ordered.map(([k])=>[k,state[k].length]))},documents:docs,legacyRaw:clone(raw),requiresVerifiedEmptyTarget:true,activationAllowed:false};
}
export async function verifyTalkPhysicalMigration(plan,inventory){
 check(plan?.schema==='atasst-talk-physical-migration-plan-v1'&&Array.isArray(inventory)&&plan.legacyRaw?.sha256===plan.manifest?.legacy_talk_sha256,'STRUCTURED_PLAN_INVALID');
 const original=await decodeTalk(plan.legacyRaw),expected=layoutTalkState(original),actual=reconstructTalkState(inventory);
 check(same(expected,plan.documents)&&same(expected,[...inventory].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0))&&same(actual,original)&&await hash(canon(actual))===plan.manifest.logical_sha256,'STRUCTURED_MIGRATION_MISMATCH');
 return {verified:true,counts:clone(plan.manifest.counts),reports:talkReports(actual),activationAllowed:false};
}
export function estimateTalkLayoutCapacity(state){
 const docs=layoutTalkState(state),legacyBytes=enc.encode(JSON.stringify(state)).length;
 return {legacyBytes,legacyLimit,legacyFits:legacyBytes<=legacyLimit,documentCount:docs.length,maxStructuredDocumentBytes:Math.max(0,...docs.map(d=>enc.encode(canon(d.data)).length)),documentLimit};
}
