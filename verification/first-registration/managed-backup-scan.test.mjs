import test from 'node:test';import assert from 'node:assert/strict';
import {adminMode3Rules} from './admin-mode3-rules.mjs';
import {planManagedBackupScan,scanManagedBackupLab} from '../../atasst-managed-backup-scan-candidate.mjs';
const rules=adminMode3Rules(),plan=planManagedBackupScan(rules),projectId='demo-atasst-managed-scan';
const row=(path,n=1)=>({path,value:['map',[['n',['number',String(n)]]]]});
const docs=[row('people/p1'),row('demoAdminGroupPolicies/g1'),row('demoAdminPersonalPolicies/u1'),
 row('attendanceParticipants/missing/groupMemberships/m1'),row('attendanceParticipants/missing/groupMemberships/m2'),
 row('attendanceMeetings/m/attendanceRevisions/r/modeObservations/mode3/items/p1'),
 row('excelReferenceLab/current/sourceSegments/x')];
const match=(q,path)=>q.kind==='collection'?path.split('/').slice(0,-1).join('/')===q.target:path.split('/').at(-2)===q.target;
const reader=(data=docs)=>async({query,pageToken,limit})=>{const list=data.filter(x=>match(query,x.path)),offset=Number(pageToken??0),end=offset+limit;return {authoritative:true,rows:list.slice(offset,end),nextPageToken:end<list.length?String(end):null};};
const scan=(args={})=>scanManagedBackupLab({rules,projectId,getPage:reader(),pageSize:1,...args});
test('managed scan plan includes final rules, dependency roots, static and orphan-safe group queries',()=>{
 assert.equal(plan.roots.length,43);assert.equal(plan.audit.entries.length,67);
 for(const key of ['collection:demoAdminGroupPolicies','collection:demoAdminPersonalPolicies','collection:excelReferenceLab/current/sourceSegments','collectionGroup:groupMemberships','collectionGroup:items','collectionGroup:modeObservations'])assert.ok(plan.queries.some(q=>q.key===key),key);
 assert.equal(new Set(plan.queries.map(q=>q.key)).size,plan.queries.length);assert.equal(plan.operationalReadAllowed,false);
 console.log('MANAGED_SCAN_PLAN '+JSON.stringify({roots:plan.roots.length,queries:plan.queries.length,dependencyRoots:plan.dependencyOnlyRoots}));
});
test('synthetic managed scan: exact pages, orphan rows, empty queries and account policies',async()=>{
 const x=await scan();assert.deepEqual(x.documents.map(d=>d.path),docs.map(d=>d.path).sort());
 assert.equal(x.coverage.length,plan.queries.length);assert.ok(x.coverage.some(c=>c.count===0));assert.ok(x.pages>plan.queries.length);
 assert.equal(x.managedQueriesComplete,true);assert.equal(x.liveCompletenessVerified,false);assert.equal(x.backupAllowed,false);assert.equal(x.restoreAllowed,false);
});
test('deny live project, unknown paths, unreadable pages, repeated cursors, duplicate rows, lost session and overflow',async()=>{
 await assert.rejects(scan({projectId:'atasst-auth-test-2026'}),/DEMO_ONLY/);
 await assert.rejects(scan({getPage:reader([...docs,row('unexpected/a/items/b')])}),/UNKNOWN_PATH/);
 await assert.rejects(scan({getPage:async()=>({authoritative:false,rows:[],nextPageToken:null})}),/SCAN_PAGE/);
 await assert.rejects(scan({getPage:async()=>({authoritative:true,rows:[],nextPageToken:'same'})}),/REPEATED_CURSOR/);
 await assert.rejects(scan({getPage:async({query})=>query.key==='collection:people'?{authoritative:true,rows:[docs[0]],nextPageToken:'same'}:{authoritative:true,rows:[],nextPageToken:null}}),/DUPLICATE_PAGE_ROW/);
 let current=true;await assert.rejects(scan({stillCurrent:()=>current,getPage:async()=>{current=false;return {authoritative:true,rows:[],nextPageToken:null};}}),/SESSION_CHANGED/);
 await assert.rejects(scan({maxDocs:1}),/CAPACITY/);
});
