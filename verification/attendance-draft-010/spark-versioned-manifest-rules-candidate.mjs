// Protected versioned manifest reads, no client authority to publish anchors.
import {sparkReopenRecoveryRulesCandidate} from './spark-reopen-recovery-rules-candidate.mjs';
const once=(s,a,b)=>{if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('VERSIONED_MANIFEST_BASELINE_CHANGED '+a);return s.replace(a,()=>b)};
export function sparkVersionedManifestRulesCandidate(){
 let s=sparkReopenRecoveryRulesCandidate();
 const anchor="  function approvedDay(day){";
 const helper=`  function manifestPointerPath(day){return /databases/$(database)/documents/sparkDayManifestPointers/$(day);}
  function manifestVersionPath(h){return /databases/$(database)/documents/sparkManifestVersions/$(h);}
  function currentManifestPointer(day){return get(manifestPointerPath(day)).data;}
  function currentApprovedAnchor(day){
   return exists(manifestPointerPath(day))?get(manifestVersionPath(currentManifestPointer(day).manifest_sha256)).data:get(approvedDayPath(day)).data;
  }
  function currentApprovedRevision(day,a){
   return exists(manifestPointerPath(day))?currentManifestPointer(day).source_revision:a.source_revision;
  }
  function currentAnchorBinding(day,a){
   return !exists(manifestPointerPath(day)) || (currentManifestPointer(day).schema=='spark-day-manifest-pointer-v1' &&
    currentManifestPointer(day).date==day && currentManifestPointer(day).manifest_sha256==a.manifest_sha256 &&
    currentManifestPointer(day).source_sha256==a.manifest.source_sha256);
  }
  function pinnedApprovedAnchor(day,h){
   return exists(manifestVersionPath(h))?get(manifestVersionPath(h)).data:get(approvedDayPath(day)).data;
  }
  match /sparkDayManifestPointers/{day}{allow get: if master() && day.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$');allow list,create,update,delete: if false;}
  match /sparkManifestVersions/{h}{allow get: if master() && sha(h);allow list,create,update,delete: if false;}
`;
 s=once(s,anchor,helper+anchor);
 const old="let a=get(approvedDayPath(day)).data;";
 if(s.split(old).length!==3)throw Error('VERSIONED_MANIFEST_ANCHOR_COUNT');
 s=s.split(old).join("let a=currentApprovedAnchor(day);");
 s=once(s,"sha(a.manifest_sha256) && a.source_revision is int && a.source_revision>=1 &&","sha(a.manifest_sha256) && currentApprovedRevision(day,a) is int && currentApprovedRevision(day,a)>=1 && currentAnchorBinding(day,a) &&");
 s=once(s,"get(statePath()).data.revision==a.source_revision &&","get(statePath()).data.revision==currentApprovedRevision(day,a) &&");
 s=once(s,"let a=get(approvedDayPath(meet.meeting_date)).data;","let a=pinnedApprovedAnchor(meet.meeting_date,v.approved_manifest_sha256);");
 return s;
}
