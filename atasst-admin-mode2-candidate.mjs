import {validateDayDisplay} from './atasst-day-display-candidate.mjs';
// Mode 2 shared observations, no full-source or private person reads.
const check=(x,c)=>{if(!x)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x),sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const statuses=['IN_PERSON','ZOOM','ABSENT','UNSELECTED'];
const same=(a,b)=>a.uid===b.uid&&a.personId===b.personId&&a.generation===b.generation;
function createNamedAttendanceCandidate({db,sdk,account,today,enabled=false,mode=2,requireDisplay=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','ADMIN_MODE2_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),val=s=>{check(!s.metadata.fromCache&&!s.metadata.hasPendingWrites,'ADMIN_MODE2_SERVER_REQUIRED');return s.exists()?s.data():null;};
 const dayRef=d=>ref('attendanceMeetingDays',d),base=p=>['attendanceMeetings',p.meeting_id,'attendanceRevisions',p.revision_id,'modeObservations','mode'+mode];
 const lock=(p,k)=>ref(...base(p),'seatLocks',k);
 const pointer=async d=>{const p=val(await sdk.getDocFromServer(dayRef(d)));check(p?.date===d&&p.meeting_id==='meeting-'+d&&id(p.revision_id)&&sha(p.source_sha256),'ADMIN_MODE2_NO_DAY');return p;};
 const exactRoster=async p=>{
  const v=val(await sdk.getDocFromServer(ref('attendanceMeetings',p.meeting_id,'attendanceRevisions',p.revision_id)));
  check(v?.state==='OPEN'&&v.meeting_id===p.meeting_id&&v.revision_id===p.revision_id&&v.source_sha256===p.source_sha256&&v.selected_modes?.includes(mode)&&Array.isArray(v.roster_ids)&&v.roster_ids.length>0&&v.roster_ids.length<=150&&v.roster_ids.every(id)&&new Set(v.roster_ids).size===v.roster_ids.length,'ADMIN_MODE2_PINNED_ROSTER');
  check(Array.isArray(v.seat_ids)&&v.seat_ids.length<=300&&v.seat_ids.every(id)&&new Set(v.seat_ids).size===v.seat_ids.length,'ADMIN_PINNED_SEATS');
  return {roster:v.roster_ids,seats:v.seat_ids,...(requireDisplay?{receiptId:v.projected_source_receipt_id}:{})};
 };
 const item=(x,p,k)=>{check(x&&x.person_id===k&&x.source_sha256===p.source_sha256&&statuses.includes(x.status)&&(mode===3&&x.status==='IN_PERSON'?id(x.position_id):x.position_id===null)&&Number.isSafeInteger(x.revision)&&x.revision>0,'ADMIN_MODE2_ITEM_INVALID');return {personId:k,status:x.status,revision:x.revision,...(mode===3?{positionId:x.position_id}:{})};};
 const aggregate=(x,p)=>{if(!x)return {counts:[0,0],guestCounts:null,countRevision:0};check(x.source_sha256===p.source_sha256&&Array.isArray(x.counts)&&x.counts.length===2&&x.counts.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=9999)&&Number.isSafeInteger(x.revision)&&x.revision>0,'ADMIN_MODE2_AGG_INVALID');return {counts:x.counts,guestCounts:x.guest_counts??null,countRevision:x.revision};};
 async function load(){
  const a=await account.current(),d=today(),p=await pointer(d);
  const [binding,names,ag,items]=await Promise.all([exactRoster(p),account.readParticipants(),sdk.getDocFromServer(ref(...base(p))),sdk.getDocsFromServer(sdk.query(sdk.collection(db,...base(p),'items'),sdk.limit(151)))]);
  check(!items.metadata.fromCache&&!items.metadata.hasPendingWrites&&items.size<=150&&names.readOnly===true,'ADMIN_MODE2_READ');
  const rows=items.docs.map(s=>item(s.data(),p,s.id));
  const latest=await pointer(d);check(same(a,await account.current())&&today()===d&&latest.revision_id===p.revision_id&&latest.source_sha256===p.source_sha256,'ADMIN_MODE2_STALE');
  const {roster,seats}=binding;const map=new Map(names.participants.map(x=>[x.personId,x]));
  check(roster.every(k=>map.has(k))&&rows.every(x=>roster.includes(x.personId)),'ADMIN_MODE2_PINNED_NAME_MISSING');
  const again=await exactRoster(latest);check(JSON.stringify(binding)===JSON.stringify(again)&&same(a,await account.current()),'ADMIN_MODE2_STALE');
  if(mode===3){const occupied=rows.filter(x=>x.positionId!==null).map(x=>x.positionId);check(occupied.every(k=>seats.includes(k))&&new Set(occupied).size===occupied.length,'ADMIN_MODE3_SEAT_CONFLICT');}
  let display=null;
  if(requireDisplay){
   check(sha(binding.receiptId),'ADMIN_DAY_DISPLAY_RECEIPT');
   const v=val(await sdk.getDocFromServer(ref('attendanceDayDisplay',binding.receiptId)));
   display=validateDayDisplay(v,{day:d,receiptId:binding.receiptId,sourceSha:p.source_sha256,rosterIds:roster,seatIds:seats});
   check(display.people.every(x=>map.get(x.person_id)?.displayName===x.display_name),'ADMIN_DAY_DISPLAY_NAME');
   const last=await exactRoster(await pointer(d));check(JSON.stringify(last)===JSON.stringify(binding)&&same(a,await account.current())&&today()===d,'ADMIN_DAY_DISPLAY_STALE');
  }
  return {day:d,meetingId:p.meeting_id,revisionId:p.revision_id,sourceSha:p.source_sha256,participants:roster.map(k=>map.get(k)),items:rows,...(mode===3?{seatIds:seats}:{}),...aggregate(val(ag),p),...(requireDisplay?{display}:{})};
 }
 async function save(view,change,{confirmed=false,operationId}={}){
  const a=await account.current(),d=today(),p=await pointer(d);
  check(confirmed===true&&id(operationId)&&view.day===d&&view.meetingId===p.meeting_id&&view.revisionId===p.revision_id&&view.sourceSha===p.source_sha256&&Number.isSafeInteger(change.expectedRevision)&&change.expectedRevision>=0,'ADMIN_MODE2_STALE');
  const isItem=change.personId!=null;
  let content;
  if(isItem){check(id(change.personId)&&statuses.includes(change.status),'ADMIN_MODE2_STATUS');const position=mode===3&&change.status==='IN_PERSON'?change.positionId:null;check(position===null||id(position),'ADMIN_MODE3_SEAT');check(mode!==3||change.status!=='IN_PERSON'||position!==null,'ADMIN_MODE3_SEAT_REQUIRED');content={person_id:change.personId,status:change.status,position_id:position};}
  else{const g=change.guestCounts;check(Array.isArray(g)&&g.length===12&&g.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=9999),'ADMIN_MODE2_GUESTS');const counts=[0,0];g.forEach((n,i)=>counts[i%2]+=n);check(counts.every(n=>n<=9999),'ADMIN_MODE2_COUNTS');content={counts,guest_counts:[...g]};}
  const dst=ref(...base(p),...(isItem?['items',change.personId]:[]));
  const matches=x=>x&&Object.entries(content).every(([k,v])=>JSON.stringify(x[k])===JSON.stringify(v));
  const rev=await sdk.runTransaction(db,async tx=>{
   const [ds,os]=await Promise.all([tx.get(dayRef(d)),tx.get(dst)]),head=val(ds),old=val(os);
   check(head?.meeting_id===p.meeting_id&&head.revision_id===p.revision_id&&head.source_sha256===p.source_sha256&&today()===d&&same(a,await account.current()),'ADMIN_MODE2_STALE');
   if(old){if(isItem)item(old,p,change.personId);else aggregate(old,p);}
   const prior=old?.revision??0;
   if(old?.operation_id===operationId){check(prior===change.expectedRevision+1&&old.updated_by===a.uid&&matches(old),'ADMIN_MODE2_REPLAY');return prior;}
   check(prior===change.expectedRevision,'ADMIN_MODE2_STALE');
   const oldSeat=mode===3&&isItem?old?.position_id??null:null,newSeat=mode===3&&isItem?content.position_id:null;
   const locks=new Map();for(const k of new Set([oldSeat,newSeat].filter(Boolean)))locks.set(k,val(await tx.get(lock(p,k))));
   if(oldSeat)check(locks.get(oldSeat)?.person_id===change.personId,'ADMIN_MODE3_LOCK_MISMATCH');if(newSeat&&newSeat!==oldSeat)check(!locks.get(newSeat),'ADMIN_MODE3_SEAT_OCCUPIED');
   const stamp=sdk.serverTimestamp();tx.set(dst,{...content,source_sha256:p.source_sha256,revision:prior+1,operation_id:operationId,updated_by:a.uid,updated_at:stamp});
   if(oldSeat&&oldSeat!==newSeat)tx.delete(lock(p,oldSeat));if(newSeat&&newSeat!==oldSeat)tx.set(lock(p,newSeat),{person_id:change.personId,position_id:newSeat,source_sha256:p.source_sha256,updated_by:a.uid,updated_at:stamp});return prior+1;
  });
  const x=val(await sdk.getDocFromServer(dst)),head=await pointer(d);
  check(same(a,await account.current())&&head.revision_id===p.revision_id&&head.source_sha256===p.source_sha256&&x?.revision===rev&&x.operation_id===operationId&&x.updated_by===a.uid&&matches(x),'ADMIN_MODE2_COMMIT_UNKNOWN');
  return {confirmed:true,revision:rev,...content};
 }
 return Object.freeze({load,save});
}

export const createAdminMode2Candidate=o=>createNamedAttendanceCandidate({...o,mode:2});
export const createAdminMode3Candidate=o=>createNamedAttendanceCandidate({...o,mode:3});
