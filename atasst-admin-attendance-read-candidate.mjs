// Reuse the existing name/password alias and Firebase UID. This is a
// browser adapter for the existing ADMIN read capability, not a new role,
// account issuer or login-policy change. The server Rules remain authoritative.
const check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
export async function existingAdminAlias(project,name){
 const n=typeof name==='string'?name.normalize('NFC').trim():'';
 check(id(project)&&n.length>0&&n.length<=100&&!/[\x00-\x1f\x7f]/.test(n),'INVALID_ADMIN_NAME');
 const raw=new TextEncoder().encode(['atasst-admin-v1',project,n].join('\0'));
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('');
 return 'a'+digest.slice(0,48)+'@example.invalid';
}
export function createAdminAttendanceReadCandidate({db,sdk,auth,authSdk,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','ADMIN_READ_DEMO_ONLY');
 let generation=0;
 const guard=(u,n)=>check(id(u)&&auth.currentUser?.uid===u&&n===generation,'ADMIN_SESSION_CHANGED');
 const get=async(u,n,...parts)=>{guard(u,n);const s=await sdk.getDocFromServer(sdk.doc(db,...parts));guard(u,n);check(!s.metadata.fromCache&&!s.metadata.hasPendingWrites&&s.exists(),'ADMIN_SERVER_ACCOUNT_REQUIRED');return s.data();};
 async function current(){
  const user=auth.currentUser,n=generation,u=user?.uid;guard(u,n);
  const token=await authSdk.getIdTokenResult(user,true);guard(u,n);
  check(token.signInProvider==='password','ADMIN_PASSWORD_PROVIDER_REQUIRED');
  const authTime=Number(token.claims?.auth_time);
  check(Number.isSafeInteger(authTime)&&authTime>0,'ADMIN_AUTH_TIME_REQUIRED');
  // Existing combined Rules verify the linked active Person, provider, and
  // password/session cutoff before allowing this self-account read.
  const account=await get(u,n,'userAccounts',u);
  check(account.role==='ADMIN'&&account.account_status==='ACTIVE'&&id(account.person_id)&&account.must_change_password===false&&Number.isSafeInteger(account.auth_not_before)&&account.auth_not_before>0&&authTime>account.auth_not_before,'ADMIN_ACCOUNT_NOT_READY');
  return {uid:u,personId:account.person_id,role:'ADMIN',generation:n};
 }
 async function signIn(name,password){
  check(!auth.currentUser&&typeof password==='string'&&password.length>0&&password.length<=128,'ADMIN_LOGIN_INPUT');
  const n=++generation,alias=await existingAdminAlias(db.app.options.projectId,name);
  check(n===generation&&!auth.currentUser,'ADMIN_SESSION_CHANGED');
  try{const credential=await authSdk.signInWithEmailAndPassword(auth,alias,password);guard(credential.user.uid,n);return await current();}
  catch(e){if(n===generation){generation++;if(auth.currentUser)await authSdk.signOut(auth);}throw e;}
 }
 async function readParticipants(){
  const a=await current();const {uid:u,generation:n}=a;
  const snap=await sdk.getDocsFromServer(sdk.query(sdk.collection(db,'attendanceParticipants'),sdk.limit(151)));
  guard(u,n);check(!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites&&snap.size<=150,'ADMIN_PROJECTION_LIMIT');
  const participants=snap.docs.map(d=>{const row=d.data();check(id(d.id)&&typeof row.display_name==='string'&&row.display_name.trim().length>0&&row.display_name.length<=60&&typeof row.is_active==='boolean','ADMIN_PROJECTION_INVALID');return {personId:d.id,displayName:row.display_name,isActive:row.is_active};}).filter(p=>p.isActive);
  const after=await current();check(after.uid===u&&after.personId===a.personId&&after.generation===n,'ADMIN_SESSION_CHANGED');
  return {role:'ADMIN',participants,readOnly:true};
 }
 async function signOut(){generation++;await authSdk.signOut(auth);}
 return Object.freeze({signIn,current,readParticipants,signOut,clear:()=>{generation++;}});
}
