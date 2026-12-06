# AtAsst 1207-022 — operational connection checklist (not deployment authorization)

## Baseline and gates
- Operational site: main 7d83d1b12dba8cbd97beac05840236545a0a49b1 (120-7.018); never overwrite existing source or Rules.
- Candidate: PR #1. Hardcoded DRAFT_CANDIDATE_UI_ENABLED=false.
- Obtain the **currently published** Firestore Rules text, release identifier/time if available, and database/project identity from the authorized console. No service account secret, OAuth token, roster names, or credentials in GitHub.
- Compare actual baseline with verification/attendance-draft-010/firestore.integration.rules. The candidate is based on repository 105 Rules, NOT proven deployed Rules. Preserve all existing authorized paths and analyze overlapping matches (Firestore allow clauses OR together). The old firestore.candidate.rules includes a historical canonical writer used only in isolated tests; never deploy it as the integration candidate.
- Verify on a demo emulator with synthetic identities: Google-linked ACTIVE master, suspended/wrong link/password/anonymous/ADMIN denial, original intake version transaction and immutable batches, stale source, duplicate seats, CLOSED denial. All current-head tests must pass before release.
- Review current source pointer hash and exact roster/seat manifests via authenticated operator; do not publish private manifest.
- Trusted provisioning contract (pending review): attendanceMeetingDays/{KST date} pointer with meeting_type, source_sha256, meeting_id, revision_id; attendanceMeetings/{meetingId} OPEN active revision link; revision with source_sha256, roster_ids, seat_ids. Never create from a client guessed ID. Existing data mapping / multi-meeting date case must be checked.
- Test with explicitly marked isolated test meeting and synthetic records; no production person attendance fabricated. Ensure rollback and deletion/retention policy approved before any test writes. Verify server readback, logout/relogin, cross-device and disconnection. Do not use an actual meeting as test.
- Enable client gate only after actual deployed Rules, approved trusted provisioner, successful controlled read/write, and user acceptance. Rules must protect direct SDK calls independently of UI flag.
- No canonical finalization or reopen write from browser. Proposed cross-mode comparison is advisory, not atomic. Mode 3 guest contract, participant keys, historical membership snapshot, authoritative selected modes, freeze/fencing, immutable finalized summary, latest CLOSED pointer and reopen are unresolved release gates.
- For rollback: restore previous approved Rules and previous client deployment; never delete source batches or CLOSED revisions. If source pointer changed, block writes until an authorized new manifest/revision policy is applied.

## Known cost / reliability
Reads include source pointer and revision validation. Spark limits must be monitored with actual usage, not guaranteed. Multi-person save is per-item CAS; partial commits require explicit recovery; no automatic resubmission of unknown operations. Uncommitted data remains memory-only.


## 1207-033 ADMIN PC enrollment/reset preparation (candidate only)
Preserve Google MASTER_ADMIN and name+password ADMIN, no public signup. Alias algorithm matches existing isolated test; reserve a unique person and alias only with trusted canonical name inventory. New proposed paths adminEnrollmentJobs/adminAliasReservations/adminPersonReservations/adminResetReservations are not approved production paths. PC operator creates a DISABLED password Auth account separately; candidate links existing UID and person atomically with SUSPENDED, must_change_password=true and auth_not_before=null. Reset preparation suspends existing ADMIN, records operation/lock, preserves cutoff; no password handled or Auth mutations, no automatic activation. Existing test minimum 6, max 128, numeric allowed; actual password change must reject reuse. auth_not_before units and old-token rejection, trusted name query, PC IAM and Auth phase completion need verification/approval. Default gate off. No account or live Rules changes.
