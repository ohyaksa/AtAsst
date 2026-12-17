# AtAsst 1207-043 — continuation checkpoint
Date: 2026-12-06 KST (CI observation after 18:01)
Scope: approved development branch only. No production writes, Rules/IAM/Auth changes, merge or deploy.

## Evidence
- Tested latest code: 8a600abfa9253935000d58d774d55d4d0f416f31
- Main unchanged: 7d83d1b12dba8cbd97beac05840236545a0a49b1
- Draft PR #1: https://github.com/ohyaksa/AtAsst/pull/1
- Latest CI: https://github.com/ohyaksa/AtAsst/actions/runs/47630872633; observed 10/10 successful groups, workflow completed/success. 62 domain tests and 2 actual Admin SDK Emulator tests confirmed. Do not claim final full PASS until job result is recorded.
- Previous full 10-group PASS: https://github.com/ohyaksa/AtAsst/actions/runs/47630666770
- Browser 120/120 PASS: https://github.com/ohyaksa/AtAsst/actions/runs/47630336153; no browser source change in subsequent commits.

## New implementation
- Restricted reopened mode3 zero-guest correction verifies completed reopen job and all immutable original/copied canonical hashes; patches only attendance_status, space, seat_id of NEW revision. Prior CLOSED revision and rows retained. Tampered copy causes abort.
- Read-only finalization attempt inspection confirms exact attempt, digest and version; no automatic resubmission. Inconsistent/missing evidence remains UNCONFIRMED.
- Bounded full canonical inventory with Admin SDK query in transaction: limit+1, exact document keys, unexpected rows and legacy seatOccupancies rejection. Read-after-write fails closed. Test-only Admin SDK 14.5.1 dependency; no change to deployed Web SDK.
- Restricted demo composition uses actual inventory and independently injected history reader, verified date and source SHA. Missing history blocks creation. Actual Admin SDK Emulator tests cover initial close, reopen, correction and second close; test Auth token verifier and synthetic membership fixture only. Production IAM/Auth and physical history reader are not validated.
- All materialization remains default OFF except explicit restricted demo configuration.

## Remaining release boundary
- Read-only live preflight via authorized operator: actual published baseline, source integrity and roster/account overlap. PC unavailable at last confirmation; no credential collection.
- Actual historical membership mapping and full production inventory, with proof of validity for meeting date. Do not infer from current group name or assign fake history.
- Preserve approved mode semantics: mode1 numbers only, no person/seat rows; mode2 person status, no invented space/seat; guest counts never converted to fictitious individual identities or unknown counts to zero. Finalized summary/physical storage extension for these cases remains unapproved. Earlier mode2 integrated-document decision also requires reconciliation with observation-per-person candidate before live schema acceptance.
- Actual trusted server boundary and secure Auth metadata/recovery, ADMIN access, old-token cutoff policy. No automatic activation, no Blaze upgrade or IAM grant.
- Separate operator approval for isolated live test, production Rules, merge/deploy and feature gates. Galaxy/PC actual testing and final acceptance. Follow previous checkpoint rollback plan; never overwrite CLOSED or automatically delete data.
