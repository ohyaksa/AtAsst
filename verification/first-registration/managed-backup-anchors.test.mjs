import test from 'node:test';import assert from 'node:assert/strict';
import {managedBackupReadPlan} from './managed-backup-read-rules.mjs';
import {planAnchoredBackupTree,expandAnchoredBackupStep,auditAnchoredBackupBaseline} from '../../atasst-managed-backup-anchors-candidate.mjs';
const plan=planAnchoredBackupTree(managedBackupReadPlan());
const row=(path,fields=[])=>({path,value:['map',fields]});
const authority=row('phonePreparationAuthority/current',[['job',['string','job1']]]);
const day=row('phonePreparationDays/2026-12-12');
const step=row('phonePreparationPlans/job1/steps/0'),review=row('phonePreparationDayReviews/2026-12-12/versions/r1');
test('both intentional documentless parent paths have exact immutable authority routes',()=>{
 assert.deepEqual(plan.unresolvedParentPatterns,[]);assert.equal(plan.anchorSpecs.length,2);
 assert.equal(plan.requiredParentPatterns.length,7);assert.equal(plan.structuralRouteAvailable,true);
 assert.equal(plan.allWriterClosureVerified,false);assert.equal(plan.backupAllowed,false);
 const steps=plan.steps.find(x=>x.pattern==='phonePreparationPlans/*/steps/*');
 const reviews=plan.steps.find(x=>x.pattern==='phonePreparationDayReviews/*/versions/*');
 assert.deepEqual(expandAnchoredBackupStep(plan,steps,[authority]),[{kind:'list',target:'phonePreparationPlans/job1/steps'}]);
 assert.deepEqual(expandAnchoredBackupStep(plan,reviews,[day]),[{kind:'list',target:'phonePreparationDayReviews/2026-12-12/versions'}]);
 assert.deepEqual(expandAnchoredBackupStep(plan,steps,[]),[]);
 console.log('BACKUP_ANCHOR_ROUTES '+JSON.stringify({paths:plan.patterns.length,requiredParents:plan.requiredParentPatterns.length,anchorRoutes:plan.anchorSpecs.length,unresolved:plan.unresolvedParentPatterns}));
});
test('known anchors close supplied inventory without inventing parent records; mismatched and absent anchor block',()=>{
 const result=auditAnchoredBackupBaseline(plan,[authority,day,step,review]);
 assert.equal(result.inputClosurePass,true);assert.equal(result.managedCount,4);assert.equal(result.anchorRouteCount,2);
 assert.equal(result.liveCompletenessVerified,false);assert.equal(result.backupAllowed,false);
 const missing=auditAnchoredBackupBaseline(plan,[step,review]);assert.equal(missing.missingAnchorCount,2);assert.equal(missing.inputClosurePass,false);
 const wrong=auditAnchoredBackupBaseline(plan,[authority,row('phonePreparationPlans/other/steps/0')]);assert.equal(wrong.missingAnchorCount,1);
 const orphan=auditAnchoredBackupBaseline(plan,[authority,day,step,review,row('attendanceParticipants/p1/groupMemberships/m1')]);
 assert.equal(orphan.missingPhysicalParentCount,1);assert.equal(orphan.inputClosurePass,false);
 assert.throws(()=>auditAnchoredBackupBaseline(plan,[row('phonePreparationAuthority/current',[['job',['string','../bad']]])]),/JOB_INVALID/);
});
