import {assertBootstrapMutationAllowed} from './bootstrap-mutation-fence.mjs';
import {requireCurrentSession} from './account-session.mjs';
// Isolated operator-issued grants. No web client or runtime method can issue a grant.
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
const check=(ok,c)=>{if(!ok)throw Error(c);};
export function createMasterGrants({repository,verifyToken,authReader,clock=()=>new Date()}){
 return async function redeem({token,grantId}){
  const proof=await verifyToken(token);check(id(grantId)&&id(proof?.uid)&&proof.firebase?.sign_in_provider==='google.com','GOOGLE_PROOF_REQUIRED');
  const path='operatorMasterGrants/'+grantId;
  return repository.transaction(async tx=>{
   const grant=await tx.get(path),now=clock().getTime();
   check(grant?.redeemer_uid===proof.uid&&id(grant.target_uid)&&id(grant.person_id)&&['REGISTER','SUSPEND','RECOVER'].includes(grant.action),'MASTER_GRANT_REQUIRED');
   check(grant.state==='ISSUED'&&Number.isSafeInteger(grant.expected_version)&&grant.expected_version>=0&&Number.isSafeInteger(grant.issued_ms)&&Number.isSafeInteger(grant.expires_ms)&&grant.issued_ms<=now&&now<grant.expires_ms&&Number.isSafeInteger(proof.auth_time)&&proof.auth_time*1000>=grant.issued_ms&&proof.auth_time<=Math.floor(now/1000),'STALE_MASTER_GRANT');
   const ap='userAccounts/'+grant.target_uid,pp='people/'+grant.person_id;
   const [account,person]=await tx.getMany([ap,pp]);check(person?.is_active===true&&(account?.admin_status_version??0)===grant.expected_version,'MASTER_TARGET_CHANGED');
   if(grant.action==='SUSPEND'){
    check(grant.target_uid!==proof.uid&&account?.role==='MASTER_ADMIN'&&account.account_status==='ACTIVE'&&account.person_id===grant.person_id&&person.user_account_uid===grant.target_uid,'INVALID_MASTER_SUSPEND');
    const approver=await tx.get('userAccounts/'+proof.uid);
    check(approver?.role==='MASTER_ADMIN'&&approver.account_status==='ACTIVE'&&id(approver.person_id),'OTHER_ACTIVE_MASTER_REQUIRED');requireCurrentSession(approver,proof.auth_time);
    const owner=await tx.get('people/'+approver.person_id);check(owner?.is_active===true&&owner.user_account_uid===proof.uid,'MASTER_LINK_INVALID');
    tx.update(ap,{account_status:'SUSPENDED',admin_status_version:grant.expected_version+1});
   }else{
    await assertBootstrapMutationAllowed(tx);
    check(proof.uid===grant.target_uid,'TARGET_GOOGLE_PROOF_REQUIRED');
    const auth=await authReader.getUser(proof.uid);
    const cutoff=Math.ceil(Date.parse(auth.tokensValidAfterTime)/1000);
    check(!auth.disabled&&auth.uid===proof.uid&&auth.providerData.some(p=>p.providerId==='google.com')&&Number.isFinite(cutoff)&&proof.auth_time>=cutoff,'AUTH_STATE_UNVERIFIED');
    if(grant.action==='REGISTER'){
     check(!account&&!person.user_account_uid,'MASTER_ALREADY_LINKED');
     tx.create(ap,{role:'MASTER_ADMIN',person_id:grant.person_id,account_status:'ACTIVE',auth_not_before:proof.auth_time,admin_status_version:1});
     tx.update(pp,{user_account_uid:proof.uid});
    }else{
     check(account?.role==='MASTER_ADMIN'&&account.account_status==='SUSPENDED'&&account.person_id===grant.person_id&&person.user_account_uid===proof.uid&&cutoff*1000>=grant.issued_ms,'REVOKE_OLD_SESSIONS_FIRST');
     tx.update(ap,{account_status:'ACTIVE',auth_not_before:proof.auth_time,admin_status_version:grant.expected_version+1});
    }
   }
   const status=grant.action==='SUSPEND'?'SUSPENDED':'ACTIVE';
   tx.update(path,{state:'CONSUMED',applied_by:proof.uid,applied_at:clock(),to_version:grant.expected_version+1});
   return {account_status:status,version:grant.expected_version+1};
  });
 };
}
