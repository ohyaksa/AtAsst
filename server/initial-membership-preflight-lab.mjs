// First registration PREPARATION only. No production path, no write or Auth mutation.
import '../real-source-103.js';
import {createHash} from 'node:crypto';
import {buildHistoricalManifestCandidate} from '../attendance-historical-manifest-candidate.mjs';
const project='demo-atasst-draft-010',check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
export function initialMembershipBaselineDigest(people,accounts){
 const rows=m=>[...m].sort(([a],[b])=>a.localeCompare(b)).map(([id,data])=>({id,data:stable(data)}));
 return hash({people:rows(people),accounts:rows(accounts)});
}
const unique=(rows,key,code)=>{check(Array.isArray(rows),code);const m=new Map();for(const x of rows){check(id(x?.[key])&&!m.has(x[key]),code);m.set(x[key],x);}return m;};
export async function prepareInitialMembershipLab({db,projectId,actorUid,expectedSourceSha,expectedSourceRevision,referenceDay,meetingType,evidence,confirmedInventory=false}){
 check(db?.projectId===project&&projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080','BOOTSTRAP_LAB_ONLY');
 check(confirmedInventory===true&&id(actorUid)&&sha(expectedSourceSha)&&Number.isSafeInteger(expectedSourceRevision)&&expectedSourceRevision>=1&&date(referenceDay),'BOOTSTRAP_CONFIRMATION_REQUIRED');
 check(evidence&&sha(evidence.digest)&&hash({people:evidence.people,groups:evidence.groups,memberships:evidence.memberships})===evidence.digest,'BOOTSTRAP_EVIDENCE_DIGEST');
 const personEvidence=unique(evidence.people,'person_id','BOOTSTRAP_PERSON_EVIDENCE'),groups=unique(evidence.groups,'group_id','BOOTSTRAP_GROUP_EVIDENCE'),history=unique(evidence.memberships,'membership_id','BOOTSTRAP_HISTORY_EVIDENCE');
 check(personEvidence.size>=1&&personEvidence.size<=150&&groups.size>=1&&groups.size<=150&&history.size>=personEvidence.size&&history.size<=2000,'BOOTSTRAP_INVENTORY_LIMIT');
 return db.runTransaction(async tx=>{
  const get=async p=>(await tx.get(db.doc(p))).data();
  const [pointer,gate,epoch]=await Promise.all(['sourceImportState/current','sparkSourceActivity/current','sparkMembershipEpoch/current'].map(get));
  check(pointer?.sha256===expectedSourceSha&&pointer.revision===expectedSourceRevision,'BOOTSTRAP_SOURCE_STALE');
  check(!gate&&!epoch,'BOOTSTRAP_EXISTING_CONTROL_REVIEW');
  for(const path of ['groups','personGroupMemberships','personMembershipControls','attendanceParticipants','membershipCorrectionAudits','attendanceMeetings','attendanceMeetingDays','sparkDayManifests','sparkDayManifestPointers','sparkManifestVersions']){
   check((await tx.get(db.collection(path).limit(1))).empty,'BOOTSTRAP_EXISTING_INVENTORY_REVIEW');
  }
  // A projection child without a parent is also an existing target.
  check((await tx.get(db.collectionGroup('groupMemberships').limit(1))).empty,'BOOTSTRAP_ORPHAN_PROJECTION_REVIEW');
  const raw=await get('sourceImportBatches/'+expectedSourceSha),source=await globalThis.AtRealSource103.decode(raw);
  check(raw.sha256===expectedSourceSha&&source.people.length===personEvidence.size,'BOOTSTRAP_ROSTER_EVIDENCE_MISMATCH');
  const sourcePeople=unique(source.people,'person_id','BOOTSTRAP_SOURCE_IDS');
  for(const [p,row] of personEvidence){const s=sourcePeople.get(p);check(s&&row.display_name===s.display_name&&row.is_active===true,'BOOTSTRAP_PERSON_EVIDENCE_MISMATCH');}
  for(const [g,row] of groups){check(['ACTIVE','INACTIVE'].includes(row.active_state)&&typeof row.group_name==='string'&&row.group_name.trim(),'BOOTSTRAP_GROUP_EVIDENCE');}
  const byPerson=new Map([...personEvidence.keys()].map(p=>[p,[]]));
  for(const [m,row] of history){check(byPerson.has(row.person_id)&&groups.has(row.group_id)&&date(row.valid_from)&&(row.valid_to===null||date(row.valid_to)&&row.valid_to>row.valid_from)&&sha(row.evidence_sha256),'BOOTSTRAP_HISTORY_EVIDENCE');byPerson.get(row.person_id).push(row);}
  for(const [p,rows] of byPerson){
   rows.sort((a,b)=>a.valid_from.localeCompare(b.valid_from));
   check(rows.every((row,i)=>i===0||rows[i-1].valid_to!==null&&rows[i-1].valid_to<=row.valid_from),'BOOTSTRAP_OVERLAPPING_HISTORY');
   const current=rows.filter(x=>x.valid_from<=referenceDay&&(x.valid_to===null||referenceDay<x.valid_to)),s=sourcePeople.get(p);
   check(current.length===1&&current[0].group_id===s.group_id&&groups.get(s.group_id).active_state==='ACTIVE'&&groups.get(s.group_id).group_name===s.group_name,'BOOTSTRAP_CURRENT_MEMBERSHIP_UNRESOLVED');
  }
  const [peopleSnap,accountsSnap]=await Promise.all([tx.get(db.collection('people').limit(151)),tx.get(db.collection('userAccounts').limit(151))]);
  check(peopleSnap.size<=150&&accountsSnap.size<=150,'BOOTSTRAP_CANONICAL_INVENTORY_LIMIT');
  const people=new Map(peopleSnap.docs.map(x=>[x.id,x.data()])),accounts=new Map(accountsSnap.docs.map(x=>[x.id,x.data()]));
  for(const [p,row] of people){const ev=personEvidence.get(p);check(ev&&row.person_id===p&&row.display_name===ev.display_name&&row.is_active===true,'BOOTSTRAP_EXISTING_PERSON_REVIEW');if(row.user_account_uid)check(accounts.get(row.user_account_uid)?.person_id===p,'BOOTSTRAP_ACCOUNT_LINK_MISMATCH');}
  for(const [u,row] of accounts)check(id(u)&&['MASTER_ADMIN','ADMIN'].includes(row.role)&&['ACTIVE','SUSPENDED'].includes(row.account_status)&&people.get(row.person_id)?.user_account_uid===u,'BOOTSTRAP_ACCOUNT_LINK_MISMATCH');
  const actor=accounts.get(actorUid);check(actor?.role==='MASTER_ADMIN'&&actor.account_status==='ACTIVE','BOOTSTRAP_MASTER_REQUIRED');
  const manifest=await buildHistoricalManifestCandidate({batch:raw,meetingDate:referenceDay,meetingType,inventoryComplete:true,groupDocs:[...groups].map(([id,data])=>({id,data})),membershipDocs:[...history].map(([id,data])=>({id,data:{...data,revision:1}}))});
  const count={existingPeople:people.size,newPeople:personEvidence.size-people.size,accounts:accounts.size,groups:groups.size,memberships:history.size,participantParents:personEvidence.size,controls:personEvidence.size,projectionRows:history.size,initialControls:2};
  const plannedCreates=count.newPeople+count.groups+count.memberships+count.participantParents+count.controls+count.projectionRows+count.initialControls;
  // No rows, names, ids, account aliases, or membership dates in the public result.
  return {schema:'atasst-initial-membership-preflight-lab-v1',sourceSha:raw.sha256,sourceRevision:pointer.revision,evidenceDigest:evidence.digest,manifestSha:manifest.manifestSha,baselineDigest:initialMembershipBaselineDigest(people,accounts),counts:count,plannedCreates,requiresStagedApply:plannedCreates>450,actualWrites:0,authorityVerified:false,activationAllowed:false};
 },{readOnly:true});
}
