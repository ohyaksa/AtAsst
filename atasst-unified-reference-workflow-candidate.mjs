// Disabled workflow adapter over verified snapshot reader and atomic writer.
// UI previews are not commits. Never fall back to a source-only write on failure.
import {planUnifiedWeekend} from './atasst-final-excel-candidate.mjs';
import {planTalkInput} from './atasst-official-input-candidate.mjs';
import {talkBatchCandidate} from './atasst-spark-weekend-commit-candidate.mjs';
import {createReferenceBackup} from './atasst-reference-backup-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const clone=x=>JSON.parse(JSON.stringify(x));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const idle=g=>g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===null&&g.active_revision_id===null&&Number.isSafeInteger(g.version)&&g.version>=0;
export function createUnifiedReferenceWorkflow({reader,writer,readActivity,session,canWrite,operationId=()=>crypto.randomUUID(),enabled=false,officialTalkEnabled=false}={}){
 let generation=0,staged=null,busy=false;
 const guard=g=>check(enabled===true&&g?.same()&&g.uid,'REFERENCE_WORKFLOW_NOT_AUTHORIZED');
 function clear(){generation++;staged=null;}
 async function snapshot(g){
  guard(g);const before=await readActivity(),x=await reader.load(),after=await readActivity();guard(g);
  check(idle(before)&&idle(after)&&before.version===after.version,'SOURCE_ACTIVITY_BUSY');
  check(sha(x.sourceState?.sha256)&&sha(x.talkSha)&&Number.isSafeInteger(x.talkRevision)&&x.talkRevision>=0&&(await talkBatchCandidate(x.talk)).sha256===x.talkSha,'REFERENCE_SNAPSHOT_INVALID');
  return {...x,activity:after};
 }
 function start(){const g=session();guard(g);check(!busy&&canWrite(),'REFERENCE_WRITE_BUSY');busy=true;return g;}
 function current(g,n){guard(g);check(n===generation&&canWrite(),'REFERENCE_WORKFLOW_STALE');}
 async function previewWeekend(candidate,{decide,resolveName,selectSpeaker}={}){
  const g=start();clear();const n=generation;
  try{
   const x=await snapshot(g);current(g,n);
   const plan=await planUnifiedWeekend({sourceState:x.sourceState,talkState:x.talk,talkRevision:x.talkRevision,activity:x.activity,candidate,operationId:operationId(),decide:async info=>{current(g,n);const v=await decide?.(clone(info));current(g,n);return v===true;},resolveName:info=>{current(g,n);return resolveName?.(clone(info));},selectSpeaker:async info=>{current(g,n);const v=await selectSpeaker?.(clone(info));current(g,n);return v;}});
   current(g,n);const token=operationId();
   staged={token,plan,g,n};
   const dates=plan.decisions.map(d=>{const a=plan.talkState.assignments.find(a=>a.date===d.date);return {...d,...(a?{topic_number:a.topic_number,title:a.title,speaker_name:a.speaker_name,congregation:a.congregation}: {})}});
   return {token,dates,warnings:clone(plan.warnings??[]),sourceChanged:plan.sourceChanged,talkChanged:plan.talkChanged};
  }finally{busy=false}
 }
 async function previewOfficialTalk(candidate,{decide}={}){
  check(officialTalkEnabled===true,'OFFICIAL_TALK_WRITE_DISABLED');
  const g=start();clear();const n=generation;
  try{
   const x=await snapshot(g);current(g,n);
   const reviewed=[],op=operationId(),input=clone(candidate);
   const planned=await planTalkInput(input,{source:x.sourceState.data,current:x.talk,confirmed:true,operationId:op,decide:async info=>{current(g,n);const yes=await decide?.(clone(info))===true;current(g,n);if(yes)reviewed.push(info.kind==='NEW_SPEAKER'?'speaker:'+info.row.speaker_id:'date:'+info.row.date);return yes;}});
   current(g,n);
   const plan={schema:'atasst-official-talk-plan-v1',operationId:op,requiresAtomicCommit:true,expected:{source_sha256:x.sourceState.sha256,source_revision:x.sourceState.revision,talk_sha256:x.talkSha,talk_revision:x.talkRevision,activity_version:x.activity.version},raw:clone(x.sourceState.raw),talkState:planned.state,candidate:input,reviewed};
   check(plan.raw?.sha256===x.sourceState.sha256,'OFFICIAL_TALK_SOURCE_RAW_REQUIRED');
   const token=operationId(),talkChanged=!same(x.talk,planned.state);
   staged=talkChanged?{token,plan,g,n}:null;
   return {kind:'officialTalk',token:talkChanged?token:null,dates:planned.decisions.map(d=>{const a=planned.state.assignments.find(a=>a.date===d.date);return {...d,...(a?{topic_number:a.topic_number,title:a.title,speaker_name:a.speaker_name,congregation:a.congregation,status:a.status}:{})}}),warnings:[],newSpeakers:planned.state.speakers.length-x.talk.speakers.length,sourceChanged:false,talkChanged};
  }finally{busy=false}
 }
 async function commitWeekend(token,{confirmed=false}={}){
  const g=start();const item=staged;
  try{
   check(confirmed===true&&item?.token===token&&item.g.uid===g.uid&&item.g.same(),'REFERENCE_PREVIEW_REQUIRED');current(g,item.n);
   // Clear before submit: ambiguous commits must be inspected, not blindly replayed.
   staged=null;const result=await writer.commit(item.plan,{confirmed:true});current(g,item.n);
   const actual=await snapshot(g);current(g,item.n);
   check(actual.sourceState.sha256===result.sourceSha&&actual.sourceState.revision===result.sourceRevision&&actual.talkSha===result.talkSha&&actual.talkRevision===result.talkRevision,'REFERENCE_COMMIT_UNKNOWN');
   return result;
  }finally{busy=false}
 }
 async function saveReference(raw,base,{restore=false,reason}={}){
  const g=start();clear();const n=generation;
  try{
   const x=await snapshot(g);current(g,n);check(x.sourceState.revision===base.revision&&x.sourceState.sha256===base.sha256,'STALE_REFERENCE_BASE');
   const plan={schema:'atasst-reference-rebind-plan-v1',operationId:operationId(),requiresAtomicCommit:true,restore,...(restore?{reason}:{}),expected:{source_sha256:x.sourceState.sha256,source_revision:x.sourceState.revision,talk_sha256:x.talkSha,talk_revision:x.talkRevision,activity_version:x.activity.version},raw,talkState:x.talk};
   const result=await writer.commit(plan,{confirmed:true});current(g,n);const actual=await snapshot(g);current(g,n);
   check(actual.sourceState.sha256===raw.sha256&&actual.sourceState.revision===result.sourceRevision&&actual.talkSha===x.talkSha&&actual.talkRevision===result.talkRevision,'REFERENCE_COMMIT_UNKNOWN');
   return {revision:result.sourceRevision,sha256:result.sourceSha};
  }finally{busy=false}
 }
 async function backup(){
  const g=session();guard(g);check(!busy,'REFERENCE_WORKFLOW_BUSY');busy=true;
  const n=generation;
  try{const x=await snapshot(g),again=await snapshot(g);guard(g);check(n===generation&&same([x.sourceState.sha256,x.sourceState.revision,x.talkSha,x.talkRevision,x.activity.version],[again.sourceState.sha256,again.sourceState.revision,again.talkSha,again.talkRevision,again.activity.version]),'REFERENCE_BACKUP_DRIFT');
   const blob=await createReferenceBackup({sourceState:x.sourceState,talkState:x.talk,talkRevision:x.talkRevision,readback:{sourceRevision:again.sourceState.revision,sourceSha:again.sourceState.sha256,talkRevision:again.talkRevision,talkSha:again.talkSha}});guard(g);check(n===generation,'REFERENCE_WORKFLOW_STALE');return {blob,revision:x.sourceState.revision,talkRevision:x.talkRevision};
  }finally{busy=false}
 }
 return Object.freeze({previewWeekend,previewOfficialTalk,commitWeekend,saveReference,backup,clear});
}
