import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
const projectId='demo-atasst-draft-010';
if(process.env.ATASST_DRAFT_CONFIRM!==projectId||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('DEMO_ONLY');
const app=initializeApp({projectId}),db=getFirestore(app);
try{
 if((await db.listCollections()).length)throw Error('EMPTY_LAB_REQUIRED');
 const email='release-master@example.invalid';
 const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-only',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({requestUri:'http://localhost',postBody:new URLSearchParams({providerId:'google.com',id_token:JSON.stringify({sub:email,email,email_verified:true})}).toString(),returnSecureToken:true})});
 if(!response.ok)throw Error('DEMO_IDENTITY_FAILED');
 const uid=(await response.json()).localId;
 const date=new Date(Date.now()+9*3600000).toISOString().slice(0,10),people=[{person_id:'lab',display_name:'시험 성원',gender:'남자',group_id:'g',group_name:'시험 집단'}];
 const schema='atasst-private-source-v1',payload_json=JSON.stringify({schema,people,seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:kind,source_row:1,source_col:i+1,source_col_span:1})),meeting_dates:[{date,meeting_type:'WEEKEND'}],vehicles:[],appointments:[]});
 const sha256=createHash('sha256').update(payload_json).digest('hex'),b=db.batch();
 for(const [path,row] of [['sourceImportState/current',{revision:1,sha256}],['sourceImportBatches/'+sha256,{schema,payload_json,sha256}],['userAccounts/'+uid,{person_id:'lab',role:'MASTER_ADMIN',account_status:'ACTIVE'}],['people/lab',{...people[0],is_active:true,user_account_uid:uid}],['groups/g',{group_id:'g'}],['personGroupMemberships/lab',{membership_id:'lab',person_id:'lab',group_id:'g',valid_from:date,valid_to:null}]])b.create(db.doc(path),row);
 await b.commit();
}finally{await db.terminate();await deleteApp(app);}
