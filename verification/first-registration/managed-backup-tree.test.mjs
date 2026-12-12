import test from 'node:test';import assert from 'node:assert/strict';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {planManagedBackupTree,auditManagedTreeBaseline,expandManagedTreeStep} from '../../atasst-managed-backup-tree-candidate.mjs';
const plan=planManagedBackupTree(managedBackupReadPlan());
test('derive exact traversal and variable-parent obligations from current candidate',()=>{
 assert.equal(plan.patterns.length,69);
 assert.ok(plan.requiredParentPatterns.includes('attendanceMeetings/*'));
 assert.ok(plan.requiredParentPatterns.includes('attendanceMeetings/*/attendanceRevisions/*'));
 assert.ok(plan.requiredParentPatterns.includes('attendanceParticipants/*'));
 assert.ok(!plan.requiredParentPatterns.includes('excelReferenceLab/current'));
 assert.equal(plan.allWriterClosureVerified,false);assert.equal(plan.liveBaselineVerified,false);
 console.log('BACKUP_TREE_STRUCTURE '+JSON.stringify({patterns:plan.patterns.length,parents:plan.requiredParentPatterns,gaps:plan.unenumerableParentPatterns,staticCoverageVerified:plan.staticCoverageVerified}));
});
test('exact plan detects hidden orphan and permits absent fixed ancestor without broader access',()=>{
 const fixed='excelReferenceLab/current/sourceSegments/s1',orphan='attendanceParticipants/p1/groupMemberships/m1';
 const a=auditManagedTreeBaseline(plan,[fixed,orphan]);
 assert.equal(a.managedCount,2);assert.equal(a.missingVariableParentCount,1);assert.equal(a.inputClosurePass,false);
 const b=auditManagedTreeBaseline(plan,[fixed,orphan,'attendanceParticipants/p1']);
 assert.equal(b.missingVariableParentCount,0);assert.equal(b.inputClosurePass,plan.staticCoverageVerified);
 assert.equal(b.liveCompletenessVerified,false);assert.equal(b.backupAllowed,false);
 assert.equal(auditManagedTreeBaseline(plan,['unexpected/x']).unregisteredCount,1);
 const fixedStep=plan.steps.find(x=>x.pattern==='excelReferenceLab/current/sourceSegments/*'),child=plan.steps.find(x=>x.pattern==='attendanceParticipants/*/groupMemberships/*');
 assert.deepEqual(expandManagedTreeStep(fixedStep,[]),[{kind:'list',target:'excelReferenceLab/current/sourceSegments'}]);
 assert.deepEqual(expandManagedTreeStep(child,[]),[]);
 assert.deepEqual(expandManagedTreeStep(child,['attendanceParticipants/p1']),[{kind:'list',target:'attendanceParticipants/p1/groupMemberships'}]);
});
test('unregistered variable ancestor is a blocking gap, never guessed',()=>{
 const p=planManagedBackupTree([{path:'root/*/children/*',list:true}]);
 assert.deepEqual(p.unenumerableParentPatterns,['root/*']);assert.equal(p.staticCoverageVerified,false);
 assert.equal(auditManagedTreeBaseline(p,['root/a/children/b']).inputClosurePass,false);
});
