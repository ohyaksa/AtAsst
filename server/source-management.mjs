import {assertBootstrapMutationAllowed} from './bootstrap-mutation-fence.mjs';
import {requireCurrentSession} from './account-session.mjs';
// Isolated server candidate for appointment edits, scoped policy, and immutable source restore.
import {createHash} from 'node:crypto';
import '../real-source-103.js';
const check=(ok,c)=>{if(!ok)throw Error(c);};
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const digest=s=>createHash('sha256').update(s).digest('hex');
const state='sourceImportState/current',batch=h=>'sourceImportBatches/'+h;
export function createSourceManagement({repository,verifyToken,clock=()=>new Date()}){
 async function withActor(token,capability,fn){
  const actor=await verifyToken(token);check(id(actor?.uid),'IDENTITY_REQUIRED');
  return repository.transaction(async tx=>{
   const account=await tx.get('userAccounts/'+actor.uid);check(account?.account_status==='ACTIVE'&&id(account.person_id),'ACTIVE_ACCOUNT_REQUIRED');
   const person=await tx.get('people/'+account.person_id);
   check(person?.is_active===true&&person.user_account_uid===actor.uid&&!account.must_change_password,'ACCOUNT_LINK_REQUIRED');
   requireCurrentSession(account,actor.auth_time);
   if(account.role==='MASTER_ADMIN')check(actor.firebase?.sign_in_provider==='google.com','MASTER_PROVIDER_REQUIRED');
   else{
    check(capability==='appointments'&&account.role==='ADMIN'&&actor.firebase?.sign_in_provider==='password','MASTER_REQUIRED');
    check((await tx.get('appointmentPermissions/'+actor.uid))?.allow===true,'APPOINTMENT_PERMISSION_REQUIRED');
   }
   return fn(tx,actor.uid);
  });
 }
 async function setAppointmentPermission({token,targetUid,allow,expectedVersion}){
  check(id(targetUid)&&typeof allow==='boolean'&&Number.isSafeInteger(expectedVersion)&&expectedVersion>=0,'INVALID_PERMISSION');
  return withActor(token,'manage',async(tx,uid)=>{
   await assertBootstrapMutationAllowed(tx);
   const path='appointmentPermissions/'+targetUid,[a,old]=await tx.getMany(['userAccounts/'+targetUid,path]);
   check(a?.role==='ADMIN'&&(old?.version??0)===expectedVersion,'STALE_PERMISSION');
   const data={allow,version:expectedVersion+1,updated_by:uid,updated_at:clock()};
   if(old)tx.update(path,data);else tx.create(path,data);
   tx.create(path+'/versions/'+data.version,data);return {version:data.version};
  });
 }
 async function inspectAppointmentPermission({token,targetUid}){
  check(id(targetUid),'INVALID_PERMISSION');
  return withActor(token,'manage',async tx=>{
   const [account,permission]=await tx.getMany(['userAccounts/'+targetUid,'appointmentPermissions/'+targetUid]);
   check(account?.role==='ADMIN','ADMIN_REQUIRED');
   return {allow:permission?.allow??false,version:permission?.version??0};
  });
 }
 async function versions({token}){
  return withActor(token,'manage',async tx=>{
   const pointer=await tx.get(state),rows=await tx.list('sourceImportBatches',500);
   return rows.map(r=>{
    check(hash(r.id)&&r.data.sha256===r.id,'INVALID_BATCH_KEY');
    const stamp=r.data.created_at,ms=stamp?.toMillis?.()??stamp?.getTime?.();
    return {sha256:r.id,current:r.id===pointer?.sha256,created_ms:Number.isFinite(ms)?ms:null};
   }).sort((a,b)=>(b.created_ms??0)-(a.created_ms??0)||a.sha256.localeCompare(b.sha256));
  });
 }
 async function modify(req,restore){
  check(hash(req.expectedSha)&&Number.isSafeInteger(req.expectedRevision)&&req.expectedRevision>0&&id(req.operationId),'INVALID_SOURCE_REQUEST');
  const why=typeof req.reason==='string'?req.reason.trim():'';
  check(why&&why.length<=300,'REASON_REQUIRED');
  const edit=req.appointment;
  if(restore)check(hash(req.sha256),'INVALID_RESTORE_HASH');
  else check(edit&&id(edit.person_id)&&typeof edit.assignment_text==='string'&&edit.assignment_text.trim()&&edit.assignment_text.length<=2000&&Number.isSafeInteger(edit.source_row)&&edit.source_row>0&&Number.isSafeInteger(edit.source_column)&&edit.source_column>0&&typeof edit.date==='string'&&typeof edit.meeting_type==='string','INVALID_APPOINTMENT');
  const fields=restore?null:Object.fromEntries(['person_id','assignment_text','date','meeting_type','source_row','source_column'].map(k=>[k,edit[k]]));
  const intent=digest(JSON.stringify([req.expectedSha,req.expectedRevision,why,restore?req.sha256:fields]));
  return withActor(req.token,restore?'manage':'appointments',async(tx,uid)=>{
   await assertBootstrapMutationAllowed(tx);
   const eventPath='sourceManagementEvents/'+req.operationId,[ptr,event]=await tx.getMany([state,eventPath]);
   if(event){check(event.actor===uid&&event.intent===intent,'OPERATION_ID_CONFLICT');return {revision:event.revision,sha256:event.sha256,replayed:true};}
   check(ptr?.revision===req.expectedRevision&&ptr.sha256===req.expectedSha,'STALE_SOURCE_POINTER');
   const current=await tx.get(batch(ptr.sha256));check(current?.sha256===ptr.sha256,'SOURCE_BATCH_MISMATCH');
   const source=await globalThis.AtRealSource103.decode(current);
   // Changing the source pointer invalidates the binding on any open attendance session.
   const meetings=await tx.list('attendanceMeetings',500);
   for(const m of meetings){
    check(m.data.meeting_id===m.id&&id(m.data.active_revision_id)&&!m.data.pending_revision_id,'ATTENDANCE_IN_PROGRESS');
    const active=await tx.get('attendanceMeetings/'+m.id+'/attendanceRevisions/'+m.data.active_revision_id);
    check(active?.state==='CLOSED','ATTENDANCE_IN_PROGRESS');
   }
   let nextSha=req.sha256;
   if(restore){
    const historical=await tx.get(batch(nextSha));check(historical?.sha256===nextSha,'BACKUP_MISSING');
    const next=await globalThis.AtRealSource103.decode(historical);
    for(const [list,key] of [['people','person_id'],['seats','seat_id']]){
     const ids=new Set(next[list].map(x=>x[key]));check(source[list].every(x=>ids.has(x[key])),'RESTORE_WOULD_REMOVE_IDENTIFIERS');
    }
   }else{
    check(source.meeting_dates.some(d=>d.date===edit.date&&d.meeting_type===edit.meeting_type)&&source.people.some(p=>p.person_id===edit.person_id),'APPOINTMENT_REFERENCE_MISSING');
    const matches=source.appointments.filter(x=>x.date===edit.date&&x.meeting_type===edit.meeting_type&&x.source_row===edit.source_row&&x.source_column===edit.source_column);
    check(matches.length<=1,'AMBIGUOUS_APPOINTMENT');
    if(matches.length)Object.assign(matches[0],fields);else source.appointments.push(fields);
    const payload_json=JSON.stringify(source);nextSha=digest(payload_json);
    const next={schema:current.schema,sha256:nextSha,payload_json};await globalThis.AtRealSource103.decode(next);
    const existing=await tx.get(batch(nextSha));
    if(existing)check(existing.payload_json===payload_json&&existing.sha256===nextSha,'HISTORICAL_BATCH_MISMATCH');
    else tx.create(batch(nextSha),{...next,created_by:uid,created_at:clock()});
   }
   const revision=ptr.revision+1;
   tx.update(state,{revision,sha256:nextSha,updated_by:uid,updated_at:clock()});
   tx.create(eventPath,{actor:uid,intent,reason:why,kind:restore?'RESTORE':'APPOINTMENT',previous_sha256:ptr.sha256,sha256:nextSha,revision});
   return {revision,sha256:nextSha,replayed:false};
  });
 }
 return {versions,inspectAppointmentPermission,setAppointmentPermission,saveAppointment:r=>modify(r,false),restore:r=>modify(r,true)};
}
