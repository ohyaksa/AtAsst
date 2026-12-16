// Read-only independent reproduction of a protected day proposal. Demo only.
// A successful comparison does not authorize publication or replace Rules.
import {createPublicTalkReaderCandidate} from './atasst-public-talk-ui-candidate.mjs';
import {createDirectReferenceReaderCandidate} from './atasst-reference-direct-reader-candidate.mjs';
import {buildDayDisplay} from './atasst-day-display-candidate.mjs';
import {projectAttendanceSourceCandidate} from './attendance-source-projection-candidate.mjs';
import {buildHistoricalManifestCandidate} from './attendance-historical-manifest-candidate.mjs';
import {reconstructTypedAppointmentDay} from './atasst-typed-appointment-replay-candidate.mjs';
import {appointmentClaim} from './atasst-typed-appointment-candidate.mjs';
import {isLegacyPublicTalkAssignment} from './atasst-final-excel-candidate.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code);};
const same=(a,b)=>{
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 if(typeof a.isEqual==='function')return a.isEqual(b);
 return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
};
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),b=>b.toString(16).padStart(2,'0')).join('');
async function reproduce({db,sdk,day,uid,stillCurrent=()=>true,requirePublished,registeredSource=false}){
 const guard=()=>check(db.app.options.projectId==='demo-atasst-draft-010'&&typeof uid==='string'&&stillCurrent(),'PHONE_PROJECTION_REVIEW_DISABLED');
 const read=async(...path)=>{guard();const d=await sdk.getDocFromServer(sdk.doc(db,...path));guard();check(!d.metadata.fromCache&&!d.metadata.hasPendingWrites,'PHONE_PROJECTION_UNVERIFIED');return d.data();};
 const list=async(max,...path)=>{guard();const q=await sdk.getDocsFromServer(sdk.query(sdk.collection(db,...path),sdk.limit(max+1)));guard();check(!q.metadata.fromCache&&!q.metadata.hasPendingWrites&&q.size<=max,'PHONE_PROJECTION_INVENTORY_LIMIT');return q.docs.map(d=>({id:d.id,data:d.data()}));};
 const many=async(items,fn)=>{const out=[];for(let i=0;i<items.length;i+=12)out.push(...await Promise.all(items.slice(i,i+12).map(fn)));return out;};
 guard();check(/^\d{4}-\d{2}-\d{2}$/.test(day),'PHONE_PROJECTION_DATE');
 const readSource=async()=>{const p=await read('sourceImportState','current');check(p?.sha256&&Number.isSafeInteger(p.revision)&&p.revision>0,'PHONE_REGISTERED_SOURCE_POINTER');const raw=await read('sourceImportBatches',p.sha256);check(raw?.sha256===p.sha256,'PHONE_REGISTERED_SOURCE_BATCH');return {sha256:p.sha256,revision:p.revision,raw,data:await globalThis.AtRealSource103.decode(raw)};};
 const readRegistration=async()=>{const [c,a,physical]=await Promise.all([read('phonePreparationState','bootstrap'),read('phonePreparationAuthority','current'),read('excelReferenceLab','current')]);check(c?.ready===true&&c.job===a?.job&&a?.reviewMode==='MASTER_SELF'&&physical===undefined,'PHONE_REGISTERED_SOURCE_NOT_READY_OR_MIXED');return {cursor:c,authority:a};};
 const initial=registeredSource?await readRegistration():null;
 const selfOwner=registeredSource&&initial.authority.actorUid===uid&&initial.authority.reviewerUid===uid;
 if(!selfOwner){const designation=await read('phonePreparationReviewers',uid);check(designation?.enabled===true,'PHONE_PROJECTION_REVIEWER_REQUIRED');}
 const reader=registeredSource?createPublicTalkReaderCandidate({db,sdk,enabled:true,getUid:()=>uid,sessionValid:u=>u===uid&&stillCurrent(),readSource}):createDirectReferenceReaderCandidate({db,sdk,enabled:true,session:()=>({uid,same:stillCurrent})});
 const [snapshot,legacy,epoch,gate,envelope,groups,history]=await Promise.all([reader.load(),read('sourceImportState','current'),read('sparkMembershipEpoch','current'),read('sparkSourceActivity','current'),read('phonePreparationDays',day),list(150,'groups'),list(2000,'personGroupMemberships')]);
 const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),dates=snapshot.source.meeting_dates.filter(d=>d.date===day),meetingType=dates[0]?.meeting_type;
 check(day>=today&&dates.length===1&&typeof meetingType==='string'&&/^[a-f0-9]{64}$/.test(legacy?.sha256)&&Number.isSafeInteger(legacy.revision)&&legacy.revision>0&&epoch?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(epoch.version)&&epoch.version>=0&&gate?.schema==='spark-source-activity-v1'&&Number.isSafeInteger(gate.version)&&gate.version>=0&&gate.active_meeting_id===null&&gate.active_revision_id===null,'PHONE_PROJECTION_FENCE');
 check(!(await read('attendanceMeetingDays',day)),'PHONE_PROJECTION_EXISTING_MEETING');
 const plan=await projectAttendanceSourceCandidate({fullRaw:snapshot.sourceState.raw,meetingDate:day,meetingType});
 const manifest=await buildHistoricalManifestCandidate({batch:plan.raw,meetingDate:day,meetingType,groupDocs:groups,membershipDocs:history,inventoryComplete:true});
 const provenance={fullSourceSha:snapshot.sourceState.sha256,fullSourceRevision:snapshot.sourceState.revision,legacySourceSha:legacy.sha256,legacySourceRevision:legacy.revision,membershipEpoch:epoch.version,activityVersion:gate.version,meetingDate:day,meetingType,projectionSha:plan.raw.sha256};
 const receiptId=await hash(provenance),dayStart=sdk.Timestamp.fromMillis(Date.parse(day+'T00:00:00+09:00'));
 const p={schema:'atasst-projected-meeting-lab-v1',day,meetingId:'meeting-'+day,revisionId:'rev-1',projectionSha:plan.raw.sha256,manifestSha:manifest.manifestSha,receiptId,legacySourceSha:legacy.sha256,legacySourceRevision:legacy.revision,fullSourceSha:snapshot.sourceState.sha256,fullSourceRevision:snapshot.sourceState.revision,membershipEpoch:epoch.version,activityVersion:gate.version,preparedOnly:true,meetingType,dayStart,independentAppointmentsRequired:true};
 const expectedAnchor={schema:'spark-approved-day-lab-v1',date:day,day_start:dayStart,source_revision:p.fullSourceRevision,manifest_sha256:p.manifestSha,manifest:manifest.manifest};
 const [batch,anchor,existingTyped]=await Promise.all([read('attendanceProjectedBatches',p.projectionSha),read('sparkManifestVersions',p.manifestSha),read('typedAppointmentDaysLab',p.fullSourceSha+'_'+day)]);
 if(requirePublished)check(same(batch,registeredSource?{...plan.raw,preparedDay:day}:plan.raw)&&same(anchor,expectedAnchor)&&same(envelope?.binding,p)&&existingTyped,'PHONE_PROJECTION_MISMATCH');
 const baseRows=snapshot.source.appointments.filter(a=>a.date===day),rows={},claims={},editableIds=[];
 check(baseRows.length<=100,'PHONE_PROJECTION_APPOINTMENT');
 for(const [i,row] of baseRows.entries()){
  const key='r'+i,claim=await appointmentClaim(row.person_id,row.assignment_text);
  check(!Object.hasOwn(claims,claim),'PHONE_PROJECTION_APPOINTMENT_DUPLICATE');
  rows[key]=row;claims[claim]=key;if(!isLegacyPublicTalkAssignment(row.assignment_text))editableIds.push(key);
 }
 const typed=existingTyped??{schema:'atasst-typed-appointment-day-lab-v1',day,meetingType,sourceSha:p.fullSourceSha,sourceRevision:p.fullSourceRevision,membershipEpoch:p.membershipEpoch,rosterIds:manifest.manifest.roster_ids,editableIds,rows,claims,revision:0,lastOperationId:null,appliedRevision:0};
 check(typed.membershipEpoch===p.membershipEpoch&&(!requirePublished||typed.revision===envelope.appointmentRevision&&typed.lastOperationId===envelope.appointmentOperation),'PHONE_PROJECTION_APPOINTMENT');
 const display=registeredSource?await buildDayDisplay(plan.raw,p,manifest.manifest):null;
 if(registeredSource&&requirePublished)check(same(await read('attendanceDayDisplay',p.receiptId),display),'PHONE_REGISTERED_DISPLAY_MISMATCH');
 const candidateEnvelope={binding:p,appointmentRevision:typed.revision,appointmentOperation:typed.lastOperationId,...(registeredSource?{sourceMode:'MASTER_REGISTERED',preparedBy:envelope?.preparedBy??uid,talkSha:snapshot.talkSha,talkRevision:snapshot.talkRevision}:{})};
 if(registeredSource&&requirePublished)check(same(envelope,candidateEnvelope),'PHONE_REGISTERED_REVIEW_BINDING');
 const roster=snapshot.source.people,byGroup=new Map(groups.map(g=>[g.id,g.data])),byPerson=new Map(roster.map(p=>[p.person_id,new Map()]));
 for(const h of history){const rows=byPerson.get(h.data?.person_id);if(rows){check(h.id===h.data.membership_id&&!rows.has(h.id),'PHONE_PROJECTION_HISTORY');rows.set(h.id,h.data);}}
 let total=0;
 await many(roster,async(raw)=>{
  const id=raw.person_id;
  const [person,control,projection,rows]=await Promise.all([read('people',id),read('personMembershipControls',id),read('attendanceParticipants',id),list(2000,'attendanceParticipants',id,'groupMemberships')]);
  const expected=byPerson.get(id),membership=manifest.manifest.memberships.find(m=>m.person_id===id);
  check(person?.person_id===id&&person.is_active===true&&person.display_name===raw.display_name&&control?.person_id===id&&Number.isSafeInteger(control.membership_revision)&&control.membership_revision>=0&&same(projection,{display_name:raw.display_name,is_active:true})&&membership?.group_id===raw.group_id&&(!byGroup.get(raw.group_id)?.group_name||byGroup.get(raw.group_id).group_name===raw.group_name),'PHONE_PROJECTION_CANONICAL');
  total+=rows.length;check(total<=2000&&rows.length===expected.size,'PHONE_PROJECTION_HISTORY');
  for(const row of rows){const h=expected.get(row.id);check(h&&same(row.data,{person_id:id,group_id:h.group_id,valid_from:h.valid_from,valid_to:h.valid_to}),'PHONE_PROJECTION_HISTORY');}
 });
 const replay=existingTyped?await reconstructTypedAppointmentDay({reader:{load:async()=>snapshot},typedReader:{inspect:()=>read('typedAppointmentDaysLab',p.fullSourceSha+'_'+day),readEvent:({operationId})=>read('typedAppointmentDaysLab',p.fullSourceSha+'_'+day,'events',operationId)},day,sourceSha:p.fullSourceSha,expectedRevision:typed.revision,maxEvents:300}):{verified:true};
 check(replay.verified===true,'PHONE_PROJECTION_APPOINTMENT');
 const [head,l,e,g,a,t,existing]=await Promise.all([registeredSource?reader.load():read('excelReferenceLab','current'),read('sourceImportState','current'),read('sparkMembershipEpoch','current'),read('sparkSourceActivity','current'),read('phonePreparationDays',day),read('typedAppointmentDaysLab',p.fullSourceSha+'_'+day),read('attendanceMeetingDays',day)]);
 guard();const headMatches=registeredSource?head?.sourceState?.sha256===p.fullSourceSha&&head.sourceRevision===p.fullSourceRevision&&head.talkSha===snapshot.talkSha&&head.talkRevision===snapshot.talkRevision&&same(initial,await readRegistration())&&legacy.sha256===p.fullSourceSha&&legacy.revision===p.fullSourceRevision:head?.sourceSha===p.fullSourceSha&&head.sourceRevision===p.fullSourceRevision;check(headMatches&&same(l,legacy)&&same(e,epoch)&&same(g,gate)&&same(a,envelope)&&same(t,existingTyped)&&!existing,'PHONE_PROJECTION_FENCE');
 const result={day,verified:true,sourceMode:registeredSource?'MASTER_REGISTERED':'PHYSICAL_REFERENCE',projectionSha:plan.raw.sha256,manifestSha:manifest.manifestSha,receiptId:p.receiptId,appointmentRevision:typed.revision,appointmentOperation:typed.lastOperationId,authorityVerified:false};
 return requirePublished?result:{...result,reviewOnly:true,publicationAllowed:false,batch:plan.raw,anchor:expectedAnchor,typed,envelope:candidateEnvelope,...(registeredSource?{display}:{})};
}

export const verifyPhoneDayProposal=args=>reproduce({...args,requirePublished:true});
export const buildPhoneDayCandidate=args=>reproduce({...args,requirePublished:false});
