// Production-shaped Firebase Admin SDK verification adapter; not a deployed runtime.
// Never initialize credentials, accept a project from an HTTP request, or use emulator proofs.
const PROJECT='atasst-auth-test-2026';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sec=x=>Number.isSafeInteger(x)&&x>0;
function requireLiveEnvironment(){
 if(process.env.FIRESTORE_EMULATOR_HOST||process.env.FIREBASE_AUTH_EMULATOR_HOST||process.env.ATASST_DRAFT_CONFIRM)throw Error('EMULATOR_ENVIRONMENT_REJECTED');
}
export function createOperationalTokenVerifier({auth,projectId,enabled=false,clock=()=>new Date()}={}){
 if(enabled!==true)return async()=>{throw Error('OPERATIONAL_AUTH_DISABLED');};
 requireLiveEnvironment();
 if(projectId!==PROJECT||auth?.app?.options?.projectId!==PROJECT||typeof auth.verifyIdToken!=='function')throw Error('AUTH_PROJECT_MISMATCH');
 return async function verify(token){
  requireLiveEnvironment();
  if(auth.app.options.projectId!==PROJECT)throw Error('AUTH_PROJECT_MISMATCH');
  if(typeof token!=='string'||token.length>8192||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))throw Error('AUTH_REJECTED');
  try{
   // SDK checks signature, issuer, audience, expiry, disabled user and revocation.
   const p=await auth.verifyIdToken(token,true);
   const now=Math.floor(clock().getTime()/1000);
   if(!sec(now)||!id(p?.uid)||p.sub!==p.uid||p.aud!==PROJECT||
      p.iss!=='https://securetoken.google.com/'+PROJECT||
      !sec(p.iat)||!sec(p.exp)||!sec(p.auth_time)||p.auth_time>p.iat||p.iat>now||p.exp<=now||p.exp<=p.iat||
      !['google.com','password'].includes(p.firebase?.sign_in_provider)||
      p.firebase.tenant!=null||p.tenant_id!=null)throw Error('AUTH_REJECTED');
   // Return only claims consumed by the existing server-domain authorization.
   // Account role, status, linked person and version must still be verified
   // transactionally in Firestore; custom claims are not authority here.
   return Object.freeze({uid:p.uid,auth_time:p.auth_time,iat:p.iat,
      firebase:Object.freeze({sign_in_provider:p.firebase.sign_in_provider})});
  }catch{throw Error('AUTH_REJECTED');}
 };
}
