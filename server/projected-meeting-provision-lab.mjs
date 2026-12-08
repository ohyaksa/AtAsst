// Trusted isolated Admin SDK candidate. No production endpoint or live writer.
import {isDeepStrictEqual} from 'node:util';
import {requireCurrentSession} from './account-session.mjs';
import {appointmentDayKey} from '../atasst-typed-appointment-candidate.mjs';
import {readProjectionPlanLab} from './attendance-source-projection-lab.mjs';
import {verifyProjectionInventory} from './manifest-publisher-lab.mjs';
import {buildHistoricalManifestCandidate,verifyPinnedHistoricalManifestCandidate} from '../attendance-historical-manifest-candidate.mjs';
const project='demo-atasst-draft-010',check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export async function provisionProjectedMeetingLab({db,types,auth,token,receiptId,selectedModes,prepareOnly=false,phoneEnvelopeOnly=false,independentAppointmentsRequired=false,enabled=false,...req}){
 check(enabled===true&&db?.projectId===project&&req.projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099'&&auth?.app?.options?.projectId===project,'PROJECTED_PROVISION_LAB_ONLY');
 check(req.confirmed===true&&sha(receiptId)&&(prepareOnly===true||(Array.isArray(selectedModes)&&selectedModes.length>=1&&selectedModes.length<=3&&new Set(selectedModes).size===selectedModes.length&&selectedModes.every(n=>[1,2,3].includes(n)))),'PROJECTED_PROVISION_CONFIRMATION');
 const actor=await auth.verifyIdToken(token,true);
 check(id(actor.uid)&&actor.firebase?.sign_in_provider==='google.com','PROJECTED_MASTER_REQUIRED');
 const {meetingDate:day,meetingType:type}=req,now=new Date();
 const today=new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
 check(prepareOnly===true?typeof day==='string'&&day>=today:day===today,'PROJECTED_TODAY_ONLY');
 const modes=prepareOnly===true?[]:[...selectedModes].sort((a,b)=>a-b),m='meeting-'+day,r='rev-1',ref=p=>db.doc(p);
 return db.runTransaction(async tx=>{
  const phoneAuthority=(await tx.get(ref('phonePreparationAuthority/current'))).data();
  if(phoneAuthority){
   const cursor=(await tx.get(ref('phonePreparationState/bootstrap'))).data();
   check(prepareOnly===true&&phoneEnvelopeOnly===true&&independentAppointmentsRequired===true&&phoneAuthority.actorUid===actor.uid&&cursor?.job===phoneAuthority.job&&cursor.ready===true&&cursor.next===phoneAuthority.count,'PHONE_PUBLISHER_BOUNDARY');
  }
  const account=(await tx.get(ref('userAccounts/'+actor.uid))).data();
  check(account?.role==='MASTER_ADMIN'&&account.account_status==='ACTIVE'&&id(account.person_id),'PROJECTED_MASTER_REQUIRED');requireCurrentSession(account,actor.auth_time);
  const person=(await tx.get(ref('people/'+account.person_id))).data();
  check(person?.is_active===true&&person.user_account_uid===actor.uid,'PROJECTED_MASTER_LINK');
  const plan=await readProjectionPlanLab({...req,db,tx});
  check(plan.receiptId===receiptId,'PROJECTED_STAGED_PLAN_STALE');
  const prior=(await tx.get(ref('attendanceSourceProjectionLab/'+receiptId))).data();
  check(isDeepStrictEqual(prior,plan),'PROJECTED_STAGED_PLAN_MISSING_OR_CHANGED');
  const batch=plan.raw,source=await globalThis.AtRealSource103.decode(batch),p=plan.provenance;
  const [gs,hs]=await Promise.all([tx.get(db.collection('groups').limit(151)),tx.get(db.collection('personGroupMemberships').limit(2001))]);
  check(gs.size<=150&&hs.size<=2000,'PROJECTED_INVENTORY_LIMIT');
  const groups=gs.docs.map(d=>({id:d.id,data:d.data()})),history=hs.docs.map(d=>({id:d.id,data:d.data()}));
  const persons=source.people.map(x=>x.person_id);
  const [people,controls]=await Promise.all([tx.getAll(...persons.map(x=>ref('people/'+x))),tx.getAll(...persons.map(x=>ref('personMembershipControls/'+x)))]);
  check(people.every((d,i)=>d.exists&&d.data().person_id===persons[i])&&controls.every((d,i)=>d.exists&&d.data().person_id===persons[i]&&Number.isSafeInteger(d.data().membership_revision)&&d.data().membership_revision>=0),'PROJECTED_MEMBERSHIP_INVENTORY');
  await verifyProjectionInventory({db,tx,source,people,history});
  const h=await buildHistoricalManifestCandidate({batch,meetingDate:day,meetingType:type,groupDocs:groups,membershipDocs:history,inventoryComplete:true});
  const groupNames=new Map(groups.map(g=>[g.id,g.data]));
  check(h.manifest.memberships.every((x,i)=>x.group_id===source.people[i].group_id&&(!groupNames.get(x.group_id)?.group_name||groupNames.get(x.group_id).group_name===source.people[i].group_name)),'PROJECTED_CURRENT_GROUP_MISMATCH');
  check(typeof independentAppointmentsRequired==='boolean'&&(!independentAppointmentsRequired||prepareOnly===true),'PROJECTED_INDEPENDENT_PREPARE_ONLY');
  const typed=(await tx.get(ref('typedAppointmentDaysLab/'+appointmentDayKey(p.fullSourceSha,day)))).data();
  if(independentAppointmentsRequired)check(typed?.schema==='atasst-typed-appointment-day-lab-v1'&&typed.day===day&&typed.meetingType===type&&typed.sourceSha===p.fullSourceSha&&typed.sourceRevision===p.fullSourceRevision&&typed.membershipEpoch===p.membershipEpoch&&isDeepStrictEqual(typed.rosterIds,h.manifest.roster_ids)&&Number.isSafeInteger(typed.revision)&&typed.revision>=0&&typed.revision<=300,'PROJECTED_INDEPENDENT_DAY_REQUIRED');
  check(prepareOnly===true||!typed,'PROJECTED_INDEPENDENT_USE_PREPARED_PATH');
  const anchor={schema:'spark-approved-day-lab-v1',date:day,day_start:types.Timestamp.fromMillis(Date.parse(day+'T00:00:00+09:00')),source_revision:p.fullSourceRevision,manifest_sha256:h.manifestSha,manifest:h.manifest};
  const binding={schema:'atasst-projected-meeting-lab-v1',day,meetingId:m,revisionId:r,projectionSha:batch.sha256,manifestSha:h.manifestSha,receiptId,legacySourceSha:p.legacySourceSha,legacySourceRevision:p.legacySourceRevision,fullSourceSha:p.fullSourceSha,fullSourceRevision:p.fullSourceRevision,membershipEpoch:p.membershipEpoch,activityVersion:p.activityVersion,...(prepareOnly===true?{preparedOnly:true,meetingType:type,dayStart:anchor.day_start,...(independentAppointmentsRequired?{independentAppointmentsRequired:true}:{})}:{})};
  const mr=ref('attendanceMeetings/'+m),vr=ref('attendanceMeetings/'+m+'/attendanceRevisions/'+r),dr=ref('attendanceMeetingDays/'+day),ar=ref('sparkManifestVersions/'+h.manifestSha),br=ref('attendanceProjectedBatches/'+batch.sha256),lr=ref('attendanceProjectedDays/'+day);
  const [ms,vs,ds,as,bs,ls]=await tx.getAll(mr,vr,dr,ar,br,lr);
  check(!ms.exists&&!vs.exists&&!ds.exists&&(!ls.exists||prepareOnly===true&&ls.data().preparedOnly===true),'PROJECTED_MEETING_EXISTS');
  check(!ls.exists||ls.data().independentAppointmentsRequired!==true||independentAppointmentsRequired===true,'PROJECTED_INDEPENDENT_DOWNGRADE');
  if(as.exists){const a=as.data();check(a.date===day&&a.manifest_sha256===h.manifestSha&&a.day_start.isEqual(anchor.day_start),'PROJECTED_MANIFEST_COLLISION');await verifyPinnedHistoricalManifestCandidate({batch,meetingDate:day,meetingType:type,manifest:a.manifest,pinnedSha:h.manifestSha});}
  if(bs.exists)check(isDeepStrictEqual(bs.data(),batch),'PROJECTED_BATCH_COLLISION');
  const phoneRef=ref('phonePreparationDays/'+day);
  if(phoneEnvelopeOnly){
   check(prepareOnly&&independentAppointmentsRequired,'PHONE_INDEPENDENT_DAY_REQUIRED');
   const prior=(await tx.get(phoneRef)).data();
   const next={binding,appointmentRevision:typed.revision,appointmentOperation:typed.lastOperationId};
   if(!isDeepStrictEqual(prior,next))tx.set(phoneRef,next);
  }
  if(!as.exists)tx.create(ar,anchor);if(!bs.exists)tx.create(br,batch);
  if(prepareOnly===true){if(!phoneEnvelopeOnly){if(!ls.exists)tx.create(lr,binding);else if(!isDeepStrictEqual(ls.data(),binding))tx.set(lr,binding);}return {day,meetingType:type,receiptId,projectionSha:batch.sha256,fullSourceSha:p.fullSourceSha,fullSourceRevision:p.fullSourceRevision,manifestSha:h.manifestSha,preparedOnly:true,independentAppointmentsRequired,activationAllowed:false};}
  tx.create(lr,binding);
  tx.create(mr,{meeting_id:m,meeting_date:day,meeting_type:type,active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:null});
  tx.create(vr,{meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',version:0,item_document_count:0,source_sha256:batch.sha256,roster_ids:h.manifest.roster_ids,seat_ids:h.manifest.seat_ids,selected_modes:modes,lock_contract:'spark-lock-v1',approved_manifest_sha256:h.manifestSha,approved_manifest_day:day,projected_source_receipt_id:receiptId,projected_legacy_source_sha256:p.legacySourceSha,projected_legacy_source_revision:p.legacySourceRevision});
  tx.create(dr,{date:day,meeting_type:type,source_sha256:batch.sha256,meeting_id:m,revision_id:r});
  tx.update(ref('sparkSourceActivity/current'),{active_meeting_id:m,active_revision_id:r,version:p.activityVersion+1});
  return {meetingId:m,revisionId:r,sourceSha:batch.sha256,manifestSha:h.manifestSha,receiptId,activationAllowed:false};
 });
}

export async function publishProjectedDayLab(args){return provisionProjectedMeetingLab({...args,prepareOnly:true});}
