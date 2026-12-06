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
   create:(path,value)=>{wrote=true;raw.create(db.doc(path),value);},
   update:(path,patch)=>{wrote=true;raw.update(db.doc(path),patch);}
  });
 })});
}
