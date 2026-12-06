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

Candidate runtime composition added: requires exact demo project identity on both Admin SDK instances, loopback Firestore/Auth emulators and explicit demo environment confirmation. No HTTP endpoint, secrets, live server deployment or production startup. Domain gate tests only. Generic ADMIN reactivation now rejects pending enrollment/reset reservations; completion of these reservations remains gated until Auth phase and cutoff contract are verified. New candidate paths have no client access in integration Rules.


## 1207-035 published baseline received
Operator supplied current published Rules text in chat. Archived verbatim as firestore.published-baseline-1207-034.rules (no production data or secrets). Token comparison ignoring only formatting and line comments confirms equality to 105 and to the integration candidate after removing its additive attendance block. Release ID/timestamp not independently retrieved. Automated baseline regression added. Existing permissions unchanged; candidate adds master-only meeting/revision/day reads, latest CLOSED items read, OPEN observation and seat lock writes. Production deployment remains blocked pending trusted provisioning, actual inventory and canonical mapping, ADMIN Auth and server execution environment. Current candidate has no trusted selected-mode/date-pointer check on observation writes; must harden before any production publication. Do not publish candidate merely because baseline comparison passes.

1207-035 hardening: observation read/write Rules now require trusted selected_modes (unique, subset of 1/2/3), exact date pointer match to meeting/revision/type/source hash. No new client permission for provisioners or ADMIN. Demo fixtures updated, direct SDK deny/allow tests added. This binds meeting date; it is not a KST wall-clock restriction on master historical correction. Check Firestore Rules call budgets via full Emulator regression before release.


## 1207-037 operator inventory
Operator reports top-level people, userAccounts, sourceImportState, sourceImportBatches only; absence of attendance collections based on console inventory, not independent privileged read. Legacy migrationSources path retained in Rules despite not listed. Guest test on 1207-035 hit Firestore Rules 1000-expression limit while updating category aggregate. Refactor additive observation guard to reuse local meeting/revision maps; same predicate, no relaxed controls. Full Emulator regression required.

Initial meeting provisioner candidate (DEMO_ONLY runtime): requires active linked Google master, exact current source hash+revision, payload hash, one exact scheduled KST date/type, explicit unique selected modes. Creates deterministic meeting/rev-1/day control docs atomically, no person observations, never updates existing docs, exact replay read-only. Past/future dates blocked in this initial-today contract. Live inventory must independently exclude alternate-ID meetings; no real provisioner execution or mode choice made. Physical initial IDs are candidate conventions, not approved live migration. Domain tests added.


## 1207-038 read-only live preflight
New dependency-free server/firebase_readonly_preflight.py uses authorized operator gcloud OAuth only, hardcoded production project/default DB, no secret files, GET plus read-only listCollectionIds POST. Compares live published baseline, checks current source hash/schema/IDs/date, collection inventory and account reverse links; output only aggregate counts and safe status codes, no names, IDs, payload or token. Rechecks controls; not a transactional snapshot. No data writes or Rules release. Cloud Shell / IAM access required; do not grant new permissions or enable billing without approval. Test with mocked transport only, never CI production access. Separate PC manual trusted operations remain candidate and not connected.


## 1207-040 offline end-to-end regression
PC unavailable; live preflight remains deferred. Isolated synthetic lifecycle Emulator test covers original four collections, initial provision, all three independent mode saves, explicit six-category zero, first freeze/close, prior CLOSED statistics, reopen cursor + observation/seat lock activation, correction, stale canonical data rejection and second close, latest-only statistics and original data preservation. Canonical rows/membership and inventory verification are synthetic fixtures; NOT a production mapping or deployed runtime. No production data writes. Test uses modular SDK facade with absent-read guard for create.


## 1207-041 connection read optimization
connectToday resolves the day pointer and three controls once, returning an authenticated in-memory context. UI bridge and compare reuse it rather than resolving then reconnecting; binding is rechecked and load/save retain all independent server validation. Expected entry/compare control read count drops 8→4 (SDK calls, not billed reads). No caching or weakening of Security Rules. Legacy resolveToday API remains compatible.

Scale Emulator test: 150 synthetic people, 300 positions, 150 occupied seats, all three modes, 303 independent saves, 453 document sets, 606 read/write plus readback transactions (SDK calls), exact comparison, duplicate seat denial, corrected zoom and released lock, out-of-roster denial. Instrumented counts and elapsed timings are emulator/SDK observations, not billed usage or smartphone latency. No production access.


## 1207-042 bounded mode2 write optimization
Mode2 saves use atomic chunks of at most 10 distinct records, sharing three control reads for transaction and exact readback. CAS and operation IDs remain per record; stale member aborts whole chunk; prior chunks remain confirmed, no automatic replay on uncertainty. Mode3 remains single-item because of lock and Rules budgets. Same writes, expected initial 150-person full scenario SDK transactions 606→336; transaction gets 2574→1764. Real Emulator scale test asserts counts and tests stale chunk and idempotent replay. All production gates unchanged.

1207-042 ADMIN recovery review candidate: restored AtAsst A-plan (6–128 password, no reuse, passwordUpdatedAt independent server confirmation, suspended until master review). Trusted Auth metadata adapter required; records temporary-credential timestamp only after disabled-account independent verification, requires later actual password timestamp and a freshly verified password login token. Proposed auth_not_before is epoch seconds, strictly next second after password update; no actual permission field updates or activation. No Auth mutation, no new live Rules. Production adapter and cutoff policy remain release gates; test-only trusted metadata.
