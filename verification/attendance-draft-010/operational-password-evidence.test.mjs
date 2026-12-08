import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalPasswordEvidence} from '../../server/operational-password-evidence.mjs';
const projectId='atasst-auth-test-2026',uid='synthetic_admin',clock=()=>new Date('2026-12-07T01:00:00Z'),now=clock().getTime(),cutoff=Math.floor(now/1000)-5;
const envKeys=['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','ATASST_DRAFT_CONFIRM'];
function clean(t){const old=envKeys.map(k=>[k,process.env[k]]);for(const k of envKeys)delete process.env[k];t.after(()=>{for(const [k,v] of old){if(v===undefined)delete process.env[k];else process.env[k]=v;}});}
function fixture({rest={},sdk={},fail=false}={}){
 const calls=[];
 const user={localId:uid,providerUserInfo:[{providerId:'password'}],disabled:false,passwordUpdatedAt:now-10000,validSince:String(cutoff),email:'private@example.invalid',...rest};
 const auth={app:{options:{projectId}},getUser:async x=>{calls.push(['get',x]);return {uid,disabled:false,providerData:[{providerId:'password'}],tokensValidAfterTime:new Date(cutoff*1000).toISOString(),...sdk};}};
 const credential={getAccessToken:async()=>{calls.push(['credential']);return {access_token:'synthetic-only'};}};
 const fetcher=async(url,init)=>{calls.push(['lookup',url,init]);return fail?Response.json({error:'private provider detail'},{status:403}):Response.json({users:[user]});};
 return {calls,config:{enabled:true,projectId,auth,credential,fetcher,clock}};
}
test('default disabled, and wrong project fails before any reads',async t=>{
 clean(t);const f=fixture();
 await assert.rejects(createOperationalPasswordEvidence({})(uid),/PASSWORD_EVIDENCE_DISABLED/);
 assert.throws(()=>createOperationalPasswordEvidence({...f.config,projectId:'other'}),/PASSWORD_EVIDENCE_CONFIG_REQUIRED/);
 assert.equal(f.calls.length,0);
});
test('emulator configuration and invalid identifiers fail closed',async t=>{
 clean(t);const f=fixture(),read=createOperationalPasswordEvidence(f.config);
 await assert.rejects(read('other/path'),/PASSWORD_EVIDENCE_REJECTED/);
 process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
 await assert.rejects(read(uid),/EMULATOR_ENVIRONMENT_REJECTED/);
 assert.equal(f.calls.length,0);
});
test('lookup is scoped to one UID, read-only API, returns only necessary evidence',async t=>{
 clean(t);const f=fixture(),read=createOperationalPasswordEvidence(f.config);
 assert.deepEqual(await read(uid),{uid,provider:'password',disabled:false,passwordUpdatedAtMs:now-10000,revokedBeforeSeconds:cutoff});
 const [,url,init]=f.calls[2];assert.equal(url,'https://identitytoolkit.googleapis.com/v1/projects/'+projectId+'/accounts:lookup');
 assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.deepEqual(JSON.parse(init.body),{localId:[uid]});
 assert.equal(f.calls.length,3);
});
test('disabled state agrees with SDK, including omitted REST false',async t=>{
 clean(t);
 const f=fixture({rest:{disabled:true},sdk:{disabled:true}});
 assert.equal((await createOperationalPasswordEvidence(f.config)(uid)).disabled,true);
 const g=fixture({rest:{disabled:undefined}});
 assert.equal((await createOperationalPasswordEvidence(g.config)(uid)).disabled,false);
});
test('different UID, provider, tenant, or disabled state is rejected',async t=>{
 clean(t);
 for(const rest of [{localId:'other'},{providerUserInfo:[{providerId:'google.com'}]},{tenantId:'other'},{disabled:true},{disabled:'false'}]){
  const f=fixture({rest});await assert.rejects(createOperationalPasswordEvidence(f.config)(uid),{message:'PASSWORD_EVIDENCE_REJECTED'});
 }
});
test('future, malformed or mismatched credential timestamps are rejected',async t=>{
 clean(t);
 for(const rest of [{passwordUpdatedAt:now+1},{passwordUpdatedAt:'123'},{passwordUpdatedAt:0},{validSince:'NaN'},{validSince:String(cutoff-1)},{validSince:String(Math.floor(now/1000)+1)}]){
  const f=fixture({rest});await assert.rejects(createOperationalPasswordEvidence(f.config)(uid),{message:'PASSWORD_EVIDENCE_REJECTED'});
 }
});
test('lookup and SDK errors are not returned to caller',async t=>{
 clean(t);const f=fixture({fail:true});
 await assert.rejects(createOperationalPasswordEvidence(f.config)(uid),{message:'PASSWORD_EVIDENCE_REJECTED'});
 const g=fixture();g.config.auth.getUser=async()=>{throw Error('private account detail');};
 await assert.rejects(createOperationalPasswordEvidence(g.config)(uid),{message:'PASSWORD_EVIDENCE_REJECTED'});
});
