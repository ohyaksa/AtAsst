// Read-only candidate for constructing historical membership manifests.
// A digest is an integrity check, NOT proof that the supplied history is authoritative.
// Never use a client-created manifest alone to provision or finalize a meeting.
import './real-source-103.js';
import {bindingFromSource} from './attendance-mode-store.mjs';
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
// Firestore map field order is not a semantic property; preserve array order.
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
function date(x){
 if(typeof x!=='string'){
  check(typeof x?.toMillis==='function'&&x.nanoseconds===0,'INVALID_MEMBERSHIP_DATE');
  const ms=x.toMillis();check(Number.isFinite(ms),'INVALID_MEMBERSHIP_DATE');
  const kst=new Date(ms+9*3600000).toISOString();
  check(kst.endsWith('T00:00:00.000Z'),'INVALID_MEMBERSHIP_DATE');x=kst.slice(0,10);
 }
 check(typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x,'INVALID_MEMBERSHIP_DATE');
 return x;
}
async function hash(x){return Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),b=>b.toString(16).padStart(2,'0')).join('');}
const immutable=x=>Object.freeze(x);
async function base(batch,meetingDate,meetingType){
 check(typeof meetingDate==='string'&&date(meetingDate)===meetingDate&&typeof meetingType==='string'&&meetingType.trim()===meetingType&&meetingType.length>0&&meetingType.length<=100,'INVALID_MEETING');
 const source=await globalThis.AtRealSource103.decode(batch);
 const days=source.meeting_dates.filter(x=>x.date===meetingDate);
 check(days.length===1&&days[0].meeting_type===meetingType,'SCHEDULE_MISSING_OR_AMBIGUOUS');
 const binding=bindingFromSource(source,batch.sha256);
 return {source,binding};
}
function historyRow(doc,groups){
 const h=doc?.data;check(id(doc?.id)&&h?.membership_id===doc.id&&id(h.person_id)&&id(h.group_id)&&groups.has(h.group_id),'INVALID_MEMBERSHIP_REFERENCE');
 const start=date(h.valid_from),end=h.valid_to===null?null:date(h.valid_to);
 check(end===null||start<end,'INVALID_MEMBERSHIP_INTERVAL');
 check(Number.isSafeInteger(h.revision)&&h.revision>=0,'INVALID_MEMBERSHIP_REVISION');
 return {membership_id:h.membership_id,person_id:h.person_id,group_id:h.group_id,valid_from:start,valid_to:end,revision:h.revision};
}
function groupSet(groups){
 check(Array.isArray(groups)&&groups.length<=150,'INVALID_GROUPS');const set=new Set();
 for(const g of groups){check(id(g?.id)&&g.data?.group_id===g.id&&!set.has(g.id),'INVALID_GROUPS');set.add(g.id);}
 return set;
}
function orderedManifest(batch,meetingDate,meetingType,binding,memberships){
 return immutable({schema:'atasst-spark-historical-manifest-v1',meeting_date:meetingDate,meeting_type:meetingType,source_sha256:batch.sha256,
  roster_ids:immutable([...binding.personIds]),seat_ids:immutable([...binding.seatIds]),memberships:immutable(memberships.map(immutable))});
}
export async function buildHistoricalManifestCandidate({batch,meetingDate,meetingType,membershipDocs,groupDocs,inventoryComplete=false}){
 check(inventoryComplete===true&&Array.isArray(membershipDocs),'HISTORY_INVENTORY_REQUIRED');
 const {binding}=await base(batch,meetingDate,meetingType),groups=groupSet(groupDocs),known=new Set(binding.personIds),seen=new Set(),byPerson=new Map(binding.personIds.map(p=>[p,[]]));
 for(const doc of membershipDocs){
  check(id(doc?.id)&&!seen.has(doc.id)&&id(doc.data?.person_id),'INVALID_HISTORY_INVENTORY');seen.add(doc.id);
  if(!known.has(doc.data.person_id))continue;
  const h=historyRow(doc,groups);byPerson.get(h.person_id).push(h);
 }
 const rows=binding.personIds.map(p=>{
  const hs=byPerson.get(p).filter(h=>h.valid_from<=meetingDate&&(h.valid_to===null||meetingDate<h.valid_to));
  check(hs.length===1,'MEMBERSHIP_AT_MEETING_UNRESOLVED');return hs[0];
 });
 const manifest=orderedManifest(batch,meetingDate,meetingType,binding,rows);
 return immutable({manifest,manifestSha:await hash(manifest),official:false,authorityVerified:false});
}
// The pinned digest MUST be obtained from an independently protected finalized record.
// This function verifies consistency only; it cannot authenticate that record or digest.
export async function verifyPinnedHistoricalManifestCandidate({batch,meetingDate,meetingType,manifest,pinnedSha}){
 const {binding}=await base(batch,meetingDate,meetingType);
 check(sha(pinnedSha)&&manifest?.schema==='atasst-spark-historical-manifest-v1'&&manifest.meeting_date===meetingDate&&manifest.meeting_type===meetingType&&manifest.source_sha256===batch.sha256,'PINNED_MANIFEST_MISMATCH');
 check(same(manifest.roster_ids,binding.personIds)&&same(manifest.seat_ids,binding.seatIds)&&Array.isArray(manifest.memberships)&&manifest.memberships.length===binding.personIds.length,'PINNED_MANIFEST_MISMATCH');
 const seen=new Set(),rows=manifest.memberships.map((h,i)=>{
  check(h?.person_id===binding.personIds[i]&&id(h.membership_id)&&id(h.group_id)&&!seen.has(h.membership_id)&&Number.isSafeInteger(h.revision)&&h.revision>=0,'PINNED_MEMBERSHIP_INVALID');seen.add(h.membership_id);
  const start=date(h.valid_from),end=h.valid_to===null?null:date(h.valid_to);
  check(start<=meetingDate&&(end===null||meetingDate<end),'PINNED_MEMBERSHIP_INVALID');
  return {membership_id:h.membership_id,person_id:h.person_id,group_id:h.group_id,valid_from:start,valid_to:end,revision:h.revision};
 });
 const normalized=orderedManifest(batch,meetingDate,meetingType,binding,rows);
 check(same(normalized,manifest)&&await hash(normalized)===pinnedSha,'PINNED_MANIFEST_DIGEST_MISMATCH');
 return immutable({manifest:normalized,manifestSha:pinnedSha,official:false,authorityVerified:false});
}
