// Transient report projection ONLY. Never persist this computed summary or items.
// Input must come from the authenticated, server-verified spark CLOSED reader.
import {modeSummary} from './server/mode-summary.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code);};
const count=x=>Number.isSafeInteger(x)&&x>=0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
export function projectSparkClosed(meeting,revision,e){
 check(revision?.official_contract==='spark-locked-v1'&&revision.state==='CLOSED'&&meeting?.latest_finalized_revision_id===revision.revision_id&&revision.meeting_id===meeting.meeting_id&&revision.finalized_summary===undefined,'SPARK_CLOSED_REQUIRED');
 check(e?.official===true&&e.state==='CLOSED'&&e.meetingId===meeting.meeting_id&&e.revisionId===revision.revision_id&&e.meetingDate===meeting.meeting_date&&e.meetingType===meeting.meeting_type&&e.version===revision.version&&e.operationId===revision.close_operation_id,'SPARK_READBACK_MISMATCH');
 const mode=e.preferredMode;
 check(Array.isArray(revision.selected_modes)&&[1,2,3].includes(mode)&&mode===Math.max(...revision.selected_modes)&&e.totals&&[e.totals.inPerson,e.totals.zoom,e.totals.total].every(count)&&e.totals.total===e.totals.inPerson+e.totals.zoom,'SPARK_TOTAL_INVALID');
 let items=[],snapshot=null;
 if(mode===1){
  check(e.rows===null&&e.regular===null&&e.guest===null&&e.zones,'SPARK_AGGREGATE_ONLY');
  const counts=['platform','left','center','right','other'].map(k=>e.zones[k]);
  check(counts.every(count)&&counts.reduce((a,b)=>a+b,0)===e.totals.inPerson,'SPARK_ZONE_INVALID');
  snapshot={evidence:[{mode:1,aggregate:{counts:[...counts,e.totals.zoom]}}]};
 }else{
  check(Array.isArray(revision.roster_ids)&&Array.isArray(e.rows)&&e.rows.length===revision.roster_ids.length&&e.regular&&e.guest&&Array.isArray(e.guest.categories),'SPARK_PERSON_ROWS_REQUIRED');
  const unique=new Set(),positions=new Set();
  items=e.rows.map((x,i)=>{
   check(x.person_id===revision.roster_ids[i]&&id(x.person_id)&&!unique.has(x.person_id)&&id(x.group_id_at_meeting)&&id(x.membership_id_at_meeting)&&typeof x.display_name==='string'&&x.display_name.trim()&&['IN_PERSON','ZOOM','ABSENT'].includes(x.status),'SPARK_PERSON_ROW_INVALID');unique.add(x.person_id);
   if(mode===3&&x.status==='IN_PERSON'){check(id(x.position_id)&&revision.seat_ids.includes(x.position_id)&&!positions.has(x.position_id)&&['AUDIENCE','PLATFORM','OTHER_SPACE'].includes(x.space)&&x.seat_id===(x.space==='AUDIENCE'?x.position_id:null),'SPARK_POSITION_INVALID');positions.add(x.position_id);}
   else check(x.position_id===null&&x.space===null&&x.seat_id===null,'SPARK_UNOBSERVED_POSITION');
   return {participant_key:'person_'+x.person_id,participant_type:'PERSON',person_id:x.person_id,display_name:x.display_name,attendance_status:x.status,space:x.space,seat_id:x.seat_id,snapshot_state:'RESOLVED',group_id_at_meeting:x.group_id_at_meeting,membership_id_at_meeting:x.membership_id_at_meeting};
  });
  for(const [k,status] of [['inPerson','IN_PERSON'],['zoom','ZOOM'],['absent','ABSENT']])check(e.regular[k]===items.filter(x=>x.attendance_status===status).length,'SPARK_REGULAR_COUNT_MISMATCH');
  check(e.regular.total===e.regular.inPerson+e.regular.zoom,'SPARK_REGULAR_COUNT_MISMATCH');
 }
 const summary=modeSummary({preferred_mode:mode,totals:e.totals,regular:e.regular,guest:e.guest,snapshot},items);
 return {revision:{...revision,finalized_summary:summary},items};
}
