// Reuse existing mode3 observation and seat lock schema; no extra source reads
// or ADMIN access to full source, no direct occupied-seat swap authority.
import {adminPinnedRosterRules} from './admin-pinned-roster-rules.mjs';
export function adminMode3Rules(){
 let s=adminPinnedRosterRules(),anchor='  function mfAuthority(){';
 const old="aiRosterShape(resource.data) && aiOpen(m,r,'mode2')";
 if(s.split(anchor).length!==2||s.split(old).length!==2)throw Error('ADMIN_MODE3_ANCHOR');
 s=s.replace(old,"aiRosterShape(resource.data) && (aiOpen(m,r,'mode2') || aiOpen(m,r,'mode3'))");
 return s.replace(anchor,()=>`
  function aiDisplay(x,h){
   let m='meeting-'+x.day;let r='rev-1';let v=get(rv(m,r)).data;
   return x.schema=='atasst-day-display-v1' && x.receiptId==h && x.sourceSha==v.source_sha256 && h==v.projected_source_receipt_id &&
    x.people.keys().toSet()==v.roster_ids.toSet() && x.seats.keys().toSet()==v.seat_ids.toSet() && (aiOpen(m,r,'mode2')||aiOpen(m,r,'mode3'));
  }
  match /attendanceDayDisplay/{h}{allow get: if mfNormalRead() && aiAuthorized() && aiDisplay(resource.data,h);}
  match /attendanceMeetings/{m}/attendanceRevisions/{r}/modeObservations/mode3{
   allow get: if mfNormalRead() && aiAuthorized() && aiOpen(m,r,'mode3');
   allow create: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode3') && countsShape(request.resource.data,m,r,'mode3') && request.resource.data.revision==1;
   allow update: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode3') && countsShape(request.resource.data,m,r,'mode3') && obsNext(request.resource.data);
   match /items/{p}{
    allow get,list: if mfNormalRead() && aiAuthorized() && aiOpen(m,r,'mode3');
    allow create: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode3') && obsPerson(request.resource.data,m,r,'mode3',p) && request.resource.data.revision==1 && obsLockAfter(m,r,p,request.resource.data.position_id);
    allow update: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode3') && obsPerson(request.resource.data,m,r,'mode3',p) && obsNext(request.resource.data) &&
     (resource.data.position_id==null || resource.data.position_id==request.resource.data.position_id || !existsAfter(ol(m,r,resource.data.position_id))) && obsLockAfter(m,r,p,request.resource.data.position_id);
   }
   match /seatLocks/{s}{
    allow get: if mfNormalRead() && aiAuthorized() && aiOpen(m,r,'mode3');
    allow create: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode3') && safeId(s) && s in observationRevision(m,r).seat_ids &&
     request.resource.data.keys().hasOnly(['person_id','position_id','source_sha256','updated_by','updated_at']) &&
     safeId(request.resource.data.person_id) && request.resource.data.person_id in observationRevision(m,r).roster_ids && request.resource.data.position_id==s &&
     request.resource.data.source_sha256==observationRevision(m,r).source_sha256 && request.resource.data.updated_by==request.auth.uid && request.resource.data.updated_at==request.time &&
     getAfter(oi(m,r,'mode3',request.resource.data.person_id)).data.position_id==s && getAfter(oi(m,r,'mode3',request.resource.data.person_id)).data.updated_at==request.time && getAfter(oi(m,r,'mode3',request.resource.data.person_id)).data.updated_by==request.auth.uid;
    allow delete: if mfNormalWrite() && aiAuthorized() && aiOpen(m,r,'mode3') &&
     getAfter(oi(m,r,'mode3',resource.data.person_id)).data.position_id!=s && getAfter(oi(m,r,'mode3',resource.data.person_id)).data.updated_at==request.time && getAfter(oi(m,r,'mode3',resource.data.person_id)).data.updated_by==request.auth.uid;
   }
  }
 `+anchor);
}
