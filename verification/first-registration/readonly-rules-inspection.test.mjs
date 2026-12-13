import test from 'node:test';import assert from 'node:assert/strict';
import {PROJECT,SCOPE,validateReadOnlyGrant,inspectPublishedRules,compareSingleRules,sha256} from '../../operator-rules-diagnostic/readonly-rules.mjs';
const release={name:'projects/'+PROJECT+'/releases/cloud.firestore',rulesetName:'projects/'+PROJECT+'/rulesets/test-1',updateTime:'2026-12-13T00:00:00Z'};
const source="rules_version = '2';\nservice cloud.firestore {match /databases/{database}/documents {match /{document=**} {allow read,write: if false;}}}";
const rule={name:release.rulesetName,source:{files:[{name:'firestore.rules',content:source}]}};
const grant=()=>validateReadOnlyGrant({access_token:'synthetic-token',scope:SCOPE,expires_in:3600,token_type:'Bearer'});
const fixture=(rows,calls=[])=>async(url,init)=>{calls.push({url,method:init.method});assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,'Bearer synthetic-token');const item=rows.shift();assert.ok(item);return new Response(JSON.stringify(item),{status:200});};
test('read-only exact scope, three fixed GETs, immutable release and local compare',async()=>{
 const calls=[],g=grant(),x=await inspectPublishedRules({grant:g,fetcher:fixture([release,rule,release],calls)});
 assert.equal(calls.length,3);assert.ok(calls.every(v=>v.url.startsWith('https://firebaserules.googleapis.com/v1/projects/'+PROJECT+'/')));assert.equal(x.files[0].sha256,await sha256(source));assert.equal(x.writes,0);assert.equal(x.semanticSafetyVerified,false);
 assert.equal((await compareSingleRules(x,source)).sameBytes,true);assert.equal((await compareSingleRules(x,source+'\n')).sameBytes,false);assert.equal((await compareSingleRules(x,'changed')).firstDifferentLine,1);assert.ok(!JSON.stringify(x).includes('synthetic-token'));
});
test('deny broader scopes, other project, release drift, denied permission and stale session',async()=>{
 assert.throws(()=>validateReadOnlyGrant({access_token:'fake',scope:SCOPE+' https://www.googleapis.com/auth/cloud-platform',expires_in:3600,token_type:'Bearer'}),/SCOPE/);
 await assert.rejects(inspectPublishedRules({grant:grant(),fetcher:fixture([{...release,rulesetName:'projects/other/rulesets/x'}])}),/BINDING/);
 await assert.rejects(inspectPublishedRules({grant:grant(),fetcher:fixture([release,rule,{...release,updateTime:'2026-12-13T00:01:00Z'}])}),/CHANGED/);
 await assert.rejects(inspectPublishedRules({grant:grant(),fetcher:async()=>new Response('{}',{status:403})}),/HTTP_403/);
 await assert.rejects(inspectPublishedRules({grant:grant(),stillCurrent:()=>false,fetcher:()=>{throw Error('should not call')}}),/SESSION/);
 await assert.rejects(inspectPublishedRules({grant:grant(),fetcher:fixture([release,{...rule,source:{files:[rule.source.files[0],rule.source.files[0]]}}])}),/FILE_INVALID/);
});
