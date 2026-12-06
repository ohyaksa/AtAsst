import {requireCurrentSession} from './account-session.mjs';
/* Trusted initial meeting provisioner. Explicit selected modes, no attendance creation.
 * Default OFF; use only in approved runtime. No client access to provisioning paths.
 */
import {createHash} from 'node:crypto';
import {bindingFromSource,validateBinding} from '../attendance-mode-store.mjs';
const check=(x,c)=>{if(!x)throw Error(c);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const sha=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&JSON.stringify(a)===JSON.stringify(b);
export function createMeetingProvisioner({repository,verifyToken,clock=()=>new Date(),enabled=false}){
 check(typeof repository?.transaction==='function'&&typeof verifyToken==='function','TRUSTED_ADAPTER_REQUIRED');
 async function execute(req,write){
  const {meetingDate,meetingType,selectedModes,expectedSourceSha,expectedSourceRevision}=req;
  check(enabled===true,'PROVISION_NOT_ENABLED');
  check(date(meetingDate)&&typeof meetingType==='string'&&meetingType.trim()===meetingType&&meetingType.length>0&&meetingType.length<=100,'INVALID_MEETING');
  check(Array.isArray(selectedModes)&&selectedModes.length>0&&selectedModes.length<=3&&new Set(selectedModes).size===selectedModes.length&&selectedModes.every(n=>[1,2,3].includes(n)),'INVALID_SELECTED_MODES');
  check(digest(expectedSourceSha)&&Number.isSafeInteger(expectedSourceRevision)&&expectedSourceRevision>=1,'EXPECTED_SOURCE_REQUIRED');
  const token=await verifyToken(req.token);check(id(token?.uid)&&token.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');
  const uid=token.uid,now=clock();check(now instanceof Date&&!Number.isNaN(now.getTime()),'INVALID_CLOCK');
  check(meetingDate===new Date(now.getTime()+9*3600000).toISOString().slice(0,10),'PROVISION_TODAY_ONLY');
  const modes=[...selectedModes].sort(),mid='meeting-'+meetingDate,rid='rev-1',mp='attendanceMeetings/'+mid,rp=mp+'/attendanceRevisions/'+rid,dp='attendanceMeetingDays/'+meetingDate;
  return repository.transaction(async tx=>{
   const [account,pointer,m,v,d]=await tx.getMany(['userAccounts/'+uid,'sourceImportState/current',mp,rp,dp]);
   check(account?.role==='MASTER_ADMIN'&&account.account_status==='ACTIVE'&&id(account.person_id),'MASTER_REQUIRED');requireCurrentSession(account,token.auth_time);
   const owner=await tx.get('people/'+account.person_id);check(owner?.is_active===true&&owner.user_account_uid===uid,'MASTER_LINK_INVALID');
   check(pointer?.sha256===expectedSourceSha&&pointer.revision===expectedSourceRevision,'STALE_SOURCE_POINTER');
   const batch=await tx.get('sourceImportBatches/'+expectedSourceSha);
   check(batch?.schema==='atasst-private-source-v1'&&batch.sha256===expectedSourceSha&&typeof batch.payload_json==='string'&&sha(batch.payload_json)===expectedSourceSha,'INVALID_SOURCE_BATCH');
   const source=JSON.parse(batch.payload_json);check(source.schema==='atasst-private-source-v1'&&Array.isArray(source.meeting_dates),'INVALID_SOURCE_SCHEMA');
   const day=source.meeting_dates.filter(x=>x.date===meetingDate);
   check(day.length===1&&day[0].meeting_type===meetingType,'SCHEDULE_MISSING_OR_AMBIGUOUS');
   const binding=bindingFromSource(source,expectedSourceSha,modes);
   const meeting={meeting_id:mid,meeting_date:meetingDate,meeting_type:meetingType,active_revision_id:rid,pending_revision_id:null,latest_finalized_revision_id:null};
   const revision={meeting_id:mid,revision_id:rid,revision_no:1,state:'OPEN',version:0,source_sha256:expectedSourceSha,roster_ids:[...binding.personIds],seat_ids:[...binding.seatIds],selected_modes:modes,item_document_count:0};
   const dayPointer={date:meetingDate,meeting_type:meetingType,source_sha256:expectedSourceSha,meeting_id:mid,revision_id:rid};
   if(m||v||d){
    check(m&&v&&d&&Object.entries(meeting).every(([k,val])=>m[k]===val)&&v.meeting_id===mid&&v.revision_id===rid&&v.revision_no===1&&v.state==='OPEN'&&v.version===0&&same(v.selected_modes,modes)&&Object.entries(dayPointer).every(([k,val])=>d[k]===val),'EXISTING_MEETING_CONFLICT');
    validateBinding(binding,v);return {state:'EXISTS',meetingId:mid,revisionId:rid,personCount:binding.personIds.length,seatCount:binding.seatIds.length,modes};
   }
   // Deterministic paths and trusted unique date pointer only. Legacy/alternate IDs must
   // be independently excluded by the release inventory before live execution.
   const result={state:write?'CREATED':'READY',meetingId:mid,revisionId:rid,personCount:binding.personIds.length,seatCount:binding.seatIds.length,modes};
   if(write){const at=now.toISOString();tx.create(mp,{...meeting,created_by:uid,created_at:at});tx.create(rp,{...revision,created_by:uid,created_at:at});tx.create(dp,dayPointer);}
   return result;
  });
 }
 return Object.freeze({preview:req=>execute(req,false),create:req=>execute(req,true)});
}
