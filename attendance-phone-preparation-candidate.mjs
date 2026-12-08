// No Admin SDK, credential, or operational endpoint. All authority comes from
// private, read-only instructions verified again by Firestore Rules.
import {phoneEnd,phoneStepHash,typedPhoneStep} from './attendance-phone-plan-format.mjs';
async function verifyPrivatePlan(plan){
 if(plan?.schema!=='phone-private-plan-v1'||!Array.isArray(plan.steps)||plan.steps.length<1||plan.steps.length>4600)throw Error('PHONE_PLAN_FORMAT');
  let expected=plan.rootHash;
  for(const [i,step] of plan.steps.entries()){
   if(step.index!==i||await phoneStepHash(step)!==expected)throw Error('PHONE_STEP_MISMATCH');
   expected=step.nextHash;
  }
  if(expected!==phoneEnd)throw Error('PHONE_PLAN_INCOMPLETE');
}
export function createPhonePreparationCandidate({db,sdk,enabled=false}){
 if(!enabled||db.app.options.projectId!=='demo-atasst-draft-010')throw Error('PHONE_PREPARATION_DISABLED');
 const ref=(...parts)=>sdk.doc(db,...parts);
 const authority=ref('phonePreparationAuthority','current'),cursor=ref('phonePreparationState','bootstrap');
 const server=async path=>(await sdk.getDocFromServer(path)).data();
 async function preview(){
  const [a,c]=await Promise.all([server(authority),server(cursor)]);
  if(!a||c&&c.job!==a.job)throw Error('PHONE_APPROVAL_REQUIRED');
  return {job:a.job,total:a.count,next:c?.next??0,ready:c?.ready===true};
 }
 async function stagePlan(plan){
  const a=await server(authority);
  if(!a||plan?.schema!=='phone-private-plan-v1'||plan.job!==a.job||plan.rootHash!==a.rootHash||
     plan.sourceSha!==a.sourceSha||plan.sourceRevision!==a.sourceRevision||plan.steps?.length!==a.count)throw Error('PHONE_PLAN_MISMATCH');
  await verifyPrivatePlan(plan);
  for(const step of plan.steps){
   const path=ref('phonePreparationPlans',a.job,'steps',String(step.index));
   await sdk.runTransaction(db,async tx=>{
    if(!(await tx.get(path)).exists())tx.set(path,typedPhoneStep(step,sdk.Timestamp));
   });
  }
  return preview();
 }
 async function advance(job,expected){
  return sdk.runTransaction(db,async tx=>{
   const a=(await tx.get(authority)).data(),c=(await tx.get(cursor)).data();
   if(!a||a.job!==job||c&&c.job!==job)throw Error('PHONE_APPROVAL_CHANGED');
   if(!c){if(expected!==0)throw Error('PHONE_CURSOR_CHANGED');tx.set(cursor,{job,next:0,ready:false});return;}
   if(c.ready||c.next>expected)return;
   if(c.next!==expected)throw Error('PHONE_CURSOR_CHANGED');
   if(c.next===a.count){
    tx.set(ref('sparkMembershipEpoch','current'),{schema:'spark-membership-epoch-v1',version:0,last_correction_id:null});
    tx.set(ref('sparkSourceActivity','current'),{schema:'spark-source-activity-v1',version:0,active_meeting_id:null,active_revision_id:null});
    tx.update(cursor,{ready:true});return;
   }
   const i=(await tx.get(ref('phonePreparationPlans',job,'steps',String(c.next)))).data();
   if(!i)throw Error('PHONE_STEP_MISSING');
   const target=i.kind==='projection'?ref('attendanceParticipants',i.parent,'groupMemberships',i.key):ref(i.kind,i.key);
   tx.set(target,i.row);tx.update(cursor,{next:c.next+1});
  });
 }
 async function resume({job,limit=8,confirmed=false}){
  if(!confirmed||!Number.isSafeInteger(limit)||limit<1||limit>32)throw Error('PHONE_CONFIRMATION_REQUIRED');
  let p=await preview();
  if(p.job!==job)throw Error('PHONE_APPROVAL_CHANGED');
  for(let n=0;n<limit&&!p.ready;n++){
   const expected=p.next;
   try{await advance(job,expected);}
   catch(error){
    // Rules may reject a losing transaction before the SDK retries it.
    // Accept only progress that the protected server cursor proves.
    const latest=await preview();
    if(latest.job!==job||!latest.ready&&latest.next<=expected)throw error;
   }
   p=await preview();if(p.job!==job)throw Error('PHONE_APPROVAL_CHANGED');
  }
  return p;
 }
 function dayReviewKey(envelope){
  const b=envelope?.binding;
  if(!b||!/^([a-f0-9]{64})$/.test(b.receiptId)||!Number.isSafeInteger(envelope.appointmentRevision)||!Number.isSafeInteger(b.activityVersion))throw Error('PHONE_DAY_ENVELOPE_INVALID');
  return b.receiptId+'_'+envelope.appointmentRevision+'_'+b.activityVersion;
 }
 async function inspectDayReview(day){
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('PHONE_DATE_INVALID');
  const envelope=await server(ref('phonePreparationDays',day));
  if(!envelope||envelope.binding.day!==day)throw Error('PHONE_DAY_APPROVAL_MISSING');
  return {day,key:dayReviewKey(envelope),envelope};
 }
 // A separate designated reviewer must independently compare the private
 // source, manifest and appointment version before attesting this exact envelope.
 async function approveDay({review,actorUid,reviewerUid,confirmed=false,stillCurrent=()=>true}){
  if(confirmed!==true||!review||typeof actorUid!=='string'||typeof reviewerUid!=='string'||actorUid===reviewerUid||!stillCurrent())throw Error('PHONE_INDEPENDENT_REVIEW_REQUIRED');
  const {day,key,envelope}=review;
  if(key!==dayReviewKey(envelope)||envelope.binding.day!==day)throw Error('PHONE_DAY_ENVELOPE_INVALID');
  const dst=ref('phonePreparationDayReviews',day,'versions',key);
  const data={envelope,actorUid,reviewerUid,approvedAt:sdk.serverTimestamp()};
  await sdk.runTransaction(db,async tx=>{
   if(!stillCurrent())throw Error('PHONE_SESSION_CHANGED');
   const old=await tx.get(dst);
   if(old.exists()){
    const p=old.data();
    if(p.actorUid!==actorUid||p.reviewerUid!==reviewerUid)throw Error('PHONE_DAY_REVIEW_ALREADY_ASSIGNED');
    return;
   }
   tx.set(dst,data);
  });
  const checked=await server(dst);
  if(!checked||checked.actorUid!==actorUid||checked.reviewerUid!==reviewerUid||dayReviewKey(checked.envelope)!==key)throw Error('PHONE_DAY_REVIEW_READBACK_REQUIRED');
  return {day,key};
 }
 async function prepareDay(day){
  if(!/^\d{4}-\d\d-\d\d$/.test(day))throw Error('PHONE_DATE_INVALID');
  const dst=ref('attendanceProjectedDays',day);
  const result=await sdk.runTransaction(db,async tx=>{
   const a=(await tx.get(ref('phonePreparationDays',day))).data();
   if(!a)throw Error('PHONE_DAY_APPROVAL_MISSING');
   // Revalidate the same write on retry: an unchanged receipt alone cannot
   // establish freshness of the membership epoch or appointment revision.
   tx.set(dst,a.binding);return a.binding.receiptId;
  });
  if((await server(dst))?.receiptId!==result)throw Error('PHONE_DAY_READBACK_REQUIRED');
  return result;
 }
 // The reviewer must obtain and compare the inventory independently. This
 // helper cannot establish its completeness or enroll a reviewer.
 async function approveInitial({inventory,reviewerUid,confirmed=false,stillCurrent=()=>true}){
  if(confirmed!==true||typeof reviewerUid!=='string'||reviewerUid===inventory?.actorUid)throw Error('PHONE_INDEPENDENT_REVIEW_REQUIRED');
  const {preparePhonePacket}=await import('./attendance-phone-inventory-candidate.mjs');
  const p=await preparePhonePacket(inventory);
  await verifyPrivatePlan(p);
  const approval={job:p.job,actorUid:inventory.actorUid,count:p.steps.length,rootHash:p.rootHash,sourceSha:p.sourceSha,sourceRevision:p.sourceRevision,reviewerUid};
  if(!stillCurrent())throw Error('PHONE_SESSION_CHANGED');
  await sdk.setDoc(authority,{...approval,approvedAt:sdk.serverTimestamp()});
  const actual=await server(authority);
  if(!actual||Object.entries(approval).some(([k,v])=>actual[k]!==v))throw Error('PHONE_APPROVAL_READBACK_REQUIRED');
  return {job:p.job,count:p.steps.length,rootHash:p.rootHash};
 }
 async function reviewerStatus(uid){
  if(typeof uid!=='string'||!uid)return false;
  return (await server(ref('phonePreparationReviewers',uid)))?.enabled===true;
 }
 // Explicit bounded selection. Each day is checked against its protected
 // envelope at commit, with no automatic retry after an ambiguous failure.
 async function prepareDays({days,confirmed=false,stillCurrent=()=>true}){
  if(confirmed!==true||!Array.isArray(days)||days.length<1||days.length>8||
   new Set(days).size!==days.length||days.some(d=>typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d))throw Error('PHONE_DAY_SELECTION');
  const completed=[];
  for(const day of days){
   try{if(!stillCurrent())throw Error('PHONE_SESSION_CHANGED');const receiptId=await prepareDay(day);completed.push({day,receiptId});}
   catch(cause){return {state:'STOPPED_UNCONFIRMED',completed,stoppedDay:day,remaining:days.slice(completed.length),code:cause?.code||'PHONE_DAY_BLOCKED'};}
  }
  return {state:'COMPLETE',completed,remaining:[]};
 }
 return Object.freeze({preview,stagePlan,resume,prepareDay,approveInitial,reviewerStatus,prepareDays,inspectDayReview,approveDay});
}

