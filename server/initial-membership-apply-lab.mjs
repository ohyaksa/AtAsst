// Trusted Admin SDK, emulator-only. Never call from a production browser.
// Immutable staged plan; bounded create-only chunks; controls installed LAST.
import {buildRows} from '../attendance-phone-inventory-candidate.mjs';
import {sealPhoneSteps,phoneRowFields} from '../attendance-phone-plan-format.mjs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {prepareInitialMembershipLab,initialMembershipBaselineDigest} from './initial-membership-preflight-lab.mjs';
import {assertCurrentReferenceLinkLab} from './reference-attendance-link-lab.mjs';
const project='demo-atasst-draft-010',check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const hash=s=>createHash('sha256').update(s).digest('hex');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const MAX_CHUNK=100,MAX_ROWS=4600,MAX_PLAN_BYTES=7*1024*1024;
const targets=['groups','personGroupMemberships','personMembershipControls','attendanceParticipants'];
const other=['membershipCorrectionAudits','attendanceMeetings','attendanceMeetingDays','sparkDayManifests','sparkDayManifestPointers','sparkManifestVersions'];
const map=q=>new Map(q.docs.map(d=>[d.id,d.data()]));
const same=(a,b)=>isDeepStrictEqual(a,b);
function guard(db){check(db?.projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080','BOOTSTRAP_APPLY_LAB_ONLY');}
export function createInitialMembershipApplyLab({db,types,enabled=false}={}){
 const root=db.doc('membershipBootstrapLab/current'),chunks=root.collection('chunks');
 const ref=p=>db.doc(p),stamp=x=>types.Timestamp.fromMillis(Date.parse(x));
 const dayStamp=x=>stamp(x+'T00:00:00+09:00');
 const ready=()=>{guard(db);check(enabled===true&&typeof types?.Timestamp?.fromMillis==='function','BOOTSTRAP_APPLY_DISABLED');};
 const summary=h=>({state:h.state,operationId:h.operationId,sourceSha:h.sourceSha,manifestSha:h.manifestSha,plannedCreates:h.plannedCreates,nextIndex:h.nextIndex,totalChunks:h.chunkHashes.length,activationAllowed:false});
 async function common(tx,h){
  const [p,raw,gate,epoch,people,accounts]=await Promise.all([
   tx.get(ref('sourceImportState/current')),tx.get(ref('sourceImportBatches/'+h.sourceSha)),tx.get(ref('sparkSourceActivity/current')),tx.get(ref('sparkMembershipEpoch/current')),
   tx.get(db.collection('people').limit(151)),tx.get(db.collection('userAccounts').limit(151))]);
  check(p.data()?.sha256===h.sourceSha&&p.data()?.revision===h.sourceRevision,'BOOTSTRAP_SOURCE_STALE');
  check(!gate.exists&&!epoch.exists,'BOOTSTRAP_CONTROLS_ALREADY_PRESENT');
  await assertCurrentReferenceLinkLab({db,tx,pointer:p.data(),raw:raw.data()});
  const pm=map(people),am=map(accounts),base=new Map(h.existingPeople.map(p=>[p,pm.get(p)]));
  check(people.size<=150&&accounts.size<=150&&[...base.values()].every(Boolean)&&initialMembershipBaselineDigest(base,am)===h.baselineDigest,'BOOTSTRAP_BASELINE_CHANGED');
  check(am.get(h.actorUid)?.role==='MASTER_ADMIN'&&am.get(h.actorUid)?.account_status==='ACTIVE','BOOTSTRAP_MASTER_REQUIRED');
  for(const name of other)check((await tx.get(db.collection(name).limit(1))).empty,'BOOTSTRAP_UNEXPECTED_ATTENDANCE');
  return {people:pm,base};
 }
 function materialize(row){
  const x={...row.data};
  for(const k of ['created_at','updated_at'])if(Object.hasOwn(x,k))x[k]=stamp(x[k]);
  for(const k of ['valid_from','valid_to'])if(Object.hasOwn(x,k)&&x[k]!==null)x[k]=dayStamp(x[k]);
  return x;
 }
 function validHead(h,operationId){
  check(h?.schema==='atasst-membership-bootstrap-lab-v1'&&h.operationId===operationId&&id(h.actorUid)&&sha(h.sourceSha)&&sha(h.manifestSha)&&sha(h.baselineDigest)&&Array.isArray(h.existingPeople)&&h.existingPeople.every(id)&&Array.isArray(h.chunkHashes)&&h.chunkHashes.length>=1&&h.chunkHashes.length<=46&&h.chunkHashes.every(sha)&&Number.isSafeInteger(h.nextIndex)&&h.nextIndex>=0&&h.nextIndex<=h.chunkHashes.length,'BOOTSTRAP_JOB_INVALID');
 }
 async function loadPlan(tx,h){
  const q=await tx.get(chunks.limit(h.chunkHashes.length+1));
  check(q.size===h.chunkHashes.length,'BOOTSTRAP_CHUNK_INVENTORY');
  const docs=new Map(q.docs.map(x=>[x.id,x.data()])),plan=[];
  for(let i=0;i<h.chunkHashes.length;i++){
   const c=docs.get(String(i));check(c?.index===i&&typeof c.body==='string'&&c.sha===h.chunkHashes[i]&&hash(c.body)===c.sha,'BOOTSTRAP_CHUNK_INVALID');
   const rows=JSON.parse(c.body);check(Array.isArray(rows)&&rows.length>=1&&rows.length<=MAX_CHUNK,'BOOTSTRAP_CHUNK_INVALID');plan.push(rows);
  }
  check(plan.flat().length===h.plannedCreates-2&&new Set(plan.flat().map(x=>x.path)).size===h.plannedCreates-2,'BOOTSTRAP_PLAN_COUNT');
  return plan;
 }
 async function stage(req,{operationId,confirmed=false}={}){
  ready();check(confirmed===true&&id(operationId),'BOOTSTRAP_STAGE_CONFIRMATION');
  const pre=await prepareInitialMembershipLab({...req,db});
  const registeredAt=new Date().toISOString();
  return db.runTransaction(async tx=>{
   check(!(await tx.get(ref('phonePreparationAuthority/current'))).exists,'BOOTSTRAP_PHONE_AUTHORITY_ACTIVE');
   check(!(await tx.get(root)).exists&&(await tx.get(chunks.limit(1))).empty,'BOOTSTRAP_STAGE_EXISTS');
   const [people,accounts]=await Promise.all([tx.get(db.collection('people').limit(151)),tx.get(db.collection('userAccounts').limit(151))]);
   const pm=map(people),am=map(accounts);
   check(initialMembershipBaselineDigest(pm,am)===pre.baselineDigest,'BOOTSTRAP_BASELINE_CHANGED');
   const rows=buildRows(req.evidence,pm,req.actorUid,registeredAt);
   check(rows.length+2===pre.plannedCreates,'BOOTSTRAP_PLAN_COUNT');
   const bodies=[];for(let i=0;i<rows.length;i+=MAX_CHUNK)bodies.push(JSON.stringify(rows.slice(i,i+MAX_CHUNK)));
   check(bodies.every(b=>Buffer.byteLength(b)<=400000)&&bodies.reduce((n,b)=>n+Buffer.byteLength(b),0)<=MAX_PLAN_BYTES,'BOOTSTRAP_STAGE_CAPACITY');
   const h={schema:'atasst-membership-bootstrap-lab-v1',state:'STAGED',operationId,actorUid:req.actorUid,sourceSha:pre.sourceSha,sourceRevision:pre.sourceRevision,manifestSha:pre.manifestSha,evidenceDigest:pre.evidenceDigest,baselineDigest:pre.baselineDigest,existingPeople:[...pm.keys()].sort(),plannedCreates:pre.plannedCreates,chunkHashes:bodies.map(hash),nextIndex:0};
   await common(tx,h);
   for(const name of targets)check((await tx.get(db.collection(name).limit(1))).empty,'BOOTSTRAP_EXISTING_TARGET');
   check((await tx.get(db.collectionGroup('groupMemberships').limit(1))).empty,'BOOTSTRAP_ORPHAN_PROJECTION');
   tx.create(root,h);bodies.forEach((body,i)=>tx.create(chunks.doc(String(i)),{index:i,body,sha:h.chunkHashes[i]}));return summary(h);
  });
 }
 async function inspect(operationId){ready();return db.runTransaction(async tx=>{const h=(await tx.get(root)).data();validHead(h,operationId);await loadPlan(tx,h);return summary(h);},{readOnly:true});}
 async function applyNext({operationId,expectedIndex,confirmed=false}){
  ready();check(confirmed===true&&Number.isSafeInteger(expectedIndex),'BOOTSTRAP_APPLY_CONFIRMATION');
  return db.runTransaction(async tx=>{
   const h=(await tx.get(root)).data();validHead(h,operationId);
   check(!(await tx.get(ref('phonePreparationAuthority/current'))).exists,'BOOTSTRAP_PHONE_AUTHORITY_ACTIVE');
   check(['STAGED','APPLYING'].includes(h.state)&&expectedIndex===h.nextIndex&&expectedIndex<h.chunkHashes.length,'BOOTSTRAP_STALE_CURSOR');
   const {people}=await common(tx,h),plan=await loadPlan(tx,h),rows=plan[expectedIndex];
   const prior=plan.slice(0,expectedIndex).flat().filter(x=>x.path.startsWith('people/'));
   check(people.size===h.existingPeople.length+prior.length&&prior.every(x=>same(people.get(x.path.split('/')[1]),materialize(x))),'BOOTSTRAP_PERSON_DRIFT');
   const existing=await tx.getAll(...rows.map(x=>ref(x.path)));check(existing.every(s=>!s.exists),'BOOTSTRAP_TARGET_COLLISION');
   for(const row of rows)tx.create(ref(row.path),materialize(row));
   const next={...h,state:'APPLYING',nextIndex:h.nextIndex+1};tx.update(root,{state:next.state,nextIndex:next.nextIndex});return summary(next);
  });
 }
 async function finalize({operationId,confirmed=false}){
  ready();check(confirmed===true,'BOOTSTRAP_FINAL_CONFIRMATION');
  return db.runTransaction(async tx=>{
   const h=(await tx.get(root)).data();validHead(h,operationId);
   check(!(await tx.get(ref('phonePreparationAuthority/current'))).exists,'BOOTSTRAP_PHONE_AUTHORITY_ACTIVE');
   check(h.state==='APPLYING'&&h.nextIndex===h.chunkHashes.length,'BOOTSTRAP_APPLY_INCOMPLETE');
   const {people,base}=await common(tx,h),plan=(await loadPlan(tx,h)).flat();
   const expected=new Map(plan.map(x=>[x.path,materialize(x)]));
   const actual=new Map([...people].filter(([p])=>!base.has(p)).map(([p,data])=>['people/'+p,data]));
   for(const name of targets){const q=await tx.get(db.collection(name).limit(MAX_ROWS+1));for(const d of q.docs)actual.set(d.ref.path,d.data());}
   const q=await tx.get(db.collectionGroup('groupMemberships').limit(MAX_ROWS+1));for(const d of q.docs)actual.set(d.ref.path,d.data());
   check(actual.size===expected.size&&[...expected].every(([p,data])=>actual.has(p)&&same(actual.get(p),data)),'BOOTSTRAP_FINAL_INVENTORY_MISMATCH');
   // These controls make the inventory eligible for separately authorized
   // manifest publication. The manifest is not published by this operation.
   tx.create(ref('sparkSourceActivity/current'),{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
   tx.create(ref('sparkMembershipEpoch/current'),{schema:'spark-membership-epoch-v1',version:0,last_correction_id:null});
   tx.update(root,{state:'APPLIED'});return {...summary({...h,state:'APPLIED'}),labControlsCreated:true};
  });
 }
 // Convert only a verified, unapplied plan into immutable typed instructions.
 // The root is published last. Unpublished instructions cannot authorize writes.
 async function approvePhonePlan({operationId,confirmed=false}){
  ready();check(confirmed===true,'PHONE_APPROVAL_CONFIRMATION');
  const load=async tx=>{
   const h=(await tx.get(root)).data();validHead(h,operationId);
   check(h.state==='STAGED'&&h.nextIndex===0,'PHONE_APPROVAL_STALE');
   await common(tx,h);
   for(const name of targets)check((await tx.get(db.collection(name).limit(1))).empty,'BOOTSTRAP_EXISTING_TARGET');
   check((await tx.get(db.collectionGroup('groupMemberships').limit(1))).empty,'BOOTSTRAP_ORPHAN_PROJECTION_REVIEW');
   return h;
  };
  const rows=await db.runTransaction(async tx=>(await loadPlan(tx,await load(tx))).flat(),{readOnly:true});
  const {steps,rootHash}=await sealPhoneSteps(rows.map(row=>{
   const parts=row.path.split('/'),kind=parts.length===4?'projection':parts[0],data=materialize(row);
   for(const [key,type] of Object.entries(phoneRowFields[kind]))if((type==='t'||type==='?')&&data[key]!==null)data[key]=data[key].toMillis();
   return {kind,key:parts.at(-1),parent:kind==='projection'?parts[1]:'',row:data};
  }));
  return db.runTransaction(async tx=>{
   const h=await load(tx),a={job:operationId,actorUid:h.actorUid,count:rows.length,rootHash,sourceSha:h.sourceSha,sourceRevision:h.sourceRevision};
   const dest=ref('phonePreparationAuthority/current'),prior=await tx.get(dest);
   if(prior.exists)check(same(prior.data(),a),'PHONE_AUTHORITY_EXISTS');else tx.create(dest,a);
   return {schema:"phone-private-plan-v1",job:a.job,sourceSha:a.sourceSha,sourceRevision:a.sourceRevision,rootHash,steps};
  });
 }
 return Object.freeze({stage,inspect,applyNext,finalize,approvePhonePlan});

}
