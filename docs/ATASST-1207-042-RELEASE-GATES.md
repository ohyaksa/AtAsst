# AtAsst 1207-042 release checkpoint
Date: 2026-12-06 17:39 KST (CI completion 17:39:15)
Owner: 120-7, approved development only; NOT authorization to merge, publish Rules, deploy, change IAM/Auth, or write production data.

## Immutable verification evidence
- Tested code: 577ced0266a2c2d6144d7b88c30717db336b3c73
- Main baseline: 7d83d1b12dba8cbd97beac05840236545a0a49b1
- Draft PR: https://github.com/ohyaksa/AtAsst/pull/1
- Exact-head browser: https://github.com/ohyaksa/AtAsst/actions/runs/47628923248, 120 checks PASS.
- Exact-head server: https://github.com/ohyaksa/AtAsst/actions/runs/47628922693, 9 matrix suites PASS, 58 unique domain tests, 45 unique Emulator tests, 3 Python preflight mock tests. Do not multiply repeated domain/preflight tests by matrix count.
- 150 synthetic people / 300 positions: 336 transactions, 1764 transaction get calls, 453 sets, no retry. Prior 606/2574/453. Times are local CI, not live phone performance or billable operations.
- Previous scale run https://github.com/ohyaksa/AtAsst/actions/runs/47628134114 measured mode2 2669 ms versus 5640 ms at 1207-041. Current exact-head 3627 ms; latency varies.

## Completed candidate improvements
- Mode2 bounded atomic chunks (10 records), per-record CAS, exact readback; never auto replay ambiguous commit. Mode3 remains per-record with seat lock. Earlier chunks may have committed even when later one fails.
- Verified same-context peer projection; retained local unsaved inputs, suppression on failed/unknown peer; identical verified listener snapshots do not cause repeated full load; reconnect still rechecks.
- ADMIN recovery review: independent trusted Auth timestamp and password login proof; proposed epoch-seconds cutoff. No credentials reset, access grant, or activation. Existing A-plan 6–128, no reuse.
- First revision, mode3, explicitly zero six guest categories: canonical record creation from frozen source names, observed positions, verified historical memberships and empty inventory, atomic with CLOSED. Synthetic inventory and membership fixtures only; no physical production mapping.
- Browser regression triggers expanded, full lifecycle and scale verified.

## Release gates (not satisfied)
1. Read-only live preflight via authorized operator (PC unavailable): execute pinned read-only script; collect count/status output only. Confirm actual rule release, source digest, ID overlap and account links, exact top-level inventory. Existing four collections reported by operator; actual mapping not independently verified. No permission escalation or new key without explicit approval.
2. Verify physical canonical person/group/membership histories and existing subcollections. Need real transaction-bound inventory adapter and consistent historical mapping, not guessed from present group name. Mode1 aggregate-only official closure and mode2 in-person space without seats, nonzero anonymous guest totals versus legacy individual guest rows, correction of copied canonical rows require contract reconciliation; no fabricated records or silent deletion. Initial mode3 candidate cannot solve these cases.
3. Trusted server execution boundary: current candidate runtime demo-only. Decide approved operational architecture preserving Spark/no unexpected fees, IAM and token verification, Auth metadata and old-token cutoff units, endpoint or authorized local operator workflow. Never expose Admin SDK in Pages. ADMIN remains no new operational access. Real Auth account issuance, reset, independent review and explicit authorization activation need secure deployment and evidence; no automatic activation.
4. Controlled isolated live smoke-test plan and retention policy approved, no real meeting used as fake test. Verify current published baseline again, exact rules diff, authorized master and denied anonymous/admin direct SDK, safe no-op read, source version and selected-mode/day bindings. Actual writes/Rules publishing only separately authorized. No client write for canonical/provisioning/admin controls.
5. Review and separately approve PR merge and deployment, feature-gate activation, and live rules publication. Maintain disabled DRAFT_CANDIDATE_UI_ENABLED and CLOSED_STATS_ENABLED until trusted dependencies verified. Main unchanged. Do not equate passing CI with operational release.
6. Real Galaxy Chrome and Windows verification: login persists, logout fences data, touch/scroll and focus, vibration support, offline/reconnect, save conflicts, real latency/usage. Test on controlled approved environment, no false attendance rows. Final user acceptance required.

## Rollback
- Before release record exact live Rules release and immutable source pointer metadata without PII. Retain source batches and CLOSED records.
- If regression: disable UI feature gates / redeploy last approved main, restore last approved Rules from captured baseline after explicit approval, disable trusted new writer. Check pending operations read-only; do not retry unknown commits, delete newly written records, roll back source pointer, or modify official CLOSED revisions automatically.
- Return to prior deployment only after verifying authorized login and existing roster intake. Assess new OPEN or pending revisions independently before any recovery. No destructive cleanup without explicit approval.

Current stopping point: production verification and approval boundary, not final version acceptance. No production writes or deployment in 1207-042.
