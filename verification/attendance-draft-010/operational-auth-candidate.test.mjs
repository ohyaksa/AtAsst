import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalTokenVerifier} from '../../server/operational-token-verifier.mjs';
import {createOperationalAttendanceCandidate} from '../../server/operational-attendance-candidate.mjs';
const projectId='atasst-auth-test-2026';
const clientOrigin='https://example.invalid',endpointOrigin='https://api.example.invalid';
const clock=()=>new Date('2026-12-07T01:00:00Z');
const now=Math.floor(clock().getTime()/1000),token='header.payload.signature';
const envKeys=['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','ATASST_DRAFT_CONFIRM'];
function withoutEmulator(t){
 const old=envKeys.map(k=>[k,process.env[k]]);
 for(const k of envKeys)delete process.env[k];
 t.after(()=>{for(const [k,v] of old){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
}
function fixture(patch={},err=null){
 const calls=[];
 const proof={uid:'user_1',sub:'user_1',aud:projectId,iss:'https://securetoken.google.com/'+projectId,
   iat:now-10,auth_time:now-20,exp:now+3500,firebase:{sign_in_provider:'google.com'},email:'private@example.invalid',role:'FORGED_ROLE',...patch};
 const auth={app:{options:{projectId}},verifyIdToken:async(...args)=>{calls.push(args);if(err)throw err;return proof;}};
 return {auth,calls,proof};
}
function verify(auth,extra={}){return createOperationalTokenVerifier({auth,projectId,clock,enabled:true,...extra});}
test('operational token adapter defaults to disabled and performs no SDK calls',async t=>{
 withoutEmulator(t);const {auth,calls}=fixture();
 await assert.rejects(createOperationalTokenVerifier({auth,projectId})(token),/OPERATIONAL_AUTH_DISABLED/);
 assert.equal(calls.length,0);
});
test('only expected Firebase project is accepted before token calls',t=>{
 withoutEmulator(t);const {auth,calls}=fixture();
 assert.throws(()=>verify(auth,{projectId:'demo-atasst-draft-010'}),/AUTH_PROJECT_MISMATCH/);
 assert.throws(()=>verify({...auth,app:{options:{projectId:'other'}}}),/AUTH_PROJECT_MISMATCH/);
 assert.equal(calls.length,0);
});
test('emulator environment is rejected at initialization and on every request',async t=>{
 withoutEmulator(t);const {auth,calls}=fixture();
 for(const k of envKeys){process.env[k]='unexpected';assert.throws(()=>verify(auth),/EMULATOR_ENVIRONMENT_REJECTED/);delete process.env[k];}
 const v=verify(auth);process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
 await assert.rejects(v(token),/EMULATOR_ENVIRONMENT_REJECTED/);assert.equal(calls.length,0);
});
test('SDK verifies signature and revocation; only necessary claims survive',async t=>{
 withoutEmulator(t);const {auth,calls}=fixture();
 const p=await verify(auth)(token);
 assert.deepEqual(calls,[[token,true]]);
 assert.deepEqual(p,{uid:'user_1',auth_time:now-20,iat:now-10,firebase:{sign_in_provider:'google.com'}});
 assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.firebase));
 const pw=fixture({firebase:{sign_in_provider:'password'}});
 assert.equal((await verify(pw.auth)(token)).firebase.sign_in_provider,'password');
});
test('malformed or oversized tokens are blocked before SDK verification',async t=>{
 withoutEmulator(t);const {auth,calls}=fixture();const v=verify(auth);
 for(const x of ['',null,'unsigned','a.b.','a.b.c.d','x'.repeat(8193)+'.b.c'])await assert.rejects(v(x),/AUTH_REJECTED/);
 assert.equal(calls.length,0);
});
test('SDK rejection, revoked token and disabled user fail closed without private error',async t=>{
 withoutEmulator(t);
 for(const code of ['auth/id-token-revoked','auth/user-disabled','auth/id-token-expired','private error details']){
  const {auth,calls}=fixture({},Error(code));await assert.rejects(verify(auth)(token),{message:'AUTH_REJECTED'});assert.deepEqual(calls,[[token,true]]);
 }
});
test('audience, issuer, subject, time, provider and tenant constraints are independent',async t=>{
 withoutEmulator(t);
 for(const patch of [{aud:'other'},{iss:'https://evil.invalid'},{uid:'bad/id'},{sub:'other'},{iat:now+1},{exp:now},{auth_time:now+1},{auth_time:0},{firebase:{sign_in_provider:'anonymous'}},{firebase:{sign_in_provider:'google.com',tenant:'other'}},{tenant_id:'other'},{firebase:null}]){
  await assert.rejects(verify(fixture(patch).auth)(token),{message:'AUTH_REJECTED'});
 }
});
function request(path='/attendance/preview',body={meetingId:'m',revisionId:'r',expectedVersion:0}){
 return new Request(endpointOrigin+path,{method:'POST',headers:{origin:clientOrigin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
}
function composition(patch={}){
 const {auth,calls}=fixture(patch);const dbCalls=[];
 const db={projectId,databaseId:'(default)',doc:path=>path,runTransaction:async cb=>{
  dbCalls.push('transaction');
  return cb({get:async path=>{dbCalls.push(path);return {exists:false};},getAll:async(...paths)=>{dbCalls.push(...paths);return paths.map(()=>({exists:false}));},
   create:()=>{throw Error('WRITE_NOT_EXPECTED');},update:()=>{throw Error('WRITE_NOT_EXPECTED');},delete:()=>{throw Error('WRITE_NOT_EXPECTED');}});
 }};
 const config={enabled:true,projectId,db,auth,clientOrigin,endpointOrigin,allowedPaths:['/attendance/preview'],mappingVerified:true,policyApproved:true,clock};
 return {config,calls,dbCalls};
}
test('operational attendance composition is disabled and needs mapping, policy and database approval',async t=>{
 withoutEmulator(t);const {config,calls,dbCalls}=composition();
 assert.equal((await createOperationalAttendanceCandidate()(request())).status,503);
 for(const patch of [{mappingVerified:false},{policyApproved:false},{db:{...config.db,projectId:'other'}},{db:{...config.db,databaseId:'another'}},{allowedPaths:['/admin/status']},{allowedPaths:[]}])
  assert.throws(()=>createOperationalAttendanceCandidate({...config,...patch}));
 assert.equal(calls.length,0);assert.equal(dbCalls.length,0);
});
test('attendance route uses verified token and rejects unlinked Google user without writes',async t=>{
 withoutEmulator(t);const {config,calls,dbCalls}=composition();
 const handler=createOperationalAttendanceCandidate(config);
 const r=await handler(request());assert.equal(r.status,403);assert.equal((await r.json()).error,'MASTER_REQUIRED');
 assert.deepEqual(calls,[[token,true],[token,true]]);
 assert.deepEqual(dbCalls,['transaction','userAccounts/user_1','attendanceMeetings/m','attendanceMeetings/m/attendanceRevisions/r','sourceImportState/current']);
});
test('password user cannot enter master attendance path or admin route',async t=>{
 withoutEmulator(t);const {config,calls,dbCalls}=composition({firebase:{sign_in_provider:'password'}});
 const handler=createOperationalAttendanceCandidate(config);
 assert.equal((await handler(request())).status,403);
 assert.equal((await handler(request('/admin/status'))).status,404);
 assert.deepEqual(calls,[[token,true],[token,true]]);
 assert.equal(dbCalls.length,0);
});
