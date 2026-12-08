import {assertBootstrapMutationAllowed} from './bootstrap-mutation-fence.mjs';
import {requireCurrentSession} from './account-session.mjs';
/* PC-only ADMIN onboarding/reset preparation candidate.
 * No passwords, Auth mutations, public signup, or automatic activation.
 * Existing Auth account is manually created DISABLED by authorized PC operator.
 * New reservation paths are proposals; default gates off.
 */
import {createHash} from 'node:crypto';
const check=(x,c)=>{if(!x)throw Error(c);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const normal=x=>typeof x==='string'?x.normalize('NFC').trim():'';
const hash=x=>createHash('sha256').update(x).digest('hex');
export function legacyAdminAlias(project,name){
 const n=normal(name);check(id(project)&&n.length>0&&n.length<=100&&!/[\x00-\x1f\x7f]/.test(n),'INVALID_ADMIN_NAME');
 return 'a'+hash(['atasst-admin-v1',project,n].join('\0')).slice(0,48)+'@example.invalid';
}
export function checkNewPasswordLength(value){return typeof value==='string'&&value.length>=6&&value.length<=128;}
export function createAdminEnrollmentCandidate({project,repository,authReader,verifyToken,readNameMatches,clock=()=>new Date(),enabled=false}){
 check(id(project)&&typeof repository?.transaction==='function'&&typeof verifyToken==='function','TRUSTED_ADAPTER_REQUIRED');
 const opPath=op=>'adminEnrollmentJobs/'+op,aliasPath=alias=>'adminAliasReservations/'+hash(alias);
 async function actor(token){check(enabled===true,'ADMIN_ENROLLMENT_NOT_ENABLED');const a=await verifyToken(token);check(id(a?.uid)&&a.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');return a;}
 async function master(tx,uid,authTime){const a=await tx.get('userAccounts/'+uid);check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');requireCurrentSession(a,authTime);const p=await tx.get('people/'+a.person_id);check(p?.is_active===true&&p.user_account_uid===uid,'MASTER_LINK_INVALID');}
 function at(){const d=clock();check(d instanceof Date&&!Number.isNaN(d.getTime()),'INVALID_CLOCK');return d.toISOString();}
 async function reserve(req){
  const {uid,auth_time:authTime}=await actor(req.token),{personId,operationId}=req,name=normal(req.name),alias=legacyAdminAlias(project,name),reason=normal(req.reason);
  check(id(personId)&&id(operationId)&&reason.length>0&&reason.length<=300,'INVALID_ENROLLMENT_REQUEST');
  check(typeof readNameMatches==='function','NAME_INVENTORY_REQUIRED');
  return repository.transaction(async tx=>{
   await master(tx,uid,authTime);await assertBootstrapMutationAllowed(tx);const person=await tx.get('people/'+personId),existing=await tx.get(opPath(operationId)),reserved=await tx.get(aliasPath(alias));
   const intent={kind:'ENROLL',person_id:personId,alias,actor_uid:uid,reason};
   if(existing){check(Object.entries(intent).every(([k,v])=>existing[k]===v)&&reserved?.operation_id===operationId,'OPERATION_ID_CONFLICT');return {state:existing.state,operationId,alias,replayed:true};}
   check(person?.is_active===true&&!person.user_account_uid,'PERSON_ALREADY_LINKED_OR_INACTIVE');
   // Trusted, transaction-bound exact normalized name lookup in canonical roster.
   const matches=await readNameMatches(tx,name);check(Array.isArray(matches)&&matches.length===1&&matches[0]===personId,'DUPLICATE_OR_UNVERIFIED_NAME');
   check(!reserved,'ALIAS_ALREADY_RESERVED');const personReservation=await tx.get('adminPersonReservations/'+personId);check(!personReservation,'PERSON_ALREADY_RESERVED');
   tx.create(opPath(operationId),{...intent,state:'RESERVED',created_at:at()});
   tx.create(aliasPath(alias),{person_id:personId,operation_id:operationId,state:'RESERVED'});
   tx.create('adminPersonReservations/'+personId,{operation_id:operationId,state:'RESERVED'});
   return {state:'RESERVED',operationId,alias,replayed:false};
  });
 }
 async function linkDisabled(req){
  const {uid,auth_time:authTime}=await actor(req.token),{operationId,targetUid}=req;check(id(operationId)&&id(targetUid)&&targetUid!==uid,'INVALID_ENROLLMENT_REQUEST');
  check(typeof authReader?.getUser==='function'&&typeof authReader?.getUserByEmail==='function','AUTH_READER_REQUIRED');
  // Auth and Firestore cannot share a transaction. The PC operator must keep the Auth user disabled.
  const a=await authReader.getUser(targetUid);
  check(a?.uid===targetUid&&a.disabled===true&&typeof a.email==='string'&&a.providerData?.length===1&&a.providerData[0].providerId==='password','DISABLED_PASSWORD_ACCOUNT_REQUIRED');
  const byEmail=await authReader.getUserByEmail(a.email);check(byEmail?.uid===targetUid&&byEmail.disabled===true,'AUTH_ALIAS_MISMATCH');
  return repository.transaction(async tx=>{
   await master(tx,uid,authTime);await assertBootstrapMutationAllowed(tx);const j=await tx.get(opPath(operationId));check(j?.kind==='ENROLL'&&j.actor_uid===uid&&id(j.person_id)&&j.alias===a.email,'ENROLLMENT_JOB_MISMATCH');
   const personPath='people/'+j.person_id,ap='userAccounts/'+targetUid,ar=aliasPath(j.alias),pr='adminPersonReservations/'+j.person_id;
   const [person,account,alias,personRes]=await tx.getMany([personPath,ap,ar,pr]);
   check(alias?.operation_id===operationId&&personRes?.operation_id===operationId,'RESERVATION_MISMATCH');
   if(j.state==='LINKED_SUSPENDED'){check(j.target_uid===targetUid&&account?.role==='ADMIN'&&account.person_id===j.person_id&&person?.user_account_uid===targetUid,'ENROLLMENT_REPLAY_MISMATCH');return {state:j.state,replayed:true};}
   check(j.state==='RESERVED'&&person?.is_active===true&&!person.user_account_uid&&!account,'ENROLLMENT_TARGET_CONFLICT');
   tx.create(ap,{role:'ADMIN',account_status:'SUSPENDED',person_id:j.person_id,must_change_password:true,auth_not_before:null});
   tx.update(personPath,{user_account_uid:targetUid});tx.update(ar,{state:'LINKED_SUSPENDED',target_uid:targetUid});tx.update(pr,{state:'LINKED_SUSPENDED',target_uid:targetUid});tx.update(opPath(operationId),{state:'LINKED_SUSPENDED',target_uid:targetUid,linked_at:at()});
   return {state:'LINKED_SUSPENDED',replayed:false};
  });
 }
 async function prepareReset(req){
  const {uid,auth_time:authTime}=await actor(req.token),{targetUid,operationId,expectedVersion}=req,reason=normal(req.reason);
  check(id(targetUid)&&targetUid!==uid&&id(operationId)&&Number.isSafeInteger(expectedVersion)&&expectedVersion>=0&&reason.length>0&&reason.length<=300,'INVALID_RESET_REQUEST');
  return repository.transaction(async tx=>{
   await master(tx,uid,authTime);await assertBootstrapMutationAllowed(tx);const ap='userAccounts/'+targetUid,account=await tx.get(ap),old=await tx.get(opPath(operationId));
   check(account?.role==='ADMIN'&&id(account.person_id)&&['ACTIVE','SUSPENDED'].includes(account.account_status),'EXISTING_ADMIN_REQUIRED');
   const person=await tx.get('people/'+account.person_id);check(person?.user_account_uid===targetUid,'ADMIN_LINK_INVALID');
   const intent={kind:'RESET',target_uid:targetUid,person_id:account.person_id,actor_uid:uid,from_version:expectedVersion,reason};
   if(old){check(Object.entries(intent).every(([k,v])=>old[k]===v),'OPERATION_ID_CONFLICT');return {state:old.state,replayed:true};}
   check((account.admin_status_version??0)===expectedVersion,'STALE_ADMIN_STATUS');
   const lock='adminResetReservations/'+targetUid;check(!await tx.get(lock),'RESET_ALREADY_PENDING');
   tx.update(ap,{account_status:'SUSPENDED',must_change_password:true,admin_status_version:expectedVersion+1});
   tx.create(lock,{operation_id:operationId});tx.create(opPath(operationId),{...intent,state:'RESET_PREPARED',created_at:at()});
   // Explicitly do not set auth_not_before until its time unit and old-token Rules are verified.
   return {state:'RESET_PREPARED',replayed:false,authMutationPerformed:false};
  });
 }
 return Object.freeze({reserve,linkDisabled,prepareReset});
}
