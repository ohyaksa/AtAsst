// Trusted Admin SDK benchmark only. Never use a browser-supplied inventory,
// never invoke against an operational DB. Publication remains read-only to clients.
import {buildHistoricalManifestCandidate,verifyPinnedHistoricalManifestCandidate} from '../attendance-historical-manifest-candidate.mjs';
import {assertCurrentReferenceLinkLab} from './reference-attendance-link-lab.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const exact=(x,keys)=>x&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const sameTime=(a,b)=>a===null||b===null?a===b:typeof a?.isEqual==='function'&&a.isEqual(b);
// The new epoch-bound publisher requires complete canonical/read projection
// equivalence. Never infer missing history from current group or name.
export async function verifyProjectionInventory({db,tx,source,people,history}){
 const ids=source.people.map(x=>x.person_id),byPerson=new Map(ids.map(p=>[p,new Map()]));
 for(const row of history){
  const map=byPerson.get(row.data?.person_id);
  if(!map)continue;
  check(row.id===row.data.membership_id&&!map.has(row.id),'MANIFEST_HISTORY_IDENTITY');map.set(row.id,row.data);
 }
 const parents=await tx.getAll(...ids.map(p=>db.doc('attendanceParticipants/'+p)));
 for(let i=0;i<ids.length;i++){
  const canonical=people[i].data(),projection=parents[i].data(),raw=source.people[i];
  check(canonical.display_name===raw.display_name&&typeof canonical.is_active==='boolean','MANIFEST_CANONICAL_ROSTER_MISMATCH');
  check(canonical.is_active===true,'MANIFEST_INACTIVE_ROSTER_REVIEW');
  check(exact(projection,['display_name','is_active'])&&projection.display_name===canonical.display_name&&projection.is_active===canonical.is_active,'MANIFEST_PARTICIPANT_PROJECTION_MISMATCH');
 }
 let total=0;
 for(let offset=0;offset<ids.length;offset+=12){
  const block=ids.slice(offset,offset+12);
  const snapshots=await Promise.all(block.map(p=>tx.get(db.collection('attendanceParticipants/'+p+'/groupMemberships').limit(2001))));
  for(let i=0;i<block.length;i++){
   const person=block[i],q=snapshots[i],expected=byPerson.get(person);
   total+=q.size;check(total<=2000&&q.size===expected.size,'MANIFEST_PROJECTION_INVENTORY_MISMATCH');
   for(const d of q.docs){
    const x=d.data(),h=expected.get(d.id);
    check(h&&exact(x,['person_id','group_id','valid_from','valid_to'])&&x.person_id===person&&x.group_id===h.group_id&&sameTime(x.valid_from,h.valid_from)&&sameTime(x.valid_to,h.valid_to),'MANIFEST_PROJECTION_ROW_MISMATCH');
   }
  }
 }
}
export async function publishManifestLab({db,types,projectId,meetingDate,meetingType,expectedSourceSha,expectedSourceRevision,confirmed=false,requireMembershipEpoch=false}){
 check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.ATASST_DRAFT_CONFIRM==='demo-atasst-draft-010'&&projectId==='demo-atasst-draft-010'&&db?.projectId===projectId,'MANIFEST_LAB_ONLY');
 check(confirmed===true&&/^\d{4}-\d{2}-\d{2}$/.test(meetingDate??'')&&sha(expectedSourceSha)&&Number.isSafeInteger(expectedSourceRevision)&&expectedSourceRevision>0,'MANIFEST_CONFIRMATION');
 const ref=p=>db.doc(p);
 return db.runTransaction(async tx=>{
  const [p,g,m]=await Promise.all(['sourceImportState/current','sparkSourceActivity/current','attendanceMeetingDays/'+meetingDate].map(path=>tx.get(ref(path))));
  check(!(await tx.get(ref('phonePreparationAuthority/current'))).exists,'PHONE_PUBLISHER_BOUNDARY');
  const pointer=p.data(),gate=g.data();
  const epoch=requireMembershipEpoch?(await tx.get(ref('sparkMembershipEpoch/current'))).data():null;
  if(requireMembershipEpoch)check(epoch?.schema==='spark-membership-epoch-v1'&&Number.isSafeInteger(epoch.version)&&epoch.version>=0,'MANIFEST_MEMBERSHIP_EPOCH_MISSING');
  check(pointer?.sha256===expectedSourceSha&&pointer.revision===expectedSourceRevision,'MANIFEST_SOURCE_STALE');
  check(gate?.schema==='spark-source-activity-v1'&&gate.active_meeting_id===null&&gate.active_revision_id===null,'MANIFEST_ATTENDANCE_ACTIVE');
  check(!m.exists,'MANIFEST_DAY_ALREADY_PROVISIONED');
  const batch=(await tx.get(ref('sourceImportBatches/'+expectedSourceSha))).data();
  check(batch?.sha256===expectedSourceSha,'MANIFEST_SOURCE_MISSING');
  await assertCurrentReferenceLinkLab({db,tx,pointer,raw:batch});
  const data=await globalThis.AtRealSource103.decode(batch);
  // Full bounded authoritative query, not a client list or guessed group.
  const [gs,hs]=await Promise.all([tx.get(db.collection('groups').limit(151)),tx.get(db.collection('personGroupMemberships').limit(2001))]);
  check(gs.size<=150&&hs.size<=2000,'MANIFEST_INVENTORY_LIMIT');
  const groupDocs=gs.docs.map(d=>({id:d.id,data:d.data()})),membershipDocs=hs.docs.map(d=>({id:d.id,data:d.data()}));
  const persons=data.people.map(p=>p.person_id);
  check(persons.every(id),'MANIFEST_PERSON_ID_INVALID');
  const controls=await tx.getAll(...persons.map(p=>ref('personMembershipControls/'+p)));
  check(controls.every((d,i)=>d.exists&&d.data().person_id===persons[i]&&Number.isSafeInteger(d.data().membership_revision)&&d.data().membership_revision>=0),'MANIFEST_MEMBERSHIP_CONTROL_MISSING');
  // Each member must have an actual canonical person document. Projection
  // equivalence remains an independent pre-release check.
  const people=await tx.getAll(...persons.map(p=>ref('people/'+p)));
  check(people.every((d,i)=>d.exists&&d.data().person_id===persons[i]),'MANIFEST_CANONICAL_PERSON_MISSING');
  if(requireMembershipEpoch)await verifyProjectionInventory({db,tx,source:data,people,history:membershipDocs});
  const h=await buildHistoricalManifestCandidate({batch,meetingDate,meetingType,membershipDocs,groupDocs,inventoryComplete:true});
  const anchor={schema:'spark-approved-day-lab-v1',date:meetingDate,day_start:types.Timestamp.fromMillis(Date.parse(meetingDate+'T00:00:00+09:00')),source_revision:expectedSourceRevision,manifest_sha256:h.manifestSha,manifest:h.manifest};
  const vr=ref('sparkManifestVersions/'+h.manifestSha),pr=ref('sparkDayManifestPointers/'+meetingDate),[vs,ps]=await Promise.all([tx.get(vr),tx.get(pr)]);
  if(vs.exists){const v=vs.data();check(v.date===meetingDate&&v.manifest_sha256===h.manifestSha&&v.day_start.toMillis()===anchor.day_start.toMillis(),'MANIFEST_VERSION_COLLISION');await verifyPinnedHistoricalManifestCandidate({batch,meetingDate,meetingType,manifest:v.manifest,pinnedSha:h.manifestSha});}
  else tx.create(vr,anchor);
  const next={schema:'spark-day-manifest-pointer-v1',date:meetingDate,source_revision:expectedSourceRevision,source_sha256:expectedSourceSha,manifest_sha256:h.manifestSha,...(requireMembershipEpoch?{membership_epoch:epoch.version}:{})};
  if(!ps.exists||!same(ps.data(),next))tx.set(pr,next);
  return {manifestSha:h.manifestSha,personCount:h.manifest.roster_ids.length,sourceRevision:expectedSourceRevision,activationAllowed:false};
 });
}
