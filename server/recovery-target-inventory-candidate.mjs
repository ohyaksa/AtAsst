// Privileged full target inventory AUDIT in the isolated emulator only.
// Never bundle this server module into the browser or use the emulator
// owner token against any other host. No writes, activation or Auth export.
// Admin SDK enumerates roots and missing-parent references; raw REST reads
// preserve int64 and timestamp types without JavaScript SDK coercion.
import {prepareRecoveryTicketPacketLab} from '../atasst-managed-recovery-ticket-candidate.mjs';
import {canonicalFields} from '../atasst-managed-recovery-rest-candidate.mjs';
const project='demo-atasst-recovery-authority',root='projects/'+project+'/databases/(default)/documents/';
const base='http://127.0.0.1:8080/v1/'+root;
const check=(v,c)=>{if(!v)throw Error(c)},enc=new TextEncoder();
const pathOK=p=>typeof p==='string'&&p.length<=6144&&p.split('/').length%2===0&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!/[\x00-\x1f\x7f]/.test(s));
export async function auditRecoveryTargetInventoryLab({db,ticketOptions,phase,confirmed=false,quiescent=false,stillCurrent=()=>true}={}){
 check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.ATASST_DRAFT_CONFIRM===project&&db?.projectId===project&&ticketOptions?.planOptions?.targetProject===project&&confirmed===true&&quiescent===true,'RECOVERY_INVENTORY_DEMO_ONLY');
 check(['EMPTY','RESTORED','REVOKED'].includes(phase),'RECOVERY_INVENTORY_PHASE');
 const guard=()=>check(stillCurrent(),'RECOVERY_INVENTORY_SESSION');guard();
 const packet=await prepareRecoveryTicketPacketLab({...ticketOptions,confirmed:true,stillCurrent});
 const expected=new Map();
 function add(d){check(d.name.startsWith(root)&&pathOK(d.name.slice(root.length))&&!expected.has(d.name),'RECOVERY_INVENTORY_EXPECTED');expected.set(d.name,canonicalFields(d.fields));}
 if(phase!=='EMPTY'){
  add(phase==='REVOKED'?{...packet.authority,fields:{...packet.authority.fields,enabled:{booleanValue:false}}}:packet.authority);
  add({...packet.checkpoint,fields:{...packet.checkpoint.fields,next:{integerValue:String(packet.total)},phase:{stringValue:'DATA_VERIFIED_AUTHORITY_PENDING'}}});
  for(const t of packet.tickets){add(t);add({name:t.fields.target.referenceValue,fields:t.fields.payload.mapValue.fields});}
 }
 const visited=new Set(),found=new Set();let changed=0,extra=0,missingParents=0,bytes=0;
 async function walk(collections,depth){
  check(depth<=50,'RECOVERY_INVENTORY_DEPTH');
  for(const col of collections){
   guard();const refs=await col.listDocuments();guard();
   for(const ref of refs){
    guard();const path=ref.path;
    check(pathOK(path)&&!visited.has(path)&&visited.size<50000,'RECOVERY_INVENTORY_REFERENCE_LIMIT');visited.add(path);
    const url=base+path.split('/').map(encodeURIComponent).join('/');
    const response=await fetch(url,{headers:{Authorization:'Bearer owner'},cache:'no-store',redirect:'error'});guard();
    const raw=await response.text();guard();bytes+=enc.encode(raw).length;check(bytes<=160*1024*1024,'RECOVERY_INVENTORY_BYTE_LIMIT');
    const d=JSON.parse(raw);
    if(response.status===404&&d?.error?.status==='NOT_FOUND'){missingParents++;}
    else{
     check(response.status===200&&d.name===root+path&&typeof d.updateTime==='string','RECOVERY_INVENTORY_READ');
     check(found.size<25000,'RECOVERY_INVENTORY_DOCUMENT_LIMIT');found.add(d.name);
     if(!expected.has(d.name))extra++;
     else if(canonicalFields(d.fields??{})!==expected.get(d.name))changed++;
    }
    // Do not skip a subcollection when its parent document is missing.
    const children=await ref.listCollections();guard();await walk(children,depth+1);
   }
  }
 }
 const roots=await db.listCollections();guard();await walk(roots,0);guard();
 const missing=[...expected.keys()].filter(name=>!found.has(name)).length;
 const inventoryMatches=missing===0&&changed===0&&extra===0;
 return {schema:'atasst-recovery-target-inventory-lab-v1',phase,archiveSha:packet.archiveSha,planSha:packet.planSha,expectedDocuments:expected.size,observedDocuments:found.size,missing,changed,extra,missingParentReferences:missingParents,
  targetEmptyVerified:phase==='EMPTY'&&inventoryMatches,targetInventoryVerified:phase!=='EMPTY'&&inventoryMatches,recoveryAuthorityRevoked:phase==='REVOKED'&&inventoryMatches,quiescenceOperatorConfirmed:true,snapshotIsolationProven:false,accountRecoveryVerified:false,operationalRestoreAllowed:false,activationAllowed:false,writes:0};
}
