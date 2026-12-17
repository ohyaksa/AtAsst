// Improved Plan B review proof; disabled until separately integrated and approved.
// The server Rules, not this caller, decide whether the next row is provable.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const integer=x=>Number.isSafeInteger(x)&&x>=0;
export function createLockProofCandidate({db,sdk,getUid,sessionValid,enabled=false,attemptScoped=false}={}){
 const {doc,runTransaction,getDocFromServer,serverTimestamp}=sdk??{};
 const guard=uid=>check(enabled===true&&id(uid)&&getUid()===uid&&sessionValid(uid),'PROOF_NOT_AUTHORIZED');
 const checked=(s)=>{check(s.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'PROOF_UNVERIFIED_READ');return s.exists()?s.data():null;};
 const refs=(m,r,a)=>[doc(db,'attendanceMeetings',m,'attendanceRevisions',r),doc(db,'attendanceMeetings',m,'attendanceRevisions',r,'reviewProof',attemptScoped===true?a:'progress')];
 function validate(v,m,r,version,operationId){
  check(v?.state==='LOCKED_REVIEW'&&v.lock_contract==='spark-lock-v1'&&v.meeting_id===m&&v.revision_id===r&&v.version===version&&v.lock_operation_id===operationId&&/^[a-f0-9]{64}$/.test(v.source_sha256),'PROOF_LOCK_CHANGED');
  check(Array.isArray(v.selected_modes)&&v.selected_modes.length>0&&v.selected_modes.length<=3&&new Set(v.selected_modes).size===v.selected_modes.length&&v.selected_modes.every(n=>[1,2,3].includes(n))&&Array.isArray(v.roster_ids)&&v.roster_ids.length<=150&&new Set(v.roster_ids).size===v.roster_ids.length&&v.roster_ids.every(id),'PROOF_MANIFEST_INVALID');
  return v.selected_modes.reduce((n,mode)=>n+(mode===1?1:3),0)+(v.selected_modes.some(n=>n!==1)?v.roster_ids.length:0);
 }
 function progress(p,v,total){
  if(!p)return null;
  check(p.version===v.version&&p.lock_operation_id===v.lock_operation_id&&p.source_sha256===v.source_sha256&&integer(p.next_index)&&p.next_index<=total,'PROOF_PROGRESS_MISMATCH');
  return p.next_index;
 }
 const result=(next,total)=>({state:'LOCKED_REVIEW',nextIndex:next,totalSteps:total,observationProofComplete:next===total,official:false});
 function request(req){
  const uid=getUid?.();guard(uid);const {meetingId:m,revisionId:r,version,operationId}=req;
  check(id(m)&&id(r)&&integer(version)&&version>0&&id(operationId),'INVALID_PROOF_REQUEST');return {uid,m,r,version,operationId};
 }
 async function inspect(req){
  const {uid,m,r,version,operationId}=request(req),[vr,pr]=refs(m,r,operationId);
  const v=checked(await getDocFromServer(vr));guard(uid);const total=validate(v,m,r,version,operationId);
  const p=checked(await getDocFromServer(pr));guard(uid);return result(progress(p,v,total),total);
 }
 // One atomic step only. On ambiguous failure the caller MUST inspect again,
 // not blindly resend or assume the cursor advanced.
 async function advance(req){
  const {uid,m,r,version,operationId}=request(req),[vr,pr]=refs(m,r,operationId),expected=req.expectedIndex;
  check(expected===null||integer(expected),'INVALID_PROOF_INDEX');
  const next=await runTransaction(db,async tx=>{
   guard(uid);const [vs,ps]=await Promise.all([tx.get(vr),tx.get(pr)]),v=vs.exists()?vs.data():null;
   const total=validate(v,m,r,version,operationId),p=ps.exists()?ps.data():null,current=progress(p,v,total);
   check(current===expected,'STALE_PROOF_INDEX');
   if(current===total)return current;
   const n=current===null?0:current+1;
   guard(uid);const x={version,lock_operation_id:operationId,source_sha256:v.source_sha256,next_index:n,updated_by:uid,updated_at:serverTimestamp()};
   if(p)tx.update(pr,x);else tx.set(pr,x);
   return n;
  });
  try{const fresh=await inspect(req);check(fresh.nextIndex===next,'PROOF_COMMIT_UNKNOWN');return fresh;}
  catch{throw Object.assign(Error('PROOF_COMMIT_UNKNOWN'),{code:'PROOF_COMMIT_UNKNOWN'});}
 }
 return Object.freeze({inspect,advance});
}
