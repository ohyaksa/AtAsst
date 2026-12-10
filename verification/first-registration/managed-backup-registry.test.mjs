import test from 'node:test';import assert from 'node:assert/strict';
import {registeredDayPublicationRules} from './registered-day-publication-rules.mjs';
import {inventoryRuleCollections,classifyManagedPath} from '../../atasst-managed-backup-registry-candidate.mjs';
test('derive closed backup registry from actual composed A Rules, retain gaps explicitly',()=>{
 const a=inventoryRuleCollections(registeredDayPublicationRules());
 for(const root of ['people','userAccounts','sourceImportState','sourceImportBatches','publicTalkState','publicTalkVersionBatches','personGroupMemberships','attendanceParticipants','attendanceMeetings','maintenanceFence','maintenanceJobs','maintenanceRosterState','maintenanceRosterReceipts','sparkMembershipEpoch','registeredDayPending','attendanceDayDisplay'])assert.ok(a.roots.includes(root),'missing root '+root);
 for(const path of ['attendanceMeetings/m/attendanceRevisions/r/items/p','attendanceParticipants/missing/groupMemberships/x','excelReferenceLab/current/sourceSegments/x','maintenanceRosterReceipts/x','registeredDayPending/2026-12-10','attendanceDayDisplay/hash'])assert.equal(classifyManagedPath(path,a),'MANAGED_CANDIDATE',path);
 assert.equal(classifyManagedPath('unknown/missing/children/x',a),'UNREGISTERED');
 assert.equal(classifyManagedPath('people/p/unknownChild/x',a),'UNREGISTERED');
 assert.equal(a.liveCompletenessVerified,false);assert.equal(a.backupAllowed,false);assert.equal(a.restoreAllowed,false);
 console.log(JSON.stringify({roots:a.roots,patterns:a.entries.length,collectionGroups:a.collectionGroups,unresolvedPatterns:a.unresolvedPatterns}));
 // An unrecognized wildcard is a blocking gap, never silently expanded.
 const fixture="service cloud.firestore {match /databases/{database}/documents { match /{bucket}/{key} { allow get: if true; } } match /databases/{db}/documents {match /known/{k} {allow get: if true;} match /{document=**} {allow read,write: if false;}}}";
 const b=inventoryRuleCollections(fixture);assert.deepEqual(b.unresolvedPatterns,['/{bucket}/{key}']);assert.deepEqual(b.roots,['known']);
});
