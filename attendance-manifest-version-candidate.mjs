// Read protected, versioned manifests. Writer authority is intentionally absent.
// A source rollback can reuse the manifest hash with a newer pointer revision;
// historical records resolve the immutable hash, not the current date pointer.
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const check=(x,c)=>{if(!x)throw Error(c)};
export async function readApprovedAnchor({db,doc,read,day,pinnedSha=null,versioned=false}){
 if(!versioned)return {anchor:await read(doc(db,'sparkDayManifests',day)),pointer:null,anchorRef:doc(db,'sparkDayManifests',day),pointerRef:null};
 if(pinnedSha!==null){
  check(sha(pinnedSha),'INVALID_PINNED_MANIFEST');
  const ref=doc(db,'sparkManifestVersions',pinnedSha),a=await read(ref);
  if(a){check(a.schema==='spark-approved-day-lab-v1'&&a.date===day&&a.manifest_sha256===pinnedSha,'PINNED_MANIFEST_VERSION_MISMATCH');return {anchor:a,pointer:null,anchorRef:ref,pointerRef:null};}
  const old=doc(db,'sparkDayManifests',day),legacy=await read(old);
  check(legacy?.manifest_sha256===pinnedSha,'PINNED_MANIFEST_MISSING');
  return {anchor:legacy,pointer:null,anchorRef:old,pointerRef:null};
 }
 const pointerRef=doc(db,'sparkDayManifestPointers',day),pointer=await read(pointerRef);
 if(!pointer)return {anchor:await read(doc(db,'sparkDayManifests',day)),pointer:null,anchorRef:doc(db,'sparkDayManifests',day),pointerRef};
 check(pointer.schema==='spark-day-manifest-pointer-v1'&&pointer.date===day&&sha(pointer.manifest_sha256)&&sha(pointer.source_sha256)&&Number.isSafeInteger(pointer.source_revision)&&pointer.source_revision>=1,'APPROVED_MANIFEST_POINTER_INVALID');
 const anchorRef=doc(db,'sparkManifestVersions',pointer.manifest_sha256),a=await read(anchorRef);
 check(a?.schema==='spark-approved-day-lab-v1'&&a.date===day&&a.manifest_sha256===pointer.manifest_sha256&&a.manifest?.source_sha256===pointer.source_sha256,'APPROVED_MANIFEST_VERSION_MISSING');
 return {anchor:{...a,source_revision:pointer.source_revision},pointer,anchorRef,pointerRef};
}
export function sameApprovedSelection(a,b){
 const normalize=x=>x?JSON.stringify([x.anchor?.schema,x.anchor?.date,x.anchor?.source_revision,x.anchor?.manifest_sha256,x.anchor?.day_start?.toMillis?.(),x.pointer?.schema??null,x.pointer?.date??null,x.pointer?.source_sha256??null,x.pointer?.source_revision??null,x.pointer?.manifest_sha256??null,x.pointer?.membership_epoch??null]):null;
 return normalize(a)===normalize(b);
}
