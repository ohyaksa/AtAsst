// Disabled browser provisioning candidate; requires an independently protected day anchor.
// The client cannot create or modify the approved manifest.
import {verifyPinnedHistoricalManifestCandidate} from './attendance-historical-manifest-candidate.mjs';
import {readApprovedAnchor,sameApprovedSelection} from './attendance-manifest-version-candidate.mjs';
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const exact=(a,b)=>a&&Object.keys(a).length===Object.keys(b).length&&Object.entries(b).every(([k,v])=>same(a[k],v));
export function createSparkProvisionCandidate({db,sdk,getUid,sessionValid,enabled=false,activityGate=false,versionedAnchors=false,requireMembershipEpoch=false}={}){
 const {doc,getDocFromServer,runTransaction}=sdk??{};
 const guard=u=>check(enabled===true&&id(u)&&getUid()===u&&sessionValid(u),'PROVISION_NOT_AUTHORIZED');
 const read=s=>{check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'UNVERIFIED_READ');return s.exists()?s.data():null;};
 async function provision({meetingDate:day,meetingType,selectedModes,expectedSourceSha,expectedSourceRevision}){
  const u=getUid?.();guard(u);
  check(typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day&&typeof meetingType==='string'&&meetingType.trim()===meetingType&&meetingType.length>0&&meetingType.length<=100,'INVALID_MEETING');
  check(Array.isArray(selectedModes)&&selectedModes.length>0&&selectedModes.length<=3&&new Set(selectedModes).size===selectedModes.length&&selectedModes.every(n=>[1,2,3].includes(n)),'INVALID_SELECTED_MODES');
  check(sha(expectedSourceSha)&&Number.isSafeInteger(expectedSourceRevision)&&expectedSourceRevision>=1,'EXPECTED_SOURCE_REQUIRED');
  const m='meeting-'+day,r='rev-1',modes=[...selectedModes].sort((a,b)=>a-b);
  const sr=doc(db,'sourceImportState','current'),br=doc(db,'sourceImportBatches',expectedSourceSha),mr=doc(db,'attendanceMeetings',m),vr=doc(db,'attendanceMeetings',m,'attendanceRevisions',r),dr=doc(db,'attendanceMeetingDays',day);
  const epochRef=doc(db,'sparkMembershipEpoch','current');
  const anchorRead=async reader=>{
   const a=await readApprovedAnchor({db,doc,day,read:reader,versioned:versionedAnchors});
   if(requireMembershipEpoch){
    const e=await reader(epochRef);
    check(versionedAnchors===true&&e?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(e.version)&&e.version>=0&&a.pointer?.membership_epoch===e.version,'MEMBERSHIP_MANIFEST_STALE');
   }
   return a;
  };
  const [selection,ss,bs]=await Promise.all([anchorRead(async ref=>read(await getDocFromServer(ref))),getDocFromServer(sr),getDocFromServer(br)]);guard(u);
  const a=selection.anchor,p=read(ss),batch=read(bs);
  check(a?.schema==='spark-approved-day-lab-v1'&&a.date===day&&a.source_revision===expectedSourceRevision&&a.day_start?.toMillis?.()===Date.parse(day+'T00:00:00+09:00')&&a.manifest?.source_sha256===expectedSourceSha,'APPROVED_DAY_REQUIRED');
  check(p?.sha256===expectedSourceSha&&p.revision===expectedSourceRevision,'STALE_SOURCE_POINTER');
  const v=await verifyPinnedHistoricalManifestCandidate({batch,meetingDate:day,meetingType,manifest:a.manifest,pinnedSha:a.manifest_sha256});guard(u);
  const h=v.manifest,meeting={meeting_id:m,meeting_date:day,meeting_type:meetingType,active_revision_id:r,pending_revision_id:null,latest_finalized_revision_id:null},
   revision={meeting_id:m,revision_id:r,revision_no:1,state:'OPEN',version:0,item_document_count:0,source_sha256:expectedSourceSha,roster_ids:[...h.roster_ids],seat_ids:[...h.seat_ids],selected_modes:modes,lock_contract:'spark-lock-v1',approved_manifest_sha256:a.manifest_sha256,approved_manifest_day:day},
   pointer={date:day,meeting_type:meetingType,source_sha256:expectedSourceSha,meeting_id:m,revision_id:r};
  const gateRef=doc(db,'sparkSourceActivity','current');
  let state;try{state=await runTransaction(db,async tx=>{
   guard(u);const [aa,pp,mm,vv,dd]=await Promise.all([anchorRead(async ref=>{const s=await tx.get(ref);return s.exists()?s.data():null;}),... [sr,mr,vr,dr].map(ref=>tx.get(ref))]);
   check(sameApprovedSelection(selection,aa)&&same(aa.anchor.manifest,a.manifest),'APPROVED_DAY_CHANGED');
   check(pp.exists()&&pp.data().sha256===expectedSourceSha&&pp.data().revision===expectedSourceRevision,'STALE_SOURCE_POINTER');
   if(mm.exists()||vv.exists()||dd.exists()){
    check(mm.exists()&&vv.exists()&&dd.exists()&&exact(mm.data(),meeting)&&exact(vv.data(),revision)&&exact(dd.data(),pointer),'EXISTING_MEETING_CONFLICT');return 'EXISTS';
   }
   if(activityGate){const gs=await tx.get(gateRef),g=gs.exists()?gs.data():null;check(g?.schema==='spark-source-activity-v1'&&g.active_meeting_id===null&&g.active_revision_id===null&&Number.isSafeInteger(g.version),'SOURCE_ACTIVITY_BUSY');guard(u);tx.update(gateRef,{active_meeting_id:m,active_revision_id:r,version:g.version+1});}
   guard(u);tx.set(mr,meeting);tx.set(vr,revision);tx.set(dr,pointer);return 'CREATED';
  });}catch(err){
   // A concurrent identical bundle can be committed before Rules evaluate the
   // second transaction. Confirm from backend before returning EXISTS; never
   // retry the mutation or accept a partial/conflicting bundle.
   let matching=false;
   try{guard(u);const [fresh,aa]=await Promise.all([Promise.all([mr,vr,dr,sr].map(ref=>getDocFromServer(ref))),anchorRead(async ref=>read(await getDocFromServer(ref)))]);guard(u);const [mm,vv,dd,pp]=fresh.map(read);matching=exact(mm,meeting)&&exact(vv,revision)&&exact(dd,pointer)&&pp?.sha256===expectedSourceSha&&pp.revision===expectedSourceRevision&&sameApprovedSelection(selection,aa)&&same(aa.anchor?.manifest,a.manifest);}catch{}
   if(!matching)throw err;state='EXISTS';
  }
  try{const fresh=await Promise.all([mr,vr,dr].map(ref=>getDocFromServer(ref)));guard(u);check(fresh.map(read).every((x,i)=>exact(x,[meeting,revision,pointer][i])),'PROVISION_COMMIT_UNKNOWN');}
  catch{throw Object.assign(Error('PROVISION_COMMIT_UNKNOWN'),{code:'PROVISION_COMMIT_UNKNOWN'});}
  return {state,meetingId:m,revisionId:r,personCount:h.roster_ids.length,seatCount:h.seat_ids.length,official:false};
 }
 return Object.freeze({provision});
}
