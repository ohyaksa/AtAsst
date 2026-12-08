// Development entry point. Only the two loopback demo Emulators may be used.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {pathToFileURL} from 'node:url';
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore,FieldValue} from 'firebase-admin/firestore';
import * as archiveTypes from 'firebase-admin/firestore';
import {createCandidateHandler} from '../../server/candidate-handler.mjs';

export function serveCandidate(config,port=0){
 const handle=createCandidateHandler(config);
 const server=createServer(async(incoming,out)=>{
  try{
   const host=incoming.headers.host;
   if(!/^127\.0\.0\.1:\d+$/.test(host)||!incoming.url.startsWith('/')||incoming.url.startsWith('//')){
    out.writeHead(403);out.end();return;
   }
   if(incoming.method==='GET'){
    const path=new URL(incoming.url,'http://'+host).pathname;
    const file=path==='/'?'index.html':path.slice(1);
    const allowed=['attendance-phone-projection-review-candidate.mjs','attendance-source-projection-candidate.mjs','attendance-phone-inventory-candidate.mjs','attendance-phone-preparation-candidate.mjs','attendance-phone-plan-format.mjs','index.html','theme-102.css','mode1-ui-100.css','mode1-ui-100.js','real-source-103.css','real-source-103.js','source-intake-105.js','public-talk-db-candidate.mjs','atasst-final-excel-candidate.mjs','atasst-reference-backup-candidate.mjs','atasst-operational-archive-xlsx-candidate.mjs','atasst-official-input-candidate.mjs','atasst-spark-weekend-commit-candidate.mjs','atasst-public-talk-ui-candidate.mjs','atasst-unified-reference-workflow-candidate.mjs','atasst-haptic.js','atasst-settings.js','attendance-mode-store.mjs','attendance-release-menu.mjs','attendance-lifecycle-menu-candidate.mjs','attendance-pinned-source-candidate.mjs','attendance-projected-day-provision-candidate.mjs','atasst-reference-direct-reader-candidate.mjs','atasst-independent-appointment-reader-candidate.mjs','atasst-independent-excel-candidate.mjs','atasst-future-appointment-packet-candidate.mjs','atasst-appointment-edit-request-candidate.mjs','atasst-typed-appointment-candidate.mjs','atasst-typed-appointment-replay-candidate.mjs','source-partition-candidate.mjs','public-talk-physical-migration-candidate.mjs','attendance-lifecycle-workflow-candidate.mjs','attendance-spark-provision-candidate.mjs','attendance-locked-review-candidate.mjs','attendance-lock-proof-candidate.mjs','attendance-spark-close-candidate.mjs','attendance-lock-recovery-candidate.mjs','attendance-spark-historical-copy-candidate.mjs','attendance-spark-reopen-plan-candidate.mjs','attendance-historical-manifest-candidate.mjs','attendance-manifest-version-candidate.mjs','attendance-runtime.mjs','attendance-ui-bridge.mjs','attendance-comparison.mjs','closed-stats-ui.mjs','attendance-spark-statistics-candidate.mjs','server/closed-statistics.mjs','server/mode-summary.mjs','server/canonical-close.mjs'];
    if(!allowed.includes(file)){out.writeHead(404);out.end();return;}
    let content=await readFile(new URL('../../'+file,import.meta.url),'utf8');
    if(file==='index.html'){
     if(!content.includes('const localRelease=false;'))throw Error('MISSING_LOCAL_GATE');
     content=content.replace('const localRelease=false;','const localRelease=true;');
     if(config.archiveLab===true)content=content.replace('const archiveLab=false;', 'const archiveLab=true;');
     if(config.phonePreparationLab===true)content=content.replace('const phonePreparationLab=false;','const phonePreparationLab=true;');
     if(config.lifecycleLab===true){if(config.referenceExcelLab===true||config.projectId!=='demo-atasst-draft-010')throw Error('LIFECYCLE_LAB_ONLY');content=content.replace('const lifecycleLab=localRelease&&false;', 'const lifecycleLab=localRelease&&true;');}
     if(config.referenceExcelLab===true)content=content.replace('<html lang="ko">','<html lang="ko" data-reference-excel-lab>').replace('const referenceExcelLab=false;', 'const referenceExcelLab=true;');
    }
    out.writeHead(200,{'cache-control':'no-store','content-type':(file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript')+'; charset=utf-8'});out.end(content);return;
   }
   const init={method:incoming.method,headers:incoming.headers};
   if(incoming.method==='POST'){init.body=Readable.toWeb(incoming);init.duplex='half';}
   const response=await handle(new Request('http://'+host+incoming.url,init));
   out.writeHead(response.status,Object.fromEntries(response.headers));
   out.end(Buffer.from(await response.arrayBuffer()));
  }catch{out.writeHead(400,{'cache-control':'no-store'});out.end();}
 });
 return new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',()=>resolve(server)));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const projectId='demo-atasst-draft-010';
 if(process.env.ATASST_DRAFT_CONFIRM!==projectId||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('DEMO_EMULATORS_REQUIRED');
 const app=initializeApp({projectId});
 const server=await serveCandidate({db:getFirestore(app),auth:getAuth(app),types:{FieldValue},archiveTypes,archiveLab:process.env.ATASST_PHONE_PREP!=='1'&&process.env.ATASST_REFERENCE_EXCEL_LAB!=='1'&&process.env.ATASST_LIFECYCLE_LAB!=='1',projectId,expectedProjectId:projectId,mode:'DEMO_ONLY',phonePreparationLab:process.env.ATASST_PHONE_PREP==='1',modeSummaryV2:true,managementCandidate:true,referenceExcelLab:process.env.ATASST_REFERENCE_EXCEL_LAB==='1',lifecycleLab:process.env.ATASST_LIFECYCLE_LAB==='1'},8788);
 console.log('AtAsst demo server on 127.0.0.1:'+server.address().port);
}
