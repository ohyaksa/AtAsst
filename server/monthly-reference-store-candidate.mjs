// Emulator-only physical reference writer. The source batch and CLOSED documents
// are historical inputs and are never updated by this store.
import {layoutSourcePartition,reconstructSourcePartition} from '../source-partition-candidate.mjs';
import {layoutTalkState,reconstructTalkState} from '../public-talk-physical-migration-candidate.mjs';
import {validateTalkState} from '../public-talk-db-candidate.mjs';
const check=(v,c)=>{if(!v)throw Error(c)};
const clone=x=>structuredClone(x);
const month=x=>typeof x==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(x);
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
function preserveExtra(oldRows,newRows,known){
 for(const old of oldRows){
  const next=newRows.find(x=>x.date===old.date&&(old.person_id===undefined||x.person_id===old.person_id)&&
   (old.source_row===undefined||x.source_row===old.source_row)&&
   (old.source_column===undefined||x.source_column===old.source_column));
  if(!next)continue;
  for(const [key,value] of Object.entries(old))if(!known.includes(key))check(equal(next[key],value),'REFERENCE_UNKNOWN_FIELD_REMOVED');
 }
}

const project='demo-atasst-draft-010';
function guard(db){check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080'&&process.env.ATASST_DRAFT_CONFIRM===project&&db?.projectId===project,'MONTHLY_STORE_EMULATOR_ONLY')}
const head='monthlyReferenceState/current';
const revision=n=>`monthlyReferenceVersions/${n}`;
const group=(period,version)=>`monthlyReferenceGroups/${period}_${version}`;
const talkCollections=['publicTalkTopics','externalSpeakers','publicTalkAssignments','publicTalkHistory'];
function docsFor(source){
 const fixed=Object.fromEntries(Object.entries(source).filter(([k])=>!['meeting_dates','appointments'].includes(k)));
 const dates=new Map(),appointments=new Map();
 for(const key of ['meeting_dates','appointments'])for(const row of source[key]){
  const m=row.date.slice(0,7),dest=key==='meeting_dates'?dates:appointments;
  if(!dest.has(m))dest.set(m,[]);dest.get(m).push(clone(row));
 }
 return {fixed,dates,appointments};
}
export function createMonthlyReferenceStore({db,enabled=false}={}){
 function ready(){guard(db);check(enabled===true,'MONTHLY_STORE_DISABLED')}
 async function initialize(source,talk){
  ready();validateTalkState(talk);
  const layout=await layoutSourcePartition(source),talkDocs=layoutTalkState(talk);
  check(equal(await reconstructSourcePartition(layout),source)&&equal(reconstructTalkState(talkDocs),talk),'REFERENCE_RECONSTRUCTION_FAILED');
  const parts=docsFor(source),months=[...new Set([...parts.dates.keys(),...parts.appointments.keys()])].sort();
  const rows=[{path:revision(1),data:{fixed:parts.fixed,months,monthVersions:Object.fromEntries(months.map(m=>[m,1])),version:1}},
   ...months.map(m=>({path:group(m,1),data:{version:1,meeting_dates:parts.dates.get(m)??[],appointments:parts.appointments.get(m)??[]}})),
   ...talkDocs];
  check(rows.length<=450,'REFERENCE_INITIAL_BATCH_TOO_LARGE');
  const batch=db.batch();
  batch.create(db.doc(head),{version:1,months,talk_version:1,assignment_count:talk.assignments.length,history_count:talk.history.length,source_manifest_sha256:layout.manifest_sha256});
  for(const row of rows)batch.create(db.doc(row.path),row.data);
  await batch.commit();return {version:1,months,talkRows:talkDocs.length};
 }
 async function readMonth(period){
  ready();check(month(period),'INVALID_MONTH');
  return db.runTransaction(async tx=>{
   const h=(await tx.get(db.doc(head))).data();check(h?.version>=1,'REFERENCE_NOT_INITIALIZED');
   const version=(await tx.get(db.doc(revision(h.version)))).data();check(version?.version===h.version,'REFERENCE_VERSION_MISSING');
   const row=(await tx.get(db.doc(group(period,version.monthVersions[period]??1)))).data();
   check(!h.months.includes(period)||row?.version>=1,'REFERENCE_MONTH_MISSING');
   return {version:h.version,month:period,meeting_dates:clone(row?.meeting_dates??[]),appointments:clone(row?.appointments??[]),people:clone(version.fixed.people),seats:clone(version.fixed.seats),vehicles:clone(version.fixed.vehicles)};
  },{readOnly:true});
 }
 async function saveMonth(period,{expectedVersion,meeting_dates,appointments}){
  ready();check(month(period)&&Number.isSafeInteger(expectedVersion)&&Array.isArray(meeting_dates)&&Array.isArray(appointments),'INVALID_MONTH_SAVE');
  const copy={meeting_dates:clone(meeting_dates),appointments:clone(appointments)};
  check(copy.meeting_dates.every(x=>x.date?.startsWith(period+'-'))&&copy.appointments.every(x=>x.date?.startsWith(period+'-')),'CROSS_MONTH_WRITE');
  return db.runTransaction(async tx=>{
   const hr=db.doc(head),hs=await tx.get(hr),h=hs.data();check(h?.version===expectedVersion,'STALE_REFERENCE_VERSION');
   const base=(await tx.get(db.doc(revision(h.version)))).data();check(base?.version===h.version,'REFERENCE_VERSION_MISSING');
   const oldVersion=base.monthVersions[period];
   const old=oldVersion?(await tx.get(db.doc(group(period,oldVersion)))).data():null;
   check(!oldVersion||old?.version===oldVersion,'REFERENCE_MONTH_MISSING');
   if(old){
    preserveExtra(old.meeting_dates,copy.meeting_dates,['date','meeting_type']);
    preserveExtra(old.appointments,copy.appointments,['date','meeting_type','person_id','assignment_text','source_row','source_column']);
   }
   if(equal(old&&{meeting_dates:old.meeting_dates,appointments:old.appointments},copy))return {version:h.version,unchanged:true};
   const ids=new Set(base.fixed.people.map(x=>x.person_id));
   const days=new Map(copy.meeting_dates.map(x=>[x.date,x.meeting_type]));
   check(days.size===copy.meeting_dates.length&&copy.appointments.every(x=>ids.has(x.person_id)&&days.get(x.date)===x.meeting_type),'REFERENCE_LINK_INVALID');
   const talks=await tx.get(db.collection('publicTalkAssignments').where('__name__','>=',period+'-01').where('__name__','<',period+'-32'));
   check(talks.docs.every(d=>['WEEKEND','주말','주말 집회','공개 강연','공개 강연 및 파수대 연구','특별 강연','순회 방문 공개 강연'].includes(days.get(d.id))),'REFERENCE_LINK_INVALID');
   const v=h.version+1,nextMonths=[...new Set([...h.months,period])].sort();
   const monthVersions={...base.monthVersions,[period]:v};
   tx.create(db.doc(group(period,v)),{...copy,version:v});
   tx.create(db.doc(revision(v)),{fixed:base.fixed,months:nextMonths,monthVersions,version:v});
   tx.update(hr,{version:v,months:nextMonths});
   return {version:v,unchanged:false};
  });
 }
 async function saveTalk(date,row,{expectedRevision,operationId}={}){
  ready();check(/^\d{4}-\d{2}-\d{2}$/.test(date)&&row?.date===date&&Number.isSafeInteger(row.topic_number)&&Number.isSafeInteger(expectedRevision)&&expectedRevision>=0&&typeof operationId==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(operationId),'INVALID_TALK_SAVE');
  const assignment=db.doc('publicTalkAssignments/'+date),history=db.doc('publicTalkHistory/'+date+'/versions/'+(expectedRevision+1));
  return db.runTransaction(async tx=>{
   const [a,h,topic,head]=await Promise.all([tx.get(assignment),tx.get(history),tx.get(db.doc('publicTalkTopics/'+row.topic_number)),tx.get(db.doc('monthlyReferenceState/current'))]);
   const versions=(await tx.get(db.doc(revision(head.data()?.version)))).data();
   const monthRow=(await tx.get(db.doc(group(date.slice(0,7),versions?.monthVersions[date.slice(0,7)])))).data();
   check(head.exists&&monthRow?.meeting_dates.some(x=>x.date===date&&['WEEKEND','주말','주말 집회','공개 강연'].includes(x.meeting_type)),'TALK_MEETING_MISSING');
   check(topic.data()?.row?.active===true&&topic.data().row.title===row.title,'TALK_TOPIC_MISSING');
   const old=a.data()?.row;check((old?.revision??0)===expectedRevision&&!h.exists,'STALE_TALK_ASSIGNMENT');
   if(row.speaker_kind==='EXTERNAL'){
    const person=(await tx.get(db.doc('externalSpeakers/'+row.speaker_id))).data()?.row;
    check(person?.name===row.speaker_name&&person.congregation===row.congregation,'TALK_SPEAKER_MISSING');
   }else{
    check(row.speaker_kind==='LOCAL'&&versions.fixed.people.some(p=>p.person_id===row.speaker_id&&p.display_name===row.speaker_name),'TALK_SPEAKER_MISSING');
   }
   check(row.revision===expectedRevision+1&&row.operation_id===operationId,'TALK_REVISION_INVALID');
   const state=head.data(),scope=db.collectionGroup('versions');
   const previous=await tx.get(scope.where('row.operation_id','==',operationId));
   check(!previous.docs.some(d=>d.ref.path.startsWith('publicTalkHistory/')),'DUPLICATE_OPERATION');
   const assignments=state.assignment_count??(await tx.get(db.collection('publicTalkAssignments'))).size;
   const revisions=state.history_count??(await tx.get(scope.where('schema','==','atasst-public-talk-row-v1'))).docs.filter(d=>d.ref.path.startsWith('publicTalkHistory/')).length;
   const data={schema:'atasst-public-talk-row-v1',row:clone(row)};
   tx.create(history,{...data,sequence:revisions});
   tx.set(assignment,{...data,sequence:a.exists?a.data().sequence:assignments});
   tx.update(head.ref,{assignment_count:assignments+Number(!a.exists),history_count:revisions+1,talk_version:state.talk_version+1});
   return {revision:row.revision};
  });
 }
 async function readTalkMonth(period){
  ready();check(month(period),'INVALID_MONTH');
  return db.runTransaction(async tx=>{
   const assignments=await tx.get(db.collection('publicTalkAssignments').where('__name__','>=',period+'-01').where('__name__','<',period+'-32'));
   const history=await Promise.all(assignments.docs.map(doc=>tx.get(db.collection('publicTalkHistory/'+doc.id+'/versions').orderBy('row.revision'))));
   return {assignments:assignments.docs.map(x=>clone(x.data().row)),history:history.flatMap(s=>s.docs.map(x=>clone(x.data().row)))};
  },{readOnly:true});
 }
 return Object.freeze({initialize,readMonth,saveMonth,readTalkMonth,saveTalk});
}
