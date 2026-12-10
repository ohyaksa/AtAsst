// Reuse the existing OPEN revision as a roster-ID authority; no new
// per-person documents or copies of private source. Restrict fields to the
// original projected opening contract, so future schema extensions do not
// accidentally expose information to an ordinary ADMIN.
import {adminMode2Rules} from './admin-mode2-rules.mjs';
export function adminPinnedRosterRules(){
 let s=adminMode2Rules(),anchor='  function mfAuthority(){';
 if(s.split(anchor).length!==2)throw Error('ADMIN_PINNED_ROSTER_ANCHOR');
 return s.replace(anchor,()=>`
  function aiRosterShape(v){return v.keys().hasOnly(['meeting_id','revision_id','revision_no','state','version','item_document_count','source_sha256','roster_ids','seat_ids','selected_modes','lock_contract','approved_manifest_sha256','approved_manifest_day','projected_source_receipt_id','projected_legacy_source_sha256','projected_legacy_source_revision']) &&
   v.roster_ids is list && v.roster_ids.size()>0 && v.roster_ids.size()<=150 && v.roster_ids.toSet().size()==v.roster_ids.size() && v.seat_ids is list && v.seat_ids.size()<=300;}
  match /attendanceMeetings/{m}/attendanceRevisions/{r}{
   allow get: if mfNormalRead() && aiAuthorized() && aiRosterShape(resource.data) && aiOpen(m,r,'mode2');
  }
 `+anchor);
}
