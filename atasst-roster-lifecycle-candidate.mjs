// Isolated pure planning contract for new person/current group change.
// Does not grant authority, create account, or write any document.
// Protected transaction and server-side Rules must be implemented before enable.
import './real-source-103.js';
import {decodeTalk,preserveTalk,talkBatchCandidate} from './atasst-spark-weekend-commit-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const copy=x=>structuredClone(x);
const text=(x,n)=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=n;
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const exact=(o,keys)=>o&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function validGroup(g){return id(g?.group_id)&&text(g.group_name,60)&&g.active_state==='ACTIVE'}
function validateView(view,base,p,ctx){
 check(view?.schema==='atasst-membership-view-v1'&&view.actorUid===ctx.actorUid&&view.today===ctx.today&&view.sourceSha===ctx.sourceSha&&view.sourceRevision===ctx.sourceRevision&&view.membershipEpoch===ctx.membershipEpoch&&view.activityVersion===ctx.activityVersion&&rev(view.controlRevision)&&same(view.person,p),'ROSTER_VIEW_STALE');
 const rows=view.rows;
 check(Array.isArray(rows)&&rows.length>0&&rows.length<2000&&new Set(rows.map(r=>r.membership_id)).size===rows.length&&rows.every(r=>id(r.membership_id)&&r.person_id===p.person_id&&id(r.group_id)&&rev(r.revision)&&r.revision>0&&day(r.valid_from)&&(r.valid_to===null||day(r.valid_to)&&r.valid_to>r.valid_from)),'ROSTER_HISTORY_INVALID');
 const sorted=[...rows].sort((a,b)=>a.valid_from.localeCompare(b.valid_from));
 check(sorted.every((r,i)=>i===0||sorted[i-1].valid_to!==null&&sorted[i-1].valid_to<=r.valid_from),'ROSTER_HISTORY_OVERLAP');
 // Today-only move: one open interval, no future or same-day zero-length interval.
 const last=sorted.at(-1);check(last.valid_to===null&&last.valid_from<ctx.today&&last.group_id===p.group_id&&sorted.filter(r=>r.valid_from<=ctx.today&&(r.valid_to===null||ctx.today<r.valid_to)).length===1,'ROSTER_CURRENT_OPEN_INTERVAL_REQUIRED');
 return last;
}
export async function planRosterLifecycle({sourceState,talkState,activity,membershipEpoch,registrationReady,groups,view=null,request,today,actorUid,operationId,confirmed=false}={}){
 check(confirmed===true&&registrationReady===true&&id(actorUid)&&id(operationId)&&day(today)&&request?.effectiveDate===today&&text(request.reason,1000),'ROSTER_REVIEW_REQUIRED');
 check(sourceState?.raw?.sha256===sourceState.sha256&&sha(sourceState.sha256)&&rev(sourceState.revision)&&sourceState.revision>0&&talkState?.raw?.sha256===talkState.sha256&&sha(talkState.sha256)&&rev(talkState.revision)&&talkState.revision>0&&talkState.sourceSha===sourceState.sha256&&talkState.sourceRevision===sourceState.revision,'ROSTER_REFERENCE_BINDING');
 check(activity?.schema==='spark-source-activity-v1'&&rev(activity.version)&&activity.active_meeting_id===null&&activity.active_revision_id===null&&membershipEpoch?.schema==='spark-membership-epoch-v1'&&rev(membershipEpoch.version),'ROSTER_ACTIVITY_OR_EPOCH');
 const base=await globalThis.AtRealSource103.decode(sourceState.raw),talk=await decodeTalk(talkState.raw);
 check(same(base,sourceState.data)&&Array.isArray(groups)&&groups.length<=150&&new Set(groups.map(g=>g.group_id)).size===groups.length,'ROSTER_BASE_INVALID');
 check(id(request.personId)&&id(request.groupId)&&id(request.membershipId),'ROSTER_IDS');
 const target=groups.find(g=>g.group_id===request.groupId);check(validGroup(target),'ROSTER_ACTIVE_GROUP_REQUIRED');
 const ctx={actorUid,today,sourceSha:sourceState.sha256,sourceRevision:sourceState.revision,membershipEpoch:membershipEpoch.version,activityVersion:activity.version};
 const person=base.people.find(p=>p.person_id===request.personId);
 let next=copy(base),before=null,after,controlRevision=null,personCreation=null,personBefore=null,personAfter;
 const newMembership={membership_id:request.membershipId,person_id:request.personId,group_id:target.group_id,valid_from:today,valid_to:null,revision:1};
 if(request.kind==='REGISTER_PERSON'){
  check(!person&&view===null&&base.people.length<150&&exact(request,['kind','personId','groupId','membershipId','effectiveDate','reason','displayName','gender','attendeeType'])&&text(request.displayName,60)&&['남자','여자'].includes(request.gender)&&typeof request.attendeeType==='string'&&request.attendeeType.length<=60&&request.attendeeType.trim()===request.attendeeType,'ROSTER_NEW_PERSON_INVALID');
  personAfter={person_id:request.personId,display_name:request.displayName,gender:request.gender,group_id:target.group_id,group_name:target.group_name,source_group_history:{},source_attendee_type:request.attendeeType};
  next.people.push(personAfter);personCreation={person:{person_id:request.personId,display_name:request.displayName,is_active:true},participant:{display_name:request.displayName,is_active:true},control:{person_id:request.personId,membership_revision:0,last_correction_id:operationId}};
  after=[newMembership];
 }else{
  check(request.kind==='TRANSFER_CURRENT_GROUP'&&exact(request,['kind','personId','groupId','membershipId','effectiveDate','reason'])&&person&&person.group_id!==target.group_id,'ROSTER_TRANSFER_INVALID');
  before=validateView(view,base,person,ctx);check(!view.rows.some(r=>r.membership_id===request.membershipId),'ROSTER_MEMBERSHIP_ID_EXISTS');
  controlRevision=view.controlRevision;personBefore=copy(person);personAfter={...person,group_id:target.group_id,group_name:target.group_name};
  next.people=next.people.map(p=>p.person_id===person.person_id?personAfter:p);
  after=[{...before,valid_to:today,revision:before.revision+1},newMembership];
 }
 // No canonical rewrite of unrelated business fields, metadata or row order.
 check(same(Object.fromEntries(Object.entries(next).filter(([k])=>k!=='people')),Object.fromEntries(Object.entries(base).filter(([k])=>k!=='people'))),'ROSTER_UNRELATED_DATA_CHANGED');
 const payload_json=JSON.stringify(next);check(new TextEncoder().encode(payload_json).length<=262143,'ROSTER_SOURCE_CAPACITY');
 const raw={schema:sourceState.raw.schema,sha256:await hash(payload_json),payload_json};
 check(raw.sha256!==sourceState.sha256,'ROSTER_NO_CHANGE');await globalThis.AtRealSource103.decode(raw);
 preserveTalk(talk,talk,next,operationId);
 const retainedTalk=await talkBatchCandidate(talk);check(retainedTalk.sha256===talkState.sha256,'ROSTER_TALK_BYTES_CHANGED');
 return {schema:'atasst-roster-lifecycle-preview-v1',operationId,actorUid,kind:request.kind,effectiveDate:today,reason:request.reason,expected:{sourceSha:sourceState.sha256,sourceRevision:sourceState.revision,talkSha:talkState.sha256,talkRevision:talkState.revision,membershipEpoch:membershipEpoch.version,activityVersion:activity.version,controlRevision},next:{sourceRaw:raw,sourceRevision:sourceState.revision+1,talkSha:talkState.sha256,talkRevision:talkState.revision+1,membershipEpoch:membershipEpoch.version+1,controlRevision:controlRevision===null?0:controlRevision+1},personBefore,personAfter:copy(personAfter),personCreation,before:before?[copy(before)]:[],after:copy(after),targetGroup:copy(target),request:copy(request),writes:0,operationalWriteAllowed:false};
}
