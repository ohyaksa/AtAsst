import test from 'node:test';import assert from 'node:assert/strict';
import {managedBackupClosureRules,auditBackupParentPreservation} from './managed-backup-closure-rules.mjs';
import {managedBackupReadRules} from './managed-backup-read-rules.mjs';
test('physical parent deletion grant audit and three projection guards without extra grants',()=>{
 const a=managedBackupReadRules(),b=managedBackupClosureRules(),report=auditBackupParentPreservation(b);
 assert.equal(report.parents.length,4);assert.equal(report.clientParentDeletionBlocked,true);
 assert.equal(report.allWriterClosureVerified,false);assert.equal(report.backupAllowed,false);
 assert.equal((b.match(/\ballow\s+/g)||[]).length,(a.match(/\ballow\s+/g)||[]).length);
 const guards=[['database',"ppRow('projection',m,p)"],['database','raTargetWrite(raProj(p,m))'],['db','projectionUpdate(p,m,resource.data,request.resource.data)']];
 for(const [scope,expr] of guards)assert.ok(b.includes('existsAfter(/databases/$('+scope+')/documents/attendanceParticipants/$(p)) && '+expr));
 console.log('BACKUP_PARENT_PRESERVATION '+JSON.stringify(report));
});
test('audit blocks a synthetic parent deletion bypass',()=>{
 const b=managedBackupClosureRules(),anchor='  function mfAuthority(){';
 assert.equal(b.split(anchor).length,2);
 const changed=b.replace(anchor,'  match /attendanceParticipants/{p}{allow delete: if true;}\n'+anchor);
 assert.equal(auditBackupParentPreservation(changed).clientParentDeletionBlocked,false);
});
