/* Read-only legacy CLOSED summaries. No OPEN data in official statistics. */
import {SUMMARY_KEYS,groupAttendanceReport} from './canonical-close.mjs';
import {validateModeSummary} from './mode-summary.mjs';
const check=(ok,code)=>{if(!ok)throw Error(code);};
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const count=x=>Number.isSafeInteger(x)&&x>=0;
function validateSummary(s){check(s&&SUMMARY_KEYS.every(k=>count(s[k])),'INVALID_FINALIZED_SUMMARY');check(s.item_count===s.in_person_count+s.zoom_count+s.absent_count+s.unconfirmed_count&&s.in_person_count===s.audience_count+s.platform_count+s.other_space_count&&s.audience_count===s.audience_seat_assigned_count+s.audience_seat_unassigned_count&&s.unconfirmed_count===0,'INVALID_SUMMARY_INVARIANT');}
export function selectClosed(meeting,revision){
 check(meeting&&typeof meeting.meeting_id==='string'&&date(meeting.meeting_date),'INVALID_MEETING');
 if(!meeting.latest_finalized_revision_id)return null;
 check(revision&&revision.state==='CLOSED'&&revision.meeting_id===meeting.meeting_id&&revision.revision_id===meeting.latest_finalized_revision_id&&count(revision.revision_no)&&revision.revision_no>0,'INVALID_FINALIZED_POINTER');
 const s=revision.finalized_summary;if(s?.schema_version===2)validateModeSummary(s);
 else {check(s?.schema_version===1,'UNKNOWN_SUMMARY_SCHEMA');validateSummary(s.all);validateSummary(s.regular);check(SUMMARY_KEYS.every(k=>s.regular[k]<=s.all[k]),'REGULAR_EXCEEDS_ALL');}
 return {meeting_id:meeting.meeting_id,meeting_date:meeting.meeting_date,meeting_type:meeting.meeting_type,revision_id:revision.revision_id,revision_no:revision.revision_no,state:'CLOSED',finalized_summary:s};
}
export function monthlyBounds(month){check(/^\d{4}-\d{2}$/.test(month)&&date(month+'-01'),'INVALID_MONTH');const [y,m]=month.split('-').map(Number);return {from:month+'-01',to:new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)};}
export function closedPeriodReport(pairs,{from,to,view='all'}){
 check(Array.isArray(pairs)&&date(from)&&date(to)&&from<=to&&['all','regular'].includes(view),'INVALID_REPORT_RANGE');
 const seen=new Set(),records=[],totals=Object.fromEntries(SUMMARY_KEYS.map(k=>[k,0]));let weekday=0,weekend=0,other=0;
 for(const {meeting,revision} of pairs){check(!seen.has(meeting.meeting_id),'DUPLICATE_MEETING');seen.add(meeting.meeting_id);if(meeting.meeting_date<from||meeting.meeting_date>to)continue;const row=selectClosed(meeting,revision);if(!row)continue;records.push(row);for(const k of SUMMARY_KEYS){const value=row.finalized_summary[view]?.[k];if(value==null||totals[k]===null)totals[k]=null;else{totals[k]+=value;check(count(totals[k]),'COUNT_OVERFLOW');}}
 if(['WEEKDAY','평일 집회'].includes(row.meeting_type))weekday++;else if(['WEEKEND','주말 집회','공개 강연','공개 강연 및 파수대 연구'].includes(row.meeting_type))weekend++;else other++;}
 records.sort((a,b)=>a.meeting_date.localeCompare(b.meeting_date)||a.meeting_id.localeCompare(b.meeting_id));const total=totals.in_person_count===null||totals.zoom_count===null?null:totals.in_person_count+totals.zoom_count;
 return {from,to,view,meetingCount:records.length,weekday,weekend,other,totals,total,average:records.length&&total!==null?total/records.length:null,records};
}
export function closedGroupReport(meeting,revision,items,groupId){
 const row=selectClosed(meeting,revision);check(row&&row.finalized_summary.regular,'GROUP_MEMBERSHIP_NOT_COLLECTED');const v2=row.finalized_summary.schema_version===2;check(Array.isArray(items)&&items.length===(v2?row.finalized_summary.regular.item_count:row.finalized_summary.all.item_count),'INCOMPLETE_CLOSED_ITEMS');
 const keys=new Set(),regular=items.filter(i=>i.participant_type==='PERSON');for(const i of items){check(typeof i.participant_key==='string'&&!keys.has(i.participant_key)&&['PERSON','GUEST'].includes(i.participant_type)&&['IN_PERSON','ZOOM','ABSENT'].includes(i.attendance_status),'INVALID_CLOSED_ITEM');keys.add(i.participant_key);}
 for(const [list,summary] of (v2?[[regular,row.finalized_summary.regular]]:[[items,row.finalized_summary.all],[regular,row.finalized_summary.regular]])){check(list.length===summary.item_count&&list.filter(i=>i.attendance_status==='IN_PERSON').length===summary.in_person_count&&list.filter(i=>i.attendance_status==='ZOOM').length===summary.zoom_count&&list.filter(i=>i.attendance_status==='ABSENT').length===summary.absent_count,'CLOSED_SUMMARY_MISMATCH');}
 check(regular.every(i=>i.snapshot_state==='RESOLVED'&&typeof i.group_id_at_meeting==='string'&&i.group_id_at_meeting.length>0),'GROUP_SNAPSHOT_UNRESOLVED');
 const g=groupAttendanceReport(items,groupId);const labels=[['inPerson','대면'],['zoom','줌'],['absent','미참석']];const text=[row.meeting_date+' '+row.meeting_type+' · '+groupId+' 참석 보고',...labels.map(([key,label])=>label+' '+g[key].length+'명: '+(g[key].map(x=>x.name).join(', ')||'없음'))].join('\n');return {...g,meetingDate:row.meeting_date,revisionId:row.revision_id,text};
}
