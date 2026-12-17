// Trusted isolated seat permutation. No client Rules grants and no production writer.
import {isDeepStrictEqual} from 'node:util';
import {requireCurrentSession} from './account-session.mjs';
import {verifyPinnedHistoricalManifestCandidate} from '../attendance-historical-manifest-candidate.mjs';
const PROJECT='demo-atasst-draft-010',check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function createSparkSeatCycleLab({db,auth,types,projectId,enabled=false}){
 const ready=()=>check(enabled===true&&projectId===PROJECT&&db?.projectId===PROJECT&&auth?.app?.options?.projectId===PROJECT&&process.env.ATASST_DRAFT_CONFIRM===PROJECT&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099','SEAT_CYCLE_LAB_ONLY');
 const ref=p=>db.doc(p);
 return async function rotate({token,meetingId:m,revisionId:r,expectedVersion,operationId,moves}){
  ready();check([m,r,operationId].every(id)&&Number.isSafeInteger(expectedVersion)&&expectedVersion>=0&&Array.isArray(moves)&&moves.length>=2&&moves.length<=150,'INVALID_SEAT_CYCLE');
  const intent=moves.map(x=>{check([x?.personId,x?.fromSeat,x?.toSeat].every(id)&&x.fromSeat!==x.toSeat&&Number.isSafeInteger(x.revision)&&x.revision>=1,'INVALID_SEAT_MOVE');return {personId:x.personId,fromSeat:x.fromSeat,toSeat:x.toSeat,revision:x.revision};}).sort((a,b)=>a.personId.localeCompare(b.personId,'en'));
  const persons=new Set(intent.map(x=>x.personId)),from=new Set(intent.map(x=>x.fromSeat)),to=new Set(intent.map(x=>x.toSeat));
  check(persons.size===intent.length&&from.size===intent.length&&to.size===intent.length&&[...from].every(s=>to.has(s)),'CLOSED_PERMUTATION_REQUIRED');
  const actor=await auth.verifyIdToken(token,true),uid=actor.uid;
  check(id(uid)&&actor.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');
  const rp='attendanceMeetings/'+m+'/attendanceRevisions/'+r,mp='attendanceMeetings/'+m,op=rp+'/modeObservations/mode3',receiptRef=ref(rp+'/seatCycleReceipts/'+operationId);
  const serialized=JSON.stringify(intent);
  const run=async(tx,write)=>{
   const [accountSnap,meetSnap,revSnap,gateSnap,sourceSnap,receiptSnap]=await tx.getAll(ref('userAccounts/'+uid),ref(mp),ref(rp),ref('sparkSourceActivity/current'),ref('sourceImportState/current'),receiptRef);
   const a=accountSnap.data(),meet=meetSnap.data(),v=revSnap.data(),g=gateSnap.data(),ptr=sourceSnap.data(),receipt=receiptSnap.data();
   check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');requireCurrentSession(a,actor.auth_time);
   const owner=(await tx.get(ref('people/'+a.person_id))).data();check(owner?.is_active===true&&owner.user_account_uid===uid,'MASTER_LINK_REQUIRED');
   check(meet?.meeting_id===m&&meet.active_revision_id===r&&meet.pending_revision_id===null&&v?.meeting_id===m&&v.revision_id===r&&v.state==='OPEN'&&v.version===expectedVersion&&v.lock_contract==='spark-lock-v1'&&v.selected_modes?.includes(3)&&sha(v.source_sha256),'SEAT_CYCLE_REVISION_NOT_OPEN');
   check(g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===m&&g.active_revision_id===r,'SEAT_CYCLE_ACTIVITY_MISMATCH');
   const day=(await tx.get(ref('attendanceMeetingDays/'+meet.meeting_date))).data();
   check(day?.date===meet.meeting_date&&day.meeting_id===m&&day.revision_id===r&&day.meeting_type===meet.meeting_type&&day.source_sha256===v.source_sha256,'SEAT_CYCLE_DAY_MISMATCH');
   if(v.revision_no===1&&v.projected_source_receipt_id){
    const p=(await tx.get(ref('attendanceProjectedDays/'+meet.meeting_date))).data();
    check(p?.schema==='atasst-projected-meeting-lab-v1'&&p.meetingId===m&&p.revisionId===r&&p.projectionSha===v.source_sha256&&p.manifestSha===v.approved_manifest_sha256&&p.receiptId===v.projected_source_receipt_id&&p.legacySourceSha===ptr?.sha256&&p.legacySourceRevision===ptr.revision,'SEAT_CYCLE_PROJECTED_BINDING');
   }else if(v.revision_no>=2){
    check(v.pinned_source_sha256===v.source_sha256&&id(v.reopen_job_id)&&v.source_revision_id===meet.latest_finalized_revision_id,'SEAT_CYCLE_HISTORICAL_BINDING');
    const old=(await tx.get(ref(mp+'/attendanceRevisions/'+v.source_revision_id))).data();
    check(old?.state==='CLOSED'&&old.official_contract==='spark-locked-v1'&&old.source_sha256===v.source_sha256&&old.approved_manifest_sha256===v.approved_manifest_sha256,'SEAT_CYCLE_HISTORICAL_SOURCE');
   }else check(v.revision_no===1&&ptr?.sha256===v.source_sha256&&meet.latest_finalized_revision_id===null,'SEAT_CYCLE_SOURCE_CHANGED');
   let anchor=(await tx.get(ref('sparkManifestVersions/'+v.approved_manifest_sha256))).data();
   if(!anchor)anchor=(await tx.get(ref('sparkDayManifests/'+meet.meeting_date))).data();
   let batch=(await tx.get(ref('sourceImportBatches/'+v.source_sha256))).data();
   if(!batch)batch=(await tx.get(ref('attendanceProjectedBatches/'+v.source_sha256))).data();
   check(anchor?.manifest_sha256===v.approved_manifest_sha256&&anchor.date===meet.meeting_date,'SEAT_CYCLE_MANIFEST_MISSING');
   const h=(await verifyPinnedHistoricalManifestCandidate({batch,meetingDate:meet.meeting_date,meetingType:meet.meeting_type,manifest:anchor.manifest,pinnedSha:anchor.manifest_sha256})).manifest;
   check(isDeepStrictEqual(v.roster_ids,h.roster_ids)&&isDeepStrictEqual(v.seat_ids,h.seat_ids)&&intent.every(x=>v.roster_ids.includes(x.personId)&&v.seat_ids.includes(x.fromSeat)&&v.seat_ids.includes(x.toSeat)),'SEAT_CYCLE_MANIFEST_MISMATCH');
   const obs=await tx.getAll(...intent.map(x=>ref(op+'/items/'+x.personId))),locks=await tx.getAll(...intent.map(x=>ref(op+'/seatLocks/'+(receipt||!write?x.toSeat:x.fromSeat))));
   const exact=!!receipt&&receipt.schema==='spark-seat-cycle-lab-v1'&&receipt.actor===uid&&receipt.intent===serialized&&receipt.version===expectedVersion&&receipt.source_sha256===v.source_sha256;
   if(receipt||!write){
    check(exact&&intent.every((x,i)=>{const o=obs[i].data(),l=locks[i].data();return o?.person_id===x.personId&&o.status==='IN_PERSON'&&o.position_id===x.toSeat&&o.revision===x.revision+1&&o.operation_id===operationId&&o.updated_by===uid&&o.source_sha256===v.source_sha256&&l?.person_id===x.personId&&l.position_id===x.toSeat&&l.source_sha256===v.source_sha256;}),'SEAT_CYCLE_COMMIT_UNKNOWN');
    return {saved:intent.length,replayed:true};
   }
   check(intent.every((x,i)=>{const o=obs[i].data(),l=locks[i].data();return o?.person_id===x.personId&&o.status==='IN_PERSON'&&o.position_id===x.fromSeat&&o.revision===x.revision&&o.operation_id!==operationId&&o.source_sha256===v.source_sha256&&l?.person_id===x.personId&&l.position_id===x.fromSeat&&l.source_sha256===v.source_sha256;}),'STALE_SEAT_MOVE');
   const at=types.FieldValue.serverTimestamp();
   for(const x of intent){
    tx.update(ref(op+'/items/'+x.personId),{position_id:x.toSeat,revision:x.revision+1,operation_id:operationId,updated_by:uid,updated_at:at});
    tx.update(ref(op+'/seatLocks/'+x.toSeat),{person_id:x.personId,position_id:x.toSeat,source_sha256:v.source_sha256,updated_by:uid,updated_at:at});
   }
   tx.create(receiptRef,{schema:'spark-seat-cycle-lab-v1',actor:uid,intent:serialized,version:expectedVersion,source_sha256:v.source_sha256,at});return {saved:intent.length,replayed:false};
  };
  const result=await db.runTransaction(tx=>run(tx,true));
  try{await db.runTransaction(tx=>run(tx,false),{readOnly:true});}catch{throw Error('SEAT_CYCLE_COMMIT_UNKNOWN');}
  return result;
 };
}
