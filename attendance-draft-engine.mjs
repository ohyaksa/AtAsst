/* AtAsst draft engine candidate. No production activation. Firebase SDK injected. */
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const fail=code=>{throw Object.assign(new Error(code),{code});};
const check=(ok,code)=>{if(!ok)fail(code);};
const statuses=['IN_PERSON','ZOOM','ABSENT','UNSELECTED'];
export function kstDate(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
}
export function normalizeChange(c){
 check(c&&validId(c.meetingId)&&validId(c.revisionId)&&validId(c.personId)&&validId(c.operationId),'INVALID_ID');
 check(Number.isSafeInteger(c.expectedRevision)&&c.expectedRevision>=0,'INVALID_REVISION');
 check(statuses.includes(c.status),'INVALID_STATUS');
 const seat=c.seatId??null,space=c.space??null;
 check(seat===null||validId(seat),'INVALID_SEAT');
 check(space===null||['AUDIENCE','PLATFORM','OTHER'].includes(space),'INVALID_SPACE');
 check(c.status==='IN_PERSON'||(seat===null&&space===null),'INVALID_STATUS_LOCATION');
 check(seat===null||space==='AUDIENCE','INVALID_SEAT_SPACE');
 return {...c,seatId:seat,space};
}
export function createAttendanceDraftEngine({db,sdk,getUid,sessionValid}){
 const {doc,collection,runTransaction,getDocFromServer,getDocsFromServer,serverTimestamp}=sdk;
 const actor=()=>{const uid=getUid();check(validId(uid)&&sessionValid(uid),'NOT_AUTHORIZED');return uid;};
 const guard=uid=>check(getUid()===uid&&sessionValid(uid),'STALE_SESSION');
 const refs=(m,r,p)=>({meeting:doc(db,'attendanceMeetings',m),revision:doc(db,'attendanceMeetings',m,'attendanceRevisions',r),item:doc(db,'attendanceMeetings',m,'attendanceRevisions',r,'items',p),seat:s=>doc(db,'attendanceMeetings',m,'seatOccupancies',s)});
 const data=(snap,code)=>{check(snap.exists(),code);return snap.data();};
 function open(m,r,meeting,revision){
  check(meeting.meeting_id===m&&meeting.active_revision_id===r&&!meeting.pending_revision_id,'STALE_ACTIVE_REVISION');
  check(revision.meeting_id===m&&revision.state==='OPEN','REVISION_NOT_OPEN');
 }
 async function load(meetingId,revisionId){
  check(validId(meetingId)&&validId(revisionId),'INVALID_ID');const uid=actor(),r=refs(meetingId,revisionId,'unused');
  const [m,v]=await Promise.all([getDocFromServer(r.meeting),getDocFromServer(r.revision)]);guard(uid);
  open(meetingId,revisionId,data(m,'MEETING_MISSING'),data(v,'REVISION_MISSING'));
  const q=await getDocsFromServer(collection(db,'attendanceMeetings',meetingId,'attendanceRevisions',revisionId,'items'));guard(uid);
  const [m2,v2]=await Promise.all([getDocFromServer(r.meeting),getDocFromServer(r.revision)]);guard(uid);
  open(meetingId,revisionId,data(m2,'MEETING_MISSING'),data(v2,'REVISION_MISSING'));
  check(!q.metadata.fromCache&&!q.metadata.hasPendingWrites,'UNVERIFIED_READ');
  return {meetingId,revisionId,items:q.docs.map(s=>({id:s.id,...s.data()}))};
 }
 async function save(input){
  const c=normalizeChange(input),uid=actor(),r=refs(c.meetingId,c.revisionId,c.personId);
  const result=await runTransaction(db,async tx=>{
   guard(uid);
   const [ms,vs,is,ps]=await Promise.all([tx.get(r.meeting),tx.get(r.revision),tx.get(r.item),tx.get(doc(db,'people',c.personId))]);
   open(c.meetingId,c.revisionId,data(ms,'MEETING_MISSING'),data(vs,'REVISION_MISSING'));
   check(ps.exists()&&ps.data().is_active===true,'PERSON_NOT_ACTIVE');
   const old=is.exists()?is.data():null;
   if(old)check(old.participant_key===c.personId&&old.person_id===c.personId&&old.participant_type==='PERSON'&&Number.isSafeInteger(old.item_revision),'INVALID_EXISTING_ITEM');
   const actual=old?.item_revision??0;
   if(old?.operation_id===c.operationId){
    check(actual===c.expectedRevision+1&&old.attendance_status===c.status&&old.space===c.space&&old.seat_id===c.seatId&&old.updated_by===uid,'OPERATION_ID_REUSED');
    return {revision:actual,replayed:true};
   }
   check(actual===c.expectedRevision,'STALE_ITEM_REVISION');
   const oldSeat=old?.seat_id??null,newSeat=c.seatId;
   const locks=new Map();
   for(const s of new Set([oldSeat,newSeat].filter(Boolean)))locks.set(s,await tx.get(r.seat(s)));
   if(oldSeat){const lock=data(locks.get(oldSeat),'MISSING_SEAT_LOCK');check(lock.revision_id===c.revisionId&&lock.participant_key===c.personId,'SEAT_LOCK_MISMATCH');}
   if(newSeat&&newSeat!==oldSeat)check(!locks.get(newSeat).exists(),'SEAT_OCCUPIED');
   guard(uid);
   // Never erase an attendance item; UNSELECTED is an explicit state.
   const item={participant_key:c.personId,participant_type:'PERSON',person_id:c.personId,attendance_status:c.status,space:c.space,seat_id:newSeat,item_revision:actual+1,operation_id:c.operationId,updated_by:uid,updated_at:serverTimestamp()};
   tx.set(r.item,item);
   if(oldSeat&&oldSeat!==newSeat)tx.delete(r.seat(oldSeat));
   if(newSeat&&oldSeat!==newSeat)tx.set(r.seat(newSeat),{revision_id:c.revisionId,participant_key:c.personId,seat_id:newSeat,updated_by:uid,updated_at:serverTimestamp()});
   return {revision:actual+1,replayed:false};
  });
  guard(uid);
  const saved=await getDocFromServer(r.item);guard(uid);
  const x=data(saved,'COMMIT_UNKNOWN');
  check(!saved.metadata.fromCache&&!saved.metadata.hasPendingWrites&&x.operation_id===c.operationId&&x.item_revision===result.revision,'COMMIT_UNKNOWN');
  return result;
 }
 return Object.freeze({load,save});
}