export function renderPhonePreparation(parent,client,session){
 const {uid,same}=session(),box=document.createElement('details'),title=document.createElement('summary');
 box.className='at-phone-preparation';
 title.textContent='기초자료 등록 및 집회 준비';box.append(title);
 parent.querySelector('.at-settings-menu')?.before(box);
 if(!box.isConnected)parent.append(box);
 const status=document.createElement('p');status.setAttribute('role','status');
 const date=document.createElement('input');date.type='date';date.setAttribute('aria-label','준비할 집회일');
 let reviewed=null,busy=false;
 function action(label,fn){
  const b=document.createElement('button');b.type='button';b.textContent=label;box.append(b);
  b.onclick=async()=>{if(busy||!same())return;busy=true;
   try{const message=await fn();if(same())status.textContent=message;}
   catch{reviewed=null;packet=null;inventory=null;if(same())status.textContent='승인 원본·연결 상태를 확인한 뒤 진행 상황을 다시 조회하세요.';}
   finally{busy=false;}
  };
 }
 const progress=p=>'등록 '+p.next+' / '+p.total+(p.ready?' · 검증 완료':' · 준비 중');
 const file=document.createElement('input');file.type='file';file.accept='.json';file.setAttribute('aria-label','검토한 비공개 등록 계획');box.append(file);
 let packet=null,inventory=null;
 file.onchange=()=>{packet=null;inventory=null;reviewed=null;};
 action('원본과 등록 계획 사전 검토',async()=>{
  const chosen=file.files?.[0];if(!chosen||chosen.size>8*1024*1024)return '8MiB 이하의 비공개 자료를 선택하세요.';
  const input=JSON.parse(await chosen.text());
  const {preparePhonePacket}=await import('./attendance-phone-inventory-candidate.mjs');
  const candidate=input.schema==='phone-private-inventory-v1'?await preparePhonePacket(input):input;
  await verifyPrivatePlan(candidate);
  if(!same()||file.files?.[0]!==chosen)throw Error('PHONE_REVIEW_CHANGED');
  packet=candidate;inventory=input.schema==='phone-private-inventory-v1'?input:null;
  return '등록 대상 '+packet.steps.length+'건 · 대조할 SHA-256 '+packet.rootHash;
 });
 const reviewStatus=document.createElement('p');reviewStatus.textContent='독립 검토자 권한 확인 중';box.append(reviewStatus);
 const approve=document.createElement('button');approve.type='button';approve.textContent='독립 검토 승인';approve.hidden=true;box.append(approve);
 approve.onclick=async()=>{
  if(busy||!same()||approve.hidden)return;
  if(!inventory||!packet||inventory.actorUid===uid){status.textContent='등록 담당자와 다른 검토자가 비공개 원본을 먼저 대조해야 합니다.';return;}
  if(!confirm('실제 원본·기존 성원과 계정·소속 증빙의 전체 범위를 독립적으로 대조했습니까? '+packet.steps.length+'건, SHA-256 '+packet.rootHash))return;
  busy=true;file.disabled=true;
  try{const result=await client.approveInitial({inventory,reviewerUid:uid,confirmed:true,stillCurrent:same});if(same())status.textContent='독립 승인 완료 · '+result.count+'건 · '+result.rootHash;}
  catch{if(same())status.textContent='승인하지 못했습니다. 보호 승인 정보와 현재 원본을 다시 확인하세요.';}
  finally{busy=false;file.disabled=false;}
 };
 client.reviewerStatus(uid).then(ok=>{if(same()&&box.isConnected){approve.hidden=!ok;reviewStatus.textContent=ok?'독립 검토자 확인 · 원본 대조 필요':'독립 검토자 권한 없음';}}).catch(()=>{if(same())reviewStatus.textContent='독립 검토자 권한 미확인';});
 action('등록 계획 대조 및 적재',async()=>{
  const chosen=file.files?.[0];if(!chosen||chosen.size>8*1024*1024)return '8MiB 이하의 비공개 등록 계획을 선택하세요.';
  if(!confirm('선택한 계획을 보호된 승인값과 대조하여 적재할까요?'))return '취소';
  if(!packet)return '먼저 원본과 등록 계획을 사전 검토하세요.';
  reviewed=await client.stagePlan(packet);return progress(reviewed);
 });
 action('승인된 등록 범위 조회',async()=>{reviewed=await client.preview();return progress(reviewed);});
 action('등록 이어서 진행',async()=>{
  if(!reviewed)return '먼저 승인된 등록 범위를 조회하세요.';
  if(!confirm('검토한 등록 범위에서 다음 단계까지 진행할까요?'))return progress(reviewed);
  reviewed=await client.resume({job:reviewed.job,confirmed:true,limit:32});return progress(reviewed);
 });
 box.append(date);
 action('선택한 집회일 준비',async()=>{
  if(!date.value)return '집회일을 선택하세요.';
  await client.prepareDay(date.value);return date.value+' · 승인 자료 서버 재조회 완료';
 });
 const dates=document.createElement('textarea');dates.rows=3;dates.placeholder='YYYY-MM-DD (한 줄에 한 날짜, 최대 8일)';dates.setAttribute('aria-label','준비할 승인 집회일 목록');box.append(dates);
 action('승인된 집회일 일괄 연결',async()=>{
  const days=dates.value.split(/\s+/).filter(Boolean);
  if(!confirm('이미 독립 승인된 집회일 '+days.length+'개를 순서대로 연결할까요?'))return '취소';
  const result=await client.prepareDays({days,confirmed:true,stillCurrent:same});
  return result.state==='COMPLETE'?'집회일 '+result.completed.length+'개 연결 확인':'완료 '+result.completed.length+'개 · '+result.stoppedDay+'에서 중단 · 서버 상태 확인 후 남은 날짜만 진행';
 });
 box.append(status);
}
