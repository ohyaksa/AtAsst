import './real-source-103.js';
import {sealPhoneSteps} from './attendance-phone-plan-format.mjs';
import {buildHistoricalManifestCandidate} from './attendance-historical-manifest-candidate.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const unique=(rows,key,code)=>{check(Array.isArray(rows),code);const m=new Map();for(const x of rows){check(id(x?.[key])&&!m.has(x[key]),code);m.set(x[key],x);}return m;};
function validateMembershipRows(source,evidence,referenceDay,{requireEvidence}){
 check(date(referenceDay),'BOOTSTRAP_REFERENCE_DAY');
 const personEvidence=unique(evidence.people,'person_id','BOOTSTRAP_PERSON_EVIDENCE'),groups=unique(evidence.groups,'group_id','BOOTSTRAP_GROUP_EVIDENCE'),history=unique(evidence.memberships,'membership_id','BOOTSTRAP_HISTORY_EVIDENCE');
 check(personEvidence.size>=1&&personEvidence.size<=150&&groups.size>=1&&groups.size<=150&&history.size>=personEvidence.size&&history.size<=2000,'BOOTSTRAP_INVENTORY_LIMIT');
  check(source.people.length===personEvidence.size,'BOOTSTRAP_ROSTER_EVIDENCE_MISMATCH');
  const sourcePeople=unique(source.people,'person_id','BOOTSTRAP_SOURCE_IDS');
  for(const [p,row] of personEvidence){const s=sourcePeople.get(p);check(s&&row.display_name===s.display_name&&row.is_active===true,'BOOTSTRAP_PERSON_EVIDENCE_MISMATCH');}
  for(const [g,row] of groups){check(['ACTIVE','INACTIVE'].includes(row.active_state)&&typeof row.group_name==='string'&&row.group_name.trim(),'BOOTSTRAP_GROUP_EVIDENCE');}
  const byPerson=new Map([...personEvidence.keys()].map(p=>[p,[]]));
  for(const [m,row] of history){check(byPerson.has(row.person_id)&&groups.has(row.group_id)&&date(row.valid_from)&&(row.valid_to===null||date(row.valid_to)&&row.valid_to>row.valid_from)&&(!requireEvidence||sha(row.evidence_sha256)),'BOOTSTRAP_HISTORY_EVIDENCE');byPerson.get(row.person_id).push(row);}
  for(const [p,rows] of byPerson){
   rows.sort((a,b)=>a.valid_from.localeCompare(b.valid_from));
   check(rows.every((row,i)=>i===0||rows[i-1].valid_to!==null&&rows[i-1].valid_to<=row.valid_from),'BOOTSTRAP_OVERLAPPING_HISTORY');
   const current=rows.filter(x=>x.valid_from<=referenceDay&&(x.valid_to===null||referenceDay<x.valid_to)),s=sourcePeople.get(p);
   check(current.length===1&&current[0].group_id===s.group_id&&groups.get(s.group_id).active_state==='ACTIVE'&&groups.get(s.group_id).group_name===s.group_name,'BOOTSTRAP_CURRENT_MEMBERSHIP_UNRESOLVED');
  }
 return {personEvidence,groups,history};
}
// Pure input validates only business structure. It is not a proof and cannot authorize writes.
export function validateMembershipProposal(source,proposal,referenceDay){
 check(proposal?.schema==='atasst-membership-input-xlsx-v2'&&proposal.evidence,'MEMBERSHIP_PROPOSAL_SCHEMA');
 const ev=proposal.evidence,keys=['people','groups','memberships'];
 check(Object.keys(ev).length===3&&keys.every(k=>Array.isArray(ev[k])),'MEMBERSHIP_PROPOSAL_SCHEMA');
 const allowed={people:['person_id','display_name','is_active'],groups:['group_id','group_name','active_state'],memberships:['membership_id','person_id','group_id','valid_from','valid_to']};
 for(const k of keys)check(ev[k].every(row=>row&&Object.keys(row).length===allowed[k].length&&allowed[k].every(c=>Object.hasOwn(row,c))),'MEMBERSHIP_PROPOSAL_EXTRA_FIELD');
 return validateMembershipRows(source,ev,referenceDay,{requireEvidence:false});
}
export function validateInventory(source,evidence,referenceDay){
 return validateMembershipRows(source,evidence,referenceDay,{requireEvidence:true});
}
export function validateExisting(people,accounts,personEvidence,actorUid){
  for(const [p,row] of people){const ev=personEvidence.get(p);check(ev&&row.person_id===p&&row.display_name===ev.display_name&&row.is_active===true,'BOOTSTRAP_EXISTING_PERSON_REVIEW');if(row.user_account_uid)check(accounts.get(row.user_account_uid)?.person_id===p,'BOOTSTRAP_ACCOUNT_LINK_MISMATCH');}
  for(const [u,row] of accounts)check(id(u)&&['MASTER_ADMIN','ADMIN'].includes(row.role)&&['ACTIVE','SUSPENDED'].includes(row.account_status)&&people.get(row.person_id)?.user_account_uid===u,'BOOTSTRAP_ACCOUNT_LINK_MISMATCH');
  const actor=accounts.get(actorUid);check(actor?.role==='MASTER_ADMIN'&&actor.account_status==='ACTIVE','BOOTSTRAP_MASTER_REQUIRED');
}
export function buildRows(evidence,existing,actor,registeredAt){
  const rows=[],add=(path,data)=>rows.push({path,data});
  for(const p of evidence.people){
   if(!existing.has(p.person_id))add('people/'+p.person_id,{person_id:p.person_id,display_name:p.display_name,is_active:true});
   add('attendanceParticipants/'+p.person_id,{display_name:p.display_name,is_active:true});
   add('personMembershipControls/'+p.person_id,{person_id:p.person_id,membership_revision:0,last_correction_id:null,updated_at:registeredAt,updated_by_uid:actor});
  }
  for(const g of evidence.groups)add('groups/'+g.group_id,{group_id:g.group_id,group_name:g.group_name,active_state:g.active_state});
  for(const m of evidence.memberships){
   const projection={person_id:m.person_id,group_id:m.group_id,valid_from:m.valid_from,valid_to:m.valid_to};
   add('personGroupMemberships/'+m.membership_id,{...projection,membership_id:m.membership_id,revision:1,last_correction_id:null,created_at:registeredAt,created_by_uid:actor,updated_at:registeredAt,updated_by_uid:actor,change_reason:'initial verified inventory'});
   add('attendanceParticipants/'+m.person_id+'/groupMemberships/'+m.membership_id,projection);
  }
  rows.sort((a,b)=>a.path.localeCompare(b.path));check(rows.length<=4600&&new Set(rows.map(x=>x.path)).size===rows.length,'BOOTSTRAP_PLAN_LIMIT');return rows;
 }

