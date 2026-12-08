// One invocation, stdin only, isolated emulator. Never pass credentials as CLI arguments.
// No logging of input, token, private source or stack trace.
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {getAuth} from 'firebase-admin/auth';
import {createOnDemandPhonePublisherLab} from '../../server/phone-publisher-once-lab.mjs';
import {createFutureAppointmentOperatorLab} from '../../server/future-appointment-operator-lab.mjs';
const project='demo-atasst-draft-010';let app,db;
try{
 if(process.argv.length!==2||process.env.ATASST_DRAFT_CONFIRM!==project||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('DEMO_ONLY');
 let body='';for await(const chunk of process.stdin){body+=chunk;if(Buffer.byteLength(body)>262144)throw Error('INPUT_LIMIT');}
 const input=JSON.parse(body);body='';
 if(!['preview','publish','appointment-preview','appointment-apply','appointment-status'].includes(input.action))throw Error('ACTION');
 app=initializeApp({projectId:project},'phone-publisher-once');db=getFirestore(app);
 const isAppointment=input.action.startsWith('appointment-');
 const api=isAppointment?createFutureAppointmentOperatorLab({db,auth:getAuth(app)}):createOnDemandPhonePublisherLab({db,types:{Timestamp},auth:getAuth(app),projectId:project,enabled:true});
 // Appointment actions accept either one packet or an explicit bundle of up to four.
 const action=isAppointment?input.action.slice('appointment-'.length):input.action;
 const result=await api[action](input);
 process.stdout.write(JSON.stringify(result)+'\n');
 if(result.state==='STOPPED_UNCONFIRMED')process.exitCode=2;
}catch{process.stderr.write('PHONE_PUBLISHER_BLOCKED\n');process.exitCode=1;}
finally{await db?.terminate();if(app)await deleteApp(app);}
