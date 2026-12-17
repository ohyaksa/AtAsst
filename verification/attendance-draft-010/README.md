# ATASST-1207-DRAFT-20261206-010 v0.1
Candidate only; main and production Firebase unchanged. Existing canonical paths reused. OPEN, person-level compare-and-set, atomic seat occupancy, operation id replay, explicit UNSELECTED (no item deletion), server reread. KST helper does not create meeting IDs. Candidate choices: participantKey=personId; seat lock docId=seatId; no cross-mode canonical mapping, guest storage, finalization, reopen or meeting creation. Current real source roster is a versioned JSON blob, not verified active people documents; do not map/merge identities implicitly. Master-only candidate Rules are additive to 105 candidate, NOT a deployable production rules replacement. Earlier reopen rules not merged. Before production activation, verify actual rules, physical ID contract, authoritative seat registry, independent mode storage, item snapshot fields, 150-person quota, operation collision/error recovery and live data provisioning. No production reads/writes, real personal data, UI changes or fake-name operational testing. CI uses technical IDs only on demo emulator. Rollback: close draft PR and leave main untouched.

## 1207-011 steps 3–6 candidate
Independent observation subpaths under OPEN revision are proposed only; not final canonical attendance schema. Revision must contain a trusted server-provisioned source_sha256, roster_ids, seat_ids. No person-account merges, meeting creation, roster provisioning, or schedule inference. Mode 1 stores six counts; mode 2 stores person status plus two temporary counters; mode 3 stores person status and source position ID, with atomic seat lock. UI bridge is explicitly disabled in index.html pending production review; no query-string override. Existing data source and UI capture/restore hooks added. Explicit save uses per-document CAS, then server reload. Partial success is disclosed; no atomic whole-mode save; conflict requires re-read; no automatic retry, realtime listener or finalization. Existing canonical engine is separate and is not invoked by mode observations. Candidate rules not production replacement. Real source identity, revision manifest, canonical snapshot mapping and actual deployed rules must be checked before enabling.

## 1207-012 recovery and release gate
Selected-mode realtime listeners observe meeting/revision and observation documents, reject cache/pending snapshots, then reread server state. Dirty UI is preserved when remote changes arrive; explicit CAS save or confirmed discard/reload resolves. Unsubscribe on clear, session epoch guard, beforeunload warning, logout confirmation. No private attendance persisted in localStorage; unsaved values can still be lost if OS kills app. Saved records recover only after authenticated connection to an already-provisioned OPEN revision. No automatic active meeting discovery, no unauthenticated server writes, no finalization. Production flag remains false: actual deployed Rules and real meeting/revision manifests cannot be verified from GitHub. Do not deploy candidate Rules as a replacement. Existing working deployment remains unchanged unless gated code is merged after CI.

## 1207-014 integrated UX and activation gate
Unified haptic API and settings test (physical vibration requires Galaxy check); preserves separate +/- and status patterns. Mode 3 in-place update clears stale undo and warning, retains active picker and viewport, remembers picker on navigation. Group jump, compact status and local dirty warning added. Today selection matches exact KST date and unique imported meeting type; candidate read-only attendanceMeetingDays/{date} pointer requires trusted provisioning and exact source hash, meeting/revision identity. This is a proposed physical contract, not an approved production path. DRAFT_CANDIDATE_UI_ENABLED=false remains. No real production rules retrieved, no data migration, no actual server write. Do not deploy candidate rules without live baseline diff and review. Local uncommitted data is memory-only; OS termination may lose it.

## 1207-021 integration (latest 120-7.018 UI)
Runtime behind hardcoded false flag. Explicit today connection; pending input confirmation; independent mode CAS; KST day change blocks save/reload; mode1 total refresh. New integration Rules based on 105 candidate plus independent observations only. Canonical items and provisioning denied. Source pointer must match revision source hash, checked in SDK transaction and Rules. Legacy source without current pointer blocked. Historical canonical candidate retained for prior isolated tests only, NOT release. Actual deployed Rules unavailable; neither candidate is a production replacement. Per-person multi-write may partially succeed. Finalization/reopen and guest taxonomy excluded. No production write/activation. Main unchanged.

## 1207-022 comparison and finalization planning
Historical mock uses person_/guest_ keys and six guest categories. Do not silently adopt canonical personId key or invent physical guest mapping. Compare persisted mode observations read-only; selected mode1 counts must have a saved revision, mode2/3 require every roster person explicitly classified. Mode3 guest totals unavailable; cross-mode total and zones involving mode3 remain PENDING, while regular-person identity comparison works. Preview is NOT frozen server snapshot; finalization remains gated. Statistics helper accepts only CLOSED records and latest revision per meeting, all/regular separately; no live official read path yet. Emulator previous latest job cancelled at timeout; bounded test timeout added, separate domain suite. No production changes.

