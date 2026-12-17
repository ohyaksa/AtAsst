// Same-MASTER historical membership corrections A/B. Uses the existing
// epoch/audit/projection Rules; no new privilege or production activation.
const check=(ok,c)=>{if(!ok)throw Error(c)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const copy=x=>structuredClone(x);
const dateOf=t=>{check(t&&typeof t.toMillis==='function'&&t.nanoseconds===0,'MEMBER_TIMESTAMP');const k=new Date(t.toMillis()+9*3600000).toISOString();check(k.endsWith('T00:00:00.000Z'),'MEMBER_TIMESTAMP_KST');return k.slice(0,10)};
const rowOf=(key,m)=>{check(m?.membership_id===key&&id(key)&&id(m.person_id)&&id(m.group_id)&&rev(m.revision),'MEMBER_ROW');return {membership_id:key,person_id:m.person_id,group_id:m.group_id,valid_from:dateOf(m.valid_from),valid_to:m.valid_to===null?null:dateOf(m.valid_to),revision:m.revision}};
const minimal=m=>({person_id:m.person_id,group_id:m.group_id,valid_from:m.valid_from,valid_to:m.valid_to});
const snapshot=m=>({membership_id:m.membership_id,...minimal(m),revision:m.revision});
const idle=g=>g?.schema==='spark-source-activity-v1'&&rev(g.version)&&g.active_meeting_id===null&&g.active_revision_id===null;
function validateHistory(rows,person,groups,today){
 check(day(today)&&id(person?.person_id)&&rows.length>0&&rows.length<=2000&&new Set(rows.map(r=>r.membership_id)).size===rows.length,'MEMBER_HISTORY');
 check(rows.every(r=>r.person_id===person.person_id&&groups.some(g=>g.group_id===r.group_id)&&day(r.valid_from)&&(r.valid_to===null||day(r.valid_to)&&r.valid_to>r.valid_from)),'MEMBER_HISTORY_REFERENCE');
 const sorted=[...rows].sort((a,b)=>a.valid_from.localeCompare(b.valid_from));
 check(sorted.every((r,i)=>i===0||sorted[i-1].valid_to!==null&&sorted[i-1].valid_to<=r.valid_from),'MEMBER_HISTORY_OVERLAP');
 const current=sorted.filter(r=>r.valid_from<=today&&(r.valid_to===null||today<r.valid_to));
 check(current.length===1&&current[0].group_id===person.group_id&&groups.some(g=>g.group_id===person.group_id&&g.group_name===person.group_name&&g.active_state==='ACTIVE'),'MEMBER_CURRENT_GROUP_MISMATCH');
 return sorted;
}
export function planMembershipCorrection(view,request,{today,operationId,actorUid}={}){
 check(view?.schema==='atasst-membership-view-v1'&&view.actorUid===actorUid&&id(actorUid)&&id(operationId)&&day(today)&&view.today===today&&sha(view.sourceSha)&&rev(view.sourceRevision)&&rev(view.controlRevision)&&rev(view.membershipEpoch)&&rev(view.activityVersion),'MEMBER_VIEW_REQUIRED');
 const reason=String(request?.reason??'').trim();check(reason.length>0&&reason.length<=1000,'MEMBER_REASON_REQUIRED');
 const rows=validateHistory(view.rows,view.person,view.groups,today);
 const i=rows.findIndex(r=>r.membership_id===request.membershipId);check(i>=0,'MEMBER_TARGET');
 let before,after;
 if(request.kind==='GROUP_REASSIGNMENT'){
  const a=rows[i];check(a.valid_to!==null&&a.valid_to<=today&&id(request.groupId)&&request.groupId!==a.group_id&&view.groups.some(g=>g.group_id===request.groupId),'MEMBER_CLOSED_INTERVAL_REQUIRED');
  before=[a];after=[{...a,group_id:request.groupId,revision:a.revision+1}];
 }else{
  check(request.kind==='PERIOD_BOUNDARY_ADJUSTMENT'&&i+1<rows.length,'MEMBER_BOUNDARY_TARGET');
  const a=rows[i],b=rows[i+1],d=request.boundary;
  check(a.valid_to===b.valid_from&&day(d)&&d!==a.valid_to&&d<=today&&d>a.valid_from&&(b.valid_to===null||d<b.valid_to),'MEMBER_BOUNDARY_INVALID');
  before=[a,b];after=[{...a,valid_to:d,revision:a.revision+1},{...b,valid_from:d,revision:b.revision+1}];
 }
 const changed=rows.map(r=>after.find(a=>a.membership_id===r.membership_id)??r);
 validateHistory(changed,view.person,view.groups,today);
 return {schema:'atasst-membership-correction-plan-v1',operationId,actorUid,personId:view.person.person_id,today,kind:request.kind,reason,sourceSha:view.sourceSha,sourceRevision:view.sourceRevision,controlRevision:view.controlRevision,membershipEpoch:view.membershipEpoch,activityVersion:view.activityVersion,before:copy(before),after:copy(after),request:copy(request)};
}
export function createMasterMembershipCandidate({db,sdk,session,readSource,today,canWrite=()=>true,operationId=()=>crypto.randomUUID(),enabled=false}={}){
 check(enabled===true&&db?.app?.options?.projectId==='demo-atasst-draft-010','MEMBER_DEMO_ONLY');
 const ref=(...p)=>sdk.doc(db,...p),gateRef=ref('sparkSourceActivity','current'),epochRef=ref('sparkMembershipEpoch','current'),cursorRef=ref('phonePreparationState','bootstrap'),pointerRef=ref('sourceImportState','current');
 const guard=g=>check(g?.uid&&g.same()&&canWrite(),'MEMBER_SESSION_OR_BUSY');
 const clean=s=>check(s?.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'MEMBER_SERVER_REQUIRED');
 async function read(g,r){guard(g);const s=await sdk.getDocFromServer(r);guard(g);clean(s);return s.exists()?s.data():null;}
 async function list(g,query,max){guard(g);const s=await sdk.getDocsFromServer(query);guard(g);clean(s);check(s.docs.length<=max,'MEMBER_INVENTORY_LIMIT');return s.docs.map(d=>{clean(d);return {id:d.id,data:d.data()}});}
 const historyRef=p=>ref('personMembershipControls',p);
 async function people(){const g=session();guard(g);const c=await read(g,cursorRef);check(c?.ready===true,'INITIAL_REGISTRATION_INCOMPLETE');const src=await readSource();guard(g);return src.data.people.map(p=>({person_id:p.person_id,display_name:p.display_name,group_name:p.group_name}));}
 async function inspect(personId){
  const g=session();guard(g);check(id(personId),'MEMBER_PERSON_REQUIRED');
  const [cursor,gate,epoch,control,src]=await Promise.all([read(g,cursorRef),read(g,gateRef),read(g,epochRef),read(g,historyRef(personId)),readSource()]);
  guard(g);check(cursor?.ready===true&&idle(gate)&&epoch?.schema==='spark-membership-epoch-v1'&&rev(epoch.version)&&control?.person_id===personId&&rev(control.membership_revision)&&sha(src.sha256)&&rev(src.revision),'MEMBER_STATE_NOT_READY');
  const person=src.data.people.find(x=>x.person_id===personId);check(person,'MEMBER_PERSON_REQUIRED');
  const [history,groupRows]=await Promise.all([list(g,sdk.query(sdk.collection(db,'personGroupMemberships'),sdk.where('person_id','==',personId),sdk.limit(2001)),2000),list(g,sdk.query(sdk.collection(db,'groups'),sdk.limit(151)),150)]);
  const groups=groupRows.map(({id:key,data:x})=>{check(key===x.group_id&&id(key)&&typeof x.group_name==='string'&&x.group_name&&['ACTIVE','INACTIVE'].includes(x.active_state),'MEMBER_GROUP_ROW');return {group_id:key,group_name:x.group_name,active_state:x.active_state}});
  const d=today(),rows=validateHistory(history.map(x=>rowOf(x.id,x.data)),person,groups,d);
  const [again,epochAgain,gateAgain,sourceAgain]=await Promise.all([read(g,historyRef(personId)),read(g,epochRef),read(g,gateRef),read(g,pointerRef)]);
  guard(g);check(again?.membership_revision===control.membership_revision&&epochAgain?.version===epoch.version&&idle(gateAgain)&&gateAgain.version===gate.version&&sourceAgain?.sha256===src.sha256&&sourceAgain.revision===src.revision,'MEMBER_SNAPSHOT_CHANGED');
  return {schema:'atasst-membership-view-v1',actorUid:g.uid,person:copy(person),groups,rows,today:d,sourceSha:src.sha256,sourceRevision:src.revision,controlRevision:control.membership_revision,membershipEpoch:epoch.version,activityVersion:gate.version};
 }
 function preview(view,request){const g=session();guard(g);return planMembershipCorrection(view,request,{today:today(),actorUid:g.uid,operationId:operationId()});}
 async function save(plan,{confirmed=false}={}){
  const g=session();guard(g);check(confirmed===true&&plan?.schema==='atasst-membership-correction-plan-v1'&&plan.actorUid===g.uid&&id(plan.operationId),'MEMBER_CONFIRMATION_REQUIRED');
  const fresh=await inspect(plan.personId);guard(g);
  check(fresh.sourceSha===plan.sourceSha&&fresh.sourceRevision===plan.sourceRevision&&fresh.controlRevision===plan.controlRevision&&fresh.membershipEpoch===plan.membershipEpoch&&fresh.activityVersion===plan.activityVersion&&fresh.today===plan.today,'MEMBER_STALE_OR_CHANGED_PLAN');
  const expected=planMembershipCorrection(fresh,plan.request,{today:today(),actorUid:g.uid,operationId:plan.operationId});check(same(expected,plan),'MEMBER_STALE_OR_CHANGED_PLAN');
  const op=plan.operationId,ctrl=historyRef(plan.personId),audit=ref('membershipCorrectionAudits',op),srcRefs=plan.before.map(r=>ref('personGroupMemberships',r.membership_id)),projRefs=plan.before.map(r=>ref('attendanceParticipants',r.person_id,'groupMemberships',r.membership_id));
  const typed=r=>({...r,valid_from:sdk.Timestamp.fromMillis(Date.parse(r.valid_from+'T00:00:00+09:00')),valid_to:r.valid_to===null?null:sdk.Timestamp.fromMillis(Date.parse(r.valid_to+'T00:00:00+09:00'))});
  const before=plan.before.map(typed),after=plan.after.map(typed);
  await sdk.runTransaction(db,async tx=>{
   guard(g);const [p,e,h,c,receipt,...targets]=await Promise.all([pointerRef,epochRef,gateRef,ctrl,audit,...srcRefs,...projRefs].map(r=>tx.get(r)));
   check(!receipt.exists()&&p.data()?.sha256===plan.sourceSha&&p.data().revision===plan.sourceRevision&&e.data()?.version===plan.membershipEpoch&&idle(h.data())&&h.data().version===plan.activityVersion&&c.data()?.membership_revision===plan.controlRevision,'MEMBER_STALE_OR_CHANGED_PLAN');
   for(let i=0;i<before.length;i++){
    check(same(rowOf(plan.before[i].membership_id,targets[i].data()),plan.before[i]),'MEMBER_SOURCE_CHANGED');
    const x=targets[i+before.length].data(),r=plan.before[i];
    check(x?.person_id===r.person_id&&x.group_id===r.group_id&&dateOf(x.valid_from)===r.valid_from&&(x.valid_to===null?null:dateOf(x.valid_to))===r.valid_to,'MEMBER_PROJECTION_CHANGED');
   }
   guard(g);const stamp=sdk.serverTimestamp();
   for(let i=0;i<after.length;i++){
    const m=after[i];tx.update(srcRefs[i],{group_id:m.group_id,valid_from:m.valid_from,valid_to:m.valid_to,revision:m.revision,last_correction_id:op,updated_at:stamp,updated_by_uid:g.uid,change_reason:plan.reason});
    tx.update(projRefs[i],minimal(m));
   }
   tx.update(ctrl,{membership_revision:plan.controlRevision+1,last_correction_id:op,updated_at:stamp,updated_by_uid:g.uid});
   tx.update(epochRef,{version:plan.membershipEpoch+1,last_correction_id:op});
   tx.set(audit,{correction_id:op,person_id:plan.personId,correction_type:plan.kind,target_membership_ids:after.map(r=>r.membership_id),before_snapshot:before.map(snapshot),after_snapshot:after.map(snapshot),reason:plan.reason,actor_uid:g.uid,created_at:stamp,control_revision_before:plan.controlRevision,control_revision_after:plan.controlRevision+1,schema_version:1,result_status:'APPLIED'});
  });
  const [receipt,updated,epoch]=await Promise.all([read(g,audit),inspect(plan.personId),read(g,epochRef)]);
  guard(g);check(receipt?.actor_uid===g.uid&&receipt.result_status==='APPLIED'&&receipt.correction_id===op&&updated.controlRevision===plan.controlRevision+1&&epoch?.version===plan.membershipEpoch+1&&plan.after.every(r=>updated.rows.some(x=>same(x,r))),'MEMBER_COMMIT_UNCONFIRMED');
  return {operationId:op,view:updated,confirmed:true};
 }
 return Object.freeze({people,inspect,preview,save});
}
export function renderMasterMembershipCandidate(parent,{client,session,make,button}){
 const g=session();if(!g?.same())return;
 const box=make('details'),heading=make('summary','소속이력 관리 · 과거 이력 정정'),out=make('div'),status=make('p','성원 선택 후 기존 소속이력을 확인합니다.','hint');box.append(heading,status,out);parent.append(box);
 let busy=false,view=null,plan=null;
 const alive=()=>g.same()&&box.isConnected;
 const say=x=>{if(alive())status.textContent=x};
 const run=async fn=>{if(busy||!alive())return;busy=true;try{await fn();}catch(e){say('확인 필요: '+String(e.message).slice(0,120));}finally{busy=false;}};
 function opt(s,v,label){const o=make('option',label);o.value=v;s.append(o);}
 const people=make('select');people.setAttribute('aria-label','소속이력 성원');opt(people,'','성원 선택');
 const choose=button('성원 목록 열기',()=>run(async()=>{const rows=await client.people();if(!alive())return;people.replaceChildren();opt(people,'','성원 선택');for(const p of rows)opt(people,p.person_id,p.display_name+' · '+p.group_name);say('성원 선택 후 이력 조회');}));
 const inspect=button('소속이력 조회',()=>run(async()=>{if(!people.value)return;view=await client.inspect(people.value);plan=null;draw();say('서버 이력 확인 완료');}));
 box.insertBefore(choose,out);box.insertBefore(people,out);box.insertBefore(inspect,out);
 people.onchange=()=>{view=null;plan=null;out.replaceChildren();};
 function draw(){
  if(!alive()||!view)return;out.replaceChildren();
  for(const r of view.rows){const group=view.groups.find(x=>x.group_id===r.group_id);out.append(make('p',group.group_name+' · '+r.valid_from+' ~ '+(r.valid_to??'현재')));}
  const form=make('details'),kind=make('select'),row=make('select'),group=make('select'),boundary=make('input'),reason=make('textarea'),previewBox=make('div');
  form.append(make('summary','과거 소속이력 정정'));
  opt(kind,'GROUP_REASSIGNMENT','종료된 기간의 집단 정정');opt(kind,'PERIOD_BOUNDARY_ADJUSTMENT','인접 소속 기간 경계 정정');
  for(const r of view.rows)opt(row,r.membership_id,r.valid_from+' ~ '+(r.valid_to??'현재')+' · '+view.groups.find(g=>g.group_id===r.group_id).group_name);
  for(const x of view.groups)opt(group,x.group_id,x.group_name);
  boundary.type='date';reason.placeholder='정정 사유 (필수)';reason.maxLength=1000;
  for(const [el,label] of [[kind,'정정 종류'],[row,'정정 대상'],[group,'정정 집단'],[boundary,'새 경계 날짜'],[reason,'정정 사유']]){el.setAttribute('aria-label',label);form.append(make('label',label),el);}
  const save=button('검토한 소속이력 정정 저장',()=>run(async()=>{if(!plan||!confirm('표시된 정정 내용을 저장할까요? 기존 확정 참석 기록은 변경하지 않습니다.'))return;const result=await client.save(plan,{confirmed:true});if(!alive())return;view=result.view;plan=null;draw();say('소속이력 정정 저장 및 서버 재확인 PASS');}));save.disabled=true;
  function invalidate(){plan=null;previewBox.replaceChildren();save.disabled=true;group.disabled=kind.value!=='GROUP_REASSIGNMENT';boundary.disabled=kind.value==='GROUP_REASSIGNMENT';}
  for(const el of [kind,row,group,boundary,reason])el.oninput=invalidate;invalidate();
  const review=button('정정 내용 검증',()=>run(async()=>{plan=client.preview(view,{kind:kind.value,membershipId:row.value,groupId:group.value,boundary:boundary.value,reason:reason.value});if(!alive())return;previewBox.replaceChildren();for(let i=0;i<plan.before.length;i++){const a=plan.before[i],b=plan.after[i];previewBox.append(make('p',a.group_id+' '+a.valid_from+' ~ '+(a.valid_to??'현재')+' → '+b.group_id+' '+b.valid_from+' ~ '+(b.valid_to??'현재')));}save.disabled=false;say('정정 계획 검증 완료 · 아직 저장하지 않음');}));
  form.append(review,previewBox,save);out.append(form);
 }
}
