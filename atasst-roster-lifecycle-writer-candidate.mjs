// Isolated atomic roster lifecycle writer; never enable on live Firebase.
// Both source versions and the typed membership/participant records advance
// in one transaction. No account or role writes.
import {planRosterLifecycle} from './atasst-roster-lifecycle-candidate.mjs';
import {talkBatchCandidate} from './atasst-spark-weekend-commit-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const idle=g=>g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===null&&g.active_revision_id===null;
const min=m=>({person_id:m.person_id,group_id:m.group_id,valid_from:m.valid_from,valid_to:m.valid_to});
const kst=t=>new Date(t.toMillis()+9*3600000).toISOString().slice(0,10);
export function createRosterLifecycleWriter({db,sdk,session,referenceReader,membershipReader,today,canWrite=()=>true,operationId=()=>crypto.randomUUID(),enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','ROSTER_WRITER_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),source=ref('sourceImportState','current'),talk=ref('publicTalkState','current'),gate=ref('sparkSourceActivity','current'),epoch=ref('sparkMembershipEpoch','current'),cursor=ref('phonePreparationState','bootstrap');
 const guard=g=>check(g?.uid&&g.same()&&canWrite(),'ROSTER_SESSION_OR_BUSY');
 const clean=s=>check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'ROSTER_SERVER_REQUIRED');
 const get=async(g,r)=>{guard(g);const s=await sdk.getDocFromServer(r);clean(s);guard(g);return s.exists()?s.data():null};
 async function groups(g){guard(g);const q=await sdk.getDocsFromServer(sdk.query(sdk.collection(db,'groups'),sdk.limit(151)));guard(g);clean(q);check(q.docs.length<=150,'ROSTER_GROUP_LIMIT');return q.docs.map(d=>{clean(d);const v=d.data();check(v.group_id===d.id,'ROSTER_GROUP_KEY');return v;});}
 async function input(g,request,op){
  guard(g);const [x,a,e,c,gs]=await Promise.all([referenceReader.load(),get(g,gate),get(g,epoch),get(g,cursor),groups(g)]);guard(g);
  const view=request.kind==='TRANSFER_CURRENT_GROUP'?await membershipReader.inspect(request.personId):null;
  const raw=await talkBatchCandidate(x.talk);
  check(raw.sha256===x.talkSha,'ROSTER_TALK_DIGEST');
  return {sourceState:x.sourceState,talkState:{raw,sha256:x.talkSha,revision:x.talkRevision,sourceSha:x.sourceState.sha256,sourceRevision:x.sourceState.revision},activity:a,membershipEpoch:e,registrationReady:c?.ready===true,groups:gs,view,request,today:today(),actorUid:g.uid,operationId:op,confirmed:true};
 }
 async function options(){const g=session();guard(g);const [x,gs,c]=await Promise.all([referenceReader.load(),groups(g),get(g,cursor)]);guard(g);check(c?.ready===true,'INITIAL_REGISTRATION_INCOMPLETE');return {people:x.source.people.map(p=>({person_id:p.person_id,display_name:p.display_name,group_name:p.group_name})),groups:gs.filter(g=>g.active_state==='ACTIVE').map(g=>({group_id:g.group_id,group_name:g.group_name}))};}
 async function preview(request){const g=session();return planRosterLifecycle(await input(g,request,operationId()));}
 async function revalidate(plan){const g=session();guard(g);check(plan?.actorUid===g.uid&&id(plan.operationId),'ROSTER_PLAN_STALE');const fresh=await planRosterLifecycle(await input(g,plan.request,plan.operationId));guard(g);check(same(fresh,plan),'ROSTER_PLAN_STALE');return fresh;}
 async function save(plan,{confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&plan?.schema==='atasst-roster-lifecycle-preview-v1'&&plan.actorUid===g.uid&&id(plan.operationId),'ROSTER_SAVE_CONFIRMATION');
  const fresh=await planRosterLifecycle(await input(g,plan.request,plan.operationId));guard(g);check(same(fresh,plan),'ROSTER_PLAN_STALE');
  const {expected:x,next:n}=plan,op=plan.operationId,p=plan.personAfter.person_id,add=plan.kind==='REGISTER_PERSON',m=plan.after.at(-1),old=plan.before[0],ctrl=ref('personMembershipControls',p),person=ref('people',p),participant=ref('attendanceParticipants',p),newM=ref('personGroupMemberships',m.membership_id),newP=ref('attendanceParticipants',p,'groupMemberships',m.membership_id),oldM=old?ref('personGroupMemberships',old.membership_id):null,oldP=old?ref('attendanceParticipants',p,'groupMemberships',old.membership_id):null,target=ref('groups',m.group_id),batch=ref('sourceImportBatches',n.sourceRaw.sha256),receipt=ref('rosterLifecycleAudits',op),event=ref('publicTalkCommitEvents',String(n.talkRevision));
  const ts=d=>sdk.Timestamp.fromMillis(Date.parse(d+'T00:00:00+09:00')),typed=v=>({...v,valid_from:ts(v.valid_from),valid_to:v.valid_to===null?null:ts(v.valid_to)});
  const before=old?typed(old):null,after=plan.after.map(typed),last=after.at(-1);
  const bindings={schema:'atasst-roster-lifecycle-audit-v1',operationId:op,actor:g.uid,kind:plan.kind,personId:p,displayName:plan.personAfter.display_name,reason:plan.reason,effectiveAt:ts(plan.effectiveDate),groupId:m.group_id,oldMembershipId:old?.membership_id??null,newMembershipId:m.membership_id,oldRevision:old?.revision??null,sourceSha:n.sourceRaw.sha256,sourceRevision:n.sourceRevision,previousSourceSha:x.sourceSha,previousSourceRevision:x.sourceRevision,talkSha:n.talkSha,talkRevision:n.talkRevision,previousTalkRevision:x.talkRevision,membershipEpoch:n.membershipEpoch,controlRevision:n.controlRevision,activityVersion:x.activityVersion};
  await sdk.runTransaction(db,async tx=>{
   guard(g);check(today()===plan.effectiveDate,'ROSTER_KST_DAY_CHANGED');
   const [sp,tp,ep,gp,cp,pc,pp,gm,bp,rp,ev,mm,mp,...previous]=await Promise.all([source,talk,epoch,gate,ctrl,person,participant,target,batch,receipt,event,newM,newP,...(old?[oldM,oldP]:[])].map(r=>tx.get(r)));
   const a=sp.data(),t=tp.data(),e=ep.data(),h=gp.data();
   check(a?.sha256===x.sourceSha&&a.revision===x.sourceRevision&&t?.sha256===x.talkSha&&t.revision===x.talkRevision&&t.source_sha256===a.sha256&&t.source_revision===a.revision&&e?.version===x.membershipEpoch&&idle(h)&&h.version===x.activityVersion&&gm.data()?.group_id===m.group_id&&gm.data().group_name===plan.targetGroup.group_name&&gm.data().active_state==='ACTIVE'&&[bp,rp,ev,mm,mp].every(v=>!v.exists()),'ROSTER_PLAN_STALE');
   if(add)check(!cp.exists()&&!pc.exists()&&!pp.exists(),'ROSTER_PERSON_EXISTS');
   else{
    check(cp.data()?.membership_revision===x.controlRevision&&pc.data()?.person_id===p&&pc.data()?.is_active===true&&pc.data().display_name===plan.personBefore.display_name&&pp.data()?.is_active===true&&pp.data().display_name===pc.data().display_name,'ROSTER_CONTROL_CHANGED');
    const o=previous[0].data(),q=previous[1].data();
    check(o?.membership_id===old.membership_id&&o.person_id===p&&o.group_id===old.group_id&&o.revision===old.revision&&kst(o.valid_from)===old.valid_from&&o.valid_to===null&&q?.person_id===p&&q.group_id===old.group_id&&kst(q.valid_from)===old.valid_from&&q.valid_to===null,'ROSTER_MEMBERSHIP_CHANGED');
   }
   guard(g);const stamp=sdk.serverTimestamp();
   tx.set(batch,{...n.sourceRaw,created_by:g.uid,created_at:stamp});
   tx.update(source,{sha256:n.sourceRaw.sha256,revision:n.sourceRevision,updated_by:g.uid,updated_at:stamp});
   tx.update(talk,{...t,source_sha256:n.sourceRaw.sha256,source_revision:n.sourceRevision,revision:n.talkRevision,updated_by:g.uid,updated_at:stamp});
   tx.set(event,{schema:'atasst-reference-rebind-v1',previous_source_sha256:x.sourceSha,previous_source_revision:x.sourceRevision,source_sha256:n.sourceRaw.sha256,source_revision:n.sourceRevision,previous_talk_sha256:x.talkSha,previous_talk_revision:x.talkRevision,talk_sha256:n.talkSha,talk_revision:n.talkRevision,activity_version:x.activityVersion,operation_id:op,actor:g.uid,at:stamp});
   if(add){tx.set(person,plan.personCreation.person);tx.set(participant,plan.personCreation.participant);tx.set(ctrl,{...plan.personCreation.control,updated_at:stamp,updated_by_uid:g.uid});}
   else{tx.update(oldM,{valid_to:after[0].valid_to,revision:after[0].revision,last_correction_id:op,updated_at:stamp,updated_by_uid:g.uid,change_reason:plan.reason});tx.update(oldP,min(after[0]));tx.update(ctrl,{membership_revision:n.controlRevision,last_correction_id:op,updated_at:stamp,updated_by_uid:g.uid});}
   tx.set(newM,{...last,last_correction_id:op,created_at:stamp,created_by_uid:g.uid,updated_at:stamp,updated_by_uid:g.uid,change_reason:plan.reason});
   tx.set(newP,min(last));tx.update(epoch,{version:n.membershipEpoch,last_correction_id:op});tx.set(receipt,{...bindings,at:stamp});
  });
  const [audit,actual,membership]=await Promise.all([get(g,receipt),referenceReader.load(),membershipReader.inspect(p)]);guard(g);
  check(audit?.operationId===op&&audit.actor===g.uid&&audit.sourceSha===n.sourceRaw.sha256&&audit.membershipEpoch===n.membershipEpoch&&actual.sourceState.sha256===n.sourceRaw.sha256&&actual.sourceState.revision===n.sourceRevision&&actual.talkSha===n.talkSha&&actual.talkRevision===n.talkRevision&&membership.membershipEpoch===n.membershipEpoch&&membership.controlRevision===n.controlRevision&&plan.after.every(row=>membership.rows.some(v=>same(v,row))),'ROSTER_COMMIT_UNCONFIRMED');
  return {confirmed:true,operationId:op,view:membership};
 }
 return Object.freeze({options,preview,revalidate,save});
}
