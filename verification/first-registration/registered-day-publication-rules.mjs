// Existing pending day objects only. AT-DEC-12013-001 A permits the linked
// initial MASTER to attest its own registered envelope. Legacy independent review remains.
import {maintenanceRosterPublicationRules} from './maintenance-roster-publication-rules.mjs';
export function registeredDayPublicationRules(){
 let s=maintenanceRosterPublicationRules(),anchor='  function mfAuthority(){';
 if(s.split(anchor).length!==2)throw Error('REGISTERED_DAY_RULES_ANCHOR');
 const old='v.envelope==a && key==ppDayReviewKey(a) && a.binding.day==day &&';
 if(s.split(old).length!==2)throw Error('REGISTERED_DAY_REVIEW_ANCHOR');
 s=s.replace(old,"v.envelope==a && key==ppDayReviewKey(a) && a.binding.day==day && (a.get('sourceMode','')!='MASTER_REGISTERED' || (a.preparedBy==v.actorUid && rdReviewCurrent(a))) &&");
 // Select the registered-source branch before evaluating the older physical
 // source predicates. A linked day is not yet an OPEN meeting.
 const linkGrant="allow create,update: if mfNormalWrite() && (ppMaster() && ppDay(day));";
 if(s.split(linkGrant).length!==2)throw Error('REGISTERED_LINK_ANCHOR');
 s=s.replace(linkGrant,"allow create,update: if mfNormalWrite() && ppMaster() && (get(rdEnvelope(day)).data.get('sourceMode','')=='MASTER_REGISTERED' ? rdLink(day,request.resource.data) : ppDay(day));");
 // Both routes validate current source on the mandatory new day pointer.
 // The registered route also requires a fresh appointment pin there.
 const sourceCurrent='p.preparedOnly==true && preparedSourceCurrent(p) && preparedNewRevision(day,m,p)';
 if(s.split(sourceCurrent).length!==2)throw Error('REGISTERED_OPEN_COMPANION_ANCHOR');
 s=s.replace(sourceCurrent,'p.preparedOnly==true && (rdDirect(p) ? rdOpenDay(p) : preparedSourceCurrent(p)) && preparedNewRevision(day,m,p)');
 // The registered route has a
 // separate, narrower revision predicate and appointment-pin predicate.
 const oldRev="master() && preparedProjectionReady(day,p,a) && !exists(mt(m)) && existsAfter(mt(m)) && independentAppointmentPinReady(day,p) &&";
 if(s.split(oldRev).length!==2)throw Error('REGISTERED_OPEN_REV_ANCHOR');
 s=s.replace(oldRev,"master() && (rdDirect(p) ? rdOpenRevision(day,p,a,m) : (preparedProjectionReady(day,p,a) && !exists(mt(m)) && existsAfter(mt(m)) && independentAppointmentPinReady(day,p))) &&");
 const oldPin="master() && exists(projectedDayPath(day)) &&";
 if(s.split(oldPin).length!==2)throw Error('REGISTERED_OPEN_PIN_ANCHOR');
 // The existing pin rule is retained for physical days. Direct pin branch
 // is a separate grant with exact review and current source/talk checks.
 s=s.replace(oldPin,"master() && exists(projectedDayPath(day)) && !rdDirect(get(projectedDayPath(day)).data) &&");
 return s.replace(anchor,()=>`
  function rdTicket(d){return /databases/$(database)/documents/registeredDayPending/$(d);}
  function rdEnvelope(d){return /databases/$(database)/documents/phonePreparationDays/$(d);}
  function rdBatch(h){return /databases/$(database)/documents/attendanceProjectedBatches/$(h);}
  function rdManifest(h){return /databases/$(database)/documents/sparkManifestVersions/$(h);}
  function rdTyped(k){return /databases/$(database)/documents/typedAppointmentDaysLab/$(k);}
  function rdSelfMaster(){
   let root=get(ppRoot()).data;
   return ppMaster() && root.reviewMode=='MASTER_SELF' && root.actorUid==request.auth.uid && root.reviewerUid==request.auth.uid;
  }
  function rdPublisher(){return mfNormalWrite() && (rdSelfMaster() || ppDesignatedReviewer());}
  // No reviewer designation document or new account is required for the
  // already registered owner. Review is create-only and pinned to the exact
  // envelope; link/open recheck activity, epoch and current versions.
  function rdSelfReview(day,key,v){
   let a=get(rdEnvelope(day)).data;
   return rdSelfMaster() && v.keys().hasOnly(['envelope','actorUid','reviewerUid','approvedAt']) &&
    v.actorUid==request.auth.uid && v.reviewerUid==request.auth.uid && a.sourceMode=='MASTER_REGISTERED' &&
    a.preparedBy==request.auth.uid && v.envelope==a && key==ppDayReviewKey(a) && a.binding.day==day &&
    a.binding.preparedOnly==true && a.binding.independentAppointmentsRequired==true &&
    request.time<a.binding.dayStart+duration.value(1,'d') && !exists(dayPath(day)) &&
    v.approvedAt==request.time && rdReviewCurrent(a);
  }
  match /phonePreparationDayReviews/{day}/versions/{key}{allow create: if mfNormalWrite() && rdSelfReview(day,key,request.resource.data);}
  match /people/{p}{allow get: if mfNormalRead() && rdSelfMaster();}
  function rdReady(a,d){
   let p=a.binding;
   return a.keys().hasOnly(['binding','appointmentRevision','appointmentOperation','sourceMode','preparedBy','talkSha','talkRevision','schema']) &&
    a.sourceMode=='MASTER_REGISTERED' && a.preparedBy==request.auth.uid && a.appointmentRevision==0 && a.appointmentOperation==null &&
    p.schema=='atasst-projected-meeting-lab-v1' && p.day==d && d.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$') && p.meetingId=='meeting-'+d && p.revisionId=='rev-1' && p.preparedOnly==true && p.independentAppointmentsRequired==true &&
    p.dayStart is timestamp && p.dayStart.hours()==15 && p.dayStart.minutes()==0 && p.dayStart.seconds()==0 && p.dayStart.nanos()==0 && request.time<p.dayStart+duration.value(1,'d') &&
    sha(p.projectionSha) && sha(p.manifestSha) && sha(p.receiptId) && sha(p.fullSourceSha) && p.legacySourceSha==p.fullSourceSha && p.fullSourceRevision is int && p.fullSourceRevision>0 && p.legacySourceRevision==p.fullSourceRevision && sha(a.talkSha) && a.talkRevision is int && a.talkRevision>0 && p.membershipEpoch is int && p.membershipEpoch>=0 && p.activityVersion is int && p.activityVersion>=0;
  }
  // Ticket is a proposal, never an opening authority. Check registration and
  // source/talk here; review and opening must validate the current complete
  // snapshot. The client checks epoch, activity and day before and after.
  function rdTicketCurrent(a){
   let c=get(ppCursor()).data;let root=get(ppRoot()).data;let s=get(statePath()).data;let t=get(talkPointerPath()).data;let p=a.binding;
   return c.ready==true && c.job==root.job && root.reviewMode=='MASTER_SELF' && p.fullSourceSha==s.sha256 && p.fullSourceRevision==s.revision && a.talkSha==t.sha256 && a.talkRevision==t.revision && t.source_sha256==s.sha256 && t.source_revision==s.revision;
  }
  function rdReviewCurrent(a){let s=get(statePath()).data;let t=get(talkPointerPath()).data;return s.sha256==a.binding.fullSourceSha && s.revision==a.binding.fullSourceRevision && t.sha256==a.talkSha && t.revision==a.talkRevision && t.source_sha256==s.sha256 && t.source_revision==s.revision;}
  function rdLink(day,p){
   let a=get(rdEnvelope(day)).data;
   let approval=get(ppDayReviewPath(day,a)).data;
   let e=get(ppEpoch()).data;
   let g=get(ppGate()).data;
   return a.sourceMode=='MASTER_REGISTERED' && a.preparedBy==request.auth.uid && approval.actorUid==request.auth.uid && safeId(approval.reviewerUid) && approval.envelope==a &&
    p==a.binding && p.day==day && p.preparedOnly==true && p.independentAppointmentsRequired==true &&
    request.time<p.dayStart+duration.value(1,'d') && !existsAfter(dayPath(day)) &&
    rdReviewCurrent(a) && e.schema=='spark-membership-epoch-v1' && e.version==p.membershipEpoch &&
    idle(g) && g.version==p.activityVersion;
  }
  function rdDirect(p){return p.independentAppointmentsRequired==true && p.fullSourceSha==p.legacySourceSha && p.fullSourceRevision==p.legacySourceRevision && !exists(stagedReferencePath());}
  function rdOpenDay(p){
   let s=get(statePath()).data;let e=get(ppEpoch()).data;
   return s.sha256==p.fullSourceSha && s.revision==p.fullSourceRevision && e.schema=='spark-membership-epoch-v1' && e.version==p.membershipEpoch &&
    !exists(appointmentPinPath(p.day)) && existsAfter(appointmentPinPath(p.day));
  }
  // The fresh revision requires a new meeting, whose create rule requires
  // the fresh day pointer. The day pointer validates source/epoch/pin.
  function rdOpenRevision(day,p,a,m){
   return p.schema=='atasst-projected-meeting-lab-v1' && p.preparedOnly==true && p.day==day && p.meetingId==m && p.revisionId=='rev-1' &&
    request.time>=p.dayStart && request.time<p.dayStart+duration.value(1,'d') &&
    a.schema=='spark-approved-day-lab-v1' && a.date==day && a.day_start==p.dayStart && a.manifest_sha256==p.manifestSha &&
    a.manifest.source_sha256==p.projectionSha && a.manifest.meeting_date==day && a.manifest.meeting_type==p.meetingType &&
    !exists(mt(m)) && existsAfter(mt(m));
  }
  function rdOpenPin(day,pin){
   let p=get(projectedDayPath(day)).data;let a=get(rdEnvelope(day)).data;let approval=get(ppDayReviewPath(day,a)).data;
   let t=get(talkPointerPath()).data;let g=get(ppGate()).data;let v=getAfter(rv(p.meetingId,p.revisionId)).data;
   // Linked registered envelope and its revision-zero typed appointment
   // object are immutable on this path. The typed update grant requires the
   // absent physical head. Exact link/review established their content.
   return request.auth!=null && a.sourceMode=='MASTER_REGISTERED' && p==a.binding && approval.envelope==a &&
    approval.actorUid==a.preparedBy && safeId(approval.reviewerUid) && a.appointmentRevision==0 && a.appointmentOperation==null &&
    t.sha256==a.talkSha && t.revision==a.talkRevision && t.source_sha256==p.fullSourceSha && t.source_revision==p.fullSourceRevision &&
    idle(g) && g.version==p.activityVersion && !exists(rv(p.meetingId,p.revisionId)) && v.state=='OPEN' && v.projected_source_receipt_id==p.receiptId &&
    pin=={'schema':'atasst-meeting-appointment-pin-lab-v1','day':day,'meetingId':p.meetingId,'sourceSha':p.fullSourceSha,'sourceRevision':p.fullSourceRevision,'talkRevision':t.revision,'membershipEpoch':p.membershipEpoch,'revision':0,'lastOperationId':null};
  }
  match /attendanceAppointmentPinsLab/{day}{allow create: if mfNormalWrite() && rdOpenPin(day,request.resource.data);}
  function rdPendingGate(p){let g=get(ppGate()).data;return idle(g) && g.version==p.activityVersion;}
  function rdBatchShape(x,p){return x.keys().hasOnly(['schema','sha256','payload_json','preparedDay']) && x.preparedDay==p.day && x.schema=='atasst-private-source-v1' && x.sha256==p.projectionSha && x.payload_json is string && x.payload_json.size()>0 && x.payload_json.size()<=262143 && ppHash(x.payload_json)==p.projectionSha;}
  function rdAnchorShape(x,p){let h=x.manifest;return x.keys().hasOnly(['schema','date','day_start','source_revision','manifest_sha256','manifest']) && x.schema=='spark-approved-day-lab-v1' && x.date==p.day && x.day_start==p.dayStart && x.source_revision==p.fullSourceRevision && x.manifest_sha256==p.manifestSha && h.schema=='atasst-spark-historical-manifest-v1' && h.meeting_date==p.day && h.meeting_type==p.meetingType && h.source_sha256==p.projectionSha && h.roster_ids is list && h.roster_ids.size()>0 && h.roster_ids.size()<=150 && h.roster_ids.toSet().size()==h.roster_ids.size() && h.seat_ids is list && h.seat_ids.size()<=300 && h.seat_ids.toSet().size()==h.seat_ids.size() && h.memberships is list && h.memberships.size()==h.roster_ids.size();}
  function rdTypedShape(x,p){return x.keys().hasOnly(['schema','day','meetingType','sourceSha','sourceRevision','membershipEpoch','rosterIds','editableIds','rows','claims','revision','lastOperationId','appliedRevision']) && x.schema=='atasst-typed-appointment-day-lab-v1' && x.day==p.day && x.meetingType==p.meetingType && x.sourceSha==p.fullSourceSha && x.sourceRevision==p.fullSourceRevision && x.membershipEpoch==p.membershipEpoch && x.revision==0 && x.appliedRevision==0 && x.lastOperationId==null && x.rows is map && x.rows.size()<=100 && x.claims is map && x.claims.size()==x.rows.size() && x.editableIds is list && x.editableIds.size()<=x.rows.size();}
  function rdNewEnvelope(d,a){
   let p=a.binding;let h=get(rdManifest(p.manifestSha)).data;let t=get(rdTyped(p.fullSourceSha+'_'+d)).data;
   let k=get(rdTicket(d)).data;
   return rdPublisher() && !('schema' in a) && k.schema=='atasst-registered-day-pending-v1' && k.binding==a.binding && k.appointmentRevision==a.appointmentRevision && k.appointmentOperation==a.appointmentOperation && k.preparedBy==a.preparedBy && k.sourceMode==a.sourceMode && k.talkSha==a.talkSha && k.talkRevision==a.talkRevision && rdReady(a,d) && rdPendingGate(p) && get(rdBatch(p.projectionSha)).data.sha256==p.projectionSha && h.manifest_sha256==p.manifestSha && t.sourceSha==p.fullSourceSha && t.rosterIds==h.manifest.roster_ids;
  }
  function rdCompanion(d,a){return rdPublisher() && a.schema=='atasst-registered-day-pending-v1' && a.sourceMode=='MASTER_REGISTERED' && a.preparedBy==request.auth.uid && a.binding.day==d && !exists(rdEnvelope(d));}
  function rdDisplay(x,h){
   let a=get(rdTicket(x.day)).data;let p=a.binding;let m=get(rdManifest(p.manifestSha)).data.manifest;
   return rdCompanion(x.day,a) && x.keys().hasOnly(['schema','day','receiptId','sourceSha','people','seats']) && x.schema=='atasst-day-display-v1' &&
    h==x.receiptId && h==p.receiptId && x.sourceSha==p.projectionSha && x.people is map && x.seats is map &&
    x.people.keys().toSet()==m.roster_ids.toSet() && x.seats.keys().toSet()==m.seat_ids.toSet();
  }
  match /attendanceDayDisplay/{h}{allow get: if mfNormalRead() && ppMaster();allow create: if rdDisplay(request.resource.data,h);allow list,update,delete: if false;}
  match /registeredDayPending/{d}{allow get: if ppMaster() && mfNormalRead();allow create: if rdPublisher() && request.resource.data.schema=='atasst-registered-day-pending-v1' && rdReady(request.resource.data,d) && rdTicketCurrent(request.resource.data);allow list,update,delete: if false;}
  match /phonePreparationDays/{d}{allow create: if rdNewEnvelope(d,request.resource.data);}
  // The content-addressed artifacts have no embedded day in the raw source
  // envelope itself. Publish via the exact day bound in the anchor/typed row;
  // the projection hash is verified by the envelope rule in the same commit.
  match /attendanceProjectedBatches/{h}{allow create: if rdCompanion(request.resource.data.preparedDay,get(rdTicket(request.resource.data.preparedDay)).data) && h==get(rdTicket(request.resource.data.preparedDay)).data.binding.projectionSha && rdBatchShape(request.resource.data,get(rdTicket(request.resource.data.preparedDay)).data.binding);}
  match /sparkManifestVersions/{h}{allow create: if rdCompanion(request.resource.data.date,get(rdTicket(request.resource.data.date)).data) && h==get(rdTicket(request.resource.data.date)).data.binding.manifestSha && rdAnchorShape(request.resource.data,get(rdTicket(request.resource.data.date)).data.binding);}
  match /typedAppointmentDaysLab/{k}{allow create: if rdCompanion(request.resource.data.day,get(rdTicket(request.resource.data.day)).data) && k==get(rdTicket(request.resource.data.day)).data.binding.fullSourceSha+'_'+request.resource.data.day && rdTypedShape(request.resource.data,get(rdTicket(request.resource.data.day)).data.binding);}
 `+anchor);
}
