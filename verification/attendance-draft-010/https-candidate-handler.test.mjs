import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpsCandidateHandler} from '../../server/https-candidate-handler.mjs';
const client='https://example.invalid',endpoint='https://api.example.invalid',path='/attendance/preview';
function fixture(action=async x=>({ok:x.meetingId==='m'&&x.token==='synthetic'})){
 const calls={verify:0,action:0};
 const runtime={finalization:{preview:async x=>{calls.action++;return action(x);},complete:async()=>{throw Error('NOT_ENABLED');}}};
 const config={runtime,verifyToken:async token=>{calls.verify++;if(token!=='synthetic')throw Error('SENSITIVE_TOKEN');return {uid:'demo_user'};},clientOrigin:client,endpointOrigin:endpoint,allowedPaths:[path],enabled:true};
 return {handle:createHttpsCandidateHandler(config),calls,config};
}
function req({url=endpoint+path,method='POST',headers={},body='{"meetingId":"m"}'}={}){
 return new Request(url,{method,headers:{origin:client,authorization:'Bearer synthetic','content-type':'application/json',...headers},...(['GET','HEAD','OPTIONS'].includes(method)?{}:{body})});
}
test('disabled by default and rejects missing or wildcard configuration',async()=>{
 assert.equal((await createHttpsCandidateHandler()(req())).status,503);
 const {config}=fixture();
 for(const patch of [{clientOrigin:'*'},{clientOrigin:'http://example.invalid'},{endpointOrigin:endpoint+'/'},{allowedPaths:[]},{allowedPaths:['/unknown']},{allowedPaths:[path,path]},{verifyToken:undefined}])
  assert.throws(()=>createHttpsCandidateHandler({...config,...patch}));
});
test('successful explicit route with verified bearer and no cache',async()=>{
 const {handle,calls}=fixture(),r=await handle(req());
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true});
 assert.equal(r.headers.get('access-control-allow-origin'),client);
 assert.equal(r.headers.get('cache-control'),'no-store');
 assert.deepEqual(calls,{verify:1,action:1});
});
test('untrusted origin, endpoint, query and non-enabled route never dispatch',async()=>{
 const {handle,calls}=fixture();
 for(const [options,status] of [[{headers:{origin:'https://evil.invalid'}},403],[{url:'http://api.example.invalid'+path},403],[{url:endpoint+path+'?x=1'},403],[{url:endpoint+'/attendance/complete'},404],[{method:'GET'},405]])
  assert.equal((await handle(req(options))).status,status);
 assert.deepEqual(calls,{verify:0,action:0});
});
test('preflight is restricted to exact origin, POST and allowed headers',async()=>{
 const {handle,calls}=fixture();
 const headers={'access-control-request-method':'POST','access-control-request-headers':'Authorization, Content-Type'};
 const r=await handle(req({method:'OPTIONS',headers}));
 assert.equal(r.status,204);assert.equal(await r.text(),'');
 assert.equal(r.headers.get('access-control-allow-origin'),client);
 assert.equal(r.headers.get('access-control-allow-credentials'),null);
 for(const h of [{origin:'https://evil.invalid'},{'access-control-request-method':'GET'},{'access-control-request-headers':'X-Override'}])
  assert.equal((await handle(req({method:'OPTIONS',headers:{...headers,...h}}))).status,403);
 assert.deepEqual(calls,{verify:0,action:0});
});
test('invalid token, content type or encoding are rejected without dispatch',async()=>{
 const {handle,calls}=fixture();
 for(const [headers,status] of [[{authorization:''},401],[{authorization:'Bearer invalid'},401],[{authorization:'Bearer '+'x'.repeat(8193)},401],[{'content-type':'text/plain'},415],[{'content-encoding':'gzip'},415]])
  assert.equal((await handle(req({headers}))).status,status);
 assert.deepEqual(calls,{verify:1,action:0});
});
test('invalid JSON, body token and prototype keys never dispatch',async()=>{
 const {handle,calls}=fixture();
 for(const body of ['{','[]','null','{"token":"forged"}','{"__proto__":{}}','{"constructor":{}}'])
  assert.equal((await handle(req({body}))).status,400);
 assert.equal(calls.action,0);
});
test('declared and actual body size independently limited',async()=>{
 const {handle,calls}=fixture();
 assert.equal((await handle(req({headers:{'content-length':'64001'}}))).status,413);
 assert.equal((await handle(req({body:'x'.repeat(64001)}))).status,413);
 assert.equal(calls.action,0);
});
test('unknown errors are redacted, recognized domain denials preserved',async()=>{
 for(const [code,status,publicCode] of [['PRIVATE_UID_OR_SECRET',409,'REQUEST_REJECTED'],['MASTER_REQUIRED',403,'MASTER_REQUIRED'],['SOURCE_POINTER_CHANGED',409,'SOURCE_POINTER_CHANGED']]){
  const {handle}=fixture(async()=>{throw Error(code);});
  const r=await handle(req());assert.equal(r.status,status);assert.deepEqual(await r.json(),{error:publicCode});
 }
});