// Excel supplies evidence only. Trusted source and existing account inventory
// remain from the separate private basis; never accept an Excel grant.
export async function attachMembershipEvidence(inventory,workbook){
 check(inventory?.schema==='phone-private-inventory-v1'&&['atasst-membership-evidence-xlsx-v1','atasst-membership-input-xlsx-v2'].includes(workbook?.schema)&&workbook.evidence,'PHONE_EVIDENCE_FORMAT');
 const evidence=workbook.evidence,keys=['people','groups','memberships'];
 check(Object.keys(evidence).length===3&&keys.every(k=>Array.isArray(evidence[k])),'PHONE_EVIDENCE_FORMAT');
 let normalized=structuredClone(evidence);
 const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
 // Pure input is a proposal, not proof. Match existing independently checked
 // private evidence; never generate an evidence hash from an unverified row.
 if(workbook.schema==='atasst-membership-input-xlsx-v2'){
  check(inventory.evidence&&keys.every(k=>Array.isArray(inventory.evidence[k])),'PHONE_MEMBERSHIP_REVIEW_REQUIRED');
  const strip=x=>({people:x.people,groups:x.groups,memberships:x.memberships.map(({evidence_sha256,...row})=>row)});
  const sort=(key,rows)=>[...rows].sort((a,b)=>String(a[key]).localeCompare(String(b[key]))),ids=['person_id','group_id','membership_id'],expected=strip(inventory.evidence);
  check(keys.every((k,i)=>JSON.stringify(stable(sort(ids[i],expected[k])))===JSON.stringify(stable(sort(ids[i],normalized[k])))),'PHONE_EVIDENCE_CONFLICT');
  normalized=structuredClone(inventory.evidence);
 }
 // A separately supplied existing evidence is not silently replaced.
 if(inventory.evidence)check(keys.every(k=>JSON.stringify(stable(inventory.evidence[k]))===JSON.stringify(stable(normalized[k]))),'PHONE_EVIDENCE_CONFLICT');
 const source=await globalThis.AtRealSource103.decode(inventory.raw);
 validateInventory(source,normalized,inventory.referenceDay);
 return {...inventory,evidence:normalized};
}
// The operator supplies a private read-only inventory. Completeness and approval
// of that inventory are distinct from the consistency checks performed here.
export async function preparePhonePacket({job,raw,sourceRevision,actorUid,registeredAt,referenceDay,meetingType,evidence,existingPeople,existingAccounts}){
 check(id(job)&&id(actorUid)&&Number.isSafeInteger(sourceRevision)&&sourceRevision>=1&&date(referenceDay)&&new Date(registeredAt).toISOString()===registeredAt,'PHONE_PLAN_HEADER');
 const source=await globalThis.AtRealSource103.decode(raw);
 const {personEvidence,groups,history}=validateInventory(source,evidence,referenceDay);
 const people=unique(existingPeople,'person_id','PHONE_EXISTING_PEOPLE'),accounts=new Map();
 for(const {uid,data} of existingAccounts){check(id(uid)&&!accounts.has(uid),'PHONE_EXISTING_ACCOUNTS');accounts.set(uid,data);}
 validateExisting(people,accounts,personEvidence,actorUid);
 await buildHistoricalManifestCandidate({batch:raw,meetingDate:referenceDay,meetingType,inventoryComplete:true,groupDocs:[...groups].map(([id,data])=>({id,data})),membershipDocs:[...history].map(([id,data])=>({id,data:{...data,revision:1}}))});
 const rows=buildRows(evidence,new Set(people.keys()),actorUid,registeredAt).map(({path,data})=>{
  const parts=path.split('/'),row={...data};
  for(const k of ['updated_at','created_at'])if(k in row)row[k]=Date.parse(row[k]);
  for(const k of ['valid_from','valid_to'])if(k in row&&row[k]!==null)row[k]=Date.parse(row[k]+'T00:00:00+09:00');
  return {kind:parts.length===4?'projection':parts[0],parent:parts.length===4?parts[1]:'',key:parts.at(-1),row};
 });
 return {schema:'phone-private-plan-v1',job,sourceSha:raw.sha256,sourceRevision,...await sealPhoneSteps(rows)};
}
