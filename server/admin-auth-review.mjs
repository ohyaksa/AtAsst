import {assertBootstrapMutationAllowed} from './bootstrap-mutation-fence.mjs';
import {requireCurrentSession} from './account-session.mjs';
/* ADMIN A-plan recovery review, no Auth mutation or automatic activation.
 * Trusted Identity Toolkit adapter must return passwordUpdatedAtMs and disabled,
 * not browser-supplied timestamps. auth_not_before seconds proposed for testing.
 */
const check=(x,c)=>{if(!x)throw Error(c);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const millis=x=>Number.isSafeInteger(x)&&x>0;
export function assessPasswordRecovery({job,account,person,authState,proof,nowMs}){
 check(job?.kind==='RESET'&&job.state==='RESET_PREPARED'&&id(job.target_uid)&&id(job.person_id),'RESET_JOB_REQUIRED');
 check(account?.role==='ADMIN'&&account.account_status==='SUSPENDED'&&account.must_change_password===true&&account.person_id===job.person_id&&account.admin_status_version===job.from_version+1&&person?.user_account_uid===job.target_uid&&person.is_active===true,'RESET_ACCOUNT_MISMATCH');
 check(millis(nowMs)&&millis(job.temporary_password_updated_at_ms)&&millis(authState?.passwordUpdatedAtMs)&&authState.uid===job.target_uid&&authState.disabled===false&&authState.provider==='password','AUTH_EVIDENCE_REQUIRED');
 check(authState.passwordUpdatedAtMs>job.temporary_password_updated_at_ms&&authState.passwordUpdatedAtMs<=nowMs,'PASSWORD_CHANGE_NOT_VERIFIED');
 check(proof?.uid===job.target_uid&&proof.firebase?.sign_in_provider==='password'&&Number.isSafeInteger(proof.auth_time)&&Number.isSafeInteger(proof.iat)&&proof.auth_time<=proof.iat&&proof.iat<=Math.floor(nowMs/1000),'FRESH_PASSWORD_LOGIN_REQUIRED');
 const cutoff=Math.floor(authState.passwordUpdatedAtMs/1000)+1; // strict next second; wait/re-auth if same second
 check(proof.auth_time>=cutoff,'OLD_AUTH_SESSION');
 return Object.freeze({state:'REVIEW_READY',proposed_auth_not_before:cutoff,unit:'epoch_seconds',passwordUpdatedAtMs:authState.passwordUpdatedAtMs,account_status:'SUSPENDED',must_change_password:true,automaticActivation:false});
}
export function createAdminRecoveryReview({repository,verifyToken,readAuthState,clock=()=>new Date(),enabled=false,allowActivation=false}){
 check(typeof repository?.transaction==='function'&&typeof verifyToken==='function','TRUSTED_ADAPTER_REQUIRED');
 async function masterActor(token){check(enabled===true,'RECOVERY_REVIEW_DISABLED');const a=await verifyToken(token);check(id(a?.uid)&&a.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');return a;}
 async function readJob(tx,uid,operationId,authTime){
  const a=await tx.get('userAccounts/'+uid);check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');requireCurrentSession(a,authTime);const owner=await tx.get('people/'+a.person_id);check(owner?.is_active===true&&owner.user_account_uid===uid,'MASTER_LINK_INVALID');
  const path='adminEnrollmentJobs/'+operationId,job=await tx.get(path);
  check(job?.kind==='RESET'&&job.state==='RESET_PREPARED'&&id(job.target_uid)&&job.target_uid!==uid&&id(job.person_id),'RESET_JOB_REQUIRED');
  const [account,person,lock]=await tx.getMany(['userAccounts/'+job.target_uid,'people/'+job.person_id,'adminResetReservations/'+job.target_uid]);
  check(lock?.operation_id===operationId&&account?.role==='ADMIN'&&account.account_status==='SUSPENDED'&&account.must_change_password===true&&account.person_id===job.person_id&&account.admin_status_version===job.from_version+1&&person?.user_account_uid===job.target_uid&&person.is_active===true,'RESET_ACCOUNT_MISMATCH');
  return {job,account,person,path};
 }
 async function recordTemporaryCredential({token,operationId}){
  const {uid,auth_time:authTime}=await masterActor(token);check(id(operationId)&&typeof readAuthState==='function','AUTH_EVIDENCE_REQUIRED');
  const first=await repository.transaction(tx=>readJob(tx,uid,operationId,authTime)),auth=await readAuthState(first.job.target_uid),now=clock().getTime();
  check(auth?.uid===first.job.target_uid&&auth.provider==='password'&&auth.disabled===true&&millis(auth.passwordUpdatedAtMs)&&auth.passwordUpdatedAtMs>Date.parse(first.job.created_at)&&auth.passwordUpdatedAtMs<=now,'TEMPORARY_CREDENTIAL_NOT_VERIFIED');
  return repository.transaction(async tx=>{const {job,path}=await readJob(tx,uid,operationId,authTime);check(job.target_uid===first.job.target_uid&&job.from_version===first.job.from_version,'RESET_JOB_CHANGED');if(job.temporary_password_updated_at_ms!=null){check(job.temporary_password_updated_at_ms===auth.passwordUpdatedAtMs,'TEMPORARY_CREDENTIAL_CHANGED');return {state:'TEMPORARY_RECORDED',replayed:true};}
   tx.update(path,{temporary_password_updated_at_ms:auth.passwordUpdatedAtMs,temporary_verified_by:uid,temporary_verified_at:new Date(now).toISOString()});return {state:'TEMPORARY_RECORDED',replayed:false};});
 }
 async function verifyRecovery({token,operationId,passwordLoginToken},activate){
  const {uid,auth_time:authTime}=await masterActor(token);check(id(operationId)&&typeof readAuthState==='function','AUTH_EVIDENCE_REQUIRED');
  const first=await repository.transaction(tx=>readJob(tx,uid,operationId,authTime));const proof=await verifyToken(passwordLoginToken);const auth=await readAuthState(first.job.target_uid);
  const now=clock().getTime();
  // No authorization fields changed, even on a successful independent review.
  return repository.transaction(async tx=>{const next=await readJob(tx,uid,operationId,authTime);check(next.job.target_uid===first.job.target_uid&&next.job.from_version===first.job.from_version&&next.job.temporary_password_updated_at_ms===first.job.temporary_password_updated_at_ms,'RESET_JOB_CHANGED');const evidence=assessPasswordRecovery({...next,authState:auth,proof,nowMs:now});
   if(!activate)return evidence;
   await assertBootstrapMutationAllowed(tx);
   check(allowActivation&&Number.isSafeInteger(auth.revokedBeforeSeconds)&&auth.revokedBeforeSeconds>=evidence.proposed_auth_not_before&&proof.auth_time>auth.revokedBeforeSeconds,'REVOKED_SESSIONS_REQUIRED');
   const cutoff=auth.revokedBeforeSeconds,version=next.account.admin_status_version+1;
   const reservation='adminPersonReservations/'+next.job.person_id,linked=await tx.get(reservation);
   if(linked&&linked.state!=='COMPLETED'){
    const jobPath='adminEnrollmentJobs/'+linked.operation_id,enroll=await tx.get(jobPath);
    check(linked.state==='LINKED_SUSPENDED'&&linked.target_uid===next.job.target_uid&&enroll?.kind==='ENROLL'&&enroll.state==='LINKED_SUSPENDED'&&enroll.target_uid===next.job.target_uid&&enroll.person_id===next.job.person_id,'ENROLLMENT_JOB_MISMATCH');
    tx.update(reservation,{state:'COMPLETED'});tx.update(jobPath,{state:'COMPLETED'});
   }
   tx.update('userAccounts/'+next.job.target_uid,{account_status:'ACTIVE',must_change_password:false,auth_not_before:cutoff,admin_status_version:version});
   tx.update(next.path,{state:'COMPLETED',completed_by:uid,completed_at:new Date(now).toISOString(),auth_not_before:cutoff});
   tx.delete('adminResetReservations/'+next.job.target_uid);
   return {state:'COMPLETED',version,auth_not_before:cutoff};});
 }
 return Object.freeze({recordTemporaryCredential,review:req=>verifyRecovery(req,false),complete:req=>verifyRecovery(req,true)});
}
