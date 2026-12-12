// Read-only first MASTER recovery review. Emulator-only, never an issuer.
// A fresh target Google login proves control of the target account, not
// the identity of an archived principal or authority of a live cloud owner.
import {reviewRecoveryAccountsLab} from './recovery-account-review-candidate.mjs';
import {inspectTypedArchive} from '../atasst-operational-archive-xlsx-candidate.mjs';
const project='demo-atasst-recovery-authority',check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const val=(d,k)=>d?.value?.[0]==='map'?d.value[1].find(x=>x[0]===k)?.[1]?.[1]:undefined;
// This classifier is advisory only; archive metadata is not identity proof.
export function classifyFirstMasterMapping({documents,archivedUid,targetUid}={}){
 check(Array.isArray(documents)&&id(archivedUid)&&id(targetUid),'RECOVERY_MASTER_MAPPING_INPUT');
 const by=new Map(documents.map(d=>[d.path,d]));
 check(by.size===documents.length,'RECOVERY_MASTER_DUPLICATE_PATH');
 const a=by.get('userAccounts/'+archivedUid),person=val(a,'person_id'),p=by.get('people/'+person);
 check(val(a,'role')==='MASTER_ADMIN'&&val(a,'account_status')==='ACTIVE'&&id(person)&&val(p,'is_active')===true&&val(p,'user_account_uid')===archivedUid,'RECOVERY_MASTER_ARCHIVED_LINK');
 const duplicate=documents.some(d=>/^people\/[^/]+$/.test(d.path)&&d.path!=='people/'+person&&[archivedUid,targetUid].includes(val(d,'user_account_uid')));
 check(!duplicate&&(targetUid===archivedUid||!by.has('userAccounts/'+targetUid)),'RECOVERY_MASTER_UID_COLLISION');
 return {mappingKind:targetUid===archivedUid?'RETAIN_UID':'NEW_UID_REVIEW_REQUIRED',historicalUidRewriteAllowed:false,currentPersonLinkChangeRequired:targetUid!==archivedUid,archivedIdentityVerified:false,activationAllowed:false};
}
export async function prepareFirstMasterRecoveryReviewLab({db,auth,ticketOptions,idToken,archivedUid,confirmed=false,quiescent=false,stillCurrent=()=>true}={}){
 check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099'&&process.env.ATASST_DRAFT_CONFIRM===project&&db?.projectId===project&&auth?.app?.options?.projectId===project&&ticketOptions?.planOptions?.targetProject===project&&confirmed===true&&quiescent===true,'RECOVERY_MASTER_DEMO_ONLY');
 check(typeof idToken==='string'&&idToken.length>0,'RECOVERY_MASTER_TOKEN_REQUIRED');
 const guard=()=>check(stillCurrent(),'RECOVERY_MASTER_SESSION');guard();
 const decoded=await auth.verifyIdToken(idToken,true);guard();
 const now=Math.floor(Date.now()/1000);
 check(decoded.uid===ticketOptions.ownerUid&&decoded.aud===project&&decoded.firebase?.sign_in_provider==='google.com'&&decoded.email_verified===true&&Number.isSafeInteger(decoded.auth_time)&&decoded.auth_time>=ticketOptions.minAuthTime&&decoded.auth_time>=now-300&&decoded.auth_time<=now+30&&Date.parse(ticketOptions.expiresAt)>Date.now(),'RECOVERY_MASTER_FRESH_OWNER_LOGIN');
 const current=await auth.getUser(decoded.uid);guard();
 check(current.uid===decoded.uid&&current.disabled===false&&current.emailVerified===true&&current.providerData.length===1&&current.providerData[0].providerId==='google.com','RECOVERY_MASTER_GOOGLE_ACCOUNT');
 const {documents}=await inspectTypedArchive(ticketOptions.planOptions.parsed.archive);guard();
 const mapping=classifyFirstMasterMapping({documents,archivedUid,targetUid:decoded.uid});
 const review=await reviewRecoveryAccountsLab({db,auth,ticketOptions,confirmed:true,quiescent:true,stillCurrent});guard();
 // Never return UID, token, provider subject or proposed executable writes.
 return {schema:'atasst-first-master-recovery-review-lab-v1',archiveSha:review.archiveSha,planSha:review.planSha,mappingKind:mapping.mappingKind,currentPersonLinkChangeRequired:mapping.currentPersonLinkChangeRequired,
  historicalUidRewriteAllowed:false,targetGoogleLoginVerified:true,targetInventoryVerified:review.targetInventoryVerified,
  requiresTrustedCloudOwnerProof:true,requiresArchivedIdentityProof:true,requiresExplicitActivationApproval:true,archivedIdentityVerified:false,accountRecoveryVerified:false,activationAllowed:false,operationalRestoreAllowed:false,writes:0};
}
