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
 attendance=once(attendance,'currentAnchorBinding(day,a) &&','currentAnchorBinding(day,a) && currentMembershipEpoch(day) && currentReferenceSource(a) &&');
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
 attendance=once(attendance,'get(statePath()).data.sha256==v.source_sha256 || pinnedCorrection(meet,v)','get(statePath()).data.sha256==v.source_sha256 || pinnedCorrection(meet,v) || projectedInitial(meet,v)');
 const projectedFence='get(statePath()).data.sha256==v.source_sha256 || correctionContext(meet,v,m,r)';
 if(attendance.split(projectedFence).length!==3)throw Error('PROJECTED_FENCE_COUNT');
 attendance=attendance.split(projectedFence).join(projectedFence+' || projectedInitial(meet,v)');
 // A two-person occupied-seat swap is atomic. Each changed lock must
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
    safeId(y.position_id) && y.position_id!=s && safeId(xx.operation_id) &&
    swapPerson(x,xx,p,s,y.position_id,xx.operation_id,a.source_sha256) &&
    swapPerson(y,yy,q,y.position_id,s,xx.operation_id,a.source_sha256);
  }
`;
 attendance=once(attendance,'  function obsOldReleased(m,r,a,b){',swap+'  function obsOldReleased(m,r,a,b){');
 attendance=once(attendance,'a==null || a==b || !existsAfter(ol(m,r,a));','a==null || a==b || !existsAfter(ol(m,r,a)) || swapOldLock(m,r,a,b);');
 attendance=once(attendance,"allow list: if lockReviewReadable(m,r,n) && n=='mode3'; allow update: if false;","allow list: if lockReviewReadable(m,r,n) && n=='mode3'; allow update: if n=='mode3' && swapLock(m,r,s,resource.data,request.resource.data);");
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
