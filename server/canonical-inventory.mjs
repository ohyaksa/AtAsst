/* Bounded, transaction-bound inventory for canonical rows. No membership path guess. */
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const check=(x,c)=>{if(!x)throw Error(c);};
const root=(m,r)=>{check(id(m)&&id(r),'INVALID_INVENTORY_ID');return 'attendanceMeetings/'+m+'/attendanceRevisions/'+r;};
async function list(tx,path,max){check(typeof tx.list==='function','TRANSACTION_INVENTORY_REQUIRED');const rows=await tx.list(path,max);check(Array.isArray(rows)&&rows.length<=max&&rows.every(x=>id(x.id)&&x.data&&typeof x.data==='object')&&new Set(rows.map(x=>x.id)).size===rows.length,'INVALID_INVENTORY');return rows;}
export async function readCanonicalInventory(tx,{meetingId,revisionId,max=500}){
 check(Number.isSafeInteger(max)&&max>=1&&max<=500,'INVALID_INVENTORY_LIMIT');
 const rows=await list(tx,root(meetingId,revisionId)+'/items',max);
 check(rows.every(x=>x.data.participant_key===x.id),'CANONICAL_DOCUMENT_KEY_MISMATCH');
 return rows.map(x=>x.data);
}
export async function verifyRestrictedReopenInventory(tx,{meeting,sourceRevision,targetRevision,job,allowV2=false}){
 // Restrict this verifier to the new mode3 zero-guest contract. Existing legacy
 // occupancy is not migrated, and unexpected rows must fail closed.
 const m=meeting?.meeting_id,s=sourceRevision?.revision_id,t=targetRevision?.revision_id;
 check(id(m)&&id(s)&&id(t)&&s!==t&&job?.meeting_id===m&&job.source_revision_id===s&&job.target_revision_id===t&&(allowV2&&sourceRevision.finalized_summary?.schema_version===2||sourceRevision.finalized_summary?.schema_version!==2&&sourceRevision.finalization_candidate?.preferred_mode===3&&sourceRevision.finalization_candidate?.guest?.inPerson===0&&sourceRevision.finalization_candidate?.guest?.zoom===0),'RESTRICTED_INVENTORY_CONTRACT');
 const [old,copy,occupancy]=await Promise.all([readCanonicalInventory(tx,{meetingId:m,revisionId:s,max:150}),readCanonicalInventory(tx,{meetingId:m,revisionId:t,max:150}),list(tx,'attendanceMeetings/'+m+'/seatOccupancies',300)]);
 const keys=job.manifest_item_keys;
 check(Array.isArray(keys)&&new Set(keys).size===keys.length&&keys.length===old.length&&keys.length===copy.length&&old.every(x=>x.participant_type==='PERSON'&&keys.includes(x.participant_key))&&copy.every(x=>x.participant_type==='PERSON'&&keys.includes(x.participant_key))&&occupancy.length===0,'LEGACY_INVENTORY_MISMATCH');
 return true; // executor independently checks exact old and target hashes and frozen locks.
}

// Supply membership history only from an independently verified, trusted reader.
// Do not guess production collection names, validity dates or identity links.
export function createRestrictedCanonicalReader(readVerifiedMemberships){
 check(typeof readVerifiedMemberships==='function','MEMBERSHIP_READER_REQUIRED');
 return async(tx,context)=>{
  const items=await readCanonicalInventory(tx,{...context,max:150});
  check(items.every(x=>x.participant_type==='PERSON'),'RESTRICTED_CANONICAL_PERSON_ONLY');
  const h=await readVerifiedMemberships(tx,context);
  check(h?.verified===true&&h.meetingDate===context.meetingDate&&h.sourceSha===context.sourceSha&&Array.isArray(h.memberships)&&Array.isArray(h.groups)&&h.memberships.length<=2000&&h.groups.length<=150,'MEMBERSHIP_EVIDENCE_UNVERIFIED');
  return {items,memberships:h.memberships,groups:h.groups,inventoryVerified:true};
 };
}

// Enumerate only the known observation schema, including orphaned subcollections beneath
// missing parent documents. A complete collection query is required, not a sample.
export async function verifyObservationInventory(tx,{meetingId,revisionId,modes,binding,empty=false}){
 check(Array.isArray(modes)&&modes.length>0&&modes.every(x=>[1,2,3].includes(x))&&new Set(modes).size===modes.length&&Array.isArray(binding?.personIds)&&binding.personIds.length<=150&&Array.isArray(binding?.seatIds)&&binding.seatIds.length<=300,'OBSERVATION_INVENTORY_CONTRACT');
 const prefix=root(meetingId,revisionId)+'/modeObservations';
 const aggregates=await list(tx,prefix,3);
 const selected=new Set(modes.map(n=>'mode'+n));
 check(aggregates.every(x=>!empty&&selected.has(x.id)),'OBSERVATION_INVENTORY_MISMATCH');
 const persons=new Set(binding.personIds),seats=new Set(binding.seatIds);
 for(const n of [1,2,3]){
  const enabled=!empty&&modes.includes(n),p=prefix+'/mode'+n;
  const [items,locks]=await Promise.all([list(tx,p+'/items',150),list(tx,p+'/seatLocks',300)]);
  check(items.every(x=>enabled&&n!==1&&persons.has(x.id)&&x.data.person_id===x.id)&&locks.every(x=>enabled&&n===3&&seats.has(x.id)&&x.data.position_id===x.id),'OBSERVATION_INVENTORY_MISMATCH');
 }
 return true;
}
