// Focused real browser file roundtrip; no Firebase, no repeat of REST emulator.
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {join} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const {chromium}=await import(pathToFileURL(join(process.env.RUNNER_TEMP,'atasst-backup-workbook/node_modules/playwright/index.mjs')).href);
const files=new Set(['real-source-103.js','source-intake-105.js','atasst-managed-backup-workbook-candidate.mjs','atasst-managed-backup-rest-candidate.mjs','atasst-managed-backup-anchors-candidate.mjs','atasst-managed-backup-tree-candidate.mjs','atasst-operational-archive-xlsx-candidate.mjs']);
const server=createServer(async(req,res)=>{const p=new URL(req.url,'http://localhost').pathname.slice(1);if(!p){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><meta charset="utf-8"><script src="/real-source-103.js"></script><script src="/source-intake-105.js"></script>');}if(!files.has(p)){res.writeHead(404);return res.end();}try{res.setHeader('Content-Type','application/javascript');res.end(await readFile(p));}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser;try{
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:390,height:780},isMobile:true,hasTouch:true,acceptDownloads:true});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 const page=await context.newPage();await page.goto(origin);await page.waitForFunction(()=>!!globalThis.AtSourceIntake105);
 const result=await page.evaluate(async()=>{
  const {createVerifiedBackupWorkbookLab}=await import('/atasst-managed-backup-workbook-candidate.mjs');
  const fail=x=>{if(!x)throw Error('ASSERT');},projectId='demo-atasst-draft-010',createdAt='2026-12-12T00:00:00.000Z',jobId='workbook1';
  let phase='IDLE',version=0,releaseCount=0;
  const status=async()=>({phase,version,owned:phase==='BACKUP',jobId});
  const fence={status,acquire:async()=>{phase='BACKUP';version++;return status();},release:async()=>{phase='IDLE';version++;releaseCount++;return status();}};
  const raw={name:'projects/'+projectId+'/databases/(default)/documents/people/p1',createTime:createdAt,updateTime:createdAt,fields:{display_name:{stringValue:'합성 & <성원>'},big:{integerValue:'9223372036854775807'},stamp:{timestampValue:'2026-12-12T00:00:00.123456000Z'},bytes:{bytesValue:'AAEC'},flag:{booleanValue:true}}};
  const options={fence,jobId,confirmed:true,createdAt,scanOptions:{projectId,readPlan:[{path:'people/*',list:true}],getToken:async()=>'synthetic-token',fetcher:async()=>new Response(JSON.stringify({documents:[raw]}),{status:200})}};
  // Deliberate readback failure must not release or return a download.
  let rejected=false;try{await createVerifiedBackupWorkbookLab({...options,intake:{compressedArchiveWorkbook:AtSourceIntake105.compressedArchiveWorkbook,readXlsx:async()=>({verified:false})}});}catch(e){rejected=String(e).includes('ROUNDTRIP');}
  fail(rejected&&phase==='BACKUP'&&releaseCount===0);
  const out=await createVerifiedBackupWorkbookLab({...options,resume:true});
  fail(out.verified&&out.documentCount===1&&out.operationalBackupAllowed===false&&phase==='IDLE'&&releaseCount===1);
  const again=await AtSourceIntake105.readXlsx(await out.blob.arrayBuffer(),null,{operationalArchive:true}),body=JSON.parse(again.archive.payload_json);
  fail(body.documents[0].value[1].find(x=>x[0]==='big')[1][1]==='9223372036854775807');fail(body.documents[0].value[1].find(x=>x[0]==='stamp')[1][2]===123456000);
  const a=document.createElement('a');a.download=out.filename;a.href=URL.createObjectURL(out.blob);a.textContent='download';document.body.append(a);
  return {bytes:out.blob.size,docs:out.documentCount,sha:out.sha256,filename:out.filename,releaseCount};
 });
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByText('download',{exact:true}).click()]);
 assert.equal(download.suggestedFilename(),result.filename);assert.ok(result.bytes>0&&result.docs===1&&result.releaseCount===1);assert.equal(await download.failure(),null);
 console.log('BACKUP_REAL_XLSX_ROUNDTRIP '+JSON.stringify(result));
 await context.close();
}finally{await browser?.close();await new Promise(r=>server.close(r));}
