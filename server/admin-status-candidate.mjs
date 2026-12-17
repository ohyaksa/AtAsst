import {assertBootstrapMutationAllowed} from './bootstrap-mutation-fence.mjs';
import {requireCurrentSession} from './account-session.mjs';
/* Existing ADMIN status management candidate only. No Auth account creation/password access.
 * New audit collection is proposed, not a deployed schema. All writes disabled by default. */
const check=(ok,code)=>{if(!ok)throw Error(code);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const states=['ACTIVE','SUSPENDED'];
export function createAdminStatusCandidate({repository,verifyToken,clock=()=>new Date(),enabled=false,enforceSessionCutoff=false}){
 check(typeof repository?.transaction==='function'&&typeof verifyToken==='function','TRUSTED_ADAPTER_REQUIRED');
 async function actor(token){const u=await verifyToken(token);check(id(u?.uid)&&u.firebase?.sign_in_provider==='google.com','MASTER_REQUIRED');return u;}
 async function master(tx,uid,authTime){const a=await tx.get('userAccounts/'+uid);check(a?.role==='MASTER_ADMIN'&&a.account_status==='ACTIVE'&&id(a.person_id),'MASTER_REQUIRED');requireCurrentSession(a,authTime);const p=await tx.get('people/'+a.person_id);check(p?.is_active===true&&p.user_account_uid===uid,'MASTER_LINK_INVALID');}
 async function admin(tx,uid,targetUid){check(id(targetUid)&&uid!==targetUid,'INVALID_ADMIN_TARGET');const a=await tx.get('userAccounts/'+targetUid);check(a?.role==='ADMIN'&&states.includes(a.account_status)&&id(a.person_id),'EXISTING_ADMIN_REQUIRED');const p=await tx.get('people/'+a.person_id);check(p?.user_account_uid===targetUid,'ADMIN_LINK_INVALID');return {a,p};}
 async function inspect({token,targetUid}){const {uid,auth_time:authTime}=await actor(token);return repository.transaction(async tx=>{await master(tx,uid,authTime);const {a,p}=await admin(tx,uid,targetUid);return {uid:targetUid,role:'ADMIN',account_status:a.account_status,person_id:a.person_id,person_active:p.is_active===true,version:a.admin_status_version??0};});}
 async function change({token,targetUid,expectedStatus,expectedVersion,nextStatus,operationId,reason}){
  check(enabled===true,'ADMIN_CHANGE_NOT_ENABLED');check(id(operationId)&&states.includes(expectedStatus)&&states.includes(nextStatus)&&expectedStatus!==nextStatus&&Number.isSafeInteger(expectedVersion)&&expectedVersion>=0&&typeof reason==='string'&&reason.trim().length>0&&reason.trim().length<=300,'INVALID_ADMIN_CHANGE');
  const {uid,auth_time:authTime}=await actor(token);return repository.transaction(async tx=>{await master(tx,uid,authTime);const {a,p}=await admin(tx,uid,targetUid),auditPath='adminStatusEvents/'+operationId,event=await tx.get(auditPath);
   const intent={actor_uid:uid,target_uid:targetUid,person_id:a.person_id,from:expectedStatus,to:nextStatus,from_version:expectedVersion,reason:reason.trim()};
   if(event){check(Object.entries(intent).every(([k,v])=>event[k]===v),'OPERATION_ID_CONFLICT');return {account_status:a.account_status,version:a.admin_status_version??0,replayed:true,applied_status:nextStatus};}
   check(a.account_status===expectedStatus&&(a.admin_status_version??0)===expectedVersion,'STALE_ADMIN_STATUS');
   check(nextStatus!=='ACTIVE'||p.is_active===true,'ADMIN_PERSON_INACTIVE');
   if(nextStatus==='ACTIVE'){await assertBootstrapMutationAllowed(tx);const [enrollment,reset]=await Promise.all([tx.get('adminPersonReservations/'+a.person_id),tx.get('adminResetReservations/'+targetUid)]);check((!enrollment||enrollment.state==='COMPLETED')&&!reset&&!a.must_change_password,'ADMIN_AUTH_REVIEW_PENDING');}
   const now=clock(),at=now.toISOString();
   const cutoff=enforceSessionCutoff?{auth_not_before:Math.max(a.auth_not_before??0,Math.floor(now.getTime()/1000))}:{};
   tx.update('userAccounts/'+targetUid,{account_status:nextStatus,admin_status_version:expectedVersion+1,...cutoff});tx.create(auditPath,{...intent,operation_id:operationId,at,to_version:expectedVersion+1});return {account_status:nextStatus,version:expectedVersion+1,replayed:false};
  });
 }
 return {inspect,change};
}
