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
 async function approveInitial({inventory,reviewerUid,confirmed=false}){
  if(confirmed!==true||typeof reviewerUid!=='string'||reviewerUid===inventory?.actorUid)throw Error('PHONE_INDEPENDENT_REVIEW_REQUIRED');
  const {preparePhonePacket}=await import('./attendance-phone-inventory-candidate.mjs');
  const p=await preparePhonePacket(inventory);
  await verifyPrivatePlan(p);
  const approval={job:p.job,actorUid:inventory.actorUid,count:p.steps.length,rootHash:p.rootHash,sourceSha:p.sourceSha,sourceRevision:p.sourceRevision,reviewerUid};
  await sdk.setDoc(authority,{...approval,approvedAt:sdk.serverTimestamp()});
  const actual=await server(authority);
  if(!actual||Object.entries(approval).some(([k,v])=>actual[k]!==v))throw Error('PHONE_APPROVAL_READBACK_REQUIRED');
  return {job:p.job,count:p.steps.length,rootHash:p.rootHash};
 }
 return Object.freeze({preview,stagePlan,resume,prepareDay,approveInitial});
}

export function renderPhonePreparation(parent,client,session){
 const same=session().same,box=document.createElement('details'),title=document.createElement('summary');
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
   catch{reviewed=null;packet=null;if(same())status.textContent='승인 원본·연결 상태를 확인한 뒤 진행 상황을 다시 조회하세요.';}
   finally{busy=false;}
  };
 }
 const progress=p=>'등록 '+p.next+' / '+p.total+(p.ready?' · 검증 완료':' · 준비 중');
 const file=document.createElement('input');file.type='file';file.accept='.json';file.setAttribute('aria-label','검토한 비공개 등록 계획');box.append(file);
 let packet=null;
 file.onchange=()=>{packet=null;reviewed=null;};
 action('원본과 등록 계획 사전 검토',async()=>{
  const chosen=file.files?.[0];if(!chosen||chosen.size>8*1024*1024)return '8MiB 이하의 비공개 자료를 선택하세요.';
  const input=JSON.parse(await chosen.text());
  const {preparePhonePacket}=await import('./attendance-phone-inventory-candidate.mjs');
  packet=input.schema==='phone-private-inventory-v1'?await preparePhonePacket(input):input;
  await verifyPrivatePlan(packet);
  return '등록 대상 '+packet.steps.length+'건 · 대조할 SHA-256 '+packet.rootHash;
 });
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
 box.append(status);
}
