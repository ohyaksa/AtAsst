// Read-only independent reproduction of a protected day proposal. Demo only.
// A successful comparison does not authorize publication or replace Rules.
import {createDirectReferenceReaderCandidate} from './atasst-reference-direct-reader-candidate.mjs';
import {projectAttendanceSourceCandidate} from './attendance-source-projection-candidate.mjs';
import {buildHistoricalManifestCandidate} from './attendance-historical-manifest-candidate.mjs';
import {reconstructTypedAppointmentDay} from './atasst-typed-appointment-replay-candidate.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code);};
const same=(a,b)=>{
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 if(typeof a.isEqual==='function')return a.isEqual(b);
 return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
};
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),b=>b.toString(16).padStart(2,'0')).join('');
export async function verifyPhoneDayProposal({db,sdk,day,uid,stillCurrent=()=>true}){
 const guard=()=>check(db.app.options.projectId==='demo-atasst-draft-010'&&typeof uid==='string'&&stillCurrent(),'PHONE_PROJECTION_REVIEW_DISABLED');
 const read=async(...path)=>{guard();const d=await sdk.getDocFromServer(sdk.doc(db,...path));guard();check(!d.metadata.fromCache&&!d.metadata.hasPendingWrites,'PHONE_PROJECTION_UNVERIFIED');return d.data();};
 const list=async(max,...path)=>{guard();const q=await sdk.getDocsFromServer(sdk.query(sdk.collection(db,...path),sdk.limit(max+1)));guard();check(!q.metadata.fromCache&&!q.metadata.hasPendingWrites&&q.size<=max,'PHONE_PROJECTION_INVENTORY_LIMIT');return q.docs.map(d=>({id:d.id,data:d.data()}));};
 const many=async(items,fn)=>{const out=[];for(let i=0;i<items.length;i+=12)out.push(...await Promise.all(items.slice(i,i+12).map(fn)));return out;};
 guard();check(/^\d{4}-\d{2}-\d{2}$/.test(day),'PHONE_PROJECTION_DATE');
 const designation=await read('phonePreparationReviewers',uid);check(designation?.enabled===true,'PHONE_PROJECTION_REVIEWER_REQUIRED');
 const reader=createDirectReferenceReaderCandidate({db,sdk,enabled:true,session:()=>({uid,same:stillCurrent})});
 const [snapshot,legacy,epoch,gate,envelope,groups,history]=await Promise.all([reader.load(),read('sourceImportState','current'),read('sparkMembershipEpoch','current'),read('sparkSourceActivity','current'),read('phonePreparationDays',day),list(150,'groups'),list(2000,'personGroupMemberships')]);
 const p=envelope?.binding;check(p?.day===day&&p.preparedOnly===true&&p.independentAppointmentsRequired===true&&p.fullSourceSha===snapshot.sourceState.sha256&&p.fullSourceRevision===snapshot.sourceState.revision&&p.legacySourceSha===legacy?.sha256&&p.legacySourceRevision===legacy?.revision&&p.membershipEpoch===epoch?.version&&p.activityVersion===gate?.version&&gate.active_meeting_id===null&&gate.active_revision_id===null,'PHONE_PROJECTION_FENCE');
 check(!(await read('attendanceMeetingDays',day)),'PHONE_PROJECTION_EXISTING_MEETING');
 const plan=await projectAttendanceSourceCandidate({fullRaw:snapshot.sourceState.raw,meetingDate:day,meetingType:p.meetingType});
 const manifest=await buildHistoricalManifestCandidate({batch:plan.raw,meetingDate:day,meetingType:p.meetingType,groupDocs:groups,membershipDocs:history,inventoryComplete:true});
 const provenance={fullSourceSha:p.fullSourceSha,fullSourceRevision:p.fullSourceRevision,legacySourceSha:p.legacySourceSha,legacySourceRevision:p.legacySourceRevision,membershipEpoch:p.membershipEpoch,activityVersion:p.activityVersion,meetingDate:day,meetingType:p.meetingType,projectionSha:plan.raw.sha256};
 check(await hash(provenance)===p.receiptId&&plan.raw.sha256===p.projectionSha&&manifest.manifestSha===p.manifestSha,'PHONE_PROJECTION_MISMATCH');
 const [batch,anchor,typed]=await Promise.all([read('attendanceProjectedBatches',p.projectionSha),read('sparkManifestVersions',p.manifestSha),read('typedAppointmentDaysLab',p.fullSourceSha+'_'+day)]);
 check(same(batch,plan.raw)&&anchor?.manifest_sha256===p.manifestSha&&anchor.date===day&&anchor.source_revision===p.fullSourceRevision&&same(anchor.day_start,p.dayStart)&&same(anchor.manifest,manifest.manifest),'PHONE_PROJECTION_MISMATCH');
 check(typed?.membershipEpoch===p.membershipEpoch&&typed.revision===envelope.appointmentRevision&&typed.lastOperationId===envelope.appointmentOperation,'PHONE_PROJECTION_APPOINTMENT');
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
 const replay=await reconstructTypedAppointmentDay({reader:{load:async()=>snapshot},typedReader:{inspect:()=>read('typedAppointmentDaysLab',p.fullSourceSha+'_'+day),readEvent:({operationId})=>read('typedAppointmentDaysLab',p.fullSourceSha+'_'+day,'events',operationId)},day,sourceSha:p.fullSourceSha,expectedRevision:typed.revision,maxEvents:300});
 check(replay.verified===true,'PHONE_PROJECTION_APPOINTMENT');
 const [head,l,e,g,a,t,existing]=await Promise.all([read('excelReferenceLab','current'),read('sourceImportState','current'),read('sparkMembershipEpoch','current'),read('sparkSourceActivity','current'),read('phonePreparationDays',day),read('typedAppointmentDaysLab',p.fullSourceSha+'_'+day),read('attendanceMeetingDays',day)]);
 guard();check(head?.sourceSha===p.fullSourceSha&&head.sourceRevision===p.fullSourceRevision&&same(l,legacy)&&same(e,epoch)&&same(g,gate)&&same(a,envelope)&&same(t,typed)&&!existing,'PHONE_PROJECTION_FENCE');
 return {day,verified:true,projectionSha:plan.raw.sha256,manifestSha:manifest.manifestSha,receiptId:p.receiptId,appointmentRevision:typed.revision,authorityVerified:false};
}
