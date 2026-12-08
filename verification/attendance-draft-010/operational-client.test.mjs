import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalAttendanceClient} from '../../attendance-operational-client.mjs';
const endpointOrigin='https://api.example.invalid',write='/attendance/freeze',read='/attendance/preview';
function fixture(fetcher,extra={}){
 let active=true,tokenCalls=0;const calls=[];
 const config={enabled:true,endpointOrigin,allowedPaths:[write,read],getSession:()=>({uid:'u',same:()=>active,getToken:async()=>{tokenCalls++;return 'synthetic';}}),fetcher:async(...args)=>{calls.push(args);return fetcher(...args);},...extra};
 return {client:createOperationalAttendanceClient(config),calls,config,end:()=>{active=false;},tokens:()=>tokenCalls};
}
const ok=()=>Response.json({state:'FINALIZING'});
test('disabled default and exact HTTPS origin plus explicit attendance routes',async()=>{
 await assert.rejects(createOperationalAttendanceClient().call(write,{}),/OPERATIONAL_CLIENT_DISABLED/);
 const {config}=fixture(ok);
 for(const patch of [{endpointOrigin:'http://api.example.invalid'},{endpointOrigin:endpointOrigin+'/x'},{allowedPaths:[]},{allowedPaths:[write,write]},{allowedPaths:['/admin/status']}])
  assert.throws(()=>createOperationalAttendanceClient({...config,...patch}));
});
test('sends once, bearer only in header, no redirects, credentials or cache',async()=>{
 const f=fixture(ok),body={attemptId:'a',expectedVersion:1};
 assert.deepEqual(await f.client.call(write,body),{state:'FINALIZING'});
 assert.equal(f.calls.length,1);assert.equal(f.tokens(),1);
 const [url,init]=f.calls[0];assert.equal(url,endpointOrigin+write);assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.credentials,'omit');assert.equal(init.headers.authorization,'Bearer synthetic');assert.deepEqual(JSON.parse(init.body),body);
});
test('unknown routes, injected token or over-limit request cannot dispatch',async()=>{
 const f=fixture(ok);
 await assert.rejects(f.client.call('/admin/status',{}),/OPERATIONAL_ROUTE_DISABLED/);
 for(const body of [null,[],{token:'forged'},{x:'a'.repeat(64001)},JSON.parse('{"__proto__":{}}')])await assert.rejects(f.client.call(write,body),/INVALID_REQUEST/);
 assert.equal(f.calls.length,0);
});
test('concurrent duplicate calls do not dispatch while first is pending',async()=>{
 let release;const f=fixture(()=>new Promise(r=>{release=r;}));
 const first=f.client.call(write,{attemptId:'a'});await Promise.resolve();
 await assert.rejects(f.client.call(write,{attemptId:'a'}),/REQUEST_IN_PROGRESS/);
 release(ok());await first;assert.equal(f.calls.length,1);
});
test('known authorization failures are reported without retry or private error data',async()=>{
 const f=fixture(()=>Response.json({error:'AUTH_REJECTED'},{status:401}));
 await assert.rejects(f.client.call(write,{}),{code:'AUTH_REJECTED'});assert.equal(f.calls.length,1);
 const g=fixture(()=>Response.json({error:'private info'},{status:409}));
 await assert.rejects(g.client.call(write,{}),{code:'COMMIT_UNKNOWN'});assert.equal(g.calls.length,1);
});
test('network loss, invalid response or 5xx yields unknown mutation outcome, no resend',async()=>{
 for(const fetcher of [()=>{throw Error('private network detail');},()=>new Response('html'),()=>Response.json({error:'failure'},{status:503}),()=>Response.json([])]){
  const f=fixture(fetcher);await assert.rejects(f.client.call(write,{}),{code:'COMMIT_UNKNOWN'});assert.equal(f.calls.length,1);
 }
 const r=fixture(()=>{throw Error('private network detail');});await assert.rejects(r.client.call(read,{}),{code:'SERVER_READ_REJECTED'});assert.equal(r.calls.length,1);
});
test('timeout aborts the request but never claims rollback or retries',async()=>{
 const f=fixture(()=>new Promise(()=>{}),{timeoutMs:5});
 await assert.rejects(f.client.call(write,{}),{code:'COMMIT_UNKNOWN'});
 assert.equal(f.calls.length,1);assert.equal(f.calls[0][1].signal.aborted,true);
});
test('session invalid before or during token acquisition prevents dispatch',async()=>{
 const f=fixture(ok);f.end();await assert.rejects(f.client.call(write,{}),/STALE_SESSION/);assert.equal(f.calls.length,0);
 let live=true;const g=fixture(ok,{getSession:()=>({uid:'u',same:()=>live,getToken:async()=>{live=false;return 'synthetic';}})});
 await assert.rejects(g.client.call(write,{}),/STALE_SESSION/);assert.equal(g.calls.length,0);
});
test('session change after dispatch discards response and marks mutation unknown',async()=>{
 let f;f=fixture(()=>{f.end();return ok();});
 await assert.rejects(f.client.call(write,{}),{code:'COMMIT_UNKNOWN'});assert.equal(f.calls.length,1);
 let g;g=fixture(()=>{g.end();return ok();});await assert.rejects(g.client.call(read,{}),{code:'STALE_SESSION'});
});
