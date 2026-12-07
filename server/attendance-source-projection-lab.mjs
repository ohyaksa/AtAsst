// Emulator-only trusted preparation. No existing source or attendance writes.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {reconstructSourcePartition} from '../source-partition-candidate.mjs';
import {projectAttendanceSourceCandidate} from '../attendance-source-projection-candidate.mjs';
const project='demo-atasst-draft-010',check=(x,c)=>{if(!x)throw Error(c)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=s=>createHash('sha256').update(s).digest('hex');
export async function readProjectionPlanLab({db,tx,projectId,expectedSourceSha,expectedSourceRevision,meetingDate,meetingType,expectedFence=null,confirmed=false}){
 check(db?.projectId===project&&projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080','PROJECTION_LAB_ONLY');
 check(confirmed===true&&sha(expectedSourceSha)&&Number.isSafeInteger(expectedSourceRevision)&&expectedSourceRevision>0,'PROJECTION_CONFIRMATION');
 const stage=db.doc('excelReferenceLab/current');
  const [headSnap,gateSnap,epochSnap,legacySnap]=await Promise.all([tx.get(stage),tx.get(db.doc('sparkSourceActivity/current')),tx.get(db.doc('sparkMembershipEpoch/current')),tx.get(db.doc('sourceImportState/current'))]);
  const h=headSnap.data(),gate=gateSnap.data(),epoch=epochSnap.data(),legacy=legacySnap.data();
  check(h?.sourceSha===expectedSourceSha&&h.sourceRevision===expectedSourceRevision&&sha(h.original)&&sha(h.manifest)&&sha(h.layout),'PROJECTION_REFERENCE_STALE');
  check(gate?.schema==='spark-source-activity-v1'&&gate.active_meeting_id===null&&gate.active_revision_id===null&&Number.isSafeInteger(gate.version),'PROJECTION_ATTENDANCE_ACTIVE');
  check(epoch?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(epoch.version)&&epoch.version>=0,'PROJECTION_EPOCH_MISSING');
  check(sha(legacy?.sha256)&&Number.isSafeInteger(legacy.revision)&&legacy.revision>0,'PROJECTION_LEGACY_POINTER_INVALID');
  if(expectedFence!==null)check(expectedFence.legacySourceSha===legacy.sha256&&expectedFence.legacySourceRevision===legacy.revision&&expectedFence.membershipEpoch===epoch.version&&expectedFence.activityVersion===gate.version,'PROJECTION_PREPARATION_FENCE_CHANGED');
  const legacyRaw=(await tx.get(db.doc('sourceImportBatches/'+legacy.sha256))).data();
  await globalThis.AtRealSource103.decode(legacyRaw,262143);
  check(legacyRaw.sha256===legacy.sha256,'PROJECTION_LEGACY_INVALID');
  const read=async(bucket,key)=>{check(sha(key),'PROJECTION_OBJECT_KEY');const b=(await tx.get(stage.collection(bucket).doc(key))).data()?.body;check(typeof b==='string'&&hash(b)===key,'PROJECTION_OBJECT_INVALID');return JSON.parse(b);};
  const original=await read('originals',h.original);
  check(original?.schema==='atasst-private-source-v1'&&original.sha256===h.sourceSha&&Array.isArray(original.parts)&&original.parts.length>=1&&original.parts.length<=128,'PROJECTION_ORIGINAL_INVALID');
  const parts=await Promise.all(original.parts.map(k=>read('sourceSegments',k)));
  check(parts.every(p=>typeof p==='string'),'PROJECTION_SEGMENT_INVALID');
  const fullRaw={schema:original.schema,sha256:h.sourceSha,payload_json:parts.join('')};
  const source=await globalThis.AtRealSource103.decode(fullRaw,2097152);
  const stored=await read('manifests',h.manifest);
  check(Array.isArray(stored.index)&&stored.index.length<=1000,'PROJECTION_PARTITION_LIMIT');
  const chunks=[];for(let i=0;i<stored.index.length;i+=40)chunks.push(...await Promise.all(stored.index.slice(i,i+40).map(e=>read('chunks',e.object))));
  const manifest={...stored,index:stored.index.map(({object,...entry})=>entry)};
  check(isDeepStrictEqual(await reconstructSourcePartition({manifest,manifest_sha256:h.layout,chunks}),source),'PROJECTION_PARTITION_MISMATCH');
  const plan=await projectAttendanceSourceCandidate({fullRaw,meetingDate,meetingType});
  check(!(await tx.get(db.doc('attendanceMeetingDays/'+meetingDate))).exists,'PROJECTION_EXISTING_MEETING');
  // This is a separate candidate namespace. No live pointer is switched.
  // Different full reference versions or source epochs get independent receipts.
  const provenance={fullSourceSha:h.sourceSha,fullSourceRevision:h.sourceRevision,legacySourceSha:legacy.sha256,legacySourceRevision:legacy.revision,membershipEpoch:epoch.version,activityVersion:gate.version,meetingDate,meetingType,projectionSha:plan.raw.sha256};
  const receiptId=hash(JSON.stringify(provenance));
  return {...plan,provenance,receiptId};
}
export async function stageAttendanceSourceProjectionLab(req){
 const {db}=req;
 return db.runTransaction(async tx=>{
  const record=await readProjectionPlanLab({...req,tx}),{receiptId,provenance}=record,ref=db.doc('attendanceSourceProjectionLab/'+receiptId),prior=await tx.get(ref);
  if(prior.exists)check(isDeepStrictEqual(prior.data(),record),'PROJECTION_RECEIPT_COLLISION');
  else tx.create(ref,record);
  return {receiptId,projectionSha:record.raw.sha256,fullSourceSha:provenance.fullSourceSha,counts:record.counts,bytes:record.bytes,activationAllowed:false};
 });
}