## 1207-022 management and release boundaries
Added monthly appointment filter and search, direct appointment data editor entry, editable vehicle guidance copied by user (no delivery, no permanent guidance-message schema). Existing data source and versioning retained. Mode2 zero temporary aggregate must be explicitly saved. getAfter source pointer check prevents mixing a source revision switch and observation change in one atomic write. UI changes confined to development PR. Current operational UI remains 018. Comparison preview is read-only, cannot authorize a CLOSED write. Trusted finalization and reopen must be transaction/lease based, use a frozen manifest, preserve previous CLOSED, validate participant_key namespace and membership-at-date snapshots; no physical mapping approved here. Current ADMIN remains not enabled; no production rule, account, or document changes.

## 1207-027
Restored original gender stripe colors while preserving pastel attendance state faces. Added read-only preferred-record preview 3 > 2 > 1 with per-person origin and explicit conflicts, mode2 fallback without seat fabrication, no mode1 identity inference, no invented guest totals. Official finalization remains blocked, independent raw records preserved. No production changes.


## 1207-028 guest aggregate contract
Six ordered categories, each [in-person, zoom]. Optional guest_counts on mode2 aggregate for backward compatibility; existing 2-count legacy records remain unclassified, never inferred as category OTHER. Mode3 aggregate requires explicit 12 values; zeros are explicit. Both totals must equal sums, CAS and Rules enforce shape and no removal of saved detail. Mode3 details take priority in preview; guest seats/zone allocation remains unknown, canonical writes still denied. No UI yet. Emulator suites separated into independent CI jobs, runtime isolated with diagnostic phase logs. No production changes.

Guest editor integrated in mode2/3 as collapsed details. Existing mode2 total controls retained until explicit category apply. Editing without applying blocks capture; prior total changes require confirmation. Mode3 guest counts independent; seat locations for guests not inferred. No production activation.


## 1207-029 linked peer reads
When both modes 2/3 are selected and one is connected, runtime loads and watches the other using the same validated meeting/revision/source/session. Peer updates only restore clean records; pending local input, stale epoch, date/role changes, or read failure prevent restoration. Both raw maps remain independent; projection provides precedence. No cross-mode atomic write or official close is enabled. Peer subscription ends on reconnect/logout. If selected modes change while connected, reconnect or save/reload to refresh subscription. Production gate remains false.


## 1207-029 trusted finalization candidate
Server-only candidate uses an injected trusted transactional repository and verified token, checks active Google master + linked person, source SHA and roster/seat manifests, trusted selected_modes, expected revision version and meeting date. Reads all known person and seat documents, including missing docs, and derives independent comparison and priority digest. Freeze is disabled by default; explicit reviewed digest, complete selected modes, and acknowledgement of discrepancies required. A demo freeze changes OPEN to FINALIZING only; never writes CLOSED or changes latest_finalized_revision_id. Canonical item mapping (including participant keys, historical membership, guest identity or aggregate-only record) still requires review; no production service deployed or Rules changed. Test adapter is in-memory, not Firestore transaction proof.

The guest CAS test is retained intact in its own Emulator suite, with independent legacy fixture and phase logging; previous observation suite time-out occurred after 14 PASS. No failures are waived.

Server Admin Firestore repository adapter added (no endpoint or credentials). Emulator suite uses privileged synthetic fixture and real transaction via a modular-SDK test facade, checks late observation digest mismatch, explicit discrepancy review, OPEN→FINALIZING, prior CLOSED pointer preservation, and post-freeze Rules denial. Official commit/recovery not enabled.


## 1207-030 freeze serialization and recovery
The prior real Emulator failed on nested arrays. Evidence and person statuses now use arrays of maps, not arrays of tuples. The master-only recovery candidate requires explicit reason, exact revision version/attempt/digest and current active revision; returns FINALIZING→OPEN without touching observations or previous CLOSED pointer, records bounded audit event. Default recovery gate is off. Real Emulator regression includes freeze, deny, recovery and subsequent save. No production writes.


