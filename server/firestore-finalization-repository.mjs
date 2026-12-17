/* Server-only Firestore Admin SDK adapter. No credentials, service initialization, or endpoint. */
export function createFirestoreFinalizationRepository(db){
 if(typeof db?.runTransaction!=='function'||typeof db?.doc!=='function')throw Error('ADMIN_FIRESTORE_REQUIRED');
 const data=s=>s.exists?s.data():null;
 return Object.freeze({transaction:fn=>db.runTransaction(async raw=>{
  let wrote=false;
  function readGuard(){if(wrote)throw Error('READ_AFTER_WRITE');}
  return fn({
   get:async path=>{readGuard();return data(await raw.get(db.doc(path)));},
   getMany:async paths=>{readGuard();if(!paths.length)return [];return (await raw.getAll(...paths.map(p=>db.doc(p)))).map(data);},
   // Trusted, bounded collection inventory inside the same Admin transaction.
   // No arbitrary caller-supplied query is exposed to the browser.
   list:async(path,max)=>{readGuard();if(typeof db.collection!=='function'||typeof path!=='string'||!Number.isSafeInteger(max)||max<1||max>1000)throw Error('INVALID_INVENTORY_REQUEST');const q=await raw.get(db.collection(path).limit(max+1));if(!Array.isArray(q.docs)||q.docs.length>max)throw Error('INVENTORY_LIMIT');return q.docs.map(d=>({id:d.id,data:d.data()}));},
   membershipsFor:async personId=>{
    readGuard();
    const q=await raw.get(db.collection('personGroupMemberships').where('person_id','==',personId).limit(501));
    if(q.size>500)throw Error('MEMBERSHIP_INVENTORY_LIMIT');
    return q.docs.map(d=>({id:d.id,data:d.data()}));
   },
   delete:path=>{wrote=true;raw.delete(db.doc(path));},
   create:(path,value)=>{wrote=true;raw.create(db.doc(path),value);},
   update:(path,patch)=>{wrote=true;raw.update(db.doc(path),patch);}
  });
 })});
}
