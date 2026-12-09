// Smartphone-only first registration PREVIEW. No write API, credential export,
 // private JSON file or root enumeration. Production enablement remains separate.
import {officialInputRegistry} from './atasst-official-input-candidate.mjs';
import {previewFirstRegistration} from './atasst-first-registration-candidate.mjs';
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
export function createFirstRegistrationPhonePreview({session,readInventory,today,make,button,operationId=()=>crypto.randomUUID(),intake=globalThis.AtSourceIntake105,enabled=false}={}){
 const registry=officialInputRegistry(intake),chosen=new Map(),names=new Map(),errors=new Map();let owner=null,generation=0,busy=false,report=null,status='파일 8종을 선택하세요.';
 const guard=g=>check(enabled===true&&g?.uid&&g.same(),'FIRST_PHONE_UNAUTHORIZED');
 const active=(g,n)=>enabled===true&&g?.same()&&n===generation;
 function clear(){owner=null;generation++;chosen.clear();names.clear();errors.clear();report=null;busy=false;status='파일 8종을 선택하세요.';}
 function currentSession(){const g=session();if(owner&&(!owner.same()||owner.uid!==g?.uid))clear();if(enabled&&g?.same()&&!owner)owner=g;return g;}
 async function choose(scope,file){
  const g=currentSession();guard(g);check(!busy&&registry.some(p=>p.id===scope),'FIRST_PHONE_BUSY_OR_SCOPE');
  const n=++generation;report=null;chosen.delete(scope);names.delete(scope);errors.delete(scope);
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
  const n=++generation;report=null;busy=true;status='기존 자료 및 8종 연계 검증 중';
  try{
   const inv=await readInventory();if(!active(g,n))return;
   check(inv.actorUid===g.uid&&inv.scope==='OBSERVED_ROOTS_AND_LIVE_GUARDS_ONLY','FIRST_PHONE_INVENTORY_BINDING');
   const parts=Object.fromEntries(registry.filter(p=>p.id!=='talk'&&p.id!=='membership').map(p=>[p.id,chosen.get(p.id)]));
   // All rows are included in a DRY RUN only; no independent evidence or
   // actual talk decision is inferred. The output deliberately cannot write.
   const p=await previewFirstRegistration({...inv,parts,talk:chosen.get('talk'),membership:chosen.get('membership'),referenceDay,operationId:operationId(),decideTalk:()=>true,confirmed:true,intake});
   if(!active(g,n))return;
   report={counts:p.counts,sourceChanged:p.sourceChanged,sourceRevision:p.expected.sourceRevision,proposedSourceRevision:p.proposedSourceRevision,referenceDay,writes:0,requiresIndependentEvidence:true};
   status='8종 사전검증 완료 · 실제 등록 및 독립 증빙 검토 전';
  }catch(e){if(active(g,n))status='등록 전 확인 필요: '+String(e.message).slice(0,160);}
  finally{if(active(g,n))busy=false;}
 }
 function render(parent){
  const g=currentSession();if(!enabled||!g?.same())return;
  const box=make('section'),heading=make('h3','최초 등록 · 8종 파일 사전검증'),note=make('p','스마트폰에서 Excel을 선택합니다. 이 화면은 서버에 저장하지 않습니다.','hint'),state=make('p',status,'at-intake-status'),controls=[];
  const repaint=()=>{if(box.isConnected&&g.same()){box.remove();render(parent);}};
  box.append(heading,note);
  for(const p of registry){
   const row=make('div'),label=make('label',p.filename),file=make('input');file.type='file';file.accept='.xlsx';file.setAttribute('aria-label','최초 등록 '+p.id);file.disabled=busy;row.dataset.firstInput=p.id;
   row.append(label,file,make('p',errors.has(p.id)?'오류: '+errors.get(p.id):names.has(p.id)?'확인: '+names.get(p.id):'선택 전','hint'));box.append(row);
   file.onchange=async()=>{const selected=file.files?.[0];const promise=choose(p.id,selected);repaint();await promise;repaint();};
  }
  const start=button('8종 통합 사전검증',async()=>{const promise=preview();repaint();await promise;repaint();});start.disabled=busy||chosen.size!==registry.length;
  const reset=button('선택 자료 지우기',()=>{clear();repaint();});reset.disabled=busy;
  box.append(start,reset,state);
  if(report){const labels={people:'성원',vehicles:'차량',meetings:'집회일',appointments:'임명',seats:'좌석',topics:'강연제목',externalSpeakers:'외부 연사',talks:'강연 일정',memberships:'소속이력',preservedPeople:'기존 성원 보존',preservedAccounts:'기존 계정 보존'};for(const [k,v] of Object.entries(report.counts))box.append(make('p',labels[k]+': '+v));box.append(make('p','현재 원본 버전 '+report.sourceRevision+' → 등록 후보 '+report.proposedSourceRevision),make('p','서버 쓰기 0회 · 별도 검토 및 권한 확인 필요','hint'));}
  parent.append(box);
 }
 return Object.freeze({choose,preview,render,clear,current:()=>{const g=currentSession();return enabled&&g?.same()?{selected:chosen.size,busy,status,report:report?structuredClone(report):null}:null;}});
}
