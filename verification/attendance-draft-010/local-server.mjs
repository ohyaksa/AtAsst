// Development entry point. Only the two loopback demo Emulators may be used.
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {pathToFileURL} from 'node:url';
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {createCandidateHandler} from '../../server/candidate-handler.mjs';

export function serveCandidate(config,port=0){
 const handle=createCandidateHandler(config);
 const server=createServer(async(incoming,out)=>{
  try{
   const host=incoming.headers.host;
   if(!/^127\.0\.0\.1:\d+$/.test(host)||!incoming.url.startsWith('/')||incoming.url.startsWith('//')){
    out.writeHead(403);out.end();return;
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
 const server=await serveCandidate({db:getFirestore(app),auth:getAuth(app),projectId,expectedProjectId:projectId,mode:'DEMO_ONLY',modeSummaryV2:true,managementCandidate:true},8788);
 console.log('AtAsst demo server on 127.0.0.1:'+server.address().port);
}