## 1207-030 canonical close candidate
Existing participant keys person_/guest_, historical membership [valid_from,valid_to), legacy finalized_summary count keys preserved. Server complete re-reads all frozen observations with stable digest, exact attempt/version, checks previous CLOSED pointer, validates already-existing canonical items and group membership via a trusted transaction-bound reader, then atomically writes CLOSED and latest_finalized_revision_id. Gate defaults OFF and no operational reader/provisioner is supplied; no anonymous guest identities, space, or memberships invented. Mode1-only cannot map to legacy individual schema. Group report function uses verified historical item snapshots. Tests are candidate domain tests, not operational authorization.

Actual close path added to synthetic domain and Emulator tests using already-provisioned canonical items and test-only membership/group paths. These are not operational membership paths. Canonical item count written on close for historical reopen compatibility. Prior finalized record remains immutable.


## 1207-030 reports and reopen planning
Read-only legacy CLOSED monthly/period statistics, all/regular separated, latest finalized pointer only (OPEN revision never replaces it), group attendance copy-text built from historical group snapshots with summary count checks. Reopen pure planner preserves historical COPY_IN_PROGRESS + attendanceReopenJobs cursor contract, rejects stale cursor and target overwrite. No actual job creation, copying or activation in production: must connect approved observation/lock copy, complete manifest checks and historical physical mappings. No browser report endpoint or Firebase deployment.

Readback hardening: an older server revision is re-read up to three times (read-only); same/newer mismatching operation remains COMMIT_UNKNOWN, no automatic write replay. Fixed combined mode3 guest aggregate + seat edit ordering (aggregate, releases, claims), covered by domain regression. Prior runtime COMMIT_UNKNOWN cause not proven; all CI must pass before release.


## 1207-031 reopen execution candidate
Server-only start and cursor copy transaction, default disabled. Validated active CLOSED source/version, reason and master link; create target and job with immutable item digests, preserve official pointer. Copy one canonical item and advance cursor atomically; exact last-cursor retry checks copied digest. No target activation or observation/seat lock migration yet. Tests use synthetic in-memory repository; Admin SDK create adapter added. No production changes.


## 1207-031 read-only statistics UI candidate
Monthly/range (max 367 days), all/regular selection, totals and group report copy. Browser reader verifies server snapshots and latest finalized pointer, rechecks period pointers; no globally atomic report snapshot. Master-only candidate meeting list and latest CLOSED canonical items get/list; no writes. CLOSED_STATS_ENABLED=false, operational Rules not verified. Browser synthetic reader test. No production changes.


## 1207-031 admin status candidate
Existing linked ADMIN only: inspect and optional suspend/reactivate with actor Google master, reverse UID link, status/version CAS, reason and atomic audit operation ID. No MASTER_ADMIN edits or self edits, no password/credentials, no Firebase Auth provisioning, no role expansion. Proposed admin_status_version field and adminStatusEvents collection require review; gate false, no operational writer/endpoint. Recovery of Auth credentials and first provisioning remain separate. Existing master-only Rules unchanged for identity.

Management Emulator regression uses synthetic fixture and actual Firestore transactions via a test facade (create guarded by prior reads). Reopen cursor, prior CLOSED stats/read access, client denial for target copy and job, and existing ADMIN status audit tested. No production execution.

Reopen preserves raw Firestore field types (including Timestamp) rather than structuredClone stripping prototypes; Emulator fixture now verifies an original timestamp survives exact copy. No original item mutations.


## 1207-032 commit readback
Latest prior runtime regression showed COMMIT_UNKNOWN during mode2 save. Replaced listener-influenced readback with a backend read-only transaction checking exact revision, operation, actor, payload, and active session. No write replay; failure stays COMMIT_UNKNOWN. Also recheck busy after reconciliation read to prevent applying stale snapshots during save. Root cause not yet proven; regression rerun required.


## 1207-032 reopen activation candidate
Separate default-OFF activation gate. Requires frozen evidence digest, unchanged source pointer and roster/seat binding, exact canonical copy manifest, trusted transaction-bound legacy inventory verifier, current date pointer, exact mode observations/lock evidence, empty target observation docs. One bounded transaction copies observations, sets target OPEN, moves active/date pointers, completes job, leaves latest CLOSED unchanged. Prior source not modified. Up to 470 copy writes/5MB candidate guard; oversized cases rejected, not truncated. Legacy inventory verifier and live canonical data mapping are NOT supplied. Domain synthetic tests only; no production changes.

Administrator settings now has an injected adminManager UI (lookup, reason, confirmation, expected status/version, operation ID; re-query on unknown). Production passes no adapter: controls remain disabled. Synthetic browser test only. No account issuance, credentials reset, API endpoint or live permissions changes.
