// Spark-only experiment. A content-addressed staging snapshot for the four
// logical public-talk collections, not an approved operational physical schema.
// MASTER remains trusted for semantic correctness; Rules cannot parse JSON.
// Never enable against a live database.
import './real-source-103.js';
import {validateTalkState} from './public-talk-db-candidate.mjs';
import {isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
const check=(x,c)=>{if(!x)throw Object.assign(Error(c),{code:c})};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const enc=new TextEncoder();
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const norm=x=>String(x??'').normalize('NFC').trim().replace(/\s+/g,' ');
const weekend=x=>['주말','주말 집회','공개 강연','공개 강연 및 파수대 연구','WEEKEND','특별 강연','순회 방문 공개 강연'].includes(x);
const shaState=state=>hash(JSON.stringify(state));
const keys=(x,allowed)=>Object.keys(x).length===allowed.length&&allowed.every(k=>Object.hasOwn(x,k));
const rowKeys=['date','topic_number','title','speaker_kind','speaker_id','speaker_name','congregation','status','revision','operation_id'];
function strictTalk(x){
 validateTalkState(x);
 check(keys(x,['schema','topics','speakers','assignments','history'])&&x.topics.every(t=>keys(t,['number','title','active']))&&x.speakers.every(t=>keys(t,['speaker_id','name','congregation']))&&[...x.assignments,...x.history].every(t=>keys(t,rowKeys)),'UNKNOWN_TALK_FIELDS');
}
export async function talkBatchCandidate(state){
 strictTalk(state);const payload_json=JSON.stringify(state);
 check(enc.encode(payload_json).length<=262143,'TALK_BATCH_CAPACITY');
 return {schema:'atasst-public-talk-v1',sha256:await hash(payload_json),catalog_sha256:await shaState(state.topics),payload_json};
}
export async function decodeTalk(raw){
 check(raw?.schema==='atasst-public-talk-v1'&&sha(raw.sha256)&&sha(raw.catalog_sha256)&&typeof raw.payload_json==='string'&&enc.encode(raw.payload_json).length<=262143&&await hash(raw.payload_json)===raw.sha256,'TALK_BATCH_INVALID');
 const state=JSON.parse(raw.payload_json);strictTalk(state);
 check(await shaState(state.topics)===raw.catalog_sha256,'CATALOG_DIGEST_MISMATCH');return state;
}
function legacyScope(x){
 const labels=String(x.assignment_text??'').split(/\r?\n/);
 return weekend(x.meeting_type)&&!labels.some(l=>globalThis.AtRealSource103.appointmentRole(l)||globalThis.AtRealSource103.soundRole(l));
}
export function preserveSource(old,next){
 const ignored=new Set(['appointments','meeting_dates']);
 const a=Object.fromEntries(Object.entries(old).filter(([k])=>!ignored.has(k))),b=Object.fromEntries(Object.entries(next).filter(([k])=>!ignored.has(k)));
 check(same(a,b),'UNRELATED_SOURCE_FIELDS_CHANGED');
 check(old.meeting_dates.every(d=>next.meeting_dates.some(n=>same(n,d)))&&next.meeting_dates.every(n=>old.meeting_dates.some(d=>same(d,n))||weekend(n.meeting_type)),'UNRELATED_MEETING_DATE_CHANGED');
 check(same(old.appointments.filter(x=>!legacyScope(x)),next.appointments.filter(x=>!legacyScope(x))),'UNRELATED_APPOINTMENTS_CHANGED');
 check(same(old.appointments.filter(x=>isLegacyPublicTalkAssignment(x.assignment_text)),next.appointments.filter(x=>isLegacyPublicTalkAssignment(x.assignment_text))),'LEGACY_PUBLIC_TALK_MIGRATION_REQUIRED');
 const dates=new Set(next.meeting_dates.map(x=>x.date));
 check(dates.size===next.meeting_dates.length&&next.appointments.every(x=>next.meeting_dates.some(d=>d.date===x.date&&d.meeting_type===x.meeting_type)),'SOURCE_SCHEDULE_INVALID');
}
export function preserveTalk(old,next,source,op){
 check(same(old.topics,next.topics)&&old.speakers.every(s=>next.speakers.some(t=>same(t,s)))&&same(old.history,next.history.slice(0,old.history.length)),'TALK_HISTORY_REMOVED_OR_EDITED');
 const newRows=next.history.slice(old.history.length);
 check(new Set(newRows.map(x=>x.date)).size===newRows.length,'MULTIPLE_DATE_REVISIONS');
 for(const a of newRows){
  const topic=next.topics.find(t=>t.number===a.topic_number);
  check(topic?.active&&topic.title===a.title&&a.operation_id.startsWith(op+'-')&&source.meeting_dates.some(d=>d.date===a.date&&weekend(d.meeting_type)),'INVALID_NEW_TALK_ROW');
  if(a.speaker_kind==='LOCAL')check(source.people.some(p=>p.person_id===a.speaker_id&&norm(p.display_name)===norm(a.speaker_name)),'LOCAL_SPEAKER_MISMATCH');
  else check(next.speakers.some(s=>s.speaker_id===a.speaker_id&&norm(s.name)===norm(a.speaker_name)&&norm(s.congregation)===norm(a.congregation)),'EXTERNAL_SPEAKER_MISMATCH');
 }
 check(next.assignments.every(a=>source.meeting_dates.some(d=>d.date===a.date&&weekend(d.meeting_type))),'TALK_DATE_MISSING');
}
// Existing talk history stays pinned. A source-only import cannot delete IDs,
// remove a linked meeting date or edit ambiguous legacy public-talk records.
export function preserveReferenceSource(old,next){
 for(const [list,key] of [['people','person_id'],['seats','seat_id']]){
  const ids=new Set(next[list].map(x=>x[key]));check(old[list].every(x=>ids.has(x[key])),'REFERENCE_IDENTIFIERS_REMOVED');
 }
 const legacy=x=>x.appointments.filter(a=>isLegacyPublicTalkAssignment(a.assignment_text));
 check(same(legacy(old),legacy(next)),'LEGACY_PUBLIC_TALK_MIGRATION_REQUIRED');
 const known=new Set(['schema','source_note','people','vehicles','meeting_dates','appointments','seats','source_files']);
 for(const [k,v] of Object.entries(old))if(!known.has(k))check(same(next[k],v),'REFERENCE_UNKNOWN_FIELD_REMOVED');
}
export function createSparkWeekendCommitCandidate({db,sdk,getUid,sessionValid,enabled=false,officialTalkEnabled=false,initialRegistrationRequired=false,referencePolicy=null}={}){
 const {doc,getDocFromServer,runTransaction,serverTimestamp}=sdk??{};
 const guard=u=>check(enabled===true&&id(u)&&getUid()===u&&sessionValid(u),'WEEKEND_COMMIT_NOT_AUTHORIZED');
 const read=s=>{check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'UNVERIFIED_READ');return s.exists()?s.data():null};
 async function commit(plan,{confirmed=false}={}){
  const uid=getUid?.();guard(uid);const ex=plan?.expected,op=plan?.operationId,reference=plan?.schema==='atasst-reference-rebind-plan-v1',restore=reference&&plan.restore===true,official=plan?.schema==='atasst-official-talk-plan-v1'&&officialTalkEnabled===true;
  check(confirmed===true&&(plan?.schema==='atasst-unified-weekend-plan-v1'||reference||official)&&plan.requiresAtomicCommit===true&&id(op)&&sha(ex?.source_sha256)&&sha(ex?.talk_sha256)&&rev(ex.source_revision)&&ex.source_revision>0&&rev(ex.talk_revision)&&rev(ex.activity_version),'INVALID_WEEKEND_PLAN');
  const nextSource=await globalThis.AtRealSource103.decode(plan.raw),nextTalk=plan.talkState,talkRaw=await talkBatchCandidate(nextTalk);guard(uid);
  const sourceChanged=plan.raw.sha256!==ex.source_sha256,talkChanged=talkRaw.sha256!==ex.talk_sha256;
  check(!reference||!talkChanged,'REFERENCE_TALK_MUTATION_FORBIDDEN');
  check(!official||!sourceChanged,'OFFICIAL_TALK_SOURCE_CHANGED');
  check(!restore||typeof plan.reason==='string'&&plan.reason.trim()===plan.reason&&plan.reason.length>0&&plan.reason.length<=300,'RESTORE_REASON_REQUIRED');
  const sr=ex.source_revision+(sourceChanged?1:0),tr=ex.talk_revision+1;
  const p=doc(db,'sourceImportState','current'),t=doc(db,'publicTalkState','current'),g=doc(db,'sparkSourceActivity','current'),c=doc(db,'publicTalkCatalogAnchor','current'),e=doc(db,'publicTalkCommitEvents',String(tr));
  const os=doc(db,'sourceImportBatches',ex.source_sha256),ns=doc(db,'sourceImportBatches',plan.raw.sha256),ot=doc(db,'publicTalkVersionBatches',ex.talk_sha256),nt=doc(db,'publicTalkVersionBatches',talkRaw.sha256);
  const restoreEvent=doc(db,'sourceRestoreEvents',String(sr));
  const initialization=doc(db,'phonePreparationState','bootstrap');
  const restoreAudit={schema:'spark-source-restore-v1',previous_sha256:ex.source_sha256,sha256:plan.raw.sha256,revision:sr,actor:uid,operation_id:op,reason:plan.reason};
  const exactRestore=x=>x&&Object.entries(restoreAudit).every(([k,v])=>x[k]===v);
  const audit={schema:reference?'atasst-reference-rebind-v1':'atasst-weekend-commit-v1',previous_source_sha256:ex.source_sha256,previous_source_revision:ex.source_revision,source_sha256:plan.raw.sha256,source_revision:sr,previous_talk_sha256:ex.talk_sha256,previous_talk_revision:ex.talk_revision,talk_sha256:talkRaw.sha256,talk_revision:tr,activity_version:ex.activity_version,operation_id:op,actor:uid};
  const matchesAudit=x=>x&&Object.entries(audit).every(([k,v])=>x[k]===v);
  const matchPointers=(a,b)=>a?.sha256===plan.raw.sha256&&a.revision===sr&&b?.sha256===talkRaw.sha256&&b.revision===tr;
  const res=await runTransaction(db,async tx=>{
   guard(uid);const [ps,ts,gs,cs,es,oss,ots,...others]=await Promise.all([p,t,g,c,e,os,ot,...(sourceChanged?[ns]:[]),...(talkChanged?[nt]:[])].map(x=>tx.get(x)));
   const a=ps.data(),b=ts.data(),gate=gs.data(),anchor=cs.data();
   const restored=restore&&sourceChanged?await tx.get(restoreEvent):null;
   if(initialRegistrationRequired){const ready=await tx.get(initialization);check(ready.exists()&&ready.data()?.ready===true,'INITIAL_REGISTRATION_INCOMPLETE');}
   if(es.exists()){check(matchesAudit(es.data())&&matchPointers(a,b)&&(!restored||exactRestore(restored.data())),'WEEKEND_REPLAY_CONFLICT');return {sourceRevision:sr,talkRevision:tr,replayed:true};}
   check(a?.sha256===ex.source_sha256&&a.revision===ex.source_revision&&b?.schema==='atasst-public-talk-pointer-v1'&&b.sha256===ex.talk_sha256&&b.revision===ex.talk_revision&&b.source_sha256===ex.source_sha256&&b.source_revision===ex.source_revision,'STALE_WEEKEND_BASE');
   check(gate?.schema==='spark-source-activity-v1'&&gate.version===ex.activity_version&&gate.active_meeting_id===null&&gate.active_revision_id===null,'SOURCE_ACTIVITY_BUSY');
   check(anchor?.schema==='atasst-public-talk-catalog-anchor-v1'&&anchor.sha256===talkRaw.catalog_sha256&&b.catalog_sha256===anchor.sha256,'CATALOG_ANCHOR_REQUIRED');
   const oldSource=await globalThis.AtRealSource103.decode(oss.data()),oldTalk=await decodeTalk(ots.data());
   check(oss.data().sha256===ex.source_sha256&&ots.data().sha256===ex.talk_sha256&&ots.data().catalog_sha256===anchor.sha256,'BASE_DIGEST_MISMATCH');
   if(reference){preserveReferenceSource(oldSource,nextSource);check(same(oldTalk,nextTalk),'REFERENCE_TALK_MUTATION_FORBIDDEN');}
   else preserveSource(oldSource,nextSource);
   // Every source mutation, including the older combined weekend route,
   // must honor the MASTER reference policy. Talk-only updates remain separate.
   if(sourceChanged&&referencePolicy)await referencePolicy(oldSource,nextSource);
   if(official){
    check(plan.raw.payload_json===oss.data().payload_json&&Array.isArray(plan.reviewed)&&new Set(plan.reviewed).size===plan.reviewed.length,'OFFICIAL_TALK_REVIEW_REQUIRED');
    const {planTalkInput}=await import('./atasst-official-input-candidate.mjs'),applied=[];
    const replay=await planTalkInput(plan.candidate,{source:oldSource,current:oldTalk,confirmed:true,operationId:op,decide:info=>{const key=info.kind==='NEW_SPEAKER'?'speaker:'+info.row.speaker_id:'date:'+info.row.date;if(!plan.reviewed.includes(key))return false;applied.push(key);return true;}});
    check(same(applied,plan.reviewed)&&same(replay.state,nextTalk),'OFFICIAL_TALK_REVIEW_CHANGED');
   }
   preserveTalk(oldTalk,nextTalk,nextSource,op);guard(uid);
   if(!sourceChanged&&!talkChanged)return {sourceRevision:ex.source_revision,talkRevision:ex.talk_revision,unchanged:true};
   if(restore&&sourceChanged){
    const historical=others[0];check(historical?.exists()&&historical.data().sha256===plan.raw.sha256&&historical.data().payload_json===plan.raw.payload_json&&historical.data().schema===plan.raw.schema&&!restored.exists(),'HISTORICAL_BACKUP_NOT_FOUND');
    tx.set(restoreEvent,{...restoreAudit,at:serverTimestamp()});
   }else check(others.every(s=>!s.exists()),'HISTORICAL_DIGEST_REQUIRES_SEPARATE_RESTORE');
   if(sourceChanged){if(!restore)tx.set(ns,{schema:plan.raw.schema,sha256:plan.raw.sha256,payload_json:plan.raw.payload_json,created_by:uid,created_at:serverTimestamp()});tx.update(p,{sha256:plan.raw.sha256,revision:sr,updated_by:uid,updated_at:serverTimestamp()});}
   if(talkChanged)tx.set(nt,{...talkRaw,created_by:uid,created_at:serverTimestamp()});
   tx.update(t,{schema:'atasst-public-talk-pointer-v1',sha256:talkRaw.sha256,revision:tr,catalog_sha256:talkRaw.catalog_sha256,source_sha256:plan.raw.sha256,source_revision:sr,updated_by:uid,updated_at:serverTimestamp()});
   tx.set(e,{...audit,at:serverTimestamp()});return {sourceRevision:sr,talkRevision:tr,replayed:false};
  });
  try{
   const [a,b,event,sraw,traw]=await Promise.all([p,t,e,ns,nt].map(async x=>read(await getDocFromServer(x))));guard(uid);
   check(a?.sha256===plan.raw.sha256&&a.revision===res.sourceRevision&&b?.sha256===talkRaw.sha256&&b.revision===res.talkRevision&&b.source_sha256===a.sha256&&b.source_revision===a.revision&&(res.unchanged||matchesAudit(event))&&sraw?.payload_json===plan.raw.payload_json&&traw?.payload_json===talkRaw.payload_json,'WEEKEND_COMMIT_UNKNOWN');
   if(restore&&sourceChanged){const receipt=read(await getDocFromServer(restoreEvent));guard(uid);check(exactRestore(receipt),'RESTORE_RECEIPT_UNKNOWN');}
  }catch{throw Object.assign(Error('WEEKEND_COMMIT_UNKNOWN'),{code:'WEEKEND_COMMIT_UNKNOWN'});}
  return {...res,sourceSha:plan.raw.sha256,talkSha:talkRaw.sha256};
 }
 return Object.freeze({commit});
}
