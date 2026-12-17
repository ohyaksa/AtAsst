import test from 'node:test';import assert from 'node:assert/strict';
import {estimateRecoveryOperations,planRecoveryDailyBudget,planRecoveryReadbackDailyBudget} from './recovery-budget-candidate.mjs';
test('conservative separate readback and replay estimates with 64 path architecture',()=>{
 const e=estimateRecoveryOperations({documents:1000});
 assert.deepEqual([e.invocations,e.restoreGets,e.readbackGets,e.reads,e.writes],[100,1300,1050,45850,3002]);
 assert.equal(e.estimatedOnly,true);
 const x=planRecoveryDailyBudget({remaining:10000,existingUsage:{reads:0,writes:0,deletes:0}});
 assert.equal(x.status,'SPLIT_REQUIRED');assert.ok(x.maxDocuments>0&&x.maxDocuments<10000);
 assert.ok(x.replay.reads<=40000&&x.replay.writes<=16000);
 const next=estimateRecoveryOperations({documents:x.maxDocuments+1,readback:false});
 assert.ok(next.reads>40000||next.writes>16000);
 assert.equal(x.operationalRestoreAllowed,false);
 console.log('RECOVERY_BUDGET_MODEL '+JSON.stringify({documents1000:e,emptyDayReplay:x.maxDocuments}));
});
test('unknown usage and exhausted quota stop; provisioned tickets not counted twice',()=>{
 assert.equal(planRecoveryDailyBudget({remaining:10}).status,'USAGE_UNKNOWN');
 assert.equal(planRecoveryDailyBudget({remaining:10,existingUsage:{reads:40000,writes:0,deletes:0}}).status,'STOP');
 assert.equal(planRecoveryDailyBudget({remaining:10,existingUsage:{reads:0,writes:0,deletes:0}}).status,'ESTIMATE_FITS');
 assert.equal(estimateRecoveryOperations({documents:10,provisioned:true}).writes,20);
 assert.throws(()=>planRecoveryDailyBudget({remaining:1,existingUsage:{reads:-1,writes:0,deletes:0}}),/USAGE/);
});

test('bounded readback separately budgets each window and never certifies global verification',()=>{
 const e=planRecoveryReadbackDailyBudget({remaining:10000,existingUsage:{reads:0}});
 assert.equal(e.status,'SPLIT_REQUIRED');assert.equal(e.maxDocuments,3461);assert.equal(e.reads,39996);assert.equal(e.globalVerificationAllowed,false);
 assert.equal(planRecoveryReadbackDailyBudget({remaining:10000}).status,'USAGE_UNKNOWN');
 assert.equal(planRecoveryReadbackDailyBudget({remaining:10,existingUsage:{reads:40000}}).status,'STOP');
 assert.equal(estimateRecoveryOperations({documents:10000}).reads,458500);
 console.log('RECOVERY_READBACK_BUDGET '+JSON.stringify(e));
});
