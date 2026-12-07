// Emulator-only read verification. The staged long-term store is never promoted
// to sourceImportState by this helper. Existing official pins remain independent.
import {createHash} from 'node:crypto';
const project='demo-atasst-draft-010';
const check=(x,c)=>{if(!x)throw Error(c)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
export async function assertCurrentReferenceLinkLab({db,tx,pointer,raw}){
 check(db?.projectId===project&&process.env.ATASST_DRAFT_CONFIRM===project&&process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080','REFERENCE_LINK_LAB_ONLY');
 check(sha(pointer?.sha256)&&raw?.sha256===pointer.sha256&&raw.schema==='atasst-private-source-v1'&&typeof raw.payload_json==='string'&&hash(raw.payload_json)===raw.sha256,'REFERENCE_ATTENDANCE_LEGACY_INVALID');
 const ref=db.doc('excelReferenceLab/current'),head=(await tx.get(ref)).data();
 if(!head)return {state:'LEGACY_ONLY',activationAllowed:false};
 check(sha(head.sourceSha)&&sha(head.original)&&Number.isSafeInteger(head.sourceRevision)&&head.sourceRevision>=1,'REFERENCE_ATTENDANCE_HEAD_INVALID');
 check(head.sourceSha===pointer.sha256,'REFERENCE_ATTENDANCE_SOURCE_DIVERGED');
 async function read(bucket,key){
  check(sha(key),'REFERENCE_ATTENDANCE_OBJECT_KEY');
  const body=(await tx.get(ref.collection(bucket).doc(key))).data()?.body;
  check(typeof body==='string'&&hash(body)===key,'REFERENCE_ATTENDANCE_OBJECT_INVALID');return JSON.parse(body);
 }
 const original=await read('originals',head.original);
 check(original?.schema===raw.schema&&original.sha256===raw.sha256&&Array.isArray(original.parts)&&original.parts.length>=1&&original.parts.length<=128,'REFERENCE_ATTENDANCE_ORIGINAL_INVALID');
 const segments=await Promise.all(original.parts.map(key=>read('sourceSegments',key)));
 check(segments.every(x=>typeof x==='string')&&segments.join('')===raw.payload_json,'REFERENCE_ATTENDANCE_ORIGINAL_MISMATCH');
 return {state:'MATCHED',sourceSha:raw.sha256,legacyRevision:pointer.revision,stagedRevision:head.sourceRevision,activationAllowed:false};
}
