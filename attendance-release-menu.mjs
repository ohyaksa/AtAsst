// Only the local demo server supplies this adapter. All commands require its verified bearer.
export function createReleaseMenu({call,read,source,today,modes,dirty,session,selectHistory,historyDate}){
 let pendingHistoryDate=null;
 function action(parent,label,fn){
  const button=document.createElement('button'),status=document.createElement('p');
  button.type='button';button.textContent=label;status.setAttribute('role','status');
  button.onclick=async()=>{if(button.disabled)return;button.disabled=true;
   try{const same=session();const guard=()=>{if(!same())throw Error('로그인 상태 변경');};
    const send=async(path,body)=>{guard();const value=await call(path,body);guard();return value;};
    status.textContent='서버 확인 중';status.textContent=await fn(send,guard);
   }catch(e){status.textContent=e.message+' · 서버 상태를 다시 확인하세요.';}finally{button.disabled=false;}
  };parent.append(button,status);
 }
 async function meeting(){
  const d=today();if(d.state!=='ONE')throw Error('오늘 집회 일정 확인 필요');
  const pointer=await read('attendanceMeetingDays',d.date);
  if(!pointer)throw Error('오늘 집회 생성 필요');
  const m=await read('attendanceMeetings',pointer.meeting_id);
  if(!m||m.active_revision_id!==pointer.revision_id)throw Error('집회 포인터 확인 필요');
  const rev=await read('attendanceMeetings',m.meeting_id,'attendanceRevisions',m.active_revision_id);
  if(!rev||rev.meeting_date&&rev.meeting_date!==d.date)throw Error('집회 버전 확인 필요');
  return {rev,m,req:{meetingId:m.meeting_id,revisionId:m.active_revision_id,expectedVersion:rev.version}};
 }
 function attendance(parent){
  if(selectHistory){
   const label=document.createElement('label'),input=document.createElement('input');
   label.textContent='기록 조회일';input.type='date';input.value=pendingHistoryDate?.same()?pendingHistoryDate.value:(historyDate()??'');
   input.oninput=input.onchange=()=>{pendingHistoryDate={same:session(),value:input.value};};label.append(input);parent.append(label);
   action(parent,'집회 당시 원본 열기',async()=>{if(!input.value)throw Error('날짜 선택 필요');await selectHistory(input.value);return '집회 당시 원본 연결';});
   if(historyDate())action(parent,'오늘 화면으로 돌아가기',async()=>{pendingHistoryDate=null;await selectHistory(null);return '오늘 화면';});
  }
  if(!historyDate?.())action(parent,'오늘 집회 생성',async send=>{const d=today(),s=await source();if(d.state!=='ONE')throw Error('일정 확인 필요');
   const result=await send('/attendance/provision',{meetingDate:d.date,meetingType:d.types[0],selectedModes:modes(),expectedSourceSha:s.sha256,expectedSourceRevision:s.revision});return result.state;});
  action(parent,'공식 참석 확정',async(send,guard)=>{
   if(dirty())throw Error('미저장 입력을 먼저 저장하세요');const {rev,req}=await meeting();guard();
   if(rev.state==='CLOSED')return '이미 확정된 기록입니다.';
   let frozen=rev.finalization_candidate,version=rev.version;
   if(rev.state==='OPEN'){
    const p=await send('/attendance/preview',req);if(p.blockers.length)throw Error(p.blockers.join(', '));
    const changes=p.discrepancies.map(x=>x.label+' '+x.state).join('\n');
    if(!confirm('우선 모드 '+p.preferred_mode+' · '+p.totals.total+'명\n'+changes+'\n확정할까요?'))return '취소';
    frozen=await send('/attendance/freeze',{...req,attemptId:crypto.randomUUID(),expectedDigest:p.digest,acceptDiscrepancies:true});version=frozen.version;
   }else if(rev.state!=='FINALIZING'||!confirm('서버에 보관된 확정을 계속할까요?'))return '중단';
   const r=await send('/attendance/complete',{...req,expectedVersion:version,attemptId:frozen.attempt_id,expectedDigest:frozen.digest});return r.official?'공식 확정 완료':'확정 결과 확인 필요';
  });
  action(parent,'확정 기록 재개방',async(send,guard)=>{
   if(dirty())throw Error('미저장 입력을 먼저 저장하세요');const {rev,req,m}=await meeting();guard();
   if(rev.state!=='CLOSED')throw Error('확정본 필요');
   const targetRevisionId='rev-'+(rev.revision_no+1),jobId=req.meetingId+'-'+targetRevisionId;
   const reason=prompt(m.pending_revision_id?'중단된 재개방의 기존 사유를 입력하세요':'재개방 사유');if(!reason?.trim())return '취소';
   const job=await send('/reopen/start',{meetingId:req.meetingId,sourceRevisionId:req.revisionId,targetRevisionId,jobId,expectedVersion:req.expectedVersion,reason});
   for(let i=job.copied;i<rev.item_document_count;i++)await send('/reopen/copy',{jobId,expectedIndex:i});
   await send('/reopen/activate',{jobId});return '재개방 완료 · 집회 기록을 다시 연결하세요.';
  });
 }
 function appointment(parent){
  const fields={};for(const [key,label,type] of [['date','집회일','date'],['meeting_type','집회 유형','text'],['person_id','성원 ID','text'],['source_row','원본 행','number'],['source_column','원본 열','number'],['assignment_text','임명 내용','text'],['reason','변경 사유','text']]){
   const l=document.createElement('label'),input=document.createElement('input');l.textContent=label;input.type=type;l.append(input);parent.append(l);fields[key]=input;
  }
  action(parent,'임명 저장',async send=>{const a=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.type==='number'?v.valueAsNumber:v.value.trim()]));const reason=a.reason;delete a.reason;const s=await source();
   if(!confirm('선택한 원본 위치에 임명을 저장할까요?'))return '취소';const r=await send('/source/appointment',{appointment:a,reason,expectedSha:s.sha256,expectedRevision:s.revision,operationId:crypto.randomUUID()});return '저장 완료 · 버전 '+r.revision;
  });
 }
 return {attendance,appointment};
}
