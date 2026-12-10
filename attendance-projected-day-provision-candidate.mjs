// Direct client provisioning using a previously trusted, immutable day approval.
// No client publishing authority, no server endpoint on the meeting day.
import {appointmentDayKey} from './atasst-typed-appointment-candidate.mjs';
import {verifyPinnedHistoricalManifestCandidate} from './attendance-historical-manifest-candidate.mjs';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const check=(x,c)=>{if(!x)throw Error(c)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const exact=(a,b)=>a&&Object.keys(a).length===Object.keys(b).length&&Object.entries(b).every(([k,v])=>same(a[k],v));
export function createProjectedDayProvisionCandidate({db,sdk,getUid,sessionValid,enabled=false,registeredSource=false}={}){
 const {doc,getDocFromServer,runTransaction}=sdk;
 const guard=u=>check(enabled===true&&id(u)&&getUid()===u&&sessionValid(u),'PROJECTED_CLIENT_NOT_AUTHORIZED');
 const read=s=>{check(s.metadata?.fromCache===false&&!s.metadata.hasPendingWrites,'PROJECTED_UNVERIFIED_READ');return s.exists()?s.data():null;};
 const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 const ref=(...p)=>doc(db,...p);
 const approvalRef=d=>ref('attendanceProjectedDays',d),sourceRef=ref('sourceImportState','current'),epochRef=ref('sparkMembershipEpoch','current'),gateRef=ref('sparkSourceActivity','current'),workRef=ref('excelReferenceLab','current');
 const registeredRef=day=>ref('phonePreparationDays',day),talkRef=ref('publicTalkState','current');
 const typedRef=p=>ref('typedAppointmentDaysLab',appointmentDayKey(p.fullSourceSha,p.day)),pinRef=day=>ref('attendanceAppointmentPinsLab',day);
 function appointmentPin(p,work,t){
  if(t===null){check(p.independentAppointmentsRequired!==true,'PROJECTED_INDEPENDENT_DAY_REQUIRED');return null;}
  check(t.schema==='atasst-typed-appointment-day-lab-v1'&&t.day===p.day&&t.meetingType===p.meetingType&&t.sourceSha===p.fullSourceSha&&t.sourceRevision===p.fullSourceRevision&&t.membershipEpoch===p.membershipEpoch&&Number.isSafeInteger(t.revision)&&t.revision>=0&&t.revision<=300&&(t.revision===0?t.lastOperationId===null:id(t.lastOperationId))&&Number.isSafeInteger(work.talkRevision)&&work.talkRevision>=1,'PROJECTED_APPOINTMENT_PIN_INVALID');
  return {schema:'atasst-meeting-appointment-pin-lab-v1',day:p.day,meetingId:p.meetingId,sourceSha:p.fullSourceSha,sourceRevision:p.fullSourceRevision,talkRevision:work.talkRevision,membershipEpoch:p.membershipEpoch,revision:t.revision,lastOperationId:t.lastOperationId};
 }
 function valid(p,day,source,epoch,work){
  check(p?.schema==='atasst-projected-meeting-lab-v1'&&p.preparedOnly===true&&p.day===day&&p.meetingId==='meeting-'+day&&p.revisionId==='rev-1'&&typeof p.meetingType==='string'&&p.meetingType.trim()===p.meetingType&&p.meetingType.length>0&&p.dayStart?.toMillis?.()===Date.parse(day+'T00:00:00+09:00')&&[p.receiptId,p.projectionSha,p.manifestSha,p.fullSourceSha,p.legacySourceSha].every(sha)&&Number.isSafeInteger(p.fullSourceRevision)&&p.fullSourceRevision>=1&&Number.isSafeInteger(p.legacySourceRevision)&&p.legacySourceRevision>=1,'PROJECTED_APPROVAL_INVALID');
  check(source?.sha256===p.legacySourceSha&&source.revision===p.legacySourceRevision&&epoch?.schema==='spark-membership-epoch-v1'&&epoch.version===p.membershipEpoch,'PROJECTED_APPROVAL_STALE');
  check(work?.sourceSha===p.fullSourceSha&&work.sourceRevision===p.fullSourceRevision,'PROJECTED_WORK_SOURCE_STALE');
 }
 async function registeredWork(day,p,u){
  const [a,t,w,g]=await Promise.all([registeredRef(day),talkRef,workRef,gateRef].map(async x=>read(await getDocFromServer(x))));guard(u);
  check(!w&&a?.sourceMode==='MASTER_REGISTERED'&&same(a.binding,p)&&t?.sha256===a.talkSha&&t.revision===a.talkRevision&&t.source_sha256===p.fullSourceSha&&t.source_revision===p.fullSourceRevision&&p.fullSourceSha===p.legacySourceSha&&p.fullSourceRevision===p.legacySourceRevision&&g?.version===p.activityVersion&&g.active_meeting_id===null&&g.active_revision_id===null,'PROJECTED_REGISTERED_SOURCE_STALE');
  return {sourceSha:t.source_sha256,sourceRevision:t.source_revision,talkRevision:t.revision};
 }
 async function load(day,u){
  guard(u);check(validDay(day),'PROJECTED_DATE_INVALID');
  const p=read(await getDocFromServer(approvalRef(day)));guard(u);
  if(!p)return null;
  const [source,epoch,work,a,b]=await Promise.all([sourceRef,epochRef,workRef,ref('sparkManifestVersions',p.manifestSha),ref('attendanceProjectedBatches',p.projectionSha)].map(async x=>read(await getDocFromServer(x))));guard(u);
  const effectiveWork=registeredSource?await registeredWork(day,p,u):work;
  valid(p,day,source,epoch,effectiveWork);
  check(a?.schema==='spark-approved-day-lab-v1'&&a.date===day&&a.manifest_sha256===p.manifestSha&&a.day_start?.toMillis?.()===p.dayStart.toMillis()&&b?.sha256===p.projectionSha,'PROJECTED_APPROVED_BATCH_MISSING');
  const h=(await verifyPinnedHistoricalManifestCandidate({batch:b,meetingDate:day,meetingType:p.meetingType,manifest:a.manifest,pinnedSha:p.manifestSha})).manifest;guard(u);
  const [again,latestSource,latestEpoch,latestWork]=await Promise.all([approvalRef(day),sourceRef,epochRef,workRef].map(async z=>read(await getDocFromServer(z))));guard(u);
  const effectiveLatestWork=registeredSource?await registeredWork(day,p,u):latestWork;
  valid(again,day,latestSource,latestEpoch,effectiveLatestWork);check(same(p,again),'PROJECTED_APPROVAL_CHANGED');
  const typed=read(await getDocFromServer(typedRef(p)));guard(u);
  return {p,a,h,appointmentPin:appointmentPin(p,effectiveLatestWork,typed)};
 }
 const publicView=(p,pin)=>({appointmentPin:pin,day:p.day,meetingType:p.meetingType,receiptId:p.receiptId,fullSourceSha:p.fullSourceSha,fullSourceRevision:p.fullSourceRevision,projectionSha:p.projectionSha});
 async function inspect(day){const u=getUid?.();const x=await load(day,u);return x?publicView(x.p,x.appointmentPin):null;}
 async function provision({meetingDate:day,meetingType,selectedModes,expectedReceiptId,expectedFullSourceSha,expectedFullSourceRevision,expectedAppointmentPin=null}){
  const u=getUid?.();guard(u);check(validDay(day)&&day===new Date(Date.now()+9*3600000).toISOString().slice(0,10),'PROJECTED_TODAY_ONLY');
  check(Array.isArray(selectedModes)&&selectedModes.length>=1&&selectedModes.length<=3&&new Set(selectedModes).size===selectedModes.length&&selectedModes.every(x=>[1,2,3].includes(x)),'INVALID_SELECTED_MODES');
  const x=await load(day,u);check(x,'PROJECTED_APPROVAL_MISSING');const {p,a,h,appointmentPin:pin}=x;check(same(pin,expectedAppointmentPin),'PROJECTED_APPOINTMENT_PIN_CHANGED');
  check(p.receiptId===expectedReceiptId&&p.fullSourceSha===expectedFullSourceSha&&p.fullSourceRevision===expectedFullSourceRevision&&p.meetingType===meetingType,'PROJECTED_APPROVAL_CHANGED');
  const m=p.meetingId,r=p.revisionId,mr=ref('attendanceMeetings',m),vr=ref('attendanceMeetings',m,'attendanceRevisions',r),dr=ref('attendanceMeetingDays',day),modes=[...selectedModes].sort((a,b)=>a-b);
  const meet={meeting_id:m,meeting_date:day,meeting_type:meetingType,active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:null};
  const revision={meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',version:0,item_document_count:0,source_sha256:p.projectionSha,roster_ids:[...h.roster_ids],seat_ids:[...h.seat_ids],selected_modes:modes,lock_contract:'spark-lock-v1',approved_manifest_sha256:p.manifestSha,approved_manifest_day:day,projected_source_receipt_id:p.receiptId,projected_legacy_source_sha256:p.legacySourceSha,projected_legacy_source_revision:p.legacySourceRevision};
  const pointer={date:day,meeting_type:meetingType,source_sha256:p.projectionSha,meeting_id:m,revision_id:r};
  if(registeredSource){
   // All five writes are coupled by Rules. The transaction only reads the
   // activity gate; the server checks current linked day, source, epoch,
   // reviewed appointment pin and freshness of the meeting in the same commit.
   await runTransaction(db,async tx=>{
    guard(u);const gs=await tx.get(gateRef),g=gs.data();
    check(g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===null&&g.active_revision_id===null&&g.version===p.activityVersion&&pin,'PROJECTED_REGISTERED_SOURCE_STALE');
    guard(u);tx.set(pinRef(day),pin);tx.set(mr,meet);tx.set(vr,revision);tx.set(dr,pointer);tx.update(gateRef,{active_meeting_id:m,active_revision_id:r,version:g.version+1});
   });
  }else await runTransaction(db,async tx=>{
   guard(u);const [ps,ss,es,ws,gs,as,ms,vs,ds,ts,aps]=await Promise.all([approvalRef(day),sourceRef,epochRef,workRef,gateRef,ref('sparkManifestVersions',p.manifestSha),mr,vr,dr,typedRef(p),pinRef(day)].map(z=>tx.get(z)));
   valid(ps.data(),day,ss.data(),es.data(),ws.data());check(same(ps.data(),p)&&same(as.data(),a),'PROJECTED_APPROVAL_CHANGED');
   check(!ms.exists()&&!vs.exists()&&!ds.exists(),'PROJECTED_MEETING_EXISTS');const g=gs.data();
   check(g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===null&&g.active_revision_id===null&&Number.isSafeInteger(g.version),'SOURCE_ACTIVITY_BUSY');
   check(!aps.exists()&&same(appointmentPin(p,ws.data(),ts.exists()?ts.data():null),pin),'PROJECTED_APPOINTMENT_PIN_CHANGED');
   guard(u);if(pin)tx.set(pinRef(day),pin);tx.set(mr,meet);tx.set(vr,revision);tx.set(dr,pointer);tx.update(gateRef,{active_meeting_id:m,active_revision_id:r,version:g.version+1});
  });
  try{const [mm,vv,dd,pp]=await Promise.all([mr,vr,dr,pinRef(day)].map(async z=>read(await getDocFromServer(z))));guard(u);check(exact(mm,meet)&&exact(vv,revision)&&exact(dd,pointer)&&(pin?exact(pp,pin):pp===null),'PROJECTED_PROVISION_UNKNOWN');}catch{throw Error('PROJECTED_PROVISION_UNKNOWN');}
  return {state:'CREATED',meetingId:m,revisionId:r,sourceSha:p.projectionSha,official:false};
 }
 return Object.freeze({inspect,provision});
}
