// Smartphone-only first registration PREVIEW. No write API, credential export,
 // private JSON file or root enumeration. Production enablement remains separate.
import {officialInputRegistry} from './atasst-official-input-candidate.mjs';
import {previewFirstRegistration} from './atasst-first-registration-candidate.mjs';
import {prepareMasterFirstRegistration} from './atasst-master-first-registration-candidate.mjs';
const check=(ok,c)=>{if(!ok)throw Error(c)};
const knownRoots=['people','sourceImportBatches','sourceImportState','userAccounts'];
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const guardPaths=['phonePreparationAuthority/current','phonePreparationState/bootstrap','sparkMembershipEpoch/current','sparkSourceActivity/current','publicTalkState/current','publicTalkCatalogAnchor/current','excelReferenceLab/current','membershipBootstrapLab/current'];
// This reader is limited to the declared, observed baseline and explicit
// bootstrap guards. It cannot claim a fresh complete recursive inventory.
export function createFirstRegistrationPhoneReader({db,sdk,session,checkRole,readSource,observedRoots,enabled=false}={}){
 const guard=g=>check(enabled===true&&g?.uid&&g.same(),'FIRST_PHONE_UNAUTHORIZED');
 const clean=s=>check(s?.metadata?.fromCache===false&&s.metadata.hasPendingWrites===false,'FIRST_PHONE_UNVERIFIED_READ');
 const doc=async(g,path)=>{guard(g);const s=await sdk.getDocFromServer(sdk.doc(db,...path.split('/')));guard(g);clean(s);return s.exists()?s.data():null;};
 const list=async(g,path)=>{guard(g);const q=await sdk.getDocsFromServer(sdk.query(sdk.collection(db,path),sdk.limit(151)));guard(g);clean(q);check(q.docs.length<=150,'FIRST_PHONE_INVENTORY_LIMIT');return q.docs.map(s=>{clean(s);return {id:s.id,data:s.data()};});};
 const readGuards=async(g)=>{const rows=await Promise.all(guardPaths.map(p=>doc(g,p)));check(rows.every(x=>x===null),'FIRST_PHONE_ALREADY_INITIALIZED');};
 async function read(){
  const g=session();guard(g);
  check(Array.isArray(observedRoots)&&observedRoots.length===knownRoots.length&&new Set(observedRoots).size===knownRoots.length&&knownRoots.every(k=>observedRoots.includes(k)),'FIRST_PHONE_BASELINE_REVIEW');
  await checkRole();guard(g);
  const before=await readSource();guard(g);check(sha(before?.sha256)&&before.raw?.sha256===before.sha256&&Number.isSafeInteger(before.revision)&&before.revision>=1,'FIRST_PHONE_SOURCE_REQUIRED');
  await readGuards(g);
  const [people,accounts]=await Promise.all([list(g,'people'),list(g,'userAccounts')]);
  check(people.every(p=>p.id===p.data.person_id),'FIRST_PHONE_PERSON_KEY');
  await readGuards(g);
  const after=await readSource();guard(g);check(same([before.sha256,before.revision],[after.sha256,after.revision]),'FIRST_PHONE_SOURCE_CHANGED');
  return {sourceState:after,existingPeople:people.map(p=>p.data),existingAccounts:accounts.map(p=>({uid:p.id,data:p.data})),rootCollections:[...observedRoots],actorUid:g.uid,scope:'OBSERVED_ROOTS_AND_LIVE_GUARDS_ONLY'};
 }
 return Object.freeze({read});
}
export function createFirstRegistrationPhonePreview({session,readInventory,today,make,button,operationId=()=>crypto.randomUUID(),intake=globalThis.AtSourceIntake105,writer=null,enabled=false}={}){
 const registry=officialInputRegistry(intake),chosen=new Map(),names=new Map(),errors=new Map();let owner=null,generation=0,busy=false,report=null,pending=null,reviewed=null,progress=null,pause=false,registrationChecked=!writer,autoCheckStarted=false,status=writer?'서버 최초 등록 상태 확인 필요':'파일 8종을 선택하세요.';
 const guard=g=>check(enabled===true&&g?.uid&&g.same(),'FIRST_PHONE_UNAUTHORIZED');
 const active=(g,n)=>enabled===true&&g?.same()&&n===generation;
 function clear(){owner=null;generation++;chosen.clear();names.clear();errors.clear();report=null;pending=null;reviewed=null;progress=null;pause=true;busy=false;registrationChecked=!writer;autoCheckStarted=false;status=writer?'서버 최초 등록 상태 확인 필요':'파일 8종을 선택하세요.';}
 function currentSession(){const g=session();if(owner&&(!owner.same()||owner.uid!==g?.uid))clear();if(enabled&&g?.same()&&!owner)owner=g;return g;}
 async function choose(scope,file){
  const g=currentSession();guard(g);check(!busy&&registry.some(p=>p.id===scope),'FIRST_PHONE_BUSY_OR_SCOPE');
  check(registrationChecked&&!progress,'FIRST_PHONE_REGISTRATION_STATE_REQUIRED');const n=++generation;report=null;pending=null;reviewed=null;chosen.delete(scope);names.delete(scope);errors.delete(scope);
  if(!file){status='파일 선택 취소';return;}
  busy=true;status='파일 읽는 중';
  try{
   check(/\.xlsx$/i.test(file.name)&&file.size<=8*1024*1024,'XLSX 8MB 이하 파일 필요');
   const buf=await file.arrayBuffer();if(!active(g,n))return;
   const row=scope==='talk'?await intake.readXlsx(buf,'talk',{officialTalk:true}):scope==='membership'?await intake.readXlsx(buf,null,{membershipEvidence:true}):await intake.readXlsx(buf,scope,{officialSourcePart:true});
   if(!active(g,n))return;chosen.set(scope,row);names.set(scope,file.name);status=chosen.size+' / 8 파일 읽기 완료 · 서버 저장 없음';
  }catch(e){if(active(g,n)){errors.set(scope,String(e.message).slice(0,160));status='파일 오류 · 해당 양식 확인';}}
  finally{if(active(g,n))busy=false;}
 }
 async function preview(){
  const g=currentSession();guard(g);check(!busy&&chosen.size===registry.length,'FIRST_PHONE_EIGHT_FILES_REQUIRED');
  const referenceDay=today();check(date(referenceDay),'FIRST_PHONE_REFERENCE_DAY');
  check(registrationChecked&&!progress,'FIRST_PHONE_REGISTRATION_STATE_REQUIRED');const n=++generation;report=null;pending=null;reviewed=null;busy=true;status='기존 자료 및 8종 연계 검증 중';
  try{
   const inv=await readInventory();if(!active(g,n))return;
   check(inv.actorUid===g.uid&&inv.scope==='OBSERVED_ROOTS_AND_LIVE_GUARDS_ONLY','FIRST_PHONE_INVENTORY_BINDING');
   const parts=Object.fromEntries(registry.filter(p=>p.id!=='talk'&&p.id!=='membership').map(p=>[p.id,chosen.get(p.id)]));
   // All rows are included in a DRY RUN only; no independent evidence or
   // actual talk decision is inferred. The output deliberately cannot write.
   const p=await previewFirstRegistration({...inv,parts,talk:chosen.get('talk'),membership:chosen.get('membership'),referenceDay,operationId:operationId(),decideTalk:()=>true,confirmed:true,intake});
   if(!active(g,n))return;
   pending={preview:p,inventory:inv};
   report={counts:p.counts,sourceChanged:p.sourceChanged,sourceRevision:p.expected.sourceRevision,proposedSourceRevision:p.proposedSourceRevision,referenceDay,writes:0,reviewMode:'MASTER_SELF'};
   status='8종 사전검증 완료 · MASTER 확인 및 실제 등록 전';
  }catch(e){if(active(g,n))status='등록 전 확인 필요: '+String(e.message).slice(0,160);}
  finally{if(active(g,n))busy=false;}
 }
 async function review({confirmed=false}={}){
  const g=currentSession();guard(g);check(writer&&pending&&!busy&&!progress&&confirmed===true,'FIRST_PHONE_MASTER_REVIEW_REQUIRED');
  const n=++generation;busy=true;reviewed=null;
  try{const plan=await prepareMasterFirstRegistration(pending.preview,pending.inventory,{registeredAt:new Date().toISOString(),confirmed:true});if(active(g,n)){reviewed=plan;status='MASTER 검토 완료 · 최종 저장 전';}}
  catch(e){if(active(g,n))status='검토 실패: '+String(e.message).slice(0,160);}
  finally{if(active(g,n))busy=false;}
 }
 async function apply({confirmed=false}={}){
  const g=currentSession();guard(g);check(writer&&reviewed&&!busy&&!progress&&confirmed===true,'FIRST_PHONE_SAVE_CONFIRMATION');
  const n=++generation;busy=true;status='검토한 원본과 공개강연 등록 중';
  try{const p=await writer.approve(reviewed,{confirmed:true});if(active(g,n)){progress=p.progress;pending=null;reviewed=null;chosen.clear();names.clear();errors.clear();report=null;status='승인된 자료 저장 확인 · 소속이력 등록을 계속하세요.';}}
  catch(e){if(active(g,n)){registrationChecked=false;pending=null;reviewed=null;status='저장 확인 필요 · 등록 상태 조회: '+String(e.message).slice(0,120);}}
  finally{if(active(g,n))busy=false;}
 }
 async function recover(){
  const g=currentSession();guard(g);check(writer&&!busy,'FIRST_PHONE_BUSY');const n=++generation;busy=true;registrationChecked=false;status='서버 등록 상태 확인 중';
  try{const p=await writer.load();if(active(g,n)){progress=p?.progress??null;registrationChecked=true;if(progress){pending=null;reviewed=null;chosen.clear();names.clear();errors.clear();report=null;status=progress.ready?'최초 등록 완료 · 서버 확인':'승인된 등록 계획 복구 완료';}else status='아직 승인된 등록 자료 없음 · 8종 파일을 선택하세요.';}}
  catch(e){if(active(g,n)){registrationChecked=false;status='등록 상태 확인 필요: '+String(e.message).slice(0,120);}}
  finally{if(active(g,n))busy=false;}
 }
 async function continueRegistration({confirmed=false,onProgress=()=>{}}={}){
  const g=currentSession();guard(g);check(writer&&progress&&!progress.ready&&!busy&&confirmed===true,'FIRST_PHONE_CONTINUE_CONFIRMATION');
  const n=++generation;busy=true;pause=false;status='승인한 소속이력 등록 중';
  try{const p=await writer.continueRegistration({confirmed:true,stillCurrent:()=>active(g,n)&&!pause,onProgress:p=>{if(active(g,n)){progress=p;onProgress(p);}}});if(active(g,n)){progress=p;status=p.ready?'최초 등록 완료 · 서버 확인':'등록 일시 중지 · 이어서 진행 가능';}}
  catch(e){if(active(g,n))status='등록 중단 · 서버 등록 상태를 다시 확인하세요: '+String(e.message).slice(0,120);}
  finally{if(active(g,n))busy=false;}
 }
 function render(parent){
  const g=currentSession();if(!enabled||!g?.same())return;
  const box=make('section'),heading=make('h3','최초 등록 · 8종 파일 사전검증'),note=make('p',writer?'스마트폰에서 Excel 선택 → MASTER 검토 → 저장 및 결과 확인':'스마트폰에서 Excel을 선택합니다. 사전검증은 서버에 저장하지 않습니다.','hint'),state=make('p',status,'at-intake-status'),controls=[];
  box.dataset.firstRegistrationPhone='true';
  const repaint=()=>{if(parent.isConnected&&g.same()){const old=parent.querySelector('[data-first-registration-phone]');if(old){old.remove();render(parent);}}};
  box.append(heading,note);
  // First visit in each verified session: recover the approved server state
  // before offering imports. Never ask for the eight files again if a plan exists.
  if(writer&&(!registrationChecked||progress)){box.append(state);if(progress)box.append(make('p','기존 승인 자료가 서버에 있습니다. Excel 재선택이 필요하지 않습니다.','hint'));}
  else {
  for(const p of registry){
   const row=make('div'),label=make('label',p.filename),file=make('input');file.type='file';file.accept='.xlsx';file.setAttribute('aria-label','최초 등록 '+p.id);file.disabled=busy||!!progress;row.dataset.firstInput=p.id;
   row.append(label,file,make('p',errors.has(p.id)?'오류: '+errors.get(p.id):names.has(p.id)?'확인: '+names.get(p.id):'선택 전','hint'));box.append(row);
   file.onchange=async()=>{const selected=file.files?.[0];const promise=choose(p.id,selected);repaint();await promise;repaint();};
  }
  const start=button('8종 통합 사전검증',async()=>{const promise=preview();repaint();await promise;repaint();});start.disabled=busy||!!progress||chosen.size!==registry.length;
  const reset=button('선택 자료 지우기',()=>{clear();repaint();});reset.disabled=busy||!!progress;
  box.append(start,reset,state);
  }
  if(report&&!progress){const labels={people:'성원',vehicles:'차량',meetings:'집회일',appointments:'임명',seats:'좌석',topics:'강연제목',externalSpeakers:'외부 연사',talks:'강연 일정',memberships:'소속이력',preservedPeople:'기존 성원 보존',preservedAccounts:'기존 계정 보존'};for(const [k,v] of Object.entries(report.counts))box.append(make('p',labels[k]+': '+v));box.append(make('p','현재 원본 버전 '+report.sourceRevision+' → 등록 후보 '+report.proposedSourceRevision),make('p','사전검증 서버 쓰기 0회 · MASTER 검토 필요','hint'));}
  if(writer){
   if(registrationChecked&&pending&&!progress){
    const d=make('details'),summary=make('summary','검토할 자료 상세');d.append(summary);
    const src=JSON.parse(pending.preview.sourceRaw.payload_json),talk=JSON.parse(pending.preview.talkRaw.payload_json),membership=pending.preview.membership.evidence;
    const sections=[['성원',src.people.map(x=>x.display_name+' · '+x.group_name)],['차량',src.vehicles.map(x=>x.person_id+' · '+x.plate_last4+' · '+[x.color,x.vehicle_type,x.manufacturer,x.model].filter(Boolean).join(' '))],['집회일',src.meeting_dates.map(x=>x.date+' · '+x.meeting_type)],['임명표',globalThis.AtRealSource103.sortAppointmentRows(src.appointments).map(x=>x.date+' · '+x.person_id+' · '+x.assignment_text)],['좌석',src.seats.map(x=>x.label+' · '+x.kind+' · '+x.source_row+':'+x.source_col)],['강연제목',talk.topics.map(x=>x.number+' · '+x.title+(x.active?'':' (비활성)'))],['외부 연사',talk.speakers.map(x=>x.name+' · '+x.congregation)],['공개강연 일정',talk.assignments.map(x=>x.date+' · '+x.speaker_name+' · '+x.topic_number+' · '+x.status)],['소속이력',membership.memberships.map(x=>x.person_id+' · '+x.group_id+' · '+x.valid_from+' ~ '+(x.valid_to??'현재'))]];
    for(const [label,rows] of sections){const part=make('details');part.append(make('summary',label+' '+rows.length+'건'));for(const row of rows)part.append(make('p',row));d.append(part);}box.append(d);
    const verify=button('MASTER 검토 완료',async()=>{if(!confirm('표시된 자료를 원본과 대조하고 등록 내용을 확인했습니까?'))return;const p=review({confirmed:true});repaint();await p;repaint();});verify.disabled=busy;box.append(verify);
    const save=button('검토한 자료 저장',async()=>{if(!confirm('기존 자료를 보존하고 검토한 신규 자료를 등록하시겠습니까?'))return;const p=apply({confirmed:true});repaint();await p;repaint();});save.disabled=busy||!reviewed;box.append(save);
   }
   const recoverButton=button('서버 등록 상태 확인',async()=>{const p=recover();repaint();await p;repaint();});recoverButton.disabled=busy;box.append(recoverButton);
   if(progress){box.append(make('p','소속이력 등록 '+progress.next+' / '+progress.total+(progress.ready?' · 완료':''),'at-intake-status'));
    const next=button('등록 계속',async()=>{const p=continueRegistration({confirmed:true,onProgress:repaint});repaint();await p;repaint();});next.disabled=busy||progress.ready;box.append(next);
    if(busy){const stop=button('일시 중지',()=>{pause=true;status='현재 처리 후 중지';repaint();});box.append(stop);}
   }
  }
  parent.append(box);
  if(writer&&!autoCheckStarted&&!registrationChecked&&!busy){autoCheckStarted=true;const task=recover();repaint();void task.then(repaint);}
 }
 return Object.freeze({choose,preview,review,apply,recover,continueRegistration,render,clear,current:()=>{const g=currentSession();return enabled&&g?.same()?{selected:chosen.size,busy,status,registrationChecked,report:report?structuredClone(report):null,reviewed:!!reviewed,progress:progress?structuredClone(progress):null}:null;}});
}
