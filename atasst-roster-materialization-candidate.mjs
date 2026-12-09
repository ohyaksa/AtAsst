// A increment 2: deterministic materialization packet, no database grants.
// Each step commits to a closed destination, operation, before/after values;
// server timestamps remain symbolic until the bounded transaction executes.
import {sealMaintenanceIntent} from './atasst-maintenance-fence-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const end='0'.repeat(64);
const time=d=>{check(day(d),'MAINTENANCE_STEP_DATE');return Date.parse(d+'T00:00:00+09:00');};
const fields=r=>({person_id:r.person_id,group_id:r.group_id,valid_from:time(r.valid_from),valid_to:r.valid_to===null?null:time(r.valid_to)});
const min=r=>({...fields(r)});
const stamp='SERVER_COMMIT_TIMESTAMP';
const copy=x=>structuredClone(x);
function typed(r,p){
 check(r?.person_id===p&&id(r.membership_id)&&id(r.group_id)&&day(r.valid_from)&&(r.valid_to===null||day(r.valid_to)&&r.valid_to>r.valid_from)&&rev(r.revision)&&r.revision>=1,'MAINTENANCE_STEP_MEMBERSHIP');
 return {membership_id:r.membership_id,...fields(r),revision:r.revision};
}
export async function sealRosterMaterialization(plan){
 const intent=await sealMaintenanceIntent(plan),p=plan.personAfter?.person_id,op=intent.jobId,u=intent.actorUid,d=plan.effectiveDate,x=plan.expected,n=plan.next;
 check(id(p)&&day(d)&&typeof plan.reason==='string'&&plan.reason.trim()===plan.reason&&plan.reason.length>0&&plan.reason.length<=1000&&plan.request?.personId===p&&plan.request.kind===plan.kind&&plan.request.effectiveDate===d&&plan.request.reason===plan.reason&&plan.request.groupId===plan.personAfter.group_id&&id(plan.personAfter.group_id)&&typeof plan.personAfter.display_name==='string'&&plan.personAfter.display_name.length>0,'MAINTENANCE_STEP_PERSON');
 check(Array.isArray(plan.before)&&Array.isArray(plan.after)&&plan.after.length>=1&&plan.after.length<=2,'MAINTENANCE_STEP_ROWS');
 const last=typed(plan.after.at(-1),p);check(last.valid_from===time(d)&&last.valid_to===null&&last.revision===1&&last.group_id===plan.personAfter.group_id&&last.membership_id===plan.request.membershipId,'MAINTENANCE_STEP_NEW_INTERVAL');
 const steps=[],add=(path,action,before,after)=>steps.push({path,action,before,after});
 const person={person_id:p,display_name:plan.personAfter.display_name,is_active:true},participant={display_name:person.display_name,is_active:true};
 const ctl={person_id:p,membership_revision:n.controlRevision,last_correction_id:op,updated_at:stamp,updated_by_uid:u};
 if(plan.kind==='REGISTER_PERSON'){
  check(plan.before.length===0&&plan.after.length===1&&plan.personBefore===null&&x.controlRevision===null&&n.controlRevision===0&&same(plan.personCreation?.person,person)&&same(plan.personCreation?.participant,participant),'MAINTENANCE_STEP_NEW_PERSON');
  add('people/'+p,'CREATE',null,person);add('attendanceParticipants/'+p,'CREATE',null,participant);
 }else{
  check(plan.before.length===1&&plan.after.length===2&&plan.personCreation===null&&plan.personBefore?.person_id===p&&plan.personBefore.display_name===person.display_name&&rev(x.controlRevision)&&n.controlRevision===x.controlRevision+1,'MAINTENANCE_STEP_TRANSFER');
  const prior=typed(plan.before[0],p),closed=typed(plan.after[0],p);
  check(prior.valid_to===null&&prior.group_id!==last.group_id&&prior.group_id===plan.personBefore.group_id&&prior.membership_id!==last.membership_id&&same(closed,{...prior,valid_to:time(d),revision:prior.revision+1}),'MAINTENANCE_STEP_CLOSE_INTERVAL');
  add('personGroupMemberships/'+prior.membership_id,'UPDATE_FIELDS',prior,{valid_to:closed.valid_to,revision:closed.revision,last_correction_id:op,updated_at:stamp,updated_by_uid:u,change_reason:plan.reason});
  add('attendanceParticipants/'+p+'/groupMemberships/'+prior.membership_id,'UPDATE_FIELDS',min(plan.before[0]),min(plan.after[0]));
 }
 add('personGroupMemberships/'+last.membership_id,'CREATE',null,{...last,last_correction_id:op,created_at:stamp,created_by_uid:u,updated_at:stamp,updated_by_uid:u,change_reason:plan.reason});
 add('attendanceParticipants/'+p+'/groupMemberships/'+last.membership_id,'CREATE',null,min(plan.after.at(-1)));
 add('personMembershipControls/'+p,plan.kind==='REGISTER_PERSON'?'CREATE':'UPDATE_FIELDS',plan.kind==='REGISTER_PERSON'?null:{person_id:p,membership_revision:x.controlRevision},ctl);
 check(steps.length===5&&new Set(steps.map(z=>z.path)).size===steps.length,'MAINTENANCE_STEP_PATHS');
 let nextHash=end;const sealed=[];
 for(let i=steps.length-1;i>=0;i--){const v={schema:'atasst-maintenance-step-v1',jobId:op,planSha:intent.planSha,index:i,...steps[i],nextHash};const digest=await hash(JSON.stringify(v));sealed.unshift({...v,digest});nextHash=digest;}
 const publication={sourceRaw:copy(n.sourceRaw),sourceRevision:n.sourceRevision,previousSourceSha:x.sourceSha,previousSourceRevision:x.sourceRevision,talkSha:n.talkSha,talkRevision:n.talkRevision,previousTalkRevision:x.talkRevision,membershipEpoch:n.membershipEpoch,previousMembershipEpoch:x.membershipEpoch,activityVersion:x.activityVersion};
 return {schema:'atasst-roster-materialization-v1',jobId:op,actorUid:u,planSha:intent.planSha,rootHash:nextHash,count:sealed.length,steps:sealed,publication,publicationSha:await hash(JSON.stringify(publication)),writes:0,operationalWriteAllowed:false};
}
export async function verifyRosterCheckpoint(plan,checkpoint){
 const packet=await sealRosterMaterialization(plan);
 check(checkpoint?.jobId===packet.jobId&&checkpoint.planSha===packet.planSha&&checkpoint.rootHash===packet.rootHash&&checkpoint.publicationSha===packet.publicationSha&&rev(checkpoint.next)&&checkpoint.next<=packet.count&&checkpoint.nextHash===(packet.steps[checkpoint.next]?.digest??end),'MAINTENANCE_CHECKPOINT_INVALID');
 check(['REVIEWED','APPLYING','VERIFYING'].includes(checkpoint.phase)&&(checkpoint.phase!=='REVIEWED'||checkpoint.next===0)&&(checkpoint.phase!=='VERIFYING'||checkpoint.next===packet.count),'MAINTENANCE_CHECKPOINT_PHASE');
 return {packet,next:checkpoint.next,remaining:packet.count-checkpoint.next,step:packet.steps[checkpoint.next]??null,mayCancel:checkpoint.phase==='REVIEWED'&&checkpoint.next===0,mayPublish:checkpoint.phase==='APPLYING'&&checkpoint.next===packet.count,mayUnlock:false};
}
