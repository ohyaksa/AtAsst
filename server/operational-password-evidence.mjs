// Read-only, opt-in Identity Platform password evidence adapter. Server only.
// No account changes, credentials initialization, grant issuance or public route.
// Reference: https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/projects.accounts/lookup
const PROJECT='atasst-auth-test-2026';
const ENDPOINT='https://identitytoolkit.googleapis.com/v1/projects/'+PROJECT+'/accounts:lookup';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
function live(){
 if(process.env.FIRESTORE_EMULATOR_HOST||process.env.FIREBASE_AUTH_EMULATOR_HOST||process.env.ATASST_DRAFT_CONFIRM)throw Error('EMULATOR_ENVIRONMENT_REJECTED');
}
export function createOperationalPasswordEvidence({enabled=false,projectId,auth,credential,fetcher=globalThis.fetch,clock=()=>new Date()}={}){
 if(enabled!==true)return async()=>{throw Error('PASSWORD_EVIDENCE_DISABLED');};
 live();
 if(projectId!==PROJECT||auth?.app?.options?.projectId!==PROJECT||typeof auth.getUser!=='function'||typeof credential?.getAccessToken!=='function'||typeof fetcher!=='function')throw Error('PASSWORD_EVIDENCE_CONFIG_REQUIRED');
 return async uid=>{
  live();
  if(!id(uid)||auth.app.options.projectId!==PROJECT)throw Error('PASSWORD_EVIDENCE_REJECTED');
  try{
   const authUser=await auth.getUser(uid);
   if(authUser?.uid!==uid||typeof authUser.disabled!=='boolean'||authUser.tenantId!=null||
      authUser.providerData?.length!==1||authUser.providerData[0].providerId!=='password')throw Error('INVALID_ACCOUNT');
   const {access_token:accessToken}=await credential.getAccessToken();
   if(typeof accessToken!=='string'||!accessToken||/\s/.test(accessToken))throw Error('INVALID_ACCESS_TOKEN');
   const response=await fetcher(ENDPOINT,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
    headers:{authorization:'Bearer '+accessToken,'content-type':'application/json'},body:JSON.stringify({localId:[uid]})});
   if(!response.ok)throw Error('LOOKUP_FAILED');
   // Select only required values; never persist or return the raw user record.
   const {users}=await response.json(),u=users?.[0];
   const now=clock().getTime(),cutoff=typeof u?.validSince==='string'&&/^\d+$/.test(u.validSince)?Number(u.validSince):NaN;
   const updated=u?.passwordUpdatedAt, sdkCutoff=Date.parse(authUser.tokensValidAfterTime)/1000;
   if(users?.length!==1||u.localId!==uid||u.tenantId!=null||u.providerUserInfo?.length!==1||u.providerUserInfo[0].providerId!=='password'||
      (u.disabled!==undefined&&typeof u.disabled!=='boolean')||(u.disabled===true)!==authUser.disabled||
      !positive(now)||!positive(updated)||updated>now||!positive(cutoff)||cutoff>Math.floor(now/1000)||sdkCutoff!==cutoff)throw Error('EVIDENCE_MISMATCH');
   return Object.freeze({uid,provider:'password',disabled:authUser.disabled,passwordUpdatedAtMs:updated,revokedBeforeSeconds:cutoff});
  }catch{throw Error('PASSWORD_EVIDENCE_REJECTED');}
 };
}
