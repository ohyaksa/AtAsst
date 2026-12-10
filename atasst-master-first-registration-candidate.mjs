// Same MASTER initial registration, isolated candidate only. No extra reviewer,
// external JSON, credentials or service. Raw inputs never leave protected DB.
import {validateMembershipProposal,validateExisting,buildRows} from './attendance-phone-inventory-candidate.mjs';
import {sealPhoneSteps} from './attendance-phone-plan-format.mjs';
import {decodeTalk} from './atasst-spark-weekend-commit-candidate.mjs';
import {createPhonePreparationCandidate} from './attendance-phone-preparation-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const enc=new TextEncoder(),hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const cap=262143;
function exactRows(evidence,existing,uid,registeredAt){
 return buildRows(evidence,new Set(existing),uid,registeredAt).map(({path,data})=>{
  const parts=path.split('/'),row={...data};
  if(Object.hasOwn(row,'change_reason'))row.change_reason='initial master reviewed inventory';
  for(const k of ['created_at','updated_at'])if(k in row)row[k]=Date.parse(row[k]);
  for(const k of ['valid_from','valid_to'])if(k in row&&row[k]!==null)row[k]=Date.parse(row[k]+'T00:00:00+09:00');
  return {kind:parts.length===4?'projection':parts[0],parent:parts.length===4?parts[1]:'',key:parts.at(-1),row};
 });
}
async function recoverPacket(a,raw){
 check(a?.reviewMode==='MASTER_SELF'&&a.actorUid===a.reviewerUid&&id(a.actorUid)&&id(a.job)&&sha(a.membershipSha)&&typeof a.membershipJson==='string'&&enc.encode(a.membershipJson).length<=cap&&await hash(a.membershipJson)===a.membershipSha&&raw?.sha256===a.sourceSha&&Number.isSafeInteger(a.sourceRevision)&&a.sourceRevision>=1,'MASTER_FIRST_RECEIPT');
 const p=JSON.parse(a.membershipJson);
 check(Array.isArray(p.existingIds)&&p.existingIds.every(id)&&new Set(p.existingIds).size===p.existingIds.length&&typeof p.registeredAt==='string'&&new Date(p.registeredAt).toISOString()===p.registeredAt,'MASTER_FIRST_MEMBERSHIP_RECEIPT');
 const source=await globalThis.AtRealSource103.decode(raw);
 validateMembershipProposal(source,p.membership,p.referenceDay);
 check(p.existingIds.every(i=>source.people.some(x=>x.person_id===i)),'MASTER_FIRST_EXISTING_IDS');
 const sealed=await sealPhoneSteps(exactRows(p.membership.evidence,p.existingIds,a.actorUid,p.registeredAt));
 check(sealed.rootHash===a.rootHash&&sealed.steps.length===a.count,'MASTER_FIRST_PLAN_DIGEST');
 return {schema:'phone-private-plan-v1',job:a.job,sourceSha:a.sourceSha,sourceRevision:a.sourceRevision,...sealed};
}
// MASTER reviews actual business inputs in the app. The digest commits to the
// reviewed proposal, not to independent evidence or externally verified truth.
export async function prepareMasterFirstRegistration(preview,inventory,{registeredAt,confirmed=false}={}){
 check(confirmed===true&&preview?.schema==='atasst-first-registration-preview-v1'&&preview.writes===0&&preview.operationalWriteAllowed===false&&id(preview.actorUid)&&id(preview.operationId)&&inventory?.actorUid===preview.actorUid,'MASTER_FIRST_REVIEW_REQUIRED');
 check(inventory.sourceState?.sha256===preview.expected.sourceSha&&inventory.sourceState?.revision===preview.expected.sourceRevision&&preview.proposedSourceRevision===preview.expected.sourceRevision+(preview.sourceChanged?1:0),'MASTER_FIRST_STALE_SOURCE');
 check(preview.sourceChanged===(preview.sourceRaw.sha256!==preview.expected.sourceSha),'MASTER_FIRST_SOURCE_BINDING');
 const next=await globalThis.AtRealSource103.decode(preview.sourceRaw);await decodeTalk(preview.talkRaw);
 const {personEvidence}=validateMembershipProposal(next,preview.membership,preview.referenceDay);
 check(Array.isArray(inventory.existingPeople)&&Array.isArray(inventory.existingAccounts)&&new Set(inventory.existingPeople.map(p=>p.person_id)).size===inventory.existingPeople.length&&new Set(inventory.existingAccounts.map(p=>p.uid)).size===inventory.existingAccounts.length,'MASTER_FIRST_EXISTING_INVENTORY');
 validateExisting(new Map(inventory.existingPeople.map(p=>[p.person_id,p])),new Map(inventory.existingAccounts.map(a=>[a.uid,a.data])),personEvidence,preview.actorUid);
 check(typeof registeredAt==='string'&&new Date(registeredAt).toISOString()===registeredAt,'MASTER_FIRST_REVIEW_TIME');
 const existingIds=inventory.existingPeople.map(p=>p.person_id).sort(),membershipJson=JSON.stringify({membership:preview.membership,referenceDay:preview.referenceDay,registeredAt,existingIds});
 check(enc.encode(membershipJson).length<=cap,'MASTER_FIRST_MEMBERSHIP_CAPACITY');
 const sealed=await sealPhoneSteps(exactRows(preview.membership.evidence,existingIds,preview.actorUid,registeredAt));
 check(sealed.steps.length>0,'MASTER_FIRST_EMPTY_PLAN');
 const authority={job:preview.operationId,actorUid:preview.actorUid,reviewerUid:preview.actorUid,reviewMode:'MASTER_SELF',count:sealed.steps.length,rootHash:sealed.rootHash,sourceSha:preview.sourceRaw.sha256,sourceRevision:preview.proposedSourceRevision,previousSourceSha:preview.expected.sourceSha,previousSourceRevision:preview.expected.sourceRevision,talkSha:preview.talkRaw.sha256,catalogSha:preview.talkRaw.catalog_sha256,membershipJson,membershipSha:await hash(membershipJson)};
 return {schema:'atasst-master-first-plan-v1',authority,sourceRaw:structuredClone(preview.sourceRaw),talkRaw:structuredClone(preview.talkRaw),packet:{schema:'phone-private-plan-v1',job:authority.job,sourceSha:authority.sourceSha,sourceRevision:authority.sourceRevision,...sealed},inventory:structuredClone(inventory)};
}
export function createMasterFirstRegistrationCandidate({db,sdk,session,readInventory,enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','MASTER_FIRST_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),authority=ref('phonePreparationAuthority','current'),source=ref('sourceImportState','current'),talk=ref('publicTalkState','current'),catalog=ref('publicTalkCatalogAnchor','current'),client=createPhonePreparationCandidate({db,sdk,enabled:true});
 const guard=g=>check(g?.uid&&g.same(),'MASTER_FIRST_SESSION_CHANGED');
 const read=async(g,path)=>{guard(g);const s=await sdk.getDocFromServer(path);guard(g);check(s.metadata.fromCache===false&&s.metadata.hasPendingWrites===false,'MASTER_FIRST_UNVERIFIED_READ');return s.exists()?s.data():null;};
 const authMatch=(a,b)=>a&&Object.entries(b).every(([k,v])=>same(a[k],v));
 async function load(){
  const g=session();guard(g);const a=await read(g,authority);if(!a)return null;
  check(a.actorUid===g.uid&&a.reviewerUid===g.uid&&a.reviewMode==='MASTER_SELF','MASTER_FIRST_OTHER_ACTOR');
  const progress=await client.preview();guard(g);
  const [s,t,c,sraw,traw]=await Promise.all([read(g,source),read(g,talk),read(g,catalog),read(g,ref('sourceImportBatches',a.sourceSha)),read(g,ref('publicTalkVersionBatches',a.talkSha))]);
  check(c?.schema==='atasst-public-talk-catalog-anchor-v1'&&c.sha256===a.catalogSha&&traw?.sha256===a.talkSha&&traw.catalog_sha256===a.catalogSha,'MASTER_FIRST_READBACK');
  if(!progress.ready)check(s?.sha256===a.sourceSha&&s.revision===a.sourceRevision&&t?.schema==='atasst-public-talk-pointer-v1'&&t.sha256===a.talkSha&&t.revision===1&&t.source_sha256===a.sourceSha&&t.source_revision===a.sourceRevision&&t.catalog_sha256===a.catalogSha,'MASTER_FIRST_READBACK');
  else check(s?.revision>=a.sourceRevision&&t?.schema==='atasst-public-talk-pointer-v1'&&t.revision>=1&&t.source_sha256===s.sha256&&t.source_revision===s.revision&&t.catalog_sha256===a.catalogSha,'MASTER_FIRST_CURRENT_REFERENCE');
  await decodeTalk(traw);const packet=await recoverPacket(a,sraw);guard(g);
  return {authority:a,packet,progress};
 }
 async function approve(plan,{confirmed=false}={}){
  const g=session();guard(g);const a=plan?.authority;
  check(confirmed===true&&plan?.schema==='atasst-master-first-plan-v1'&&a?.actorUid===g.uid&&a.reviewerUid===g.uid,'MASTER_FIRST_REVIEW_REQUIRED');
  const old=await read(g,authority);
  if(old){check(authMatch(old,a),'MASTER_FIRST_ALREADY_APPROVED');return load();}
  const fresh=await readInventory();guard(g);
  const inv=plan.inventory;
  check(fresh.actorUid===g.uid&&fresh.sourceState?.sha256===a.previousSourceSha&&fresh.sourceState?.revision===a.previousSourceRevision&&same(fresh.existingPeople,inv.existingPeople)&&same(fresh.existingAccounts,inv.existingAccounts),'MASTER_FIRST_INVENTORY_CHANGED');
  const packet=await recoverPacket(a,plan.sourceRaw);await decodeTalk(plan.talkRaw);
  check(packet.rootHash===a.rootHash&&plan.talkRaw.sha256===a.talkSha&&plan.talkRaw.catalog_sha256===a.catalogSha,'MASTER_FIRST_PLAN_CHANGED');
  const changed=a.sourceSha!==a.previousSourceSha,ns=ref('sourceImportBatches',a.sourceSha),nt=ref('publicTalkVersionBatches',a.talkSha),os=ref('sourceImportBatches',a.previousSourceSha);
  check(a.sourceRevision===a.previousSourceRevision+(changed?1:0),'MASTER_FIRST_SOURCE_REVISION');
  await sdk.runTransaction(db,async tx=>{
   guard(g);
   const [ap,sp,tp,cp,tb,oldBatch,...newBatch]=await Promise.all([authority,source,talk,catalog,nt,os,...(changed?[ns]:[])].map(p=>tx.get(p)));
   check(!ap.exists()&&!tp.exists()&&!cp.exists()&&!tb.exists()&&newBatch.every(x=>!x.exists()),'MASTER_FIRST_ALREADY_INITIALIZED');
   check(sp.data()?.sha256===a.previousSourceSha&&sp.data().revision===a.previousSourceRevision&&oldBatch.data()?.sha256===a.previousSourceSha,'MASTER_FIRST_SOURCE_CHANGED');
   await globalThis.AtRealSource103.decode(oldBatch.data());guard(g);
   const stamp=sdk.serverTimestamp();
   if(changed){tx.set(ns,{schema:plan.sourceRaw.schema,sha256:a.sourceSha,payload_json:plan.sourceRaw.payload_json,created_by:g.uid,created_at:stamp});tx.update(source,{sha256:a.sourceSha,revision:a.sourceRevision,updated_by:g.uid,updated_at:stamp});}
   tx.set(nt,{...plan.talkRaw,created_by:g.uid,created_at:stamp});
   tx.set(catalog,{schema:'atasst-public-talk-catalog-anchor-v1',sha256:a.catalogSha});
   tx.set(talk,{schema:'atasst-public-talk-pointer-v1',sha256:a.talkSha,revision:1,catalog_sha256:a.catalogSha,source_sha256:a.sourceSha,source_revision:a.sourceRevision,updated_by:g.uid,updated_at:stamp});
   tx.set(authority,{...a,approvedAt:stamp});
  });
  const result=await load();check(authMatch(result?.authority,a),'MASTER_FIRST_APPROVAL_UNKNOWN');return result;
 }
 // Exact approved plan is reconstructable from protected server records.
 async function stage({confirmed=false}={}){
  check(confirmed===true,'MASTER_FIRST_CONFIRMATION');const g=session(),p=await load();guard(g);check(p,'MASTER_FIRST_NOT_APPROVED');if(p.progress.ready)return p.progress;return client.stagePlan(p.packet,{stillCurrent:g.same});
 }
 async function resume({confirmed=false,limit=8}={}){
  check(confirmed===true,'MASTER_FIRST_CONFIRMATION');const g=session(),p=await load();guard(g);check(p,'MASTER_FIRST_NOT_APPROVED');if(p.progress.ready)return p.progress;return client.resume({job:p.packet.job,confirmed:true,limit,stillCurrent:g.same});
 }
 // Stage only the next bounded range, then materialize it. Restart from the
 // server cursor rather than restaging the confirmed prefix after a reload.
 async function continueRegistration({confirmed=false,limit=16,stillCurrent=()=>true,onProgress=()=>{}}={}){
  check(confirmed===true&&Number.isSafeInteger(limit)&&limit>=1&&limit<=32,'MASTER_FIRST_CONFIRMATION');
  const g=session(),p=await load();guard(g);check(p,'MASTER_FIRST_NOT_APPROVED');
  const alive=()=>g.same()&&stillCurrent();
  let progress=p.progress,initialCursorConfirmed=false;onProgress(progress);
  while(!progress.ready&&alive()){
   const prior=progress.next;
   try{
    await client.stagePlan(p.packet,{startIndex:prior,limit,stillCurrent:alive});
    if(!alive())break;
    progress=await client.resume({job:p.packet.job,confirmed:true,limit,stillCurrent:alive});
   }catch(e){
    if(!g.same())throw e;
    if(!alive()){progress=await client.preview();break;}
    throw e;
   }
   if(!progress.ready&&progress.next===prior){
    // First transaction may create only the cursor (not materialize a row).
    // Verify that specific transition once; any later stall fails closed.
    check(prior===0&&!initialCursorConfirmed,'MASTER_FIRST_PROGRESS_UNCONFIRMED');
    const cursor=await read(g,ref('phonePreparationState','bootstrap'));
    check(cursor?.job===p.packet.job&&cursor.next===0&&cursor.ready===false,'MASTER_FIRST_CURSOR_UNCONFIRMED');
    initialCursorConfirmed=true;
   }else check(progress.ready||progress.next>prior,'MASTER_FIRST_PROGRESS_UNCONFIRMED');
   onProgress(progress);
  }
  if(progress.ready&&alive()){
   const verified=await load();
   const [gate,epoch]=await Promise.all([read(g,ref('sparkSourceActivity','current')),read(g,ref('sparkMembershipEpoch','current'))]);
   check(verified?.progress?.ready===true&&verified.packet.rootHash===p.packet.rootHash&&gate?.schema==='spark-source-activity-v1'&&epoch?.schema==='spark-membership-epoch-v1','MASTER_FIRST_COMPLETION_UNCONFIRMED');
   progress=verified.progress;onProgress(progress);
  }
  return progress;
 }
 return Object.freeze({approve,load,stage,resume,continueRegistration});
}
