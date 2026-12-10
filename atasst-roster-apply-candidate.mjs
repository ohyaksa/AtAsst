// A increment 3: bounded materialization behind a verified maintenance fence.
// No final publication/unlock yet. Never enable outside the demo project.
import {sealRosterMaterialization} from './atasst-roster-materialization-candidate.mjs';
import {sealMaintenanceIntent} from './atasst-maintenance-fence-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const timestampFields=new Set(['valid_from','valid_to','created_at','updated_at']);
const stable=x=>x&&typeof x.toMillis==='function'?x.toMillis():Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const equal=(a,b)=>same(stable(a),stable(b));
const stamp='SERVER_COMMIT_TIMESTAMP';
export async function rosterApplyContract(plan){
 const packet=await sealRosterMaterialization(plan),x=plan.expected,prior=plan.before[0]??null,m=plan.after.at(-1);
 return {schema:'atasst-roster-apply-v1',jobId:packet.jobId,actorUid:packet.actorUid,kind:plan.kind,planSha:packet.planSha,rootHash:packet.rootHash,publicationSha:packet.publicationSha,personId:plan.personAfter.person_id,displayName:plan.personAfter.display_name,groupId:m.group_id,groupName:plan.personAfter.group_name,newMembershipId:m.membership_id,oldMembershipId:prior?.membership_id??null,oldGroupId:prior?.group_id??null,oldStart:prior?Date.parse(prior.valid_from+'T00:00:00+09:00'):null,oldRevision:prior?.revision??null,controlBefore:x.controlRevision,controlAfter:plan.next.controlRevision,effectiveAt:Date.parse(plan.effectiveDate+'T00:00:00+09:00'),reason:plan.reason,nextSourceSha:plan.next.sourceRaw.sha256,count:5};
}
export function createRosterApplyCandidate({db,sdk,session,canWrite=()=>true,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','ROSTER_APPLY_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),fence=ref('maintenanceFence','current'),job=j=>ref('maintenanceJobs',j),progress=j=>ref('maintenanceRosterState',j);
 const guard=g=>check(g?.uid&&g.same()&&canWrite(),'ROSTER_APPLY_SESSION');
 const val=s=>s.exists()?s.data():null;
 const get=async(g,r)=>{guard(g);const s=await sdk.getDocFromServer(r);guard(g);check(!s.metadata.fromCache&&!s.metadata.hasPendingWrites,'ROSTER_APPLY_SERVER_REQUIRED');return val(s);};
 const typedContract=c=>({...c,effectiveAt:sdk.Timestamp.fromMillis(c.effectiveAt),oldStart:c.oldStart===null?null:sdk.Timestamp.fromMillis(c.oldStart)});
 const typedRow=(row,write=false)=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,timestampFields.has(k)&&v!==null?v===stamp?(write?sdk.serverTimestamp():v):sdk.Timestamp.fromMillis(v):v]));
 async function load(){
  const g=session(),f=await get(g,fence);check(f?.actorUid===g.uid&&['REVIEWED','APPLYING'].includes(f.phase),'ROSTER_APPLY_NOT_OWNED');
  const a=await get(g,job(f.jobId));check(a?.actorUid===g.uid&&typeof a.payloadJson==='string'&&await hash(a.payloadJson)===a.planSha,'ROSTER_APPLY_INTENT');
  const plan=JSON.parse(a.payloadJson),intent=await sealMaintenanceIntent(plan);check(Object.entries(intent).every(([k,v])=>equal(a[k],v)),'ROSTER_APPLY_INTENT_CHANGED');
  const packet=await sealRosterMaterialization(plan),contract=typedContract(await rosterApplyContract(plan)),p=await get(g,progress(f.jobId));
  if(f.phase==='REVIEWED')check(p===null,'ROSTER_APPLY_UNEXPECTED_STATE');
  else check(p&&Object.entries(contract).every(([k,v])=>equal(p[k],v))&&Number.isInteger(p.next)&&p.next>=0&&p.next<=5,'ROSTER_APPLY_CHECKPOINT');
  const again=await get(g,fence);check(again?.phase===f.phase&&again.version===f.version&&again.jobId===f.jobId,'ROSTER_APPLY_FENCE_CHANGED');
  return {g,f,plan,packet,contract,next:p?.next??0};
 }
 async function start({confirmed=false}={}){
  check(confirmed===true,'ROSTER_APPLY_CONFIRMATION_REQUIRED');const x=await load(),{g,f,contract}=x;
  if(f.phase==='APPLYING')return {jobId:f.jobId,next:x.next,count:5,phase:'APPLYING'};
  await sdk.runTransaction(db,async tx=>{
   guard(g);const [before,existing]=await Promise.all([tx.get(fence),tx.get(progress(f.jobId))]).then(a=>a.map(val));
   check(before?.phase==='REVIEWED'&&before.actorUid===g.uid&&before.version===f.version&&before.jobId===f.jobId&&existing===null,'ROSTER_APPLY_STALE');
   tx.set(progress(f.jobId),{...contract,next:0,lastAt:sdk.serverTimestamp()});
   tx.update(fence,{phase:'APPLYING',version:f.version+1,updatedAt:sdk.serverTimestamp()});
  });
  const after=await load();check(after.f.phase==='APPLYING'&&after.next===0,'ROSTER_APPLY_START_UNCONFIRMED');return {jobId:f.jobId,next:0,count:5,phase:'APPLYING'};
 }
 async function advance({maxSteps=2}={}){
  check(Number.isInteger(maxSteps)&&maxSteps>=1&&maxSteps<=5,'ROSTER_APPLY_STEP_LIMIT');
  const x=await load(),{g,f,packet,contract}=x;check(f.phase==='APPLYING','ROSTER_APPLY_NOT_STARTED');
  let next=x.next;
  for(let i=0;i<maxSteps&&next<5;i++){
   const step=packet.steps[next],target=ref(...step.path.split('/')),expected=next;
   await sdk.runTransaction(db,async tx=>{
    guard(g);const [fp,p,old]=await Promise.all([tx.get(fence),tx.get(progress(f.jobId)),tx.get(target)]).then(a=>a.map(val));
    check(fp?.phase==='APPLYING'&&fp.jobId===f.jobId&&fp.version===f.version&&fp.actorUid===g.uid&&p?.next===expected&&Object.entries(contract).every(([k,v])=>equal(p[k],v)),'ROSTER_APPLY_STALE');
    if(step.action==='CREATE')check(old===null,'ROSTER_APPLY_TARGET_EXISTS');
    else check(old&&Object.entries(typedRow(step.before)).every(([k,v])=>equal(old[k],v)),'ROSTER_APPLY_BEFORE_CHANGED');
    if(step.action==='CREATE')tx.set(target,typedRow(step.after,true));else tx.update(target,typedRow(step.after,true));
    tx.update(progress(f.jobId),{next:expected+1,lastAt:sdk.serverTimestamp()});
   });
   const p=await get(g,progress(f.jobId));check(p?.next===expected+1&&Object.entries(contract).every(([k,v])=>equal(p[k],v)),'ROSTER_APPLY_CHECKPOINT_UNCONFIRMED');next=p.next;
  }
  return {jobId:f.jobId,next,count:5,phase:'APPLYING',materialized:next===5,publicationAllowed:false,unlockAllowed:false};
 }
 async function status(){const x=await load();return {jobId:x.f.jobId,phase:x.f.phase,next:x.next,count:5,publicationAllowed:false,unlockAllowed:false};}
 return Object.freeze({start,advance,status});
}
