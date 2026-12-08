// Legacy immutable full-source batches and separate attendance-day batches.
// A failed read is not absence. Never write or switch sourceImportState here.
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export async function readPinnedAttendanceSource({db,doc,read,digest}){
 if(!sha(digest))throw Error('PINNED_SOURCE_DIGEST');
 const legacy=await read(doc(db,'sourceImportBatches',digest));
 if(legacy){if(legacy.sha256!==digest)throw Error('PINNED_SOURCE_MISMATCH');return legacy;}
 const projected=await read(doc(db,'attendanceProjectedBatches',digest));
 if(!projected||projected.sha256!==digest)throw Error('PINNED_SOURCE_MISSING');return projected;
}
