// Disabled, isolated recovery for a NONOFFICIAL LOCKED_REVIEW only.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
export function createLockRecoveryCandidate({db,sdk,getUid,sessionValid,enabled=false}={}){
 const {doc,runTransaction,getDocFromServer,serverTimestamp,deleteField}=sdk??{};
 const guard=u=>check(enabled===true&&id(u)&&getUid()===u&&sessionValid(u),'RECOVERY_NOT_AUTHORIZED');
 const read=s=>{check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'UNVERIFIED_READ');return s.exists()?s.data():null;};
 async function abort({meetingId:m,revisionId:r,operationId:a,version,reason}){
  const u=getUid?.();guard(u);
  check(id(m)&&id(r)&&id(a)&&Number.isSafeInteger(version)&&version>0&&['INCOMPLETE_INPUT','REVIEW_CANCELLED'].includes(reason),'INVALID_RECOVERY_REQUEST');
  const vr=doc(db,'attendanceMeetings',m,'attendanceRevisions',r),ar=doc(db,'attendanceMeetings',m,'attendanceRevisions',r,'reviewAborts',a);
  const exact=(x,v)=>x?.meeting_id===m&&x.revision_id===r&&x.lock_operation_id===a&&x.locked_version===version&&x.open_version===version+1&&x.source_sha256===v.source_sha256&&x.aborted_by===u&&x.reason===reason;
  await runTransaction(db,async tx=>{
   guard(u);const [vs,as]=await Promise.all([tx.get(vr),tx.get(ar)]),v=vs.exists()?vs.data():null,x=as.exists()?as.data():null;
   check(v?.lock_contract==='spark-lock-v1'&&v.meeting_id===m&&v.revision_id===r,'RECOVERY_CONTRACT_REQUIRED');
   if(x){check(v.state==='OPEN'&&v.version===version+1&&exact(x,v),'STALE_RECOVERY');return;}
   check(v.state==='LOCKED_REVIEW'&&v.version===version&&v.lock_operation_id===a,'STALE_RECOVERY');
   guard(u);tx.set(ar,{meeting_id:m,revision_id:r,lock_operation_id:a,locked_version:version,open_version:version+1,source_sha256:v.source_sha256,aborted_by:u,aborted_at:serverTimestamp(),reason});
   tx.update(vr,{state:'OPEN',version:version+1,lock_operation_id:deleteField(),locked_by:deleteField(),locked_at:deleteField()});
  });
  try{
   const [vs,as]=await Promise.all([getDocFromServer(vr),getDocFromServer(ar)]);guard(u);const v=read(vs),x=read(as);
   check(v?.state==='OPEN'&&v.version===version+1&&exact(x,v),'RECOVERY_COMMIT_UNKNOWN');
  }catch{throw Object.assign(Error('RECOVERY_COMMIT_UNKNOWN'),{code:'RECOVERY_COMMIT_UNKNOWN'});}
  return {state:'OPEN',version:version+1,official:false,abortedOperation:a};
 }
 return Object.freeze({abort});
}
