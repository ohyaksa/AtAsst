/* Independent input observations. Candidate schema only. No canonical attendance writes. */
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const status=['IN_PERSON','ZOOM','ABSENT','UNSELECTED'];
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=9999;
const arr=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(count);
const equalSet=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(x=>b.includes(x));
const modes=[1,2,3];
// Fixed order: six existing guest categories, each [in-person, zoom].
export function guestTotals(details){check(arr(details,12),'INVALID_GUEST_DETAILS');const totals=[0,0];details.forEach((v,i)=>totals[i%2]+=v);check(arr(totals,2),'INVALID_GUEST_TOTAL');return totals;}
function aggregateShape(n,counts,details){check(arr(counts,n===1?6:2),'INVALID_COUNTS');if(details!=null){check(n!==1&&JSON.stringify(guestTotals(details))===JSON.stringify(counts),'GUEST_TOTAL_MISMATCH');}else check(n!==3,'MODE3_GUEST_DETAILS_REQUIRED');}
export function bindingFromSource(source,sourceSha,selectedModes=[]){
 const aggregateOnly=selectedModes.length===1&&selectedModes[0]===1;
 check(source&&sha(sourceSha)&&Array.isArray(source.people)&&(aggregateOnly||source.people.length>0)&&source.people.length<=150&&Array.isArray(source.seats),'SOURCE_BINDING_INVALID');
 const personIds=source.people.map(p=>p.person_id),seatIds=source.seats.map(s=>s.seat_id);
 check(personIds.every(id)&&seatIds.every(s=>id(s)&&!status.includes(s))&&new Set(personIds).size===personIds.length&&new Set(seatIds).size===seatIds.length&&seatIds.length<=300,'SOURCE_ID_INVALID');
 return Object.freeze({sourceSha,personIds:Object.freeze(personIds),seatIds:Object.freeze(seatIds)});
}
export function validateBinding(b,v){
 check(b&&sha(b.sourceSha)&&v.source_sha256===b.sourceSha&&equalSet(b.personIds,v.roster_ids)&&equalSet(b.seatIds,v.seat_ids),'SOURCE_BINDING_MISMATCH');
}
export function normalizeObservation(mode,personId,value,b){
 check([2,3].includes(mode)&&b.personIds.includes(personId),'PERSON_NOT_IN_ROSTER');
 if(value==null||value==='UNSELECTED')return {status:'UNSELECTED',position_id:null};
 if(mode===2){check(status.includes(value),'INVALID_MODE2_VALUE');return {status:value,position_id:null};}
 if(value==='ZOOM'||value==='ABSENT')return {status:value,position_id:null};
 check(b.seatIds.includes(value),'SEAT_NOT_IN_SOURCE');return {status:'IN_PERSON',position_id:value};
}
export function createObservationStore({db,sdk,getUid,sessionValid,rotateSeats=null,directSeatSwap=false}){
 const {doc,collection,runTransaction,getDocFromServer,getDocsFromServer,serverTimestamp,onSnapshot}=sdk;
 const actor=()=>{const uid=getUid();check(id(uid)&&sessionValid(uid),'NOT_AUTHORIZED');return uid;};
 const guard=uid=>check(getUid()===uid&&sessionValid(uid),'STALE_SESSION');
 const path=c=>['attendanceMeetings',c.meetingId,'attendanceRevisions',c.revisionId];
 const root=c=>doc(db,...path(c));
 const meeting=c=>doc(db,'attendanceMeetings',c.meetingId);
 const sourcePointer=()=>doc(db,'sourceImportState','current');
 const modePath=(c,n)=>[...path(c),'modeObservations','mode'+n];
 const modeRef=(c,n)=>doc(db,...modePath(c,n));
 const itemRef=(c,n,p)=>doc(db,...modePath(c,n),'items',p);
 const lockRef=(c,s)=>doc(db,...modePath(c,3),'seatLocks',s);
 const read=s=>{check(!s.metadata?.fromCache&&!s.metadata?.hasPendingWrites,'UNVERIFIED_READ');return s.exists()?s.data():null;};
 const projected=(m,v,p)=>v.revision_no===1&&v.lock_contract==='spark-lock-v1'&&sha(v.projected_source_receipt_id)&&p?.sha256===v.projected_legacy_source_sha256&&p.revision===v.projected_legacy_source_revision&&m.latest_finalized_revision_id==null;
 function validate(c,m,v,p){
  check(m&&v&&m.meeting_id===c.meetingId&&m.active_revision_id===c.revisionId&&!m.pending_revision_id&&v.meeting_id===c.meetingId&&v.state==='OPEN','REVISION_NOT_OPEN');
  validateBinding(c.binding,v);
  check((v.pinned_source_sha256===c.binding.sourceSha&&id(v.reopen_job_id)&&m.latest_finalized_revision_id===v.source_revision_id)||p&&p.sha256===c.binding.sourceSha||projected(m,v,p),'SOURCE_POINTER_CHANGED');
 }
 async function connect(meetingId,revisionId,binding){
  check(id(meetingId)&&id(revisionId),'INVALID_MEETING_ID');const uid=actor(),c={meetingId,revisionId,binding,uid};
  const [m,v,p]=await Promise.all([getDocFromServer(meeting(c)),getDocFromServer(root(c)),getDocFromServer(sourcePointer())]);guard(uid);validate(c,read(m),read(v),read(p));c.pinned=read(v).pinned_source_sha256===binding.sourceSha;c.projectedLegacy=projected(read(m),read(v),read(p))?{sha256:read(p).sha256,revision:read(p).revision}:null;if(rotateSeats)c.version=read(v).version;return Object.freeze(c);
 }
 // One authenticated resolution: read date pointer plus all three controls once.
 // load/save still perform their own server validation; no persistent cache.
 async function connectToday(date,type,binding){
  check(typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&typeof type==='string'&&type.length>0,'INVALID_MEETING_DATE');
  const uid=actor(),x=read(await getDocFromServer(doc(db,'attendanceMeetingDays',date)));guard(uid);
  check(x&&x.date===date&&x.meeting_type===type&&x.source_sha256===binding.sourceSha&&id(x.meeting_id)&&id(x.revision_id),'TODAY_POINTER_MISSING_OR_MISMATCH');
  const c={meetingId:x.meeting_id,revisionId:x.revision_id,binding,uid};
  const [ms,vs,ps]=await Promise.all([getDocFromServer(meeting(c)),getDocFromServer(root(c)),getDocFromServer(sourcePointer())]);guard(uid);
  const m=read(ms);validate(c,m,read(vs),read(ps));c.pinned=read(vs).pinned_source_sha256===binding.sourceSha;c.projectedLegacy=projected(m,read(vs),read(ps))?{sha256:read(ps).sha256,revision:read(ps).revision}:null;if(rotateSeats)c.version=read(vs).version;
  check(m.meeting_date===date&&m.meeting_type===type,'TODAY_MEETING_MISMATCH');
  return Object.freeze(c);
 }
 async function resolveToday(date,type,binding){const c=await connectToday(date,type,binding);return {meetingId:c.meetingId,revisionId:c.revisionId};}
 async function load(c,n){
  check(modes.includes(n),'INVALID_MODE');guard(c.uid);
  const [m,v,a,p]=await Promise.all([getDocFromServer(meeting(c)),getDocFromServer(root(c)),getDocFromServer(modeRef(c,n)),getDocFromServer(sourcePointer())]);
  guard(c.uid);validate(c,read(m),read(v),read(p));const aggregate=read(a);const values=new Map(),revisions=new Map();
  if(aggregate){check(aggregate.source_sha256===c.binding.sourceSha&&Number.isSafeInteger(aggregate.revision)&&aggregate.revision>0 ,'INVALID_AGGREGATE');aggregateShape(n,aggregate.counts,aggregate.guest_counts??null);}
  if(n!==1){
   const q=await getDocsFromServer(collection(db,...modePath(c,n),'items'));guard(c.uid);check(!q.metadata.fromCache&&!q.metadata.hasPendingWrites,'UNVERIFIED_READ');
   const occupied=new Set();
   for(const s of q.docs){const x=s.data();check(x.source_sha256===c.binding.sourceSha&&x.person_id===s.id&&c.binding.personIds.includes(s.id)&&Number.isSafeInteger(x.revision)&&x.revision>0&&status.includes(x.status),'INVALID_OBSERVATION');const value=x.status==='UNSELECTED'?null:n===3&&x.status==='IN_PERSON'?x.position_id:x.status;const normal=normalizeObservation(n,s.id,value,c.binding);check(normal.status===x.status&&normal.position_id===x.position_id,'INVALID_OBSERVATION');if(x.position_id){check(!occupied.has(x.position_id),'DUPLICATE_SEAT');occupied.add(x.position_id);}if(value!==null)values.set(s.id,value);revisions.set(s.id,x.revision);}
  }
  const [m2,v2,p2]=await Promise.all([getDocFromServer(meeting(c)),getDocFromServer(root(c)),getDocFromServer(sourcePointer())]);guard(c.uid);validate(c,read(m2),read(v2),read(p2));
  return {mode:n,values,revisions,counts:aggregate?.counts??Array(n===1?6:2).fill(0),countRevision:aggregate?.revision??0,guestCounts:aggregate?.guest_counts??null};
 }
 async function save(c,n,change){
  check(modes.includes(n),'INVALID_MODE');guard(c.uid);
  const {personId=null,expectedRevision,operationId}=change;
  check(id(operationId)&&Number.isSafeInteger(expectedRevision)&&expectedRevision>=0,'INVALID_OPERATION');
  const isCounts=personId===null;
  check(isCounts||n!==1,'INVALID_MODE_OPERATION');
  if(isCounts)aggregateShape(n,change.counts,change.guestCounts??null);
  const value=isCounts?{counts:[...change.counts],...(change.guestCounts!=null?{guest_counts:[...change.guestCounts]}:{})}:normalizeObservation(n,personId,change.value,c.binding);
  const ref=isCounts?modeRef(c,n):itemRef(c,n,personId);
  const result=await runTransaction(db,async tx=>{
   guard(c.uid);const [m,v,s,p]=await Promise.all([tx.get(meeting(c)),tx.get(root(c)),tx.get(ref),tx.get(sourcePointer())]);
   validate(c,m.exists()?m.data():null,v.exists()?v.data():null,p.exists()?p.data():null);
   const old=s.exists()?s.data():null,rev=old?.revision??0;
   if(old)check(old.source_sha256===c.binding.sourceSha&&Number.isSafeInteger(rev)&&rev>0,'INVALID_EXISTING_OBSERVATION');
   if(old?.operation_id===operationId){
    check(rev===expectedRevision+1&&old.updated_by===c.uid&& (isCounts?JSON.stringify(old.counts)===JSON.stringify(value.counts)&&JSON.stringify(old.guest_counts??null)===JSON.stringify(value.guest_counts??null):old.status===value.status&&old.position_id===value.position_id),'OPERATION_ID_REUSED');
    return rev;
   }
   check(rev===expectedRevision,'STALE_OBSERVATION');
   if(isCounts&&old?.guest_counts!=null)check(value.guest_counts!=null,'GUEST_DETAILS_REQUIRED');
   const oldSeat=n===3?old?.position_id??null:null,newSeat=n===3?value.position_id:null;
   const locks=new Map();for(const seat of new Set([oldSeat,newSeat].filter(Boolean)))locks.set(seat,await tx.get(lockRef(c,seat)));
   if(oldSeat){const lock=locks.get(oldSeat);check(lock.exists()&&lock.data().person_id===personId,'SEAT_LOCK_MISMATCH');}
   if(newSeat&&newSeat!==oldSeat)check(!locks.get(newSeat).exists(),'SEAT_OCCUPIED');
   guard(c.uid);const stamp=serverTimestamp();
   tx.set(ref,{...value,...(isCounts?{}:{person_id:personId}),source_sha256:c.binding.sourceSha,revision:rev+1,operation_id:operationId,updated_by:c.uid,updated_at:stamp});
   if(oldSeat&&oldSeat!==newSeat)tx.delete(lockRef(c,oldSeat));
   if(newSeat&&newSeat!==oldSeat)tx.set(lockRef(c,newSeat),{person_id:personId,position_id:newSeat,source_sha256:c.binding.sourceSha,updated_by:c.uid,updated_at:stamp});
   return rev+1;
  });
  // Read-only transaction uses backend reads rather than the listener/local-view path.
  // Never replay a mutation. A superseding or mismatched operation stays unknown.
  try{
   const confirmed=await runTransaction(db,async tx=>{
    guard(c.uid);const [m,v,p,docSnap]=await Promise.all([tx.get(meeting(c)),tx.get(root(c)),tx.get(sourcePointer()),tx.get(ref)]);
    validate(c,m.exists()?m.data():null,v.exists()?v.data():null,p.exists()?p.data():null);
    const x=docSnap.exists()?docSnap.data():null;
    return !!x&&x.revision===result&&x.operation_id===operationId&&x.updated_by===c.uid&&x.source_sha256===c.binding.sourceSha&&(isCounts?JSON.stringify(x.counts)===JSON.stringify(value.counts)&&JSON.stringify(x.guest_counts??null)===JSON.stringify(value.guest_counts??null):x.person_id===personId&&x.status===value.status&&x.position_id===value.position_id);
   });guard(c.uid);if(confirmed)return result;
  }catch(err){throw Object.assign(Error('COMMIT_UNKNOWN'),{code:'COMMIT_UNKNOWN',cause:err});}
  throw Object.assign(Error('COMMIT_UNKNOWN'),{code:'COMMIT_UNKNOWN'});
 }
 // Mode 2 only: bounded atomic chunks share control reads. Mode 3 retains
 // single-item transactions because of seat lock dependencies and Rules budgets.
 async function saveMode2Chunk(c,changes){
  guard(c.uid);check(Array.isArray(changes)&&changes.length>0&&changes.length<=10,'INVALID_MODE2_CHUNK');
  const entries=changes.map(change=>{
   const {personId=null,expectedRevision,operationId}=change;
   check(id(operationId)&&Number.isSafeInteger(expectedRevision)&&expectedRevision>=0,'INVALID_OPERATION');
   const isCounts=personId===null;
   if(isCounts)aggregateShape(2,change.counts,change.guestCounts??null);
   const value=isCounts?{counts:[...change.counts],...(change.guestCounts!=null?{guest_counts:[...change.guestCounts]}:{})}:normalizeObservation(2,personId,change.value,c.binding);
   return {personId,isCounts,expectedRevision,operationId,value,ref:isCounts?modeRef(c,2):itemRef(c,2,personId)};
  });
  check(new Set(entries.map(x=>x.personId)).size===entries.length&&new Set(entries.map(x=>x.operationId)).size===entries.length,'DUPLICATE_CHUNK_OPERATION');
  const exact=(x,e)=>!!x&&x.source_sha256===c.binding.sourceSha&&x.revision===e.expectedRevision+1&&x.operation_id===e.operationId&&x.updated_by===c.uid&&(e.isCounts?JSON.stringify(x.counts)===JSON.stringify(e.value.counts)&&JSON.stringify(x.guest_counts??null)===JSON.stringify(e.value.guest_counts??null):x.person_id===e.personId&&x.status===e.value.status&&x.position_id===e.value.position_id);
  async function controls(tx){const [m,v,p,...rows]=await Promise.all([tx.get(meeting(c)),tx.get(root(c)),tx.get(sourcePointer()),...entries.map(e=>tx.get(e.ref))]);validate(c,m.exists()?m.data():null,v.exists()?v.data():null,p.exists()?p.data():null);guard(c.uid);return rows.map(x=>x.exists()?x.data():null);}
  await runTransaction(db,async tx=>{
   guard(c.uid);const rows=await controls(tx),pending=[];
   for(let i=0;i<entries.length;i++){const e=entries[i],old=rows[i],rev=old?.revision??0;
    if(old)check(old.source_sha256===c.binding.sourceSha&&Number.isSafeInteger(rev)&&rev>0,'INVALID_EXISTING_OBSERVATION');
    if(old?.operation_id===e.operationId){check(exact(old,e),'OPERATION_ID_REUSED');continue;}
    check(rev===e.expectedRevision,'STALE_OBSERVATION');
    if(e.isCounts&&old?.guest_counts!=null)check(e.value.guest_counts!=null,'GUEST_DETAILS_REQUIRED');pending.push(e);
   }
   guard(c.uid);for(const e of pending)tx.set(e.ref,{...e.value,...(e.isCounts?{}:{person_id:e.personId}),source_sha256:c.binding.sourceSha,revision:e.expectedRevision+1,operation_id:e.operationId,updated_by:c.uid,updated_at:serverTimestamp()});
  });
  try{const confirmed=await runTransaction(db,async tx=>{guard(c.uid);const rows=await controls(tx);return entries.every((e,i)=>exact(rows[i],e));});guard(c.uid);if(confirmed)return entries.length;}
  catch(err){throw Object.assign(Error('COMMIT_UNKNOWN'),{code:'COMMIT_UNKNOWN',cause:err});}
  throw Object.assign(Error('COMMIT_UNKNOWN'),{code:'COMMIT_UNKNOWN'});
 }
 // Watch only the selected mode and its two control documents. Never expose cached/pending data.
 function watch(c,n,{onChange,onOffline,onError}){
  check(modes.includes(n)&&typeof onSnapshot==='function','WATCH_UNAVAILABLE');guard(c.uid);
  let active=true;const stops=[],ready=new Set(),fingerprints=new Map(),targets=[meeting(c),root(c),sourcePointer(),modeRef(c,n)];
  if(n!==1)targets.push(collection(db,...modePath(c,n),'items'));
  function close(){if(!active)return;active=false;ready.clear();fingerprints.clear();for(const stop of stops)stop();}
  function fail(err){if(!active)return;close();onError?.(err);}
  try{targets.forEach((target,i)=>{
   const stop=onSnapshot(target,{includeMetadataChanges:true},snap=>{
    if(!active)return;try{
     guard(c.uid);
     if(snap.metadata.fromCache||snap.metadata.hasPendingWrites){ready.delete(i);onOffline?.();return;}
     if(i===0){const m=read(snap);check(m&&m.meeting_id===c.meetingId&&m.active_revision_id===c.revisionId&&!m.pending_revision_id,'STALE_ACTIVE_REVISION');}
     if(i===1){const v=read(snap);check(v&&v.meeting_id===c.meetingId&&v.state==='OPEN','REVISION_NOT_OPEN');validateBinding(c.binding,v);}
     if(i===2&&!c.pinned){const p=read(snap);check(c.projectedLegacy?p?.sha256===c.projectedLegacy.sha256&&p.revision===c.projectedLegacy.revision:p?.sha256===c.binding.sourceSha,'SOURCE_POINTER_CHANGED');}
     // Metadata-only notifications with the same verified content do not cause a full re-query.
     // An offline/pending interval invalidates readiness; the first fully verified recovery
     // must trigger a read even if the documents are unchanged.
     const fp=JSON.stringify(i===4?snap.docs.map(d=>[d.id,d.data()]):read(snap));
     const changed=!ready.has(i)||fingerprints.get(i)!==fp;
     fingerprints.set(i,fp);ready.add(i);
     if(changed&&ready.size===targets.length)onChange?.();
    }catch(err){fail(err);}
   },fail);stops.push(stop);if(!active)stop();
  });}catch(err){fail(err);}
  return close;
 }
 async function saveSeatCycle(c,moves,operationId){
  guard(c.uid);
  if(directSeatSwap===true&&moves.length>=2&&moves.length<=3)return saveDirectSwap(c,moves,operationId);
  check(typeof rotateSeats==='function','SEAT_CYCLE_SERVER_UNAVAILABLE');const r=await rotateSeats({meetingId:c.meetingId,revisionId:c.revisionId,expectedVersion:c.version,moves,operationId});guard(c.uid);
  check(r?.saved===moves.length,'COMMIT_UNKNOWN');return r.saved;
 }
 // Direct bounded occupied-seat permutation: two or three participants.
 async function saveDirectSwap(c,moves,operationId){
  guard(c.uid);check(directSeatSwap===true&&id(operationId)&&Array.isArray(moves)&&moves.length>=2&&moves.length<=3,'INVALID_DIRECT_SWAP');
  const people=new Set(moves.map(x=>x.personId)),from=new Set(moves.map(x=>x.fromSeat)),to=new Set(moves.map(x=>x.toSeat));
  check(people.size===moves.length&&from.size===moves.length&&to.size===moves.length&&[...from].every(x=>to.has(x))&&moves.every(x=>x.fromSeat!==x.toSeat&&c.binding.personIds.includes(x.personId)&&c.binding.seatIds.includes(x.fromSeat)&&Number.isSafeInteger(x.revision)&&x.revision>=1),'INVALID_DIRECT_SWAP');
  async function readPair(tx,after){
   const [m,v,p,...rows]=await Promise.all([tx.get(meeting(c)),tx.get(root(c)),tx.get(sourcePointer()),...moves.map(x=>tx.get(itemRef(c,3,x.personId))),...moves.map(x=>tx.get(lockRef(c,after?x.toSeat:x.fromSeat)))]);
   validate(c,m.data(),v.data(),p.data());guard(c.uid);
   check(v.data().selected_modes?.includes(3),'MODE3_NOT_SELECTED');
   return moves.every((x,i)=>{const o=rows[i].data(),l=rows[i+moves.length].data(),seat=after?x.toSeat:x.fromSeat;
    return o?.person_id===x.personId&&o.status==='IN_PERSON'&&o.position_id===seat&&o.source_sha256===c.binding.sourceSha&&o.revision===x.revision+(after?1:0)&&(after?o.operation_id===operationId&&o.updated_by===c.uid:o.operation_id!==operationId)&&l?.person_id===x.personId&&l.position_id===seat&&l.source_sha256===c.binding.sourceSha;
   });
  }
  await runTransaction(db,async tx=>{
   check(await readPair(tx,false),'STALE_SEAT_MOVE');guard(c.uid);
   const stamp=serverTimestamp();
   for(const x of moves){
    tx.update(itemRef(c,3,x.personId),{position_id:x.toSeat,revision:x.revision+1,operation_id:operationId,updated_by:c.uid,updated_at:stamp});
    tx.update(lockRef(c,x.toSeat),{person_id:x.personId,position_id:x.toSeat,source_sha256:c.binding.sourceSha,updated_by:c.uid,updated_at:stamp});
   }
  });
  try{check(await runTransaction(db,tx=>readPair(tx,true)),'COMMIT_UNKNOWN');guard(c.uid);return moves.length;}catch(e){throw Object.assign(Error('COMMIT_UNKNOWN'),{code:'COMMIT_UNKNOWN',cause:e});}
 }
 return Object.freeze({connect,connectToday,load,save,saveMode2Chunk,watch,resolveToday,...(typeof rotateSeats==='function'||directSeatSwap===true?{saveSeatCycle}:{})});
}
// Capture and diff independent UI states. The adapter never fills unchecked persons automatically.
export function planChanges(baseline,current,binding,atomicCycles=false){
 const n=baseline.mode;check(n===current.mode&&modes.includes(n),'MODE_MISMATCH');
 const changes=[];
 if(n!==3||current.guestCounts!=null||baseline.guestCounts!=null){
  const details=current.guestCounts??null;aggregateShape(n,current.counts,details);
  if(baseline.guestCounts!=null)check(details!=null,'GUEST_DETAILS_REQUIRED');
  if(JSON.stringify(baseline.counts)!==JSON.stringify(current.counts)||JSON.stringify(baseline.guestCounts??null)!==JSON.stringify(details)||baseline.countRevision===0)changes.push({expectedRevision:baseline.countRevision,counts:[...current.counts],...(details!=null?{guestCounts:[...details]}:{})});
 }
 if(n!==1){
  check(current.values instanceof Map,'INVALID_UI_VALUES');
  const occupied=new Set();
  for(const [p,value] of current.values){const x=normalizeObservation(n,p,value,binding);if(x.position_id){check(!occupied.has(x.position_id),'DUPLICATE_SEAT');occupied.add(x.position_id);}}
  for(const p of new Set([...baseline.values.keys(),...current.values.keys()])){
   const old=baseline.values.get(p)??null,value=current.values.get(p)??null;
   if(old!==value)changes.push({personId:p,expectedRevision:baseline.revisions.get(p)??0,value});
  }
  if(n===3){
   // Each move is a separate transaction. Release the destination before claiming it.
   const occupiedSeats=new Set([...baseline.values.values()].filter(v=>binding.seatIds.includes(v)));
   const pending=[...changes];
   changes.length=0;
   while(pending.length){
    const i=pending.findIndex(change=>!occupiedSeats.has(change.value));
    if(i===-1){
     check(atomicCycles,'SEAT_MOVE_CYCLE');
     changes.push({moves:pending.map(m=>({personId:m.personId,fromSeat:baseline.values.get(m.personId),toSeat:m.value,revision:m.expectedRevision}))});
     break;
    }
    const [change]=pending.splice(i,1);
    occupiedSeats.delete(baseline.values.get(change.personId));
    if(binding.seatIds.includes(change.value))occupiedSeats.add(change.value);
    changes.push(change);
   }
  }
 }
 return changes;
}
