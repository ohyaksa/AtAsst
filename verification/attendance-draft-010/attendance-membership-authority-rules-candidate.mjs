// Isolated attendance + membership authority composition. Never deploy.
// Historical corrections change the epoch atomically; protected new-day
// manifests must be re-published after any such change. CLOSED pins unchanged.
import {readFileSync} from 'node:fs';
import {sparkVersionedManifestRulesCandidate} from './spark-versioned-manifest-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('MEMBERSHIP_AUTHORITY_BASELINE_CHANGED '+a);return s.replace(a,()=>b)};
const scope=s=>{const start=s.indexOf('match /databases/'),end=s.lastIndexOf('}');if(start<0||end<start)throw Error('INVALID_RULE_SCOPE');return s.slice(start,end);};
export function attendanceMembershipAuthorityRulesCandidate(){
 let attendance=sparkVersionedManifestRulesCandidate();
 const a=`  function membershipEpochPath(){return /databases/$(database)/documents/sparkMembershipEpoch/current;}
  function currentMembershipEpoch(day){
   let e=get(membershipEpochPath()).data;
   return e.schema=='spark-membership-epoch-v1' && e.version is int && e.version>=0 &&
    exists(manifestPointerPath(day)) && currentManifestPointer(day).membership_epoch==e.version &&
    getAfter(membershipEpochPath()).data==e;
  }
  // The Work store is an isolated stage, not a second source of attendance authority.
  function stagedReferencePath(){return /databases/$(database)/documents/excelReferenceLab/current;}
  function currentReferenceSource(a){
   return !exists(stagedReferencePath()) || (get(stagedReferencePath()).data.sourceSha==a.manifest.source_sha256 &&
    getAfter(stagedReferencePath()).data==get(stagedReferencePath()).data);
  }
  match /sparkMembershipEpoch/current {allow get: if master();}
`;
 attendance=once(attendance,'  function approvedDay(day){',a+'  function approvedDay(day){');
 // The legacy day document is a mandatory fresh companion of rev-1.
 // Its create rule below owns epoch/current Work checks; the revision owns
 // the full anchor/roster/actor validation. No predicate is removed.

 const projectedHelper=`  // Protected projected first revision created by trusted isolated provisioner only.
  function projectedInitial(meet,v){
   let p=get(/databases/$(database)/documents/attendanceProjectedDays/$(meet.meeting_date)).data;
   let legacy=get(statePath()).data;
   return v.revision_no==1 && v.get('projected_source_receipt_id','')==p.receiptId &&
    p.schema=='atasst-projected-meeting-lab-v1' && p.day==meet.meeting_date && p.meetingId==meet.meeting_id &&
    p.revisionId==v.revision_id && p.projectionSha==v.source_sha256 && p.manifestSha==v.approved_manifest_sha256 &&
    p.legacySourceSha==v.projected_legacy_source_sha256 && p.legacySourceRevision==v.projected_legacy_source_revision &&
    legacy.sha256==p.legacySourceSha && legacy.revision==p.legacySourceRevision &&
    held(get(activityPath()).data,meet.meeting_id,v.revision_id);
  }
  match /attendanceProjectedDays/{day}{allow get: if master();allow list,create,update,delete: if false;}
  match /attendanceProjectedBatches/{h}{allow get: if master() && sha(h);allow list,create,update,delete: if false;}
`;
 attendance=once(attendance,'  function approvedDay(day){',projectedHelper+'  function approvedDay(day){');
 attendance=once(attendance,'get(statePath()).data.sha256==v.source_sha256 || pinnedCorrection(meet,v)',"(v.get('projected_source_receipt_id','')!='' ? projectedInitial(meet,v) : (get(statePath()).data.sha256==v.source_sha256 || pinnedCorrection(meet,v)))");
 const projectedFence='get(statePath()).data.sha256==v.source_sha256 || correctionContext(meet,v,m,r)';
 if(attendance.split(projectedFence).length!==3)throw Error('PROJECTED_FENCE_COUNT');
 attendance=attendance.split(projectedFence).join("v.revision_no==1 && v.get('projected_source_receipt_id','')!='' ? projectedInitial(meet,v) : ("+projectedFence+")");
 // An occupied-seat cycle is atomic. Each changed lock must
 // accompany both independent person updates; those item rules retain the
 // full MASTER/OPEN/source/day checks. No standalone lock grant.
 const swap=`  function swapOldLock(m,r,a,b){
   return a!=null && b!=null && a!=b && get(ol(m,r,a)).data.person_id==resource.data.person_id &&
    getAfter(ol(m,r,a)).data.person_id!=resource.data.person_id;
  }
  function swapPerson(old,next,p,from,to,operation,digest){
   return old.person_id==p && old.status=='IN_PERSON' && old.position_id==from && old.source_sha256==digest &&
    next.person_id==p && next.status=='IN_PERSON' && next.position_id==to && next.source_sha256==digest &&
    next.revision==old.revision+1 && next.operation_id==operation && next.operation_id!=old.operation_id &&
    next.updated_by==request.auth.uid && next.updated_at==request.time;
  }
  function swapLock(m,r,s,a,b){
   let p=a.person_id;let q=b.person_id;
   let x=get(oi(m,r,'mode3',p)).data;let y=get(oi(m,r,'mode3',q)).data;
   let xx=getAfter(oi(m,r,'mode3',p)).data;let yy=getAfter(oi(m,r,'mode3',q)).data;
   return request.auth!=null && safeId(p) && safeId(q) && p!=q && safeId(s) &&
    a.position_id==s && b.position_id==s && sha(a.source_sha256) && b.source_sha256==a.source_sha256 &&
    b.diff(a).affectedKeys().hasOnly(['person_id','updated_by','updated_at']) &&
    b.updated_by==request.auth.uid && b.updated_at==request.time &&
    safeId(y.position_id) && y.position_id!=s && safeId(xx.position_id) && xx.position_id!=s && safeId(xx.operation_id) &&
    swapPerson(x,xx,p,s,xx.position_id,xx.operation_id,a.source_sha256) &&
    swapPerson(y,yy,q,y.position_id,s,xx.operation_id,a.source_sha256);
  }
`;
 attendance=once(attendance,'  function obsOldReleased(m,r,a,b){',swap+'  function obsOldReleased(m,r,a,b){');
 attendance=once(attendance,'a==null || a==b || !existsAfter(ol(m,r,a));','a==null || a==b || !existsAfter(ol(m,r,a)) || swapOldLock(m,r,a,b);');
 attendance=once(attendance,"allow list: if lockReviewReadable(m,r,n) && n=='mode3'; allow update: if false;","allow list: if lockReviewReadable(m,r,n) && n=='mode3'; allow update: if n=='mode3' && swapLock(m,r,s,resource.data,request.resource.data);");
 const prepared=`  function projectedDayPath(day){return /databases/$(database)/documents/attendanceProjectedDays/$(day);}
  function preparedProjectionReady(day,p,a){
   return p.schema=='atasst-projected-meeting-lab-v1' && p.preparedOnly==true && p.day==day &&
    p.meetingId=='meeting-'+day && p.revisionId=='rev-1' && sha(p.receiptId) && sha(p.projectionSha) && sha(p.manifestSha) &&
    p.dayStart==a.day_start && p.dayStart is timestamp && p.dayStart.hours()==15 && p.dayStart.minutes()==0 && p.dayStart.seconds()==0 && p.dayStart.nanos()==0 &&
    request.time>=p.dayStart && request.time<p.dayStart+duration.value(1,'d') &&
    a.schema=='spark-approved-day-lab-v1' && a.date==day && a.manifest_sha256==p.manifestSha &&
    a.manifest.schema=='atasst-spark-historical-manifest-v1' && a.manifest.meeting_date==day && a.manifest.meeting_type==p.meetingType && a.manifest.source_sha256==p.projectionSha;
  }
  // A fresh projected revision requires a fresh meeting and day pointer.
  // The day pointer's own create rule checks current source authority in
  // the same atomic commit; this distributes the per-write access budget.
  function preparedSourceCurrent(p){
   let legacy=get(statePath()).data;let work=get(stagedReferencePath()).data;let epoch=get(membershipEpochPath()).data;
   return legacy.sha256==p.legacySourceSha && legacy.revision==p.legacySourceRevision &&
    work.sourceSha==p.fullSourceSha && work.sourceRevision==p.fullSourceRevision &&
    epoch.schema=='spark-membership-epoch-v1' && epoch.version==p.membershipEpoch;
  }
  // The revision checks identity, actor, manifest and pin. Meeting creation
  // requires a fresh day pointer and acquired activity, preventing same-commit
  // source/epoch edits. The day pointer checks current source authority.
  function preparedRevision(day,m,r,x){
   let p=get(projectedDayPath(day)).data;let a=get(manifestVersionPath(p.manifestSha)).data;let h=a.manifest;let modes=x.selected_modes;
   return master() && preparedProjectionReady(day,p,a) && !exists(mt(m)) && existsAfter(mt(m)) && independentAppointmentPinReady(day,p) &&
    modes is list && modes.size()>0 && modes.size()<=3 && modes.hasOnly([1,2,3]) && modes.toSet().size()==modes.size() &&
    h.roster_ids is list && h.roster_ids.size()>0 && h.roster_ids.size()<=150 && h.roster_ids.toSet().size()==h.roster_ids.size() &&
    h.seat_ids is list && h.seat_ids.size()<=300 && h.seat_ids.toSet().size()==h.seat_ids.size() &&
    h.memberships is list && h.memberships.size()==h.roster_ids.size() &&
    x=={'meeting_id':m,'revision_id':r,'revision_no':1,'state':'OPEN','version':0,'item_document_count':0,
      'source_sha256':p.projectionSha,'roster_ids':h.roster_ids,'seat_ids':h.seat_ids,'selected_modes':modes,
      'lock_contract':'spark-lock-v1','approved_manifest_sha256':p.manifestSha,'approved_manifest_day':day,
      'projected_source_receipt_id':p.receiptId,'projected_legacy_source_sha256':p.legacySourceSha,'projected_legacy_source_revision':p.legacySourceRevision};
  }
  function preparedNewRevision(day,m,p){
   let v=getAfter(rv(m,'rev-1')).data;
   return !exists(rv(m,'rev-1')) && v.meeting_id==m && v.revision_id=='rev-1' && v.state=='OPEN' &&
    v.projected_source_receipt_id==p.receiptId && v.source_sha256==p.projectionSha && v.approved_manifest_day==day;
  }
  function preparedDayShape(day,m,p,x){
   return x=={'date':day,'meeting_type':p.meetingType,'source_sha256':p.projectionSha,'meeting_id':m,'revision_id':'rev-1'};
  }
  function preparedMeeting(day,m,x){
   let p=get(projectedDayPath(day)).data;
   return request.auth!=null && p.preparedOnly==true && preparedNewRevision(day,m,p) && !exists(dayPath(day)) &&
    existsAfter(dayPath(day)) &&
    x=={'meeting_id':m,'meeting_date':day,'meeting_type':p.meetingType,'active_revision_id':'rev-1','pending_revision_id':null,'latest_finalized_revision_id':null};
  }
  function preparedDay(day,x){
   let p=get(projectedDayPath(day)).data;let m='meeting-'+day;
   return request.auth!=null && p.preparedOnly==true && preparedSourceCurrent(p) && preparedNewRevision(day,m,p) && preparedDayShape(day,m,p,x);
  }
`;
 attendance=once(attendance,'  function approvedDay(day){',prepared+'  function approvedDay(day){');
 attendance=once(attendance,"provisionBundle(request.resource.data.meeting_date,'meeting') && acquireActivity(m,'rev-1')","(exists(projectedDayPath(request.resource.data.meeting_date)) ? preparedMeeting(request.resource.data.meeting_date,m,request.resource.data) : provisionBundle(request.resource.data.meeting_date,'meeting')) && acquireActivity(m,'rev-1')");
 attendance=once(attendance,"provisionBundle(request.resource.data.approved_manifest_day,'revision')) || startCopyTarget(m,r)","(exists(projectedDayPath(request.resource.data.approved_manifest_day)) ? preparedRevision(request.resource.data.approved_manifest_day,m,r,request.resource.data) : provisionBundle(request.resource.data.approved_manifest_day,'revision'))) || startCopyTarget(m,r)");
 attendance=once(attendance,"allow create: if provisionBundle(date,'day');","allow create: if exists(projectedDayPath(date)) ? preparedDay(date,request.resource.data) : provisionBundle(date,'day');");
 // The three legacy writes previously repeated the full source, membership,
 // account and epoch predicates. Only a fresh revision can authorize the
 // bundle; its own rule retains all those checks and the companion presence.
 // Companion rules still require the same immutable anchor-derived shape,
 // no pre-existing revision, and the meeting's activity acquisition.
 const legacyStart=attendance.indexOf('  function provisionBundle(day,part){'),legacyEnd=attendance.indexOf('  match /sparkDayManifests/',legacyStart);
 if(legacyStart<0||legacyEnd<0)throw Error('LEGACY_PROVISION_ANCHOR');
 const legacy=attendance.slice(legacyStart,legacyEnd);
 if(!legacy.includes('return master() && approvedDay(day) &&')||!legacy.includes("part=='revision' ? initialRevision"))throw Error('LEGACY_PROVISION_SHAPE');
 attendance=attendance.slice(0,legacyStart)+`  function provisionBundle(day,part){
   let m='meeting-'+day;
   let a=currentApprovedAnchor(day);
   return master() && approvedDay(day) &&
    part=='revision' && !exists(mt(m)) && existsAfter(mt(m)) &&
    !exists(dayPath(day)) && existsAfter(dayPath(day)) &&
    initialRevision(m,'rev-1',a,request.resource.data);
  }
  function legacyCompanion(day,part){
   let m='meeting-'+day;let a=currentApprovedAnchor(day);
   let v=getAfter(rv(m,'rev-1')).data;
   return request.auth!=null && !exists(rv(m,'rev-1')) &&
    v.meeting_id==m && v.revision_id=='rev-1' && v.state=='OPEN' && v.approved_manifest_day==day && v.approved_manifest_sha256==a.manifest_sha256 && v.source_sha256==a.manifest.source_sha256 &&
    (part=='meeting' ? initialMeeting(day,m,a.manifest,request.resource.data) :
     (currentMembershipEpoch(day) && currentReferenceSource(a) && initialDay(day,m,a.manifest,request.resource.data)));
  }
`+attendance.slice(legacyEnd);
 attendance=once(attendance," : provisionBundle(request.resource.data.meeting_date,'meeting'))"," : legacyCompanion(request.resource.data.meeting_date,'meeting'))");
 attendance=once(attendance," : provisionBundle(date,'day');"," : legacyCompanion(date,'day');");
 const directRead=`  // MASTER-only exact reads. Immutable object writes remain trusted-only.
  match /excelReferenceLab/current {allow get: if master();allow list,create,update,delete: if false;
   match /versions/{v}{allow get: if master() && v.matches('^[1-9][0-9]{0,15}$');allow list,create,update,delete: if false;}
   match /{bucket}/{key}{
    allow get: if master() && sha(key) && bucket in ['manifests','chunks','inventories','originals','sourceSegments','publicTalkTopics','externalSpeakers','publicTalkAssignments','publicTalkHistory'];
    allow list,create,update,delete: if false;
   }
  }
`;
 attendance=once(attendance,'  function approvedDay(day){',directRead+'  function approvedDay(day){');
 // Same aggregate bounds and sums with locally bound list values.
 // Avoid repeated index access and function evaluation on projected OPEN.
 const guestOld="  function guestShape(x,n){let g=x.get('guest_counts',null);return g==null ? n!='mode3' : (n in ['mode2','mode3'] && g is list && g.size()==12 && countOK(g[0]) && countOK(g[1]) && countOK(g[2]) && countOK(g[3]) && countOK(g[4]) && countOK(g[5]) && countOK(g[6]) && countOK(g[7]) && countOK(g[8]) && countOK(g[9]) && countOK(g[10]) && countOK(g[11]) && x.counts[0]==g[0]+g[2]+g[4]+g[6]+g[8]+g[10] && x.counts[1]==g[1]+g[3]+g[5]+g[7]+g[9]+g[11]);}";
 const guestNew=`  function guestHalf(g,k,total){
   let a=g[k];let b=g[k+2];let c=g[k+4];let d=g[k+6];let e=g[k+8];let f=g[k+10];
   return countOK(a) && countOK(b) && countOK(c) && countOK(d) && countOK(e) && countOK(f) && a+b+c+d+e+f==total;
  }
  function guestShape(x,n){
   let g=x.get('guest_counts',null);
   return g==null ? n!='mode3' : (n in ['mode2','mode3'] && g is list && g.size()==12 &&
    guestHalf(g,0,x.counts[0]) && guestHalf(g,1,x.counts[1]));
  }`;
 attendance=once(attendance,guestOld,guestNew);
 // Keep complete authority predicates, bind repeated document fields once.
 attendance=once(attendance,"function validPerson(id, uid) {return id is string && id.size() > 0 && id.matches('^[^/]+$') && exists(personPath(id)) && get(personPath(id)).data.user_account_uid == uid && get(personPath(id)).data.is_active == true;}","function validPerson(id, uid) {let p=get(personPath(id)).data;return id is string && id.size() > 0 && id.matches('^[^/]+$') && exists(personPath(id)) && p.user_account_uid == uid && p.is_active == true;}");
 // Explicit revision dispatch prevents an OPEN failure from evaluating a
 // nonexistent historical copy cursor. Copy creation has identical guards.
 attendance=once(attendance,"(observationOpen(m,r,n) && sourceStillCurrent(m,r) && countsShape(request.resource.data,m,r,n) && request.resource.data.revision==1) || copyAggregateCreate(m,r,n)","(observationRevision(m,r).state=='COPY_IN_PROGRESS' ? copyAggregateCreate(m,r,n) : (observationOpen(m,r,n) && sourceStillCurrent(m,r) && countsShape(request.resource.data,m,r,n) && request.resource.data.revision==1))");
 attendance=once(attendance,"(observationOpen(m,r,n) && sourceStillCurrent(m,r) && obsPerson(request.resource.data,m,r,n,p) && request.resource.data.revision==1 && obsLockAfter(m,r,p,request.resource.data.position_id)) || copyPersonCreate(m,r,n,p)","(observationRevision(m,r).state=='COPY_IN_PROGRESS' ? copyPersonCreate(m,r,n,p) : (observationOpen(m,r,n) && sourceStillCurrent(m,r) && obsPerson(request.resource.data,m,r,n,p) && request.resource.data.revision==1 && obsLockAfter(m,r,p,request.resource.data.position_id)))");
 attendance=once(attendance,"copySeatCreate(m,r,n,s) || (observationOpen(m,r,n)","observationRevision(m,r).state=='COPY_IN_PROGRESS' ? copySeatCreate(m,r,n,s) : (observationOpen(m,r,n)");
 // Dedicated aggregate validator has identical six/two counts, metadata and
 // guest bounds, using literal mode branching and a single revision read.
 const countsOld="  function countsShape(x,m,r,n){return x.keys().hasOnly(['counts','guest_counts','source_sha256','revision','operation_id','updated_by','updated_at']) && obsMeta(x,m,r) && x.counts is list && ((n=='mode1' && x.counts.size()==6 && countOK(x.counts[2]) && countOK(x.counts[3]) && countOK(x.counts[4]) && countOK(x.counts[5])) || (n in ['mode2','mode3'] && x.counts.size()==2)) && countOK(x.counts[0]) && countOK(x.counts[1]) && guestShape(x,n);}";
 const countsNew=`  function countsShape(x,m,r,n){
   let c=x.counts;
   let v=observationRevision(m,r);
   return x.keys().hasOnly(['counts','guest_counts','source_sha256','revision','operation_id','updated_by','updated_at']) &&
    x.source_sha256==v.source_sha256 && x.revision is int && x.revision>=1 && safeId(x.operation_id) && x.updated_by==request.auth.uid && x.updated_at==request.time &&
    c is list && countOK(c[0]) && countOK(c[1]) &&
    (n=='mode1' ? (c.size()==6 && countOK(c[2]) && countOK(c[3]) && countOK(c[4]) && countOK(c[5]) && x.get('guest_counts',null)==null) :
     (n in ['mode2','mode3'] && c.size()==2 && guestShape(x,n)));
  }`;
 attendance=once(attendance,countsOld,countsNew);
 const requests=`  // Append-only edit request, never an authoritative reference write.
  function validEditRequest(op,x){
   let h=get(stagedReferencePath()).data;let g=get(activityPath()).data;
   return master() && safeId(op) && op.size()<=90 &&
    x.keys().hasAll(['schema','operationId','actor','period','index','sourceSha','sourceRevision','beforeDigest','personId','assignment','reason','activityVersion','createdAt']) &&
    x.keys().hasOnly(['schema','operationId','actor','period','index','sourceSha','sourceRevision','beforeDigest','personId','assignment','reason','activityVersion','createdAt']) &&
    x.schema=='atasst-appointment-edit-request-v1' && x.operationId==op && x.actor==request.auth.uid &&
    x.period is string && x.period.matches('^[0-9]{4}-(0[1-9]|1[0-2])$') && x.index is int && x.index>=0 && x.index<=100000 &&
    sha(x.sourceSha) && x.sourceSha==h.sourceSha && x.sourceRevision is int && x.sourceRevision==h.sourceRevision && sha(x.beforeDigest) &&
    safeId(x.personId) && x.personId.size()<=90 && x.assignment is string && x.assignment.size()>0 && x.assignment.size()<=2000 &&
    x.reason is string && x.reason.size()>0 && x.reason.size()<=300 && x.createdAt==request.time &&
    idle(g) && x.activityVersion==g.version && getAfter(activityPath()).data==g && getAfter(stagedReferencePath()).data==h;
  }
  match /appointmentEditRequestsLab/{op}{allow get: if master();allow create: if validEditRequest(op,request.resource.data);allow list,update,delete: if false;}
`;
 attendance=once(attendance,'  function approvedDay(day){',requests+'  function approvedDay(day){');
 // Projected first-revision authority is established once by exact protected
 // provisioning. Its receipt, roster, selected modes, source and day binding
 // cannot change in OPEN or LOCKED_REVIEW. Recheck current actor, source fence,
 // active revision, protected receipt and activity on each aggregate write.
 const projectedAggregate=`  function projectedAggregateOpen(m,r,n,v){
   let meet=get(mt(m)).data;
   let p=get(projectedDayPath(meet.meeting_date)).data;
   let legacy=get(statePath()).data;
   let d=get(dayPath(meet.meeting_date)).data;
   let g=get(activityPath()).data;
   return master() && v.state=='OPEN' && v.revision_no==1 && v.revision_id==r &&
    v.meeting_id==m && v.lock_contract=='spark-lock-v1' && meet.meeting_id==m &&
    meet.active_revision_id==r && meet.pending_revision_id==null && meet.latest_finalized_revision_id==null &&
    v.projected_source_receipt_id==p.receiptId && p.projectionSha==v.source_sha256 &&
    p.manifestSha==v.approved_manifest_sha256 && p.legacySourceSha==v.projected_legacy_source_sha256 &&
    p.legacySourceRevision==v.projected_legacy_source_revision && legacy.sha256==p.legacySourceSha &&
    legacy.revision==p.legacySourceRevision && d.meeting_id==m && d.revision_id==r &&
    d.date==meet.meeting_date && d.meeting_type==meet.meeting_type && d.source_sha256==v.source_sha256 &&
    g.active_meeting_id==m && g.active_revision_id==r &&
    ((n=='mode1' && 1 in v.selected_modes)||(n=='mode2' && 2 in v.selected_modes)||(n=='mode3' && 3 in v.selected_modes));
  }
  function aggregateOpen(m,r,n){
   let v=observationRevision(m,r);
   return v.get('projected_source_receipt_id','')!=''?projectedAggregateOpen(m,r,n,v):observationOpen(m,r,n);
  }
`;
 attendance=once(attendance,'  function approvedDay(day){',projectedAggregate+'  function approvedDay(day){');
 // This only changes aggregate create/update authority. No person or seat-lock
 // rules changed, and sourceStillCurrent and countsShape remain mandatory.
 const agg='observationOpen(m,r,n) && sourceStillCurrent(m,r) && countsShape(request.resource.data,m,r,n)';
 if(attendance.split(agg).length!==3)throw Error('AGGREGATE_AUTHORITY_COUNT');
 attendance=attendance.split(agg).join('aggregateOpen(m,r,n) && sourceStillCurrent(m,r) && countsShape(request.resource.data,m,r,n)');
 const typed=`  function typedDayPath(k){return /databases/$(database)/documents/typedAppointmentDaysLab/$(k);}
  function typedEventPath(k,op){return /databases/$(database)/documents/typedAppointmentDaysLab/$(k)/events/$(op);}
  function typedClaim(p,t){return hashing.sha256(p+'\\n'+t).toHexString();}
  function typedCurrent(v){
   let h=get(stagedReferencePath()).data;let e=get(membershipEpochPath()).data;let g=get(activityPath()).data;
   return v.schema=='atasst-typed-appointment-day-lab-v1' && h.sourceSha==v.sourceSha && h.sourceRevision==v.sourceRevision &&
    e.schema=='spark-membership-epoch-v1' && e.version==v.membershipEpoch && idle(g) &&
    getAfter(stagedReferencePath()).data==h && getAfter(membershipEpochPath()).data==e && getAfter(activityPath()).data==g;
  }
  function typedEventShape(v,b,op,x){
   return x=={'schema':'atasst-typed-appointment-event-lab-v1','operationId':op,'actor':request.auth.uid,'rowId':x.rowId,
    'sourceSha':v.sourceSha,'revision':b.revision,'previousOperationId':v.lastOperationId,'beforePersonId':x.beforePersonId,'afterPersonId':x.afterPersonId,
    'activityVersion':get(activityPath()).data.version,'createdAt':request.time};
  }
  function typedRows(v,b,x){
   let k=x.rowId;let old=v.rows[k];let next=b.rows[k];
   return k in v.editableIds && safeId(x.beforePersonId) && safeId(x.afterPersonId) && x.beforePersonId!=x.afterPersonId &&
    old.person_id==x.beforePersonId && next.person_id==x.afterPersonId && next.person_id in v.rosterIds &&
    b.rows.diff(v.rows).affectedKeys().hasOnly([k]) && next.diff(old).affectedKeys().hasOnly(['person_id']) &&
    typedClaims(v,b,k,old,next);
  }
  function typedClaims(v,b,k,old,next){
   let a=typedClaim(old.person_id,old.assignment_text);let n=typedClaim(next.person_id,next.assignment_text);
   return v.claims[a]==k && !(n in v.claims) && !(a in b.claims) && b.claims[n]==k &&
    b.claims.diff(v.claims).affectedKeys().hasOnly([a,n]);
  }
  function typedReassign(k,v,b){
   let op=b.lastOperationId;let x=getAfter(typedEventPath(k,op)).data;
   return master() && typedCurrent(v) && safeId(op) && op!=v.lastOperationId &&
    b.diff(v).affectedKeys().hasOnly(['rows','claims','revision','lastOperationId']) && v.revision is int && v.revision>=0 && v.revision<300 && b.revision==v.revision+1 &&
    !exists(typedEventPath(k,op)) && typedEventShape(v,b,op,x) && typedRows(v,b,x);
  }
  match /typedAppointmentDaysLab/{k}{
   allow get: if master();
   allow update: if typedReassign(k,resource.data,request.resource.data);
   allow list,create,delete: if false;
   match /events/{op}{
    allow get: if master();
    allow create: if request.auth!=null && safeId(op) && getAfter(typedDayPath(k)).data.lastOperationId==op &&
     get(typedDayPath(k)).data.revision+1==getAfter(typedDayPath(k)).data.revision &&
     typedEventShape(get(typedDayPath(k)).data,getAfter(typedDayPath(k)).data,op,request.resource.data);
    allow list,update,delete: if false;
   }
  }
`;
 attendance=once(attendance,'  function approvedDay(day){',typed+'  function approvedDay(day){');
 const appointmentPins=`  function appointmentPinPath(day){return /databases/$(database)/documents/attendanceAppointmentPinsLab/$(day);}
  function appointmentTypedKey(p){return p.fullSourceSha+'_'+p.day;}
  function appointmentPinShape(day,p,t,x){
   return t.schema=='atasst-typed-appointment-day-lab-v1' && t.day==day && t.meetingType==p.meetingType &&
    t.sourceSha==p.fullSourceSha && t.sourceRevision==p.fullSourceRevision && t.membershipEpoch==p.membershipEpoch &&
    t.revision is int && t.revision>=0 && t.revision<=300 && (t.revision==0?t.lastOperationId==null:safeId(t.lastOperationId)) &&
    x=={'schema':'atasst-meeting-appointment-pin-lab-v1','day':day,'meetingId':p.meetingId,'sourceSha':p.fullSourceSha,
     'sourceRevision':p.fullSourceRevision,'talkRevision':get(stagedReferencePath()).data.talkRevision,'membershipEpoch':p.membershipEpoch,
     'revision':t.revision,'lastOperationId':t.lastOperationId};
  }
  function independentAppointmentPinReady(day,p){
   let k=typedDayPath(appointmentTypedKey(p));let a=appointmentPinPath(day);
   // The fresh pin's own create rule enforces the complete exact shape, MASTER,
    // fresh meeting and linked revision. Here require that same atomic write and
    // unchanged typed day; repeating its shape check consumes the bundle budget.
    return !exists(a) && (!exists(k)?p.get('independentAppointmentsRequired',false)!=true && !existsAfter(a):(existsAfter(a) && getAfter(k).data==get(k).data));
  }
  match /attendanceAppointmentPinsLab/{day}{
   allow get: if master();
   allow create: if master() && exists(projectedDayPath(day)) &&
    !exists(mt('meeting-'+day)) && getAfter(mt('meeting-'+day)).data.meeting_date==day &&
    getAfter(rv('meeting-'+day,'rev-1')).data.projected_source_receipt_id==get(projectedDayPath(day)).data.receiptId &&
    appointmentPinShape(day,get(projectedDayPath(day)).data,get(typedDayPath(appointmentTypedKey(get(projectedDayPath(day)).data))).data,request.resource.data);
   allow list,update,delete: if false;
  }
`;
 attendance=once(attendance,'  function approvedDay(day){',appointmentPins+'  function approvedDay(day){');
 let member=readFileSync(new URL('./firestore.membership-admin-lab.rules',import.meta.url),'utf8');
 const predicate="a.get('must_change_password', a.role == 'ADMIN') == false && ((a.role != 'ADMIN' && a.get('auth_not_before', null) == null) || (a.auth_not_before is int && a.auth_not_before > 0 && request.auth.token.get('auth_time',0) is int && request.auth.token.get('auth_time',0) > a.auth_not_before))";
 member=once(member,'return safe(a.person_id)','return safe(a.person_id) && '+predicate);
 const m=`  function epochPath(){return /databases/$(db)/documents/sparkMembershipEpoch/current;}
  function gatePath(){return /databases/$(db)/documents/sparkSourceActivity/current;}
  function epochShape(e){return exact(e,['schema','version','last_correction_id']) && e.schema=='spark-membership-epoch-v1' && revision(e.version) && (e.last_correction_id==null || safe(e.last_correction_id));}
  function epochAdvance(a,b,c){return epochShape(a) && epochShape(b) && b.version==a.version+1 && b.last_correction_id==c && a.last_correction_id!=c;}
  function gateIdle(){
   let g=get(gatePath()).data;
   return g.schema=='spark-source-activity-v1' && g.version is int && g.version>=0 &&
    g.active_meeting_id==null && g.active_revision_id==null && getAfter(gatePath()).data==g;
  }
  // Only audit creation authorizes the membership transaction. Epoch write
  // must be paired with that new audit; it cannot be advanced standalone.
  function epochForAudit(c){return epochAdvance(get(epochPath()).data,getAfter(epochPath()).data,c);}
  function epochUpdate(a,b){
   let c=b.last_correction_id;
   return request.auth!=null && safe(c) && epochAdvance(a,b,c) && !exists(audit(c)) &&
    getAfter(audit(c)).data.correction_id==c && getAfter(audit(c)).data.actor_uid==request.auth.uid &&
    getAfter(audit(c)).data.created_at==request.time && gateIdle();
  }
  match /sparkMembershipEpoch/current {allow update: if epochUpdate(resource.data,request.resource.data);allow create,delete,list: if false;}
`;
 member=once(member,"  function auditCreate(e,c) { ",m+"  function auditCreate(e,c) { ");
 member=once(member,'return master() && auditShape(e,c) && changedControl','return master() && auditShape(e,c) && epochForAudit(c) && changedControl');
 return "rules_version = '2';\nservice cloud.firestore {\n"+scope(attendance)+'\n'+scope(member)+'\n}';
}
