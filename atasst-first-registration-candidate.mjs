// Preflight for the observed four-collection installation, no database I/O.
// The supplied snapshot and account inventory must be obtained privately from a
// fresh authorized read. The count-only operational inspection cannot serve as it.
import './real-source-103.js';
import './source-intake-105.js';
import {planTalkInput,officialInputRegistry} from './atasst-official-input-candidate.mjs';
import {talkBatchCandidate} from './atasst-spark-weekend-commit-candidate.mjs';
import {validateMembershipProposal,validateExisting,attachMembershipEvidence,preparePhonePacket} from './attendance-phone-inventory-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const clone=x=>structuredClone(x),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const roots=['people','sourceImportBatches','sourceImportState','userAccounts'];
const validBaseRoots=x=>Array.isArray(x)&&x.length===roots.length&&new Set(x).size===roots.length&&roots.every(k=>x.includes(k));
async function buildFirstInputSource({sourceState,parts,membership,referenceDay,intake}){
 check(sourceState?.raw?.sha256===sourceState?.sha256&&Number.isSafeInteger(sourceState?.revision)&&sourceState.revision>=1,'FIRST_REGISTRATION_SOURCE');
 const base=await globalThis.AtRealSource103.decode(sourceState.raw);
 check(same(sourceState.data,base),'FIRST_REGISTRATION_SOURCE_MISMATCH');
 const ids=officialInputRegistry(intake).filter(p=>p.id!=='talk'&&p.id!=='membership').map(p=>p.id);
 check(parts&&Object.keys(parts).length===ids.length&&ids.every(k=>parts[k]?.part===k&&parts[k].import_schema==='atasst-initial-part-xlsx-v2'),'FIRST_REGISTRATION_SIX_PARTS');
 let candidate=clone(base);
 for(const k of ids)candidate=intake.mergeInitialPart(candidate,parts[k],k);
 const raw=await intake.envelope(candidate),canonicalBase=await intake.envelope(base),changed=raw.sha256!==canonicalBase.sha256;
 // A byte-identical existing snapshot is retained if the submitted values did not change.
 const nextRaw=changed?raw:{schema:sourceState.raw.schema,sha256:sourceState.raw.sha256,payload_json:sourceState.raw.payload_json};
 const next=await globalThis.AtRealSource103.decode(nextRaw);
 const {personEvidence}=validateMembershipProposal(next,membership,referenceDay);
 return {nextRaw,next,changed,personEvidence};
}
// Read-only local linkage review against a verified current source snapshot.
// Deliberately no physical person/account inventory or registration authority.
export async function previewFirstInputLinkage({sourceState,parts,talk,membership,referenceDay,operationId,confirmed=false,intake=globalThis.AtSourceIntake105}={}){
 check(confirmed===true&&id(operationId),'FIRST_INPUT_LINKAGE_CONFIRMATION');
 const {next,changed}=await buildFirstInputSource({sourceState,parts,membership,referenceDay,intake});
 const planned=await planTalkInput(talk,{source:next,current:null,confirmed:true,operationId,decide:()=>true});
 return {sourceSha:sourceState.sha256,sourceRevision:sourceState.revision,sourceChanged:changed,counts:{people:next.people.length,vehicles:next.vehicles.length,meetings:next.meeting_dates.length,appointments:next.appointments.length,seats:next.seats.length,topics:planned.state.topics.length,externalSpeakers:planned.state.speakers.length,talks:planned.state.assignments.length,memberships:membership.evidence.memberships.length},accountInventoryVerified:false,operationalWriteAllowed:false,writes:0};
}
export async function previewFirstRegistration({sourceState,existingPeople,existingAccounts,rootCollections,parts,talk,membership,referenceDay,actorUid,operationId,decideTalk,confirmed=false,intake=globalThis.AtSourceIntake105}){
 check(confirmed===true&&id(actorUid)&&id(operationId)&&validBaseRoots(rootCollections),'FIRST_REGISTRATION_PRECONDITION');
 const {nextRaw,next,changed,personEvidence}=await buildFirstInputSource({sourceState,parts,membership,referenceDay,intake});
 check(Array.isArray(existingPeople)&&Array.isArray(existingAccounts)&&new Set(existingPeople.map(p=>p.person_id)).size===existingPeople.length&&new Set(existingAccounts.map(a=>a.uid)).size===existingAccounts.length,'FIRST_REGISTRATION_ACCOUNT_INVENTORY');
 validateExisting(new Map(existingPeople.map(p=>[p.person_id,p])),new Map(existingAccounts.map(a=>[a.uid,a.data])),personEvidence,actorUid);
 const planned=await planTalkInput(talk,{source:next,current:null,confirmed:true,operationId,decide:decideTalk});
 const talkRaw=await talkBatchCandidate(planned.state);
 const expected={sourceSha:sourceState.sha256,sourceRevision:sourceState.revision,rootCollections:[...roots]};
 const counts={people:next.people.length,vehicles:next.vehicles.length,meetings:next.meeting_dates.length,appointments:next.appointments.length,seats:next.seats.length,topics:planned.state.topics.length,externalSpeakers:planned.state.speakers.length,talks:planned.state.assignments.length,memberships:membership.evidence.memberships.length,preservedPeople:existingPeople.length,preservedAccounts:existingAccounts.length};
 return {schema:'atasst-first-registration-preview-v1',expected,sourceChanged:changed,sourceRaw:nextRaw,proposedSourceRevision:sourceState.revision+(changed?1:0),talkRaw,talkDecisions:planned.decisions,counts,membership:clone(membership),referenceDay,actorUid,operationId,writes:0,operationalWriteAllowed:false,requiresIndependentEvidence:true,requiresFreshAuthority:true};
}
// Reuse the existing sealed phone-plan format only after the trusted evidence
// has independently been provided and matched. It does not establish authority.
export async function prepareFirstMembership(preview,privateInventory){
 check(preview?.schema==='atasst-first-registration-preview-v1'&&preview.operationalWriteAllowed===false&&privateInventory?.schema==='phone-private-inventory-v1','FIRST_REGISTRATION_PREVIEW_REQUIRED');
 check(privateInventory.raw?.sha256===preview.sourceRaw.sha256&&privateInventory.sourceRevision===preview.proposedSourceRevision&&privateInventory.referenceDay===preview.referenceDay&&privateInventory.actorUid===preview.actorUid,'FIRST_REGISTRATION_BINDING_CHANGED');
 const attached=await attachMembershipEvidence(privateInventory,preview.membership);
 return preparePhonePacket(attached);
}
