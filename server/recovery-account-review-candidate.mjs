// Isolated read-only Auth/Firestore reconciliation. No account creation,
// credential import, UID rewriting, activation or production access.
import {prepareRecoveryTicketPacketLab} from '../atasst-managed-recovery-ticket-candidate.mjs';
import {auditRecoveryTargetInventoryLab} from './recovery-target-inventory-candidate.mjs';
import {inspectTypedArchive} from '../atasst-operational-archive-xlsx-candidate.mjs';
const project='demo-atasst-recovery-authority',check=(x,c)=>{if(!x)throw Error(c)};
const field=(d,k)=>d?.value?.[0]==='map'?d.value[1].find(x=>x[0]===k)?.[1]:undefined,val=(d,k)=>field(d,k)?.[1];
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
export async function reviewRecoveryAccountsLab({db,auth,ticketOptions,confirmed=false,quiescent=false,stillCurrent=()=>true}={}){
 check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099'&&process.env.ATASST_DRAFT_CONFIRM===project&&db?.projectId===project&&auth?.app?.options?.projectId===project&&ticketOptions?.planOptions?.targetProject===project&&confirmed===true&&quiescent===true,'RECOVERY_ACCOUNT_DEMO_ONLY');
 const guard=()=>check(stillCurrent(),'RECOVERY_ACCOUNT_SESSION');guard();
 const packet=await prepareRecoveryTicketPacketLab({...ticketOptions,confirmed:true,stillCurrent});
 const inventory=await auditRecoveryTargetInventoryLab({db,ticketOptions,phase:'RESTORED',confirmed:true,quiescent:true,stillCurrent});
 check(inventory.targetInventoryVerified&&inventory.planSha===packet.planSha,'RECOVERY_ACCOUNT_INVENTORY_BLOCKED');
 const {documents}=await inspectTypedArchive(ticketOptions.planOptions.parsed.archive);
 const people=new Map(documents.filter(d=>/^people\/[^/]+$/.test(d.path)).map(d=>[d.path.split('/')[1],d]));
 const accounts=documents.filter(d=>/^userAccounts\/[^/]+$/.test(d.path));
 check(accounts.length>0&&accounts.length<=150,'RECOVERY_ACCOUNT_COUNT');
 const byUid=new Map(),seenPersons=new Set();
 for(const d of accounts){
  const uid=d.path.split('/')[1],person=val(d,'person_id'),p=people.get(person);
  check(id(uid)&&id(person)&&p&&val(p,'user_account_uid')===uid&&!seenPersons.has(person),'RECOVERY_ACCOUNT_LINK');
  seenPersons.add(person);byUid.set(uid,d);
 }
 for(const [person,p] of people){
  const linked=val(p,'user_account_uid');
  if(linked!==null&&linked!==undefined&&linked!=='')check(id(linked)&&byUid.has(linked)&&val(byUid.get(linked),'person_id')===person,'RECOVERY_ACCOUNT_REVERSE_LINK');
 }
 // Full target Auth inventory, bounded and paginated. Do not use name/email
 // similarity as a UID mapping, and never expose email, provider subjects,
 // password hashes, tokens or personal identifiers in the report.
 const users=new Map(),tokens=new Set();let token;
 do{
  guard();const page=await auth.listUsers(100,token);guard();
  for(const u of page.users){check(id(u.uid)&&!users.has(u.uid)&&users.size<300,'RECOVERY_ACCOUNT_AUTH_LIMIT');users.set(u.uid,u);}
  token=page.pageToken;if(token){check(!tokens.has(token),'RECOVERY_ACCOUNT_AUTH_CURSOR');tokens.add(token);}
 }while(token);
 const counts={sameUidProviderPresent:0,missingUid:0,providerMismatch:0,disabled:0,archivedSuspended:0,extraAuth:0,activeMasterMetadata:0};
 for(const [uid,d] of byUid){
  const role=val(d,'role'),state=val(d,'account_status'),u=users.get(uid);
  check(['MASTER_ADMIN','ADMIN'].includes(role)&&['ACTIVE','SUSPENDED'].includes(state),'RECOVERY_ACCOUNT_METADATA');
  if(state==='SUSPENDED')counts.archivedSuspended++;
  if(role==='MASTER_ADMIN'&&state==='ACTIVE')counts.activeMasterMetadata++;
  if(!u){counts.missingUid++;continue;}
  const provider=role==='MASTER_ADMIN'?'google.com':'password';
  if(u.providerData?.length!==1||u.providerData[0].providerId!==provider){counts.providerMismatch++;continue;}
  if(u.disabled===true){counts.disabled++;continue;}
  counts.sameUidProviderPresent++;
 }
 for(const uid of users.keys())if(!byUid.has(uid))counts.extraAuth++;
 guard();
 return {schema:'atasst-recovery-account-review-lab-v1',archiveSha:packet.archiveSha,planSha:packet.planSha,archivedAccounts:accounts.length,targetAuthAccounts:users.size,counts,
  targetInventoryVerified:true,uidMatchIsIdentityProof:false,requiresTrustedIdentityReview:true,requiresHistoricalUidMappingReview:counts.missingUid>0,
  authCredentialsRestored:false,accountRecoveryVerified:false,activationAllowed:false,operationalRestoreAllowed:false,writes:0};
}
