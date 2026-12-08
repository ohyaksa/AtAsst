// Trusted loopback adapter for the Excel workflow. All durable objects belong
// to this isolated reference namespace, including the pointers and receipts.
import '../source-intake-105.js';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {requireCurrentSession} from './account-session.mjs';
import {reconstructTypedAppointmentDay} from '../atasst-typed-appointment-replay-candidate.mjs';
import {verifyProjectionInventory} from './manifest-publisher-lab.mjs';
import {appointmentDayKey,appointmentClaim} from '../atasst-typed-appointment-candidate.mjs';
import {appointmentRowDigest} from '../atasst-appointment-edit-request-candidate.mjs';
import {layoutSourcePartition,reconstructSourcePartition} from '../source-partition-candidate.mjs';
import {layoutTalkState,reconstructTalkState} from '../public-talk-physical-migration-candidate.mjs';
import {planIsolatedReferenceRecovery} from '../atasst-reference-backup-candidate.mjs';
import {emptyTalkState} from '../public-talk-db-candidate.mjs';
import {planTalkInput} from '../atasst-official-input-candidate.mjs';
import {isLegacyPublicTalkAssignment,planCatalogImport} from '../atasst-final-excel-candidate.mjs';
import {decodeTalk,preserveReferenceSource,preserveTalk,preserveSource} from '../atasst-spark-weekend-commit-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const hash=x=>createHash('sha256').update(x).digest('hex');
const json=JSON.stringify;
// Structural receipts ignore object property order, NOT array order or raw source bytes.
const stableIntent=x=>Array.isArray(x)?x.map(stableIntent):x!==null&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stableIntent(x[k])])):x;
const futureIntentDigest=(sourceSha,sourceRevision,operations)=>hash(json([sourceSha,sourceRevision,stableIntent(operations)]));
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(x);
const project='demo-atasst-draft-010';
const validGate=g=>g?.schema==='spark-source-activity-v1'&&Number.isSafeInteger(g.version)&&g.version>=0&&((g.active_meeting_id===null&&g.active_revision_id===null)||(id(g.active_meeting_id)&&id(g.active_revision_id)));
const idleGate=g=>validGate(g)&&g.active_meeting_id===null&&g.active_revision_id===null;
const requireIdle=g=>check(idleGate(g),'REFERENCE_ATTENDANCE_ACTIVE');
// With no approved identity mapping for extension columns, preserve every
// extended row intact or reject the import before publishing either pointer.
function preserveExtendedRows(old,next){
 for(const [,key,columns] of globalThis.AtSourceIntake105.SPECS){
  const pending=[...(next[key]??[])];
  for(const row of old[key]??[]){
   if(Object.keys(row).every(k=>columns.includes(k)))continue;
   const match=pending.findIndex(value=>isDeepStrictEqual(value,row));
   check(match>=0,'REFERENCE_UNKNOWN_FIELD_REMOVED');
   pending.splice(match,1);
  }
 }
}
export function createReferenceExcelLab({db,auth}){
 const root=db.doc('excelReferenceLab/current');
 const obj=(bucket,key)=>root.collection(bucket).doc(key);
 async function transact(token,fn){
  check(db.projectId===project&&auth.app.options.projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099','DEMO_ONLY');
  const claims=await auth.verifyIdToken(token,true);
  check(id(claims.uid)&&claims.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');
  return db.runTransaction(async tx=>{
   const account=(await tx.get(db.doc('userAccounts/'+claims.uid))).data();
   check(account?.role==='MASTER_ADMIN'&&account.account_status==='ACTIVE'&&id(account.person_id),'MASTER_REQUIRED');
   requireCurrentSession(account,claims.auth_time);
   const person=(await tx.get(db.doc('people/'+account.person_id))).data();
   check(person?.is_active&&person.user_account_uid===claims.uid,'MASTER_REQUIRED');
   const [head,gate]=await tx.getAll(root,db.doc('sparkSourceActivity/current'));
   const activity=gate.data();check(validGate(activity),'REFERENCE_ACTIVITY_MISSING');
   return fn(tx,head.data(),claims.uid,activity);
  });
 }
 async function requireEmptyTarget(tx){
  for(const name of ['versions','receipts','manifests','chunks','inventories','originals','sourceSegments','publicTalkTopics','externalSpeakers','publicTalkAssignments','publicTalkHistory']){
   check((await tx.get(root.collection(name).limit(1))).empty,'ISOLATED_EMPTY_RECOVERY_REQUIRED');
  }
 }
 async function decode(tx,h,period,activity){
  check(h,'REFERENCE_NOT_INITIALIZED');
  const read=async(bucket,key)=>{const body=(await tx.get(obj(bucket,key))).data()?.body;check(typeof body==='string'&&hash(body)===key,'REFERENCE_OBJECT_INVALID');return JSON.parse(body)};
  const manifest=await read('manifests',h.manifest);
  const entries=manifest.index.filter(e=>!period||e.period===period||e.key==='people');
  const chunks=await Promise.all(entries.map(e=>read('chunks',e.object)));
  const talkRefs=(await read('inventories',h.inventory)).filter(e=>!period||e.path.startsWith('publicTalkAssignments/'+period+'-'));
  const docs=await Promise.all(talkRefs.map(async e=>({path:e.path,data:await read(e.path.split('/')[0],e.object)})));
  if(period){
   const rows=key=>chunks.map(c=>JSON.parse(c.payload_json)).filter(x=>x.key===key).flatMap(x=>x.rows).sort((a,b)=>a.position-b.position).map(x=>x.row);
   return {month:period,revision:h.sourceRevision,people:rows('people'),appointments:rows('appointments'),meeting_dates:rows('meeting_dates'),talks:docs.map(d=>d.data.row)};
  }
  const clean={...manifest,index:entries.map(({object,...entry})=>entry)};
  const rebuilt=await reconstructSourcePartition({manifest:clean,manifest_sha256:h.layout,chunks});
  const talk=reconstructTalkState(docs);
  let raw=await read('originals',h.original);
  if(raw.parts){
   const segments=await Promise.all(raw.parts.map(key=>read('sourceSegments',key)));
   raw={schema:raw.schema,sha256:raw.sha256,payload_json:segments.join('')};
  }
  check(hash(raw.payload_json)===h.sourceSha&&raw.sha256===h.sourceSha&&hash(json(talk))===h.talkSha,'REFERENCE_SNAPSHOT_INVALID');
  const source=JSON.parse(raw.payload_json);check(isDeepStrictEqual(rebuilt,source),'REFERENCE_LAYOUT_MISMATCH');
  return {source,talk,sourceState:{data:source,raw,revision:h.sourceRevision,sha256:h.sourceSha},talkRevision:h.talkRevision,talkSha:h.talkSha,activity};
 }
 async function publish(tx,old,raw,talk,extraWrites=1){
  check(raw?.schema==='atasst-private-source-v1'&&typeof raw.payload_json==='string'&&hash(raw.payload_json)===raw.sha256,'REFERENCE_SOURCE_INVALID');
  const source=await globalThis.AtRealSource103.decode(raw,2097152),partition=await layoutSourcePartition(source),docs=layoutTalkState(talk);
  const objects=new Map();
  function stage(bucket,value){const body=json(value),key=hash(body);check(Buffer.byteLength(body)<950000,'REFERENCE_OBJECT_CAPACITY');objects.set(bucket+'/'+key,{ref:obj(bucket,key),body});return key}
  const chunks=new Map(partition.chunks.map(c=>[c.sha256,stage('chunks',c)]));
  const manifest=stage('manifests',{...partition.manifest,index:partition.manifest.index.map(e=>({...e,object:chunks.get(e.sha256)}))});
  const inventory=stage('inventories',docs.map(d=>({path:d.path,object:stage(d.path.split('/')[0],d.data)})));
  const parts=[];
  for(let i=0;i<raw.payload_json.length;i+=32768)parts.push(stage('sourceSegments',raw.payload_json.slice(i,i+32768)));
  const original=stage('originals',{schema:raw.schema,sha256:raw.sha256,parts}),talkSha=hash(json(talk));
  const result={sourceSha:raw.sha256,talkSha,sourceRevision:(old?.sourceRevision??0)+Number(old?.sourceSha!==raw.sha256),talkRevision:(old?.talkRevision??0)+Number(old?.talkSha!==talkSha||old?.sourceSha!==raw.sha256)};
  if(old&&result.sourceSha===old.sourceSha&&result.talkSha===old.talkSha)return result;
  const h={...result,manifest,inventory,original,layout:partition.manifest_sha256};
  const items=[...objects.values()],missing=[];
  for(let i=0;i<items.length;i+=60){
   const slice=items.slice(i,i+60);
   const existing=await tx.getAll(...slice.map(item=>item.ref));
   for(const [j,snap] of existing.entries()){
    if(snap.exists)check(snap.data().body===slice[j].body,'REFERENCE_OBJECT_COLLISION');
    else missing.push(slice[j]);
   }
  }
  check(Number.isSafeInteger(extraWrites)&&extraWrites>=0&&missing.length+2+extraWrites<=500,'REFERENCE_TRANSACTION_CAPACITY');
  for(const item of missing)tx.create(item.ref,{body:item.body});
  tx.create(obj('versions',String(result.talkRevision)),h);
  tx.set(root,h);return result;
 }
 // Fail closed rather than allow another reference writer to hide unsynced
 // typed changes. Query exact base hash; the typed client also reads head.
 async function pendingTyped(tx,h){
  if(!h)return [];
  const q=await tx.get(db.collection('typedAppointmentDaysLab').where('sourceSha','==',h.sourceSha).limit(501));
  check(q.size<=500,'TYPED_INVENTORY_LIMIT');
  const pending=[];
  for(const snap of q.docs){
   const v=snap.data(),applied=v.appliedRevision??0;
   check(v.schema==='atasst-typed-appointment-day-lab-v1'&&snap.id===appointmentDayKey(v.sourceSha,v.day)&&Number.isSafeInteger(v.revision)&&v.revision>=0&&Number.isSafeInteger(applied)&&applied>=0&&applied<=v.revision,'TYPED_INVENTORY_INVALID');
   if(v.revision>applied){
    check(v.sourceRevision===h.sourceRevision,'TYPED_PENDING_STALE_BASE');
    pending.push({ref:snap.ref,data:v});
   }
  }
  return pending.sort((a,b)=>a.data.day.localeCompare(b.data.day));
 }
 async function requireNoPendingTyped(tx,h){check((await pendingTyped(tx,h)).length===0,'TYPED_PENDING_MATERIALIZATION');}
 async function requireNoPreparedTyped(tx,h){
  check((await tx.get(db.collection('typedAppointmentDaysLab').where('sourceSha','==',h.sourceSha).limit(1))).empty,'INDEPENDENT_REBIND_REQUIRED');
 }
 async function commit({token,plan,confirmed}){
  check(confirmed===true&&id(plan?.operationId),'REFERENCE_CONFIRMATION_REQUIRED');
  const result=await transact(token,async(tx,h,uid,activity)=>{
   const receipt=obj('receipts',plan.operationId),prior=(await tx.get(receipt)).data();
   const fingerprint=hash(json(plan));
   if(prior){check(prior.uid===uid&&prior.fingerprint===fingerprint,'REFERENCE_REPLAY_CONFLICT');return prior.result}
   requireIdle(activity);await requireNoPendingTyped(tx,h);
   const old=await decode(tx,h,undefined,activity),ex=plan.expected;
   check(ex?.source_sha256===h.sourceSha&&ex.source_revision===h.sourceRevision&&ex.talk_sha256===h.talkSha&&ex.talk_revision===h.talkRevision&&ex.activity_version===activity.version,'STALE_REFERENCE_BASE');
   if(plan.raw.sha256!==h.sourceSha)await requireNoPreparedTyped(tx,h);
   const next=JSON.parse(plan.raw.payload_json),talk=plan.talkState;
   if(plan.schema==='atasst-reference-rebind-plan-v1'){preserveReferenceSource(old.source,next);check(json(talk)===json(old.talk),'REFERENCE_TALK_MUTATION_FORBIDDEN')}
   else if(plan.schema==='atasst-official-talk-plan-v1'){
    // Recompute the reviewed Excel intent on the trusted, current snapshot.
    // No arbitrary replacement talk state or source mutation is accepted.
    check(plan.raw.sha256===h.sourceSha&&plan.raw.payload_json===old.sourceState.raw.payload_json&&plan.raw.schema===old.sourceState.raw.schema,'OFFICIAL_TALK_SOURCE_CHANGED');
    check(Array.isArray(plan.reviewed)&&plan.reviewed.length<=3000&&new Set(plan.reviewed).size===plan.reviewed.length&&plan.reviewed.every(k=>typeof k==='string'&&k.length<=150),'OFFICIAL_TALK_REVIEW');
    const selected=new Set(plan.reviewed),used=new Set();
    const calculated=await planTalkInput(plan.candidate,{source:old.source,current:old.talk,operationId:plan.operationId,confirmed:true,decide:info=>{const k=info.kind==='NEW_SPEAKER'?'speaker:'+info.row.speaker_id:'date:'+info.row.date;if(!selected.has(k))return false;used.add(k);return true;}});
    check(used.size===selected.size&&isDeepStrictEqual(calculated.state,talk),'OFFICIAL_TALK_PLAN_CHANGED');
   }
   else{check(plan.schema==='atasst-unified-weekend-plan-v1','INVALID_WEEKEND_PLAN');preserveSource(old.source,next)}
   preserveExtendedRows(old.source,next);
   preserveTalk(old.talk,talk,next,plan.operationId);
   const value=await publish(tx,h,plan.raw,talk);tx.create(receipt,{uid,fingerprint,result:value});return value;
  });
  return result;
 }
 async function materializeTyped({token,operationId,expectedSourceSha,expectedSourceRevision,expectedActivityVersion,expectedDays,confirmed=false}){
  check(confirmed===true&&id(operationId)&&/^[a-f0-9]{64}$/.test(expectedSourceSha)&&Number.isSafeInteger(expectedSourceRevision)&&expectedSourceRevision>0&&Number.isSafeInteger(expectedActivityVersion)&&expectedActivityVersion>=0&&Array.isArray(expectedDays)&&expectedDays.length>0&&expectedDays.length<=32&&expectedDays.every(d=>typeof d.day==='string'&&Number.isSafeInteger(d.revision)&&d.revision>0&&id(d.lastOperationId)),'TYPED_MATERIALIZE_CONFIRMATION');
  return transact(token,async(tx,h,uid,activity)=>{
   const receipt=obj('receipts',operationId),prior=(await tx.get(receipt)).data(),fingerprint=hash(json(['typed-materialize-v1',expectedSourceSha,expectedSourceRevision,expectedActivityVersion,expectedDays]));
   if(prior){check(prior.uid===uid&&prior.fingerprint===fingerprint,'REFERENCE_REPLAY_CONFLICT');return prior.result;}
   requireIdle(activity);
   check(h?.sourceSha===expectedSourceSha&&h.sourceRevision===expectedSourceRevision&&activity.version===expectedActivityVersion,'TYPED_MATERIALIZE_STALE');
   const pending=await pendingTyped(tx,h);
   check(pending.length<=32&&isDeepStrictEqual(expectedDays,pending.map(({data:d})=>({day:d.day,revision:d.revision,lastOperationId:d.lastOperationId}))),'TYPED_MATERIALIZE_PLAN_CHANGED');
   const epoch=(await tx.get(db.doc('sparkMembershipEpoch/current'))).data();
   check(epoch?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(epoch.version)&&pending.every(({data:d})=>d.membershipEpoch===epoch.version),'TYPED_MATERIALIZE_EPOCH_CHANGED');
   const old=await decode(tx,h,undefined,activity),byDay=new Map();
   for(const entry of pending){
    const d=entry.data;
    const replay=await reconstructTypedAppointmentDay({reader:{load:async()=>old},typedReader:{inspect:async()=>d,readEvent:async({operationId})=>(await tx.get(entry.ref.collection('events').doc(operationId))).data()},day:d.day,sourceSha:h.sourceSha,expectedRevision:d.revision,maxEvents:300});
    check(replay.verified===true,'TYPED_MATERIALIZE_REPLAY');
    byDay.set(d.day,replay.candidate.appointments.filter(a=>a.date===d.day));
   }
   const cursors=new Map(),next=structuredClone(old.source);
   next.appointments=next.appointments.map(row=>{
    if(!byDay.has(row.date))return row;
    const i=cursors.get(row.date)??0;const value=byDay.get(row.date)[i];check(value,'TYPED_MATERIALIZE_ROW_COUNT');cursors.set(row.date,i+1);return value;
   });
   check([...byDay].every(([day,rows])=>cursors.get(day)===rows.length),'TYPED_MATERIALIZE_ROW_COUNT');
   const payload_json=json(next),raw={schema:old.sourceState.raw.schema,payload_json,sha256:hash(payload_json)};
   // A net-zero sequence keeps the exact original bytes and version.
   const effective=isDeepStrictEqual(old.source,next)?old.sourceState.raw:raw;
   const result=await publish(tx,h,effective,old.talk,pending.length+1);
   for(const {ref,data:d} of pending)tx.update(ref,{appliedRevision:d.revision});
   const value={...result,appliedDays:expectedDays.map(d=>({day:d.day,revision:d.revision})),state:'MATERIALIZED_LAB_ONLY'};
   tx.create(receipt,{uid,fingerprint,result:value});return value;
  });
 }
 async function verifyIndependentMembership(tx,candidate,people,days,today){
   const roster=candidate.people.map(p=>p.person_id);
   // Canonical identities, controls, groups and exact protected projections,
   // not workbook-supplied membership. Prior pins are never rewritten.
   const [gs,hs]=await Promise.all([tx.get(db.collection('groups').limit(151)),tx.get(db.collection('personGroupMemberships').limit(2001))]);
   check(gs.size<=150&&hs.size<=2000,'INDEPENDENT_REBIND_MEMBERSHIP_LIMIT');
   const groups=new Set(gs.docs.filter(g=>g.data().group_id===g.id).map(g=>g.id)),history=hs.docs.map(d=>({id:d.id,data:d.data()}));
   const controls=await tx.getAll(...roster.map(p=>db.doc('personMembershipControls/'+p)));
   check(controls.every((d,i)=>d.exists&&d.data().person_id===roster[i]&&Number.isSafeInteger(d.data().membership_revision)&&d.data().membership_revision>=0),'INDEPENDENT_REBIND_CONTROL');
   await verifyProjectionInventory({db,tx,source:candidate,people,history});
   const dayMs=day=>Date.parse(day+'T00:00:00+09:00'),asMs=v=>typeof v?.toMillis==='function'?v.toMillis():NaN;
   const histories=new Map(roster.map(p=>[p,[]]));
   for(const {id:hid,data:v} of history){if(!histories.has(v.person_id))continue;const start=asMs(v.valid_from),end=v.valid_to===null?Infinity:asMs(v.valid_to);check(hid===v.membership_id&&groups.has(v.group_id)&&Number.isFinite(start)&&end>start&&Number.isSafeInteger(v.revision)&&v.revision>=0,'INDEPENDENT_REBIND_MEMBERSHIP_ROW');histories.get(v.person_id).push({group:v.group_id,start,end});}
   const selected=new Set([today,...days.filter(day=>day>=today)]);
   for(const p of candidate.people){const hs=histories.get(p.person_id);for(const day of selected){const active=hs.filter(v=>v.start<=dayMs(day)&&dayMs(day)<v.end);check(active.length===1&&(day!==today||active[0].group===p.group_id),'INDEPENDENT_REBIND_MEMBERSHIP_AT_DAY');}}
 }
 // Option A: changing non-appointment base data must not discard the
 // independent day view. Rebind is an explicit trusted lab operation, not a
 // hidden fallback from a failed standard Excel commit.
 async function buildIndependentRebind(tx,h,uid,activity,{raw,expectedSourceSha,expectedSourceRevision,scope='NON_APPOINTMENT',operations=null}){
  requireIdle(activity);
  check(h?.sourceSha===expectedSourceSha&&h.sourceRevision===expectedSourceRevision,'INDEPENDENT_REBIND_STALE');
  const old=await decode(tx,h,undefined,activity),candidate=await globalThis.AtRealSource103.decode(raw,2097152);
  const structural=scope==='FUTURE_APPOINTMENT_STRUCTURE';
  check(structural?raw.sha256===h.sourceSha&&isDeepStrictEqual(candidate,old.source):raw.sha256!==h.sourceSha,'INDEPENDENT_REBIND_NO_CHANGE');
  check(structural?Array.isArray(operations)&&operations.length>=1&&operations.length<=100:operations===null,'INDEPENDENT_STRUCTURE_OPERATIONS');
  // Narrow first candidate: seats/vehicles/source metadata only. A roster,
  // date or appointment change needs a separately verified reconciliation.
  const additive=scope==='ADDITIVE_ROSTER_SCHEDULE',groupCorrection=scope==='GROUP_CORRECTION',reconcile=additive||groupCorrection;
  check(scope==='NON_APPOINTMENT'||reconcile||structural,'INDEPENDENT_REBIND_SCOPE');
  check(isDeepStrictEqual(candidate.appointments,old.source.appointments),'INDEPENDENT_REBIND_SCOPE');
  const prefix=(a,b)=>a.length>=b.length&&isDeepStrictEqual(a.slice(0,b.length),b);
  if(additive){
   check(prefix(candidate.people,old.source.people)&&prefix(candidate.meeting_dates,old.source.meeting_dates)&&(candidate.people.length>old.source.people.length||candidate.meeting_dates.length>old.source.meeting_dates.length),'INDEPENDENT_REBIND_ADDITIVE_ONLY');
  }else if(groupCorrection){
   const strip=({group_id,group_name,...p})=>p;
   check(isDeepStrictEqual(candidate.people.map(strip),old.source.people.map(strip))&&Object.keys(candidate).length===Object.keys(old.source).length&&Object.keys(old.source).filter(k=>k!=='people').every(k=>isDeepStrictEqual(candidate[k],old.source[k])),'INDEPENDENT_REBIND_GROUP_ONLY');
   const changed=candidate.people.filter((p,i)=>p.group_id!==old.source.people[i].group_id||p.group_name!==old.source.people[i].group_name);
   check(changed.length>0,'INDEPENDENT_REBIND_GROUP_NO_CHANGE');
   const ids=[...new Set(changed.map(p=>p.group_id))],groups=await tx.getAll(...ids.map(id=>db.doc('groups/'+id)));
   const names=new Map(groups.map((d,i)=>[ids[i],d.exists&&d.data().group_id===ids[i]?d.data().group_name:null]));
   check(changed.every(p=>typeof names.get(p.group_id)==='string'&&names.get(p.group_id)===p.group_name),'INDEPENDENT_REBIND_GROUP_NAME_UNVERIFIED');
  }else for(const k of ['people','meeting_dates'])check(isDeepStrictEqual(candidate[k],old.source[k]),'INDEPENDENT_REBIND_SCOPE');
  const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),dates=candidate.meeting_dates;
  const addedDates=additive?dates.slice(old.source.meeting_dates.length):[];
  check(new Set(dates.map(d=>d.date)).size===dates.length&&dates.every(d=>typeof d.date==='string'&&Number.isFinite(Date.parse(d.date))&&new Date(d.date).toISOString().slice(0,10)===d.date&&typeof d.meeting_type==='string'&&d.meeting_type.trim()===d.meeting_type&&d.meeting_type.length>0)&&addedDates.every(d=>d.date>=today),'INDEPENDENT_REBIND_SCHEDULE');
  check(addedDates.length<=125,'INDEPENDENT_REBIND_DAY_LIMIT');
  if(addedDates.length)check((await tx.getAll(...addedDates.map(d=>db.doc('attendanceMeetingDays/'+d.date)))).every(d=>!d.exists),'INDEPENDENT_REBIND_DAY_EXISTS');
  preserveReferenceSource(old.source,candidate);preserveExtendedRows(old.source,candidate);
  const epoch=(await tx.get(db.doc('sparkMembershipEpoch/current'))).data();
  check(epoch?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(epoch.version)&&epoch.version>=0,'INDEPENDENT_REBIND_EPOCH');
  const roster=candidate.people.map(p=>p.person_id),people=await tx.getAll(...roster.map(p=>db.doc('people/'+p)));
  check(people.every((d,i)=>d.exists&&d.data().person_id===roster[i]&&d.data().is_active===true&&d.data().display_name===candidate.people[i].display_name),'INDEPENDENT_REBIND_ROSTER');
  const docs=await tx.get(db.collection('typedAppointmentDaysLab').where('sourceSha','==',h.sourceSha).limit(126));
  check(docs.size>=1&&docs.size<=125,'INDEPENDENT_REBIND_DAY_LIMIT');
  const entries=docs.docs.map(d=>({ref:d.ref,data:d.data()})).sort((a,b)=>a.data.day.localeCompare(b.data.day));
  check(entries.every(({ref,data:d})=>d?.schema==='atasst-typed-appointment-day-lab-v1'&&ref.id===appointmentDayKey(h.sourceSha,d.day)&&d.sourceRevision===h.sourceRevision&&(reconcile?Number.isSafeInteger(d.membershipEpoch)&&d.membershipEpoch>=0&&d.membershipEpoch<=epoch.version:d.membershipEpoch===epoch.version)&&Number.isSafeInteger(d.revision)&&d.revision>=0&&d.revision<=300&&Number.isSafeInteger(d.appliedRevision??0)&&(d.appliedRevision??0)>=0&&(d.appliedRevision??0)<=d.revision)&&entries.reduce((n,{data:d})=>n+d.revision,0)<=600,'INDEPENDENT_REBIND_INVENTORY');
  if(reconcile)await verifyIndependentMembership(tx,candidate,people,[...entries.map(x=>x.data.day),...addedDates.map(d=>d.date)],today);
  const byDay=new Map();
  for(const entry of entries){
   const d=entry.data;
   const replay=await reconstructTypedAppointmentDay({reader:{load:async()=>old},typedReader:{inspect:async()=>d,readEvent:async({operationId})=>(await tx.get(entry.ref.collection('events').doc(operationId))).data()},day:d.day,sourceSha:h.sourceSha,expectedRevision:d.revision,maxEvents:300});
   check(replay.verified===true,'INDEPENDENT_REBIND_REPLAY');
   byDay.set(d.day,replay.candidate.appointments.filter(a=>a.date===d.day));
  }
  const cursors=new Map(),next=structuredClone(candidate);
  next.appointments=next.appointments.map(row=>{
   if(!byDay.has(row.date))return row;
   const i=cursors.get(row.date)??0,value=byDay.get(row.date)[i];check(value,'INDEPENDENT_REBIND_ROW_COUNT');cursors.set(row.date,i+1);return value;
  });
  check([...byDay].every(([day,rows])=>(cursors.get(day)??0)===rows.length),'INDEPENDENT_REBIND_ROW_COUNT');
  const structuralAudit=[],changedDates=[];
  if(structural){
   const targets=new Set(),selected=new Map(),additions=[];
   for(const op of operations){
    check(op&&['ADD','UPDATE','CANCEL'].includes(op.action)&&typeof op.day==='string'&&op.day>today&&dates.some(d=>d.date===op.day)&&typeof op.reason==='string'&&op.reason.trim()===op.reason&&op.reason.length>0&&op.reason.length<=300,'INDEPENDENT_STRUCTURE_FUTURE_ONLY');
    const base=entries.find(z=>z.data.day===op.day)?.data;
    check(base&&op.expectedRevision===base.revision,'INDEPENDENT_STRUCTURE_DAY_STALE');
    if(!changedDates.includes(op.day))changedDates.push(op.day);
    const type=dates.find(d=>d.date===op.day).meeting_type;
    const allowed=op.action==='ADD'?['action','day','reason','expectedRevision','personId','assignment']:op.action==='CANCEL'?['action','day','reason','expectedRevision','rowId','beforeDigest']:['action','day','reason','expectedRevision','rowId','beforeDigest','personId','assignment'];
    check(Object.keys(op).length===allowed.length&&allowed.every(k=>Object.hasOwn(op,k)),'INDEPENDENT_STRUCTURE_FIELDS');
    let before=null,after=null;
    if(op.action!=='ADD'){
     check(/^r[0-9]{1,3}$/.test(op.rowId)&&/^[a-f0-9]{64}$/.test(op.beforeDigest),'INDEPENDENT_STRUCTURE_ROW');
     const key=op.day+'_'+op.rowId;check(!targets.has(key),'INDEPENDENT_STRUCTURE_REPEAT_ROW');targets.add(key);
     const rows=next.appointments.filter(a=>a.date===op.day),i=Number(op.rowId.slice(1));before=rows[i];
     check(before&&base.editableIds.includes(op.rowId)&&!isLegacyPublicTalkAssignment(before.assignment_text)&&await appointmentRowDigest(before)===op.beforeDigest,'INDEPENDENT_STRUCTURE_ROW_STALE');
     if(op.action==='CANCEL')check(Object.keys(before).every(k=>['date','meeting_type','person_id','assignment_text','source_row','source_column'].includes(k)),'INDEPENDENT_STRUCTURE_EXTENSION');
    }
    if(op.action!=='CANCEL'){
     check(roster.includes(op.personId)&&typeof op.assignment==='string'&&op.assignment.trim()===op.assignment&&op.assignment.length>0&&op.assignment.length<=2000&&!isLegacyPublicTalkAssignment(op.assignment),'INDEPENDENT_STRUCTURE_ASSIGNMENT');
     after={...(before??{date:op.day,meeting_type:type}),person_id:op.personId,assignment_text:op.assignment};
     check(!before||!isDeepStrictEqual(before,after),'INDEPENDENT_STRUCTURE_NO_CHANGE');
    }
    if(before)selected.set(before,after);else additions.push(after);
    structuralAudit.push({action:op.action,day:op.day,rowId:op.rowId??null,reason:op.reason,before,after});
   }
   check((await tx.getAll(...changedDates.map(d=>db.doc('attendanceMeetingDays/'+d)))).every(d=>!d.exists),'INDEPENDENT_STRUCTURE_DAY_EXISTS');
   next.appointments=next.appointments.flatMap(a=>selected.has(a)?(selected.get(a)?[selected.get(a)]:[]):[a]);
   next.appointments.push(...additions);
   for(const day of changedDates){
    const rows=next.appointments.filter(a=>a.date===day),claims=new Set();
    check(rows.length<=100,'INDEPENDENT_STRUCTURE_DAY_LIMIT');
    for(const row of rows){const claim=await appointmentClaim(row.person_id,row.assignment_text);check(!claims.has(claim),'INDEPENDENT_STRUCTURE_DUPLICATE');claims.add(claim);}
   }
   preserveReferenceSource(old.source,next);
  }
  const payload_json=json(next),effective={schema:next.schema,sha256:hash(payload_json),payload_json};
  check(effective.sha256!==h.sourceSha,'INDEPENDENT_REBIND_NO_CHANGE');
  await globalThis.AtRealSource103.decode(effective,2097152);
  const records=await Promise.all(entries.map(async({data:d})=>{
   const ref=db.doc('typedAppointmentDaysLab/'+appointmentDayKey(effective.sha256,d.day));
   const reboundFrom={sourceSha:d.sourceSha,sourceRevision:d.sourceRevision,revision:d.revision,lastOperationId:d.lastOperationId};
   const data={...d,sourceSha:effective.sha256,sourceRevision:h.sourceRevision+1,membershipEpoch:epoch.version,rosterIds:roster,revision:0,lastOperationId:null,appliedRevision:0,reboundFrom};
   if(structural&&changedDates.includes(d.day)){
    data.rows={};data.claims={};data.editableIds=[];
    for(const [i,row] of next.appointments.filter(a=>a.date===d.day).entries()){
     const k='r'+i,claim=await appointmentClaim(row.person_id,row.assignment_text);check(!Object.hasOwn(data.claims,claim),'INDEPENDENT_STRUCTURE_DUPLICATE');
     data.rows[k]=row;data.claims[claim]=k;if(!isLegacyPublicTalkAssignment(row.assignment_text))data.editableIds.push(k);
    }
   }
   return {ref,data};
  }));
  for(const d of addedDates){const ref=db.doc('typedAppointmentDaysLab/'+appointmentDayKey(effective.sha256,d.date));records.push({ref,data:{schema:'atasst-typed-appointment-day-lab-v1',day:d.date,meetingType:d.meeting_type,sourceSha:effective.sha256,sourceRevision:h.sourceRevision+1,membershipEpoch:epoch.version,rosterIds:roster,editableIds:[],rows:{},claims:{},revision:0,lastOperationId:null,appliedRevision:0}});}
  check(records.length<=125&&records.reduce((n,{data})=>n+Buffer.byteLength(json(data)),0)<=5*1024*1024,'INDEPENDENT_REBIND_WRITE_BYTES');
  for(let i=0;i<records.length;i+=40)check((await tx.getAll(...records.slice(i,i+40).map(x=>x.ref))).every(d=>!d.exists),'INDEPENDENT_REBIND_TARGET_EXISTS');
  const plan={schema:'atasst-independent-rebind-plan-lab-v1',scope,addedPeople:candidate.people.length-old.source.people.length,addedDates:addedDates.map(d=>d.date),actor:uid,sourceSha:h.sourceSha,sourceRevision:h.sourceRevision,talkSha:h.talkSha,talkRevision:h.talkRevision,activityVersion:activity.version,membershipEpoch:epoch.version,inputSha:raw.sha256,newSourceSha:effective.sha256,days:entries.map(({data:d})=>({day:d.day,revision:d.revision,lastOperationId:d.lastOperationId}))};
  if(structural){
   // Full-source binding still requires re-preparation, even for unchanged duties.
   const pendingDays=entries.map(x=>x.data.day).filter(day=>day>=today),unopened=[];
   for(let i=0;i<pendingDays.length;i+=40){const ds=pendingDays.slice(i,i+40),snapshots=await tx.getAll(...ds.map(day=>db.doc('attendanceMeetingDays/'+day)));for(const [j,s] of snapshots.entries())if(!s.exists)unopened.push(ds[j]);}
   plan.structuralAudit=structuralAudit;plan.changedDates=changedDates.sort();plan.repreparePendingSourceVersion=true;plan.pendingPreparedDates=unopened;
  }
  return {plan,digest:hash(json(plan)),effective,records,old,next};
 }
 async function previewIndependentRebind({token,...request}){
  return transact(token,async(tx,h,uid,activity)=>{const b=await buildIndependentRebind(tx,h,uid,activity,request);return {plan:b.plan,digest:b.digest,activationAllowed:false};});
 }
 async function applyIndependentRebind({token,operationId,expectedDigest,confirmed=false,...request}){
  check(confirmed===true&&id(operationId)&&/^[a-f0-9]{64}$/.test(expectedDigest),'INDEPENDENT_REBIND_CONFIRMATION');
  return transact(token,async(tx,h,uid,activity)=>{
   const receipt=obj('receipts',operationId),prior=(await tx.get(receipt)).data(),legacyFingerprint=hash(json(['independent-rebind-v1',expectedDigest,request.expectedSourceSha,request.expectedSourceRevision,request.scope??'NON_APPOINTMENT',request.raw,request.operations??null])),structural=request.scope==='FUTURE_APPOINTMENT_STRUCTURE';
   const fingerprint=structural?hash(json(['future-rebind-v2',expectedDigest,request.expectedSourceSha,request.expectedSourceRevision,stableIntent(request.raw),stableIntent(request.operations)])):legacyFingerprint;
   if(prior){check(prior.uid===uid&&(prior.fingerprint===fingerprint||(structural&&prior.fingerprint===legacyFingerprint)),'REFERENCE_REPLAY_CONFLICT');return prior.result;}
   const b=await buildIndependentRebind(tx,h,uid,activity,request);check(b.digest===expectedDigest,'INDEPENDENT_REBIND_PLAN_CHANGED');
   preserveTalk(b.old.talk,b.old.talk,b.next,operationId);
   const result=await publish(tx,h,b.effective,b.old.talk,b.records.length+1);
   check(result.sourceSha===b.plan.newSourceSha&&result.sourceRevision===h.sourceRevision+1,'INDEPENDENT_REBIND_PUBLISH');
   for(const {ref,data} of b.records)tx.create(ref,data);
   const value={...result,days:b.plan.days,state:'INDEPENDENT_REBOUND_LAB_ONLY'};
   if(b.plan.scope==='FUTURE_APPOINTMENT_STRUCTURE'){
    value.changedDates=b.plan.changedDates;value.pendingPreparedDates=b.plan.pendingPreparedDates;value.repreparePendingSourceVersion=true;value.state='FUTURE_APPOINTMENTS_VERSIONED_LAB_ONLY';
    const intentDigest=futureIntentDigest(request.expectedSourceSha,request.expectedSourceRevision,request.operations);
    tx.create(receipt,{uid,fingerprint,result:value,structuralAudit:b.plan.structuralAudit,previousSourceSha:b.plan.sourceSha,previousSourceRevision:b.plan.sourceRevision,expectedDigest,intentDigest});return value;
   }
   tx.create(receipt,{uid,fingerprint,result:value});return value;
  });
 }
 // Membership history can be corrected without changing source bytes.
 // Revalidate the same roster and update ONLY the current eligibility fence.
 // Historical pins, rows, revision chain and old events remain untouched.
 async function inspectFutureAppointmentReceipt({token,operationId,expectedDigest,sourceSha,sourceRevision,operations}){
  check(id(operationId)&&/^[a-f0-9]{64}$/.test(expectedDigest)&&/^[a-f0-9]{64}$/.test(sourceSha)&&Number.isSafeInteger(sourceRevision)&&Array.isArray(operations)&&operations.length>=1&&operations.length<=100,'FUTURE_RECEIPT_INVALID');
  return transact(token,async(tx,h,uid)=>{
   const prior=(await tx.get(obj('receipts',operationId))).data();
   if(!prior)return {state:'NOT_FOUND',operationId,requiresFreshPreview:true};
   check(prior.uid===uid&&prior.expectedDigest===expectedDigest&&(prior.intentDigest===futureIntentDigest(sourceSha,sourceRevision,operations)||prior.intentDigest===hash(json([sourceSha,sourceRevision,operations])))&&prior.result?.state==='FUTURE_APPOINTMENTS_VERSIONED_LAB_ONLY','FUTURE_RECEIPT_CONFLICT');
   return {state:'COMMITTED',operationId,result:prior.result,currentSourceMatches:h?.sourceSha===prior.result.sourceSha&&h.sourceRevision===prior.result.sourceRevision};
  });
 }
 async function buildIndependentEpoch(tx,h,uid,activity,{expectedSourceSha,expectedSourceRevision}){
  requireIdle(activity);check(h?.sourceSha===expectedSourceSha&&h.sourceRevision===expectedSourceRevision,'INDEPENDENT_EPOCH_STALE');
  const old=await decode(tx,h,undefined,activity),epoch=(await tx.get(db.doc('sparkMembershipEpoch/current'))).data();
  check(epoch?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(epoch.version)&&epoch.version>=0,'INDEPENDENT_EPOCH_INVALID');
  const q=await tx.get(db.collection('typedAppointmentDaysLab').where('sourceSha','==',h.sourceSha).limit(126));
  check(q.size>=1&&q.size<=125,'INDEPENDENT_EPOCH_DAY_LIMIT');
  const entries=q.docs.map(d=>({ref:d.ref,data:d.data()})).sort((a,b)=>a.data.day.localeCompare(b.data.day));
  check(entries.every(({ref,data:d})=>ref.id===appointmentDayKey(h.sourceSha,d.day)&&d.sourceRevision===h.sourceRevision&&Number.isSafeInteger(d.membershipEpoch)&&d.membershipEpoch>=0&&d.membershipEpoch<=epoch.version&&Number.isSafeInteger(d.revision)&&d.revision>=0&&d.revision<=300)&&entries.reduce((n,{data:d})=>n+d.revision,0)<=600,'INDEPENDENT_EPOCH_INVENTORY');
  const changed=entries.filter(({data:d})=>d.membershipEpoch!==epoch.version);check(changed.length>0,'INDEPENDENT_EPOCH_NO_CHANGE');
  const roster=old.source.people.map(p=>p.person_id),people=await tx.getAll(...roster.map(p=>db.doc('people/'+p)));
  check(people.every((d,i)=>d.exists&&d.data().person_id===roster[i]&&d.data().is_active===true&&d.data().display_name===old.source.people[i].display_name),'INDEPENDENT_EPOCH_ROSTER');
  const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  await verifyIndependentMembership(tx,old.source,people,entries.map(x=>x.data.day),today);
  for(const entry of entries){
   const d=entry.data,replay=await reconstructTypedAppointmentDay({reader:{load:async()=>old},typedReader:{inspect:async()=>d,readEvent:async({operationId})=>(await tx.get(entry.ref.collection('events').doc(operationId))).data()},day:d.day,sourceSha:h.sourceSha,expectedRevision:d.revision,maxEvents:300});
   check(replay.verified===true,'INDEPENDENT_EPOCH_REPLAY');
  }
  const plan={schema:'atasst-independent-epoch-plan-lab-v1',actor:uid,sourceSha:h.sourceSha,sourceRevision:h.sourceRevision,talkRevision:h.talkRevision,activityVersion:activity.version,membershipEpoch:epoch.version,days:entries.map(({data:d})=>({day:d.day,previousEpoch:d.membershipEpoch,revision:d.revision,lastOperationId:d.lastOperationId}))};
  return {plan,digest:hash(json(plan)),changed};
 }
 async function previewIndependentEpoch({token,...request}){return transact(token,async(tx,h,uid,activity)=>{const b=await buildIndependentEpoch(tx,h,uid,activity,request);return {plan:b.plan,digest:b.digest,activationAllowed:false};});}
 async function applyIndependentEpoch({token,operationId,expectedDigest,confirmed=false,...request}){
  check(confirmed===true&&id(operationId)&&/^[a-f0-9]{64}$/.test(expectedDigest),'INDEPENDENT_EPOCH_CONFIRMATION');
  return transact(token,async(tx,h,uid,activity)=>{
   const receipt=obj('receipts',operationId),prior=(await tx.get(receipt)).data(),fingerprint=hash(json(['independent-epoch-v1',expectedDigest,request.expectedSourceSha,request.expectedSourceRevision]));
   if(prior){check(prior.uid===uid&&prior.fingerprint===fingerprint,'REFERENCE_REPLAY_CONFLICT');return prior.result;}
   const b=await buildIndependentEpoch(tx,h,uid,activity,request);check(b.digest===expectedDigest,'INDEPENDENT_EPOCH_PLAN_CHANGED');
   for(const x of b.changed)tx.update(x.ref,{membershipEpoch:b.plan.membershipEpoch});
   const result={state:'INDEPENDENT_EPOCH_REFRESHED_LAB_ONLY',sourceSha:h.sourceSha,sourceRevision:h.sourceRevision,membershipEpoch:b.plan.membershipEpoch,days:b.plan.days};
   tx.create(receipt,{uid,fingerprint,result});return result;
  });
 }
 return {
  commit,materializeTyped,previewIndependentRebind,applyIndependentRebind,inspectFutureAppointmentReceipt,previewIndependentEpoch,applyIndependentEpoch,
  updateAppointment:({token,period,index,revision,personId,assignment,operationId,requestId=null,confirmed})=>{
   check(confirmed===true&&id(operationId)&&id(personId)&&typeof assignment==='string'&&assignment.trim()&&assignment.length<=2000&&Number.isSafeInteger(index)&&index>=0&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period),'INVALID_MONTH_SAVE');
   return transact(token,async(tx,h,uid,activity)=>{
    const receipt=obj('receipts',operationId),prior=(await tx.get(receipt)).data();
    let staged=null;
    if(requestId!==null){
     check(id(requestId)&&requestId===operationId,'EDIT_REQUEST_ID');
     staged=(await tx.get(db.doc('appointmentEditRequestsLab/'+requestId))).data();
     check(staged?.schema==='atasst-appointment-edit-request-v1'&&staged.operationId===requestId&&staged.actor===uid&&staged.period===period&&staged.index===index&&staged.sourceRevision===revision&&staged.personId===personId&&staged.assignment===assignment&&typeof staged.reason==='string'&&staged.reason.trim()&&staged.reason.length<=300&&/^[a-f0-9]{64}$/.test(staged.beforeDigest),'EDIT_REQUEST_MISMATCH');
    }
    const fingerprint=hash(json(['appointment',period,index,revision,personId,assignment,...(staged?[staged.sourceSha,staged.beforeDigest,staged.reason,staged.activityVersion]:[])]));
    if(prior){check(prior.uid===uid&&prior.fingerprint===fingerprint,'REFERENCE_REPLAY_CONFLICT');return prior.result}
    requireIdle(activity);await requireNoPendingTyped(tx,h);
    check(h&&h.sourceRevision===revision,'STALE_REFERENCE_BASE');
    if(staged){check(h.sourceSha===staged.sourceSha&&activity.version===staged.activityVersion&&idleGate(activity),'EDIT_REQUEST_FENCE_CHANGED');}
    const {source,talk}=await decode(tx,h,undefined,activity);
    const row=source.appointments.filter(x=>x.date.startsWith(period+'-'))[index];
    check(row&&source.people.some(p=>p.person_id===personId),'REFERENCE_LINK_INVALID');
    if(staged)check(await appointmentRowDigest(row)===staged.beforeDigest,'EDIT_REQUEST_ROW_CHANGED');
    check(!isLegacyPublicTalkAssignment(row.assignment_text)&&!isLegacyPublicTalkAssignment(assignment),'LEGACY_PUBLIC_TALK_MIGRATION_REQUIRED');
    check(!source.appointments.some(x=>x!==row&&x.date===row.date&&x.meeting_type===row.meeting_type&&x.person_id===personId&&x.assignment_text===assignment.trim()),'DUPLICATE_APPOINTMENT');
    if(row.person_id===personId&&row.assignment_text===assignment.trim()){
     const {sourceSha,talkSha,sourceRevision,talkRevision}=h,result={sourceSha,talkSha,sourceRevision,talkRevision};
     tx.create(receipt,{uid,fingerprint,result});return result;
    }
    await requireNoPreparedTyped(tx,h);
    row.person_id=personId;row.assignment_text=assignment.trim();
    const payload_json=json(source);
    const result=await publish(tx,h,{schema:source.schema,sha256:hash(payload_json),payload_json},talk);
    tx.create(receipt,{uid,fingerprint,result});return result;
   });
  },
  load:({token})=>transact(token,(tx,h,uid,activity)=>decode(tx,h,undefined,activity)),
  activity:({token})=>transact(token,(tx,h,uid,activity)=>activity),
  month:({token,period})=>{check(/^\d{4}-(0[1-9]|1[0-2])$/.test(period),'INVALID_MONTH');return transact(token,(tx,h,uid,activity)=>decode(tx,h,period,activity))},
  initialize:({token,candidate,confirmed})=>transact(token,async(tx,h,uid,activity)=>{
   requireIdle(activity);check(!h,'REFERENCE_ALREADY_INITIALIZED');await requireEmptyTarget(tx);
   const p=(await tx.get(db.doc('sourceImportState/current'))).data();
   check(/^[a-f0-9]{64}$/.test(p?.sha256),'SOURCE_MISSING');
   const b=(await tx.get(db.doc('sourceImportBatches/'+p.sha256))).data();
   check(b?.sha256===p.sha256,'SOURCE_MISSING');
   const raw={schema:b.schema,sha256:b.sha256,payload_json:b.payload_json};
   const ptr=(await tx.get(db.doc('publicTalkState/current'))).data();
   const anchor=(await tx.get(db.doc('publicTalkCatalogAnchor/current'))).data();
   if(ptr){
    check(ptr.schema==='atasst-public-talk-pointer-v1'&&ptr.source_sha256===p.sha256&&ptr.source_revision===p.revision&&/^[a-f0-9]{64}$/.test(ptr.sha256),'PUBLIC_TALK_SOURCE_REBIND_REQUIRED');
    const batch=(await tx.get(db.doc('publicTalkVersionBatches/'+ptr.sha256))).data();
    check(batch?.sha256===ptr.sha256&&batch.catalog_sha256===ptr.catalog_sha256&&anchor?.schema==='atasst-public-talk-catalog-anchor-v1'&&anchor.sha256===ptr.catalog_sha256,'PUBLIC_TALK_CATALOG_INVALID');
    const talk=await decodeTalk(batch);
    planCatalogImport(candidate,talk,{confirmed});
    return publish(tx,null,raw,talk);
   }
   check(!anchor,'EXISTING_TALK_MIGRATION_REQUIRED');
   const catalog=planCatalogImport(candidate,null,{confirmed});
   for(const collection of ['publicTalkTopics','externalSpeakers','publicTalkAssignments','publicTalkVersionBatches','publicTalkCommitEvents']){
    check((await tx.get(db.collection(collection).limit(1))).empty,'EXISTING_TALK_MIGRATION_REQUIRED');
   }
   check((await tx.get(db.collectionGroup('versions').where('schema','==','atasst-public-talk-row-v1').limit(1))).empty,'EXISTING_TALK_MIGRATION_REQUIRED');
   return publish(tx,null,raw,emptyTalkState(catalog.topics));
  }),
  restore:({token,backup,confirmed})=>transact(token,async(tx,h,uid,activity)=>{
   requireIdle(activity);check(!h,'ISOLATED_EMPTY_RECOVERY_REQUIRED');await requireEmptyTarget(tx);
   const plan=await planIsolatedReferenceRecovery(backup,{projectId:project,inventory:[],confirmed,sourceLimit:2097152});
   return publish(tx,null,plan.sourceRaw,plan.talk);
  })
 };
}
